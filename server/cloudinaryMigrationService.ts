import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Strict whitelist of supported media extensions
const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.svg', '.ico', '.pdf', '.webp']);

// In-memory concurrency lock to prevent simultaneous duplicate migration jobs
let isMigrationRunning = false;

export interface UploadItemResult {
  filename: string;
  status: 'uploaded' | 'already_exists' | 'failed';
  public_id?: string;
  secure_url?: string;
  bytes?: number;
  format?: string;
  width?: number;
  height?: number;
  error?: string;
}

export interface MigrationSummary {
  success: boolean;
  cloudName: string;
  total: number;
  uploadedCount: number;
  alreadyExistsCount: number;
  failedCount: number;
  results: UploadItemResult[];
  message: string;
}

/**
 * Sanitizes error messages to strip out any potential credentials,
 * connection strings, or sensitive tokens.
 */
export function sanitizeErrorMessage(rawMessage: string): string {
  if (!rawMessage) return 'An error occurred during upload.';
  return rawMessage
    .replace(/cloudinary:\/\/[^@\s]+@/gi, 'cloudinary://[REDACTED]@')
    .replace(/api_secret[:=][^&,\s]+/gi, 'api_secret=[REDACTED]')
    .replace(/api_key[:=][^&,\s]+/gi, 'api_key=[REDACTED]')
    .replace(/(?:key|secret|token)[\s:=]+[a-zA-Z0-9_\-]{16,}/gi, match => {
      const parts = match.split(/[\s:=]+/);
      return `${parts[0]}=[REDACTED]`;
    });
}

/**
 * Executes a secure, non-destructive migration of portfolio assets to Cloudinary.
 * Preserves all local files as permanent backups.
 */
export async function runCloudinaryMigration(): Promise<MigrationSummary> {
  if (isMigrationRunning) {
    const error: any = new Error('Migration is already in progress. Concurrent runs are blocked to prevent duplicate operations.');
    error.statusCode = 409;
    throw error;
  }

  isMigrationRunning = true;

  try {
    const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
    const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
    const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();

    if (!cloudName || !apiKey || !apiSecret) {
      throw new Error('Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are missing from the backend environment.');
    }

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true
    });

    const candidateDirs = [
      path.resolve(__dirname, '../public/assets'),
      path.resolve(process.cwd(), 'public/assets'),
      path.resolve(__dirname, '../../public/assets')
    ];

    let assetsDir = '';
    for (const candidate of candidateDirs) {
      if (fs.existsSync(candidate)) {
        assetsDir = candidate;
        break;
      }
    }

    if (!assetsDir) {
      throw new Error('Could not locate public/assets directory on the server.');
    }

    // Filter strictly for allowed portfolio asset extensions, excluding hidden/temporary files
    const files = fs.readdirSync(assetsDir).filter(f => {
      if (f.startsWith('.')) return false;
      const ext = path.extname(f).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) return false;
      const full = path.join(assetsDir, f);
      return !fs.statSync(full).isDirectory();
    });

    const results: UploadItemResult[] = [];
    let uploadedCount = 0;
    let alreadyExistsCount = 0;
    let failedCount = 0;

    for (const filename of files) {
      const filePath = path.join(assetsDir, filename);
      const isPdf = filename.toLowerCase().endsWith('.pdf');
      const resourceType = isPdf ? 'raw' : 'image';
      const publicId = isPdf ? filename : path.parse(filename).name;

      try {
        const uploadRes: UploadApiResponse = await cloudinary.uploader.upload(filePath, {
          folder: 'portfolio/assets',
          public_id: publicId,
          use_filename: true,
          unique_filename: false,
          overwrite: false,
          resource_type: resourceType
        });

        uploadedCount++;
        results.push({
          filename,
          status: 'uploaded',
          public_id: uploadRes.public_id,
          secure_url: uploadRes.secure_url,
          bytes: uploadRes.bytes,
          format: uploadRes.format,
          width: uploadRes.width,
          height: uploadRes.height
        });
      } catch (err: any) {
        const rawMsg = err?.message || String(err);
        const isAlreadyExists = /already\s*exists/i.test(rawMsg);

        if (isAlreadyExists) {
          alreadyExistsCount++;
          const cleanFormat = isPdf ? 'pdf' : path.extname(filename).replace('.', '').toLowerCase();
          const cleanUrl = `https://res.cloudinary.com/${cloudName}/${resourceType}/upload/portfolio/assets/${filename}`;
          results.push({
            filename,
            status: 'already_exists',
            public_id: `portfolio/assets/${publicId}`,
            secure_url: cleanUrl,
            format: cleanFormat
          });
        } else {
          failedCount++;
          results.push({
            filename,
            status: 'failed',
            error: sanitizeErrorMessage(rawMsg)
          });
        }
      }
    }

    return {
      success: failedCount === 0,
      cloudName,
      total: files.length,
      uploadedCount,
      alreadyExistsCount,
      failedCount,
      results,
      message: failedCount === 0
        ? `Migration completed. ${uploadedCount} uploaded, ${alreadyExistsCount} already existed, 0 failed.`
        : `Migration partially completed. ${uploadedCount} uploaded, ${alreadyExistsCount} already existed, ${failedCount} failed.`
    };
  } finally {
    isMigrationRunning = false;
  }
}
