import crypto from 'crypto';
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { FieldValue, initializeFirestore, getFirestore, type Firestore } from 'firebase-admin/firestore';
import { MongoClient, type Db } from 'mongodb';
import { extractClientIp } from './contactService.js';

export const VISITOR_COOKIE_NAME = 'portfolio_visitor_id';
const VISITOR_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year
const DEFAULT_FIREBASE_PROJECT_ID = 'chinnasamy-b22f5';
const FIRESTORE_METRICS_COLLECTION = 'site_metrics';
const FIRESTORE_VISITORS_COLLECTION = 'unique_visitors';
const COUNTER_DOC_ID = 'portfolio_visitors';

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_WRITES = 20;
const RATE_LIMIT_MAX_READS = 120;

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface VisitorCounterResult {
  count: number;
  incremented: boolean;
}

export interface VisitorStore {
  getCount: () => Promise<number>;
  registerVisit: (visitorHash: string) => Promise<VisitorCounterResult>;
}

export interface VisitorHttpResult {
  statusCode: number;
  setCookieHeader?: string;
  retryAfterSeconds?: number;
  body: {
    success: boolean;
    count?: number;
    incremented?: boolean;
    error?: string;
  };
}

export interface VisitorRequestOptions {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  remoteAddress?: string;
  body?: unknown;
  now?: number;
  isSecureRequest?: boolean;
  rateLimitMaxWrites?: number;
  rateLimitMaxReads?: number;
  storeOverride?: VisitorStore;
}

// Separate read/write rate-limit windows
const writeRateLimitStore = new Map<string, number[]>();
const readRateLimitStore = new Map<string, number[]>();

let cachedFirestore: Firestore | null = null;
let cachedMongoClient: MongoClient | null = null;
let cachedMongoDb: Db | null = null;

/**
 * Resets rate-limit maps and cached store handles for tests.
 */
export function resetVisitorGuardsForTests(): void {
  writeRateLimitStore.clear();
  readRateLimitStore.clear();
}

function cleanEnvValue(value?: string): string {
  return (value || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
}

function redactDbSecrets(message: string): string {
  return message
    .replace(/-----BEGIN[^-]+-----[\s\S]*?-----END[^-]+-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/mongodb(?:\+srv)?:\/\/[^@\s]+@/gi, 'mongodb://[REDACTED]@')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]');
}

function hashVisitorId(visitorId: string): string {
  return crypto.createHash('sha256').update(visitorId.toLowerCase(), 'utf-8').digest('hex');
}

