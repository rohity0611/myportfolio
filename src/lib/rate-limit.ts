import { fixedWindowIncrement, upstashEnabled } from "./upstash";

type RateLimitEntry = { count: number; resetAt: number };

const store = new Map<string, RateLimitEntry>();

const CLEANUP_INTERVAL = 60_000;
let lastCleanup = Date.now();

function cleanup() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL) return;
  lastCleanup = now;
  for (const [key, entry] of store) {
    if (entry.resetAt <= now) store.delete(key);
  }
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export async function checkRateLimit(
  key: string,
  config: RateLimitConfig = { windowMs: 60_000, maxRequests: 5 },
): Promise<{ allowed: boolean; remaining: number }> {
  const windowSeconds = Math.ceil(config.windowMs / 1000);

  if (upstashEnabled()) {
    const count = await fixedWindowIncrement(`rl:${key}`, windowSeconds);
    if (count !== null) {
      return {
        allowed: count <= config.maxRequests,
        remaining: Math.max(0, config.maxRequests - count),
      };
    }
  }

  cleanup();
  const now = Date.now();
  const entry = store.get(key);

  if (!entry || entry.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + config.windowMs });
    return { allowed: true, remaining: config.maxRequests - 1 };
  }

  entry.count++;
  const remaining = Math.max(0, config.maxRequests - entry.count);
  return { allowed: entry.count <= config.maxRequests, remaining };
}
