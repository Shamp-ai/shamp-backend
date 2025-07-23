import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';

// Generate random token
function generateToken() {
  return crypto.randomBytes(24).toString('hex');
}

/**
 * Ensures every response sets a non-HttpOnly `csrf` cookie so the browser can
 * expose it to JS. Called early in the middleware chain.
 */
export function attachCsrfCookie(req: Request, res: Response, next: NextFunction) {
  // If the cookie is missing, create one
  if (!req.cookies || !req.cookies.csrf) {
    const token = generateToken();
    res.cookie('csrf', token, {
      httpOnly: false, // must be readable by JS so the header can be set
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      // Allow cross-subdomain sharing in production (web.<domain> & api.<domain>)
      domain: process.env.COOKIE_DOMAIN || undefined,
      maxAge: 24 * 60 * 60 * 1000, // 1 day – not sensitive
    });
    // If we're on a subdomain like api.example.com and there is an older
    // host-only cookie (without Domain attribute) still lingering, clear it so
    // downstream CSRF checks don't see two different tokens.
    if (process.env.COOKIE_DOMAIN && req.hostname && req.hostname !== process.env.COOKIE_DOMAIN.replace(/^\./, '')) {
      res.cookie('csrf', '', {
        httpOnly: false,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 0, // delete immediately
      });
    }
  }
  next();
}

/**
 * Validate CSRF token for state-changing requests (POST, PATCH, PUT, DELETE).
 * Strategy: double-submit – header must match cookie.  We skip validation if
 * cookie is not present (first request will set it) or for safe methods.
 */
export function requireCsrf(req: Request, res: Response, next: NextFunction) {
  // Skip CSRF validation for specific testing routes
  // const skipPaths = ['/api/testruns/browser-profile'];
  // if (skipPaths.some(p => req.path.startsWith(p))) return next();
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) return next();

  // If no csrf cookie yet, allow and let attachCsrfCookie set it.
  if (!req.cookies || !req.cookies.csrf) return next();

  const headerToken = req.headers['x-csrf-token'];
  if (typeof headerToken !== 'string') {
    return res.status(403).json({ error: 'Missing CSRF token' });
  }
  if (headerToken !== req.cookies.csrf) {
    return res.status(403).json({ error: 'Invalid CSRF token' });
  }
  next();
} 