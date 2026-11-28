import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface UploadItemResult {
  filename: string;
  status: 'uploaded' | 'failed';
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
  failedCount: number;
  results: UploadItemResult[];
  message: string;
}

export async function runCloudinaryMigration(): Promise<MigrationSummary> {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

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

  const files = fs.readdirSync(assetsDir).filter(f => {
    const full = path.join(assetsDir, f);
    return !fs.statSync(full).isDirectory();
  });

  const results: UploadItemResult[] = [];
  let uploadedCount = 0;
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
      failedCount++;
      results.push({
        filename,
        status: 'failed',
        error: err?.message || String(err)
      });
    }
  }

  return {
    success: failedCount === 0,
    cloudName,
    total: files.length,
    uploadedCount,
    failedCount,
    results,
    message: failedCount === 0
      ? `All ${uploadedCount} portfolio images migrated successfully to Cloudinary!`
      : `Migrated ${uploadedCount} images. ${failedCount} images failed.`
  };
}
