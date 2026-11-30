import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleVisitorRequest } from '../server/visitorService.js';

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({
      success: false,
      error: `Method Not Allowed. Received: ${req.method || 'UNKNOWN'}.`
    });
    return;
  }

  let body: unknown = req.body;
  if (typeof body === 'string' && body.trim()) {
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

  const result = await handleVisitorRequest({
    method: req.method,
    headers: req.headers,
    remoteAddress: req.socket?.remoteAddress,
    body
  });

  if (result.retryAfterSeconds) {
    res.setHeader('Retry-After', String(result.retryAfterSeconds));
  }
  if (result.setCookieHeader) {
    res.setHeader('Set-Cookie', result.setCookieHeader);
  }

  res.status(result.statusCode).json(result.body);
}
