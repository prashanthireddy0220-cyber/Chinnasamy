import 'dotenv/config';
import crypto from 'crypto';
import express, { Request, Response } from 'express';
import cors, { CorsOptions } from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { professorData } from '../src/data/professorData.js';
import { generateAIResponse } from '../src/data/aiKnowledgeEngine.js';
import {
  getCachedCitationData,
  syncCitationData,
  startAutoSyncSchedule
} from './citationSyncService.js';
import { runCloudinaryMigration, sanitizeErrorMessage } from './cloudinaryMigrationService.js';
import { extractClientIp, processContactSubmission } from './contactService.js';
import { handleVisitorRequest } from './visitorService.js';

const app = express();
const NODE_ENV = (process.env.NODE_ENV || 'development').trim();
const isProduction = NODE_ENV.toLowerCase() === 'production';
const HOST = '0.0.0.0';
const parsedPort = Number(process.env.PORT);
const PORT = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 5000;

app.set('env', NODE_ENV);
// Trust Render / reverse-proxy headers in production so express-rate-limit identifies client IPs accurately
app.set('trust proxy', isProduction ? 1 : false);

const normalizeOrigin = (value: string): string => {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '*') return trimmed;
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed;
  }
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch] || ch));

const configuredOrigins = new Set<string>(
  [
    ...(process.env.CLIENT_URL ? process.env.CLIENT_URL.split(',') : []),
    ...(process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : [])
  ]
    .map(normalizeOrigin)
    .filter(Boolean)
);

const devAllowedOrigins = new Set<string>([
  'http://localhost:5173',
  'https://localhost:5173',
  'http://localhost:4173',
  'https://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173'
]);

const hostingAllowedOrigins = new Set<string>([
  'https://chinnasamy-b22f5.web.app',
  'https://chinnasamy-b22f5.firebaseapp.com',
  'https://dr-chinnasamy-portfolio.web.app',
  'https://dr-chinnasamy-portfolio.firebaseapp.com'
]);

const isAllowedOrigin = (origin?: string): boolean => {
  if (!origin) return true; // Allow non-browser / health check requests
  if (configuredOrigins.has('*')) return true;

  const normalized = normalizeOrigin(origin);
  if (configuredOrigins.has(normalized) || hostingAllowedOrigins.has(normalized)) {
    return true;
  }

  if (!isProduction && devAllowedOrigins.has(normalized)) {
    return true;
  }

  // Allow Vercel production and preview deployments
  if (/^https:\/\/[a-zA-Z0-9-]+\.vercel\.app$/.test(normalized)) {
    return true;
  }

  return false;
};

const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true
};

// Security & Middleware
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(express.json());

// Health Check Endpoint (used by Render; registered before rate limiter so health probes are never throttled)
app.get('/api/health', (_req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    status: 'ok',
    environment: NODE_ENV,
    service: 'dr-chinnasamy-portfolio-api',
    timestamp: new Date().toISOString()
  });
});

// Rate Limiter
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: { success: false, error: 'Too many requests, please try again later.' }
});

app.use('/api/', apiLimiter);

// Root Status & Health Check
app.get('/', (_req: Request, res: Response) => {
  const firstClientUrl = process.env.CLIENT_URL
    ? normalizeOrigin(process.env.CLIENT_URL.split(',')[0] || '')
    : '';
  const safeClientUrl = /^https?:\/\//i.test(firstClientUrl) ? firstClientUrl : '';
  const escapedClientUrl = escapeHtml(safeClientUrl);
  const escapedNodeEnv = escapeHtml(NODE_ENV);

  const actionLink = escapedClientUrl
    ? `<div style="margin-top: 1.5rem;">
        <a href="${escapedClientUrl}" style="display: inline-block; padding: 0.75rem 1.5rem; background: linear-gradient(to right, #00f0ff, #3b82f6); color: #000; font-weight: bold; text-decoration: none; border-radius: 0.75rem;">Open Web Application (${escapedClientUrl}) &rarr;</a>
      </div>`
    : '';

  res.send(`
    <div style="font-family: system-ui, sans-serif; padding: 3rem; text-align: center; background: #050811; color: #e2e8f0; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center;">
      <h1 style="color: #00f0ff; margin-bottom: 0.5rem;">⚡ Dr. P. Chinnasamy Portfolio API</h1>
      <p style="color: #94a3b8; max-width: 600px; line-height: 1.6;">The backend API server is online in <strong>${escapedNodeEnv}</strong> mode on ${HOST}:${PORT}.</p>
      ${actionLink}
    </div>
  `);
});

// Contact API
app.post('/api/contact', async (req: Request, res: Response) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress || req.ip);
    const result = await processContactSubmission({
      body: req.body,
      clientIp
    });

    if (result.retryAfterSeconds) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
    }

    return res.status(result.statusCode).json(result.body);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: 'Failed to process message submission.'
    });
  }
});

