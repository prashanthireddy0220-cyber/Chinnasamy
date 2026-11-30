import type { VercelRequest, VercelResponse } from '@vercel/node';
import { extractClientIp, processContactSubmission } from '../server/contactService.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({
      success: false,
      error: `Method Not Allowed. Received: ${req.method || 'UNKNOWN'}.`
    });
    return;
  }

  let body: unknown = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({
        success: false,
        error: 'Invalid JSON request body.'
      });
      return;
    }
  }

  const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
  const result = await processContactSubmission({ body, clientIp });

  if (result.retryAfterSeconds) {
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
  }

  res.status(result.statusCode).json(result.body);
}
