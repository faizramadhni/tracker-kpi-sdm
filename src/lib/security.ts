/**
 * Baseline security helpers: login rate limiting & CSRF origin verification.
 */

interface RateLimitBucket {
  failures: number;
  resetAt: number;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 menit
const MAX_LOGIN_FAILURES = 5;
const loginBuckets = new Map<string, RateLimitBucket>();

export function checkLoginRateLimit(key: string, now = Date.now()): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const bucket = loginBuckets.get(key);
  if (!bucket) return { allowed: true, retryAfterSeconds: 0 };
  if (now >= bucket.resetAt) {
    loginBuckets.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (bucket.failures >= MAX_LOGIN_FAILURES) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordLoginFailure(key: string, now = Date.now()): void {
  const bucket = loginBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    loginBuckets.set(key, { failures: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    bucket.failures += 1;
  }
}

export function clearLoginFailures(key: string): void {
  loginBuckets.delete(key);
}

/**
 * Verifies CSRF protection for mutating API requests by checking Origin/Referer
 * against the request Host when Origin or Referer is present.
 */
export function verifyCsrfOrigin(params: {
  method: string;
  origin: string | null;
  referer: string | null;
  host: string | null;
}): boolean {
  const method = params.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;

  const host = (params.host || "").toLowerCase().trim();
  if (!host) return true;

  const candidate = params.origin || params.referer;
  if (!candidate) {
    // Non-browser / server-to-server requests without Origin/Referer
    return true;
  }

  try {
    const parsed = new URL(candidate);
    return parsed.host.toLowerCase() === host;
  } catch {
    return false;
  }
}
