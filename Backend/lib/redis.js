import { config } from "dotenv";
import Redis from "ioredis";

config({ quiet: true });
const url = process.env.REDIS_URL?.trim();

function connect() {
  if (!url) return null;
  try {
    if (!["redis:", "rediss:"].includes(new URL(url).protocol)) return null;
    const client = new Redis(url, {
      keyPrefix: process.env.REDIS_PREFIX || "",
      connectTimeout: 1500, commandTimeout: 400, enableOfflineQueue: false,
      maxRetriesPerRequest: 0, retryStrategy: n => Math.min(n * 500, 10000),
    });
    // Connection errors can contain credentials. Report availability via probes.
    client.on("error", () => {});
    return client;
  } catch {
    return null;
  }
}
export const redis = connect();

export async function optionalRedis(operation) {
  if (redis?.status !== "ready") return undefined;
  try {
    return await operation(redis);
  } catch {
    return undefined;
  }
}

export async function redisHealth() {
  if (!url) return { status: "disabled" };
  const start = performance.now();
  const pong = await optionalRedis(client => client.ping());
  return pong === "PONG"
    ? { status: "ok", pingMs: Math.round((performance.now() - start) * 10) / 10 }
    : { status: "unavailable" };
}
