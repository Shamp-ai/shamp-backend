import { Request, Response, NextFunction } from 'express';

// 1-minute rolling window, 5 requests per key (workspaceId or IP)
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 5;

interface Bucket {
  count: number;
  reset: number; // timestamp when the bucket resets
}

const buckets = new Map<string, Bucket>();

export function ttsRateLimiter(req: Request, res: Response, next: NextFunction) {
  const key = (req as any).workspaceId || req.ip;
  const now = Date.now();
  let bucket = buckets.get(key);

  if (!bucket || now > bucket.reset) {
    // start new window
    bucket = { count: 0, reset: now + WINDOW_MS };
    buckets.set(key, bucket);
  }

  if (bucket.count >= MAX_REQUESTS) {
    const retryAfterSec = Math.ceil((bucket.reset - now) / 1000);
    res.set('Retry-After', retryAfterSec.toString());
    return res.status(429).json({ error: 'Too many TTS generation requests. Please try again later.' });
  }

  bucket.count += 1;
  next();
} 