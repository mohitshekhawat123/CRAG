import { createHash, randomUUID } from "node:crypto";
import { optionalRedis, redis } from "./redis.js";

const generation = "crag:catalog:generation";
let dirty = false;

// Rotate after commit. An older in-flight reader can only fill its old namespace.
export async function invalidateCatalog() {
  dirty = true;
  const result = await optionalRedis(client => client.set(generation, randomUUID()));
  if (result === "OK") dirty = false;
}
redis?.on("ready", () => { if (dirty) void invalidateCatalog(); });

export function cacheCatalog(kind, seconds) {
  return async (req, res, next) => {
    res.set("X-Cache", "BYPASS");
    if (dirty) await invalidateCatalog();
    if (dirty) return next();
    const version = await optionalRedis(async client => {
      const value = await client.get(generation);
      if (value) return value;
      await client.set(generation, randomUUID(), "NX");
      return client.get(generation);
    });
    if (!version) return next();
    const input = [req.params.idOrSlug, Object.entries(req.query).sort(([a], [b]) => a.localeCompare(b))];
    const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const key = `crag:catalog:${version}:${kind}:${digest}`;
    const value = await optionalRedis(client => client.get(key));
    if (value === undefined) return next();
    if (value !== null) {
      try {
        const data = JSON.parse(value);
        res.set("X-Cache", "HIT");
        return res.json(data);
      } catch { /* Replace malformed entries on the next successful read. */ }
    }
    res.set("X-Cache", "MISS");
    res.locals.storeCatalog = data => optionalRedis(client =>
      client.set(key, JSON.stringify(data), "EX", seconds));
    next();
  };
}

export async function sendCatalog(res, data) {
  await res.locals.storeCatalog?.(data);
  res.json(data);
}