function parseCookies(cookieHeader?: string | string[]): Record<string, string> {
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader || '';
  const cookies: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function checkRateLimit(
  store: Map<string, number[]>,
  clientIp: string,
  now: number,
  maxRequests: number,
  windowMs = RATE_LIMIT_WINDOW_MS
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const cutoff = now - windowMs;

  for (const [ip, timestamps] of store.entries()) {
    const active = timestamps.filter(ts => ts > cutoff);
    if (active.length === 0) {
      store.delete(ip);
    } else if (active.length !== timestamps.length) {
      store.set(ip, active);
    }
  }

  const timestamps = store.get(clientIp) || [];
  if (timestamps.length >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((timestamps[0] + windowMs - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  store.set(clientIp, timestamps);
  return { allowed: true };
}

function parseFirebaseServiceAccount(): ServiceAccount | null {
  const rawJsonOrBase64 = cleanEnvValue(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  if (rawJsonOrBase64) {
    try {
      const jsonText = rawJsonOrBase64.startsWith('{')
        ? rawJsonOrBase64
        : Buffer.from(rawJsonOrBase64, 'base64').toString('utf-8');
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const projectId =
        typeof parsed.project_id === 'string' && parsed.project_id.trim()
          ? parsed.project_id.trim()
          : cleanEnvValue(process.env.FIREBASE_PROJECT_ID) || DEFAULT_FIREBASE_PROJECT_ID;
      const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
      const privateKey =
        typeof parsed.private_key === 'string' ? parsed.private_key.replace(/\\n/g, '\n') : '';

      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    } catch {
      console.error('[VisitorCounter] Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY.');
      return null;
    }
  }

  const projectId = cleanEnvValue(process.env.FIREBASE_PROJECT_ID) || DEFAULT_FIREBASE_PROJECT_ID;
  const clientEmail = cleanEnvValue(process.env.FIREBASE_CLIENT_EMAIL);
  const rawPrivateKey = cleanEnvValue(process.env.FIREBASE_PRIVATE_KEY);
  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }

  return null;
}

function getOrInitFirestore(): Firestore | null {
  if (cachedFirestore) return cachedFirestore;

  const serviceAccount = parseFirebaseServiceAccount();
  if (!serviceAccount) return null;

  let app: App;
  const existing = getApps().find(a => a.name === 'portfolio-visitors') || getApps()[0];
  if (existing) {
    app = existing;
  } else {
    app = initializeApp({ credential: cert(serviceAccount) }, 'portfolio-visitors');
  }

  const databaseId = cleanEnvValue(process.env.FIREBASE_DATABASE_ID);
  try {
    cachedFirestore = databaseId
      ? initializeFirestore(app, { preferRest: true }, databaseId)
      : initializeFirestore(app, { preferRest: true });
  } catch {
    cachedFirestore = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }

  return cachedFirestore;
}

function createFirestoreVisitorStore(db: Firestore): VisitorStore {
  const counterRef = db.collection(FIRESTORE_METRICS_COLLECTION).doc(COUNTER_DOC_ID);

  return {
    async getCount(): Promise<number> {
      const snap = await counterRef.get();
      if (!snap.exists) return 0;
      const raw = Number(snap.data()?.total ?? 0);
      return Number.isFinite(raw) && raw >= 0 ? raw : 0;
    },

    async registerVisit(visitorHash: string): Promise<VisitorCounterResult> {
      const visitorRef = db.collection(FIRESTORE_VISITORS_COLLECTION).doc(visitorHash);

      return db.runTransaction(async tx => {
        const [counterSnap, visitorSnap] = await Promise.all([
          tx.get(counterRef),
          tx.get(visitorRef)
        ]);

        const currentRaw = Number(counterSnap.data()?.total ?? 0);
        const currentTotal = Number.isFinite(currentRaw) && currentRaw >= 0 ? currentRaw : 0;

        if (visitorSnap.exists) {
          return { count: currentTotal, incremented: false };
        }

        tx.set(visitorRef, {
          firstVisitedAt: FieldValue.serverTimestamp()
        });

        tx.set(
          counterRef,
          {
            total: currentTotal + 1,
            updatedAt: FieldValue.serverTimestamp()
          },
          { merge: true }
        );

        return { count: currentTotal + 1, incremented: true };
      });
    }
  };
}

async function getOrInitMongoDb(): Promise<Db | null> {
  if (cachedMongoDb) return cachedMongoDb;

  const mongoUri = cleanEnvValue(process.env.MONGODB_URI || process.env.MONGO_URI);
  if (!mongoUri) return null;

  const dbName = cleanEnvValue(process.env.MONGODB_DB_NAME) || 'portfolio';
  if (!cachedMongoClient) {
    cachedMongoClient = new MongoClient(mongoUri);
    await cachedMongoClient.connect();
  }
  cachedMongoDb = cachedMongoClient.db(dbName);
  return cachedMongoDb;
}

function createMongoVisitorStore(db: Db): VisitorStore {
  const counters = db.collection<{ _id: string; total: number; updatedAt?: Date }>(
    FIRESTORE_METRICS_COLLECTION
  );
  const visitors = db.collection<{ _id: string; firstVisitedAt: Date }>(
    FIRESTORE_VISITORS_COLLECTION
  );

  return {
    async getCount(): Promise<number> {
      const doc = await counters.findOne({ _id: COUNTER_DOC_ID });
      const raw = Number(doc?.total ?? 0);
      return Number.isFinite(raw) && raw >= 0 ? raw : 0;
    },

    async registerVisit(visitorHash: string): Promise<VisitorCounterResult> {
      let isNewVisitor = false;
      try {
        await visitors.insertOne({ _id: visitorHash, firstVisitedAt: new Date() });
        isNewVisitor = true;
      } catch (err: any) {
        if (err?.code === 11000) {
          isNewVisitor = false;
        } else {
          throw err;
        }
      }

      if (!isNewVisitor) {
        const doc = await counters.findOne({ _id: COUNTER_DOC_ID });
        const raw = Number(doc?.total ?? 0);
        return {
          count: Number.isFinite(raw) && raw >= 0 ? raw : 0,
          incremented: false
        };
      }

      const updated = await counters.findOneAndUpdate(
        { _id: COUNTER_DOC_ID },
        { $inc: { total: 1 }, $set: { updatedAt: new Date() } },
        { upsert: true, returnDocument: 'after' }
      );
      const total = Number(updated?.total ?? 1);
      return {
        count: Number.isFinite(total) && total >= 0 ? total : 1,
        incremented: true
      };
    }
  };
}

async function resolveVisitorStore(override?: VisitorStore): Promise<VisitorStore | null> {
  if (override) return override;

  const firestore = getOrInitFirestore();
  if (firestore) {
    return createFirestoreVisitorStore(firestore);
  }

  const mongoDb = await getOrInitMongoDb();
  if (mongoDb) {
    return createMongoVisitorStore(mongoDb);
  }

  return null;
}

function resolveAndValidateVisitorId(
  cookieId: string | undefined,
  body: unknown
): { ok: true; visitorId: string } | { ok: false; error: string } {
  let bodyVisitorId = '';
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const candidate = (body as Record<string, unknown>).visitorId;
    if (candidate !== undefined) {
      if (typeof candidate !== 'string' || !UUID_V4_REGEX.test(candidate.trim())) {
        return { ok: false, error: 'Invalid visitor identifier.' };
      }
      bodyVisitorId = candidate.trim();
    }
  }

  // Prefer the server-issued HttpOnly cookie when valid so clearing localStorage cannot inflate count
  if (cookieId && UUID_V4_REGEX.test(cookieId)) {
    return { ok: true, visitorId: cookieId };
  }

  if (bodyVisitorId) {
    return { ok: true, visitorId: bodyVisitorId };
  }

  // Generate a fresh server-assigned UUID if neither cookie nor body supplied one
  return { ok: true, visitorId: crypto.randomUUID() };
}

function buildVisitorCookieHeader(visitorId: string, isSecure: boolean): string {
  const parts = [
    `${VISITOR_COOKIE_NAME}=${encodeURIComponent(visitorId)}`,
    'Path=/',
    `Max-Age=${VISITOR_COOKIE_MAX_AGE_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

/**
 * Handles GET (read current count) and POST (register unique visit & return count).
 */
export async function handleVisitorRequest(
  options: VisitorRequestOptions
): Promise<VisitorHttpResult> {
  const method = (options.method || '').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    return {
      statusCode: 405,
      body: {
        success: false,
        error: `Method Not Allowed. Received: ${method || 'UNKNOWN'}.`
      }
    };
  }

  const now = options.now ?? Date.now();
  const clientIp = extractClientIp(options.headers, options.remoteAddress);

  const rateResult =
    method === 'POST'
      ? checkRateLimit(
          writeRateLimitStore,
          clientIp,
          now,
          options.rateLimitMaxWrites ?? RATE_LIMIT_MAX_WRITES
        )
      : checkRateLimit(
          readRateLimitStore,
          clientIp,
          now,
          options.rateLimitMaxReads ?? RATE_LIMIT_MAX_READS
        );

  if (!rateResult.allowed) {
    return {
      statusCode: 429,
      retryAfterSeconds: rateResult.retryAfterSeconds,
      body: {
        success: false,
        error: 'Too many visitor counter requests. Please try again later.'
      }
    };
  }

  let store: VisitorStore | null = null;
  try {
    store = await resolveVisitorStore(options.storeOverride);
  } catch (err: any) {
    console.error('[VisitorCounter] Failed to initialize database:', redactDbSecrets(String(err?.message || err)));
    return {
      statusCode: 503,
      body: {
        success: false,
        error: 'Visitor counter database is currently unavailable.'
      }
    };
  }

  if (!store) {
    return {
      statusCode: 503,
      body: {
        success: false,
        error: 'Visitor counter database is not configured.'
      }
    };
  }

  if (method === 'GET') {
    try {
      const count = await store.getCount();
      return {
        statusCode: 200,
        body: {
          success: true,
          count,
          incremented: false
        }
      };
    } catch (err: any) {
      console.error('[VisitorCounter] Failed to read count:', redactDbSecrets(String(err?.message || err)));
      return {
        statusCode: 502,
        body: {
          success: false,
          error: 'Unable to fetch visitor count right now.'
        }
      };
    }
  }

  // POST: validate/assign unique visitor ID, hash it, and register atomically
  const cookies = parseCookies(options.headers.cookie);
  const resolved = resolveAndValidateVisitorId(cookies[VISITOR_COOKIE_NAME], options.body);
  if (!resolved.ok) {
    return {
      statusCode: 400,
      body: {
        success: false,
        error: resolved.error
      }
    };
  }

  try {
    const visitorHash = hashVisitorId(resolved.visitorId);
    const result = await store.registerVisit(visitorHash);

    const forwardedProto = options.headers['x-forwarded-proto'];
    const protoStr = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
    const isSecure = options.isSecureRequest ?? (protoStr === 'https' || process.env.NODE_ENV === 'production');

    return {
      statusCode: 200,
      setCookieHeader: buildVisitorCookieHeader(resolved.visitorId, isSecure),
      body: {
        success: true,
        count: result.count,
        incremented: result.incremented
      }
    };
  } catch (err: any) {
    console.error('[VisitorCounter] Failed to register visit:', redactDbSecrets(String(err?.message || err)));
    return {
      statusCode: 502,
      body: {
        success: false,
        error: 'Unable to update visitor count right now.'
      }
    };
  }
}
