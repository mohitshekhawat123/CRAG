import { createHash } from "node:crypto";
import { optionalRedis } from "../lib/redis.js";

// One atomic operation so a disconnected replica cannot leave immortal counters.
const increment = `
  local n = redis.call('INCR', KEYS[1])
  if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  return {n, redis.call('TTL', KEYS[1])}
`;

const local = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of local) if (value.until <= now) local.delete(key);
}, 60000).unref();

function fallback(key, seconds) {
  const now = Date.now();
  let counter = local.get(key);
  if (!counter || counter.until <= now) {
    if (local.size >= 50000) local.delete(local.keys().next().value);
    counter = { count: 0, until: now + seconds * 1000 };
    local.set(key, counter);
  }
  return [++counter.count, Math.ceil((counter.until - now) / 1000)];
}

function limit(tier, max, seconds, identity) {
  return async (req, res, next) => {
    const digest = createHash("sha256").update(identity(req)).digest("hex");
    const key = `crag:limit:${tier}:${digest}`;
    const [count, ttl] = await optionalRedis(client =>
      client.eval(increment, 1, key, seconds)) ?? fallback(key, seconds);
    const reset = Math.max(1, ttl);
    res.set({
      "RateLimit-Limit": String(max),
      "RateLimit-Remaining": String(Math.max(0, max - count)),
      "RateLimit-Reset": String(reset),
      "RateLimit-Policy": `${max};w=${seconds}`,
    });
    if (count <= max) return next();
    res.set("Retry-After", String(reset));
    res.status(429).json({ error: "Too many requests. Please retry later." });
  };
}

const general = limit("api", 600, 60, req => req.ip);
export function apiLimit(req, res, next) {
  if (req.method === "POST" && /^\/payments\/webhook\/?$/i.test(req.path)) return next();
  return general(req, res, next);
}
export const authLimit = limit("auth", 10, 900, req => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  return JSON.stringify([req.ip, email]);
});
export const checkoutLimit = limit("checkout", 20, 60, req => req.user.id);
export const verifyLimit = limit("verify", 30, 60, req => req.user.id);
