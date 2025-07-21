"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ttsRateLimiter = ttsRateLimiter;
// 1-minute rolling window, 5 requests per key (workspaceId or IP)
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 5;
const buckets = new Map();
function ttsRateLimiter(req, res, next) {
    const key = req.workspaceId || req.ip;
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