// Visitor Counter API (GET reads current count; POST registers unique visitor atomically)
const handleVisitorsRoute = async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const result = await handleVisitorRequest({
      method: req.method,
      headers: req.headers,
      remoteAddress: req.socket?.remoteAddress || req.ip,
      body: req.body
    });

    if (result.retryAfterSeconds) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
    }
    if (result.setCookieHeader) {
      res.setHeader('Set-Cookie', result.setCookieHeader);
    }

    return res.status(result.statusCode).json(result.body);
  } catch {
    return res.status(500).json({
      success: false,
      error: 'Failed to process visitor counter request.'
    });
  }
};

app.get('/api/visitors', handleVisitorsRoute);
app.post('/api/visitors', handleVisitorsRoute);

// Publications API
app.get('/api/publications', (req: Request, res: Response) => {
  try {
    let results = [...professorData.publications];
    const { search, year, category, type } = req.query;

    if (search) {
      const q = String(search).toLowerCase();
      results = results.filter(
        p =>
          p.title.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.venue && p.venue.toLowerCase().includes(q)) ||
          (p.abstract && p.abstract.toLowerCase().includes(q))
      );
    }

    if (year && year !== 'All') {
      results = results.filter(p => p.year === String(year));
    }

    if (category && category !== 'All') {
      results = results.filter(p => p.category.toLowerCase() === String(category).toLowerCase());
    }

    if (type && type !== 'All') {
      results = results.filter(p => p.type.toLowerCase() === String(type).toLowerCase());
    }

    return res.status(200).json({
      success: true,
      count: results.length,
      publications: results
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: 'Error fetching publications.'
    });
  }
});

// Research Areas API
app.get('/api/research', (_req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    researchAreas: professorData.researchAreas,
    institution: professorData.institution,
    designation: professorData.designation
  });
});

// Scholars API
app.get('/api/scholars', (_req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    supervisorInfo: professorData.supervisorInfo,
    scholars: professorData.scholars
  });
});

// AI Research Assistant API
app.post('/api/ai/chat', (req: Request, res: Response) => {
  try {
    const { question } = req.body;
    if (!question || typeof question !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Valid question parameter is required.'
      });
    }

    const answer = generateAIResponse(question);

    return res.status(200).json({
      success: true,
      answer
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: 'AI assistant error.'
    });
  }
});

// Citations & Metrics API (automatically synced with OpenAlex / Google Scholar profile)
app.get('/api/citations', (_req: Request, res: Response) => {
  try {
    const data = getCachedCitationData();
    return res.status(200).json({
      success: true,
      ...data
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch citations data.'
    });
  }
});

// Manual / Triggered Citation Synchronization
app.post('/api/citations/sync', async (_req: Request, res: Response) => {
  try {
    const result = await syncCitationData();
    return res.status(200).json(result);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Sync operation failed.'
    });
  }
});

// Temporary Authenticated Cloudinary Migration Endpoint
// Strictly POST-only; accepts authentication exclusively through the x-migration-token header
const handleCloudinaryMigration = async (req: Request, res: Response) => {
  const configuredToken = (process.env.MIGRATION_TOKEN || '').trim();
  const rawHeader = req.headers['x-migration-token'];
  const providedToken = (typeof rawHeader === 'string' ? rawHeader : '').trim();

  // Authentication check happens before any file access or upload operation
  if (!configuredToken) {
    return res.status(503).json({
      success: false,
      error: 'Migration service unavailable: MIGRATION_TOKEN is not configured in backend environment.'
    });
  }

  // Constant-time comparison with length check to prevent timing attacks
  const configuredBuf = Buffer.from(configuredToken, 'utf-8');
  const providedBuf = Buffer.from(providedToken, 'utf-8');

  const isAuthorized =
    configuredBuf.length > 0 &&
    configuredBuf.length === providedBuf.length &&
    crypto.timingSafeEqual(configuredBuf, providedBuf);

  if (!isAuthorized) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized: Invalid or missing x-migration-token header.'
    });
  }

  try {
    const summary = await runCloudinaryMigration();
    return res.status(summary.success ? 200 : 207).json(summary);
  } catch (err: any) {
    const statusCode = err?.statusCode || 500;
    return res.status(statusCode).json({
      success: false,
      error: sanitizeErrorMessage(err?.message || 'Cloudinary migration failed.')
    });
  }
};

app.post('/api/admin/migrate-cloudinary', handleCloudinaryMigration);

// Explicitly reject any GET or non-POST requests to ensure GET cannot trigger migration
app.all('/api/admin/migrate-cloudinary', (req: Request, res: Response) => {
  res.setHeader('Allow', 'POST');
  return res.status(405).json({
    success: false,
    error: `Method Not Allowed. Migration endpoint only accepts POST requests with the x-migration-token header. Received: ${req.method}.`
  });
});

// Global error handler (avoids exposing internal details in production)
app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
  if (!isProduction) {
    console.error('[Server Error]', err);
  }
  return res.status(500).json({
    success: false,
    error: isProduction ? 'Internal server error.' : err.message || 'Internal server error.'
  });
});

app.listen(PORT, HOST, () => {
  console.log(`⚡ [Server] Dr. Chinnasamy Portfolio API running on http://${HOST}:${PORT} (${NODE_ENV})`);
  // Start automated daily citation synchronization schedule
  startAutoSyncSchedule();
});

