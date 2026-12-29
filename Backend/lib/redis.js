import { config } from "dotenv";
import Redis from "ioredis";
import { log } from "./log.js";

config({ quiet: true });
// Some dashboards receive a pasted dotenv assignment instead of just its value.
const url = process.env.REDIS_URL?.trim().replace(/^REDIS_URL\s*=\s*/, "")
  .replace(/^(["'])(.*)\1$/, "$2").trim();

const lastWarning = new Map();
function warn(reason) {
  // Never log provider text, connection options or command arguments.
  const now = Date.now();
  if (now - (lastWarning.get(reason) ?? 0) < 60000) return;
  lastWarning.set(reason, now);
  log("warn", "Redis unavailable", { reason });
}

function reportError(error) {
  const message = error?.message ?? "";
  if (/WRONGPASS|NOAUTH|authentication|invalid password/i.test(message)) return warn("authentication");
  if (/NOPERM|permission denied/i.test(message)) return warn("permissions");
  if (/max requests|quota|limit exceeded/i.test(message)) return warn("quota");
  if (/certificate|TLS|SSL/i.test(message)) return warn("tls");
  if (/timeout|timed out/i.test(message)) return warn("timeout");
  if (["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT",
    "ENETUNREACH", "EHOSTUNREACH"].includes(error?.code)) return warn(error.code);
  warn("connection_or_command");
}

function connect() {
  if (!url) return null;
  try {
    const endpoint = new URL(url);
    if (!["redis:", "rediss:"].includes(endpoint.protocol) || !endpoint.hostname) {
      warn("invalid_url");
      return null;
    }
    const upstash = endpoint.hostname.endsWith(".upstash.io");
    if (upstash && (endpoint.protocol !== "rediss:" || !endpoint.password)) {
      warn("upstash_requires_tls_and_password");
      return null;
    }
    const client = new Redis(url, {
      keyPrefix: process.env.REDIS_PREFIX || "",
      // Allow remote TLS handshakes while bounding request-path latency.
      connectTimeout: 5000, commandTimeout: upstash ? 1000 : 400, enableOfflineQueue: false,
      maxRetriesPerRequest: 0, retryStrategy: n => Math.min(n * 500, 10000),
    });
    client.on("error", reportError);
    client.once("ready", () => log("info", "Redis ready"));
    return client;
  } catch {
    warn("invalid_url");
    return null;
  }
}
export const redis = connect();

export async function optionalRedis(operation) {
  if (redis?.status !== "ready") return undefined;
  try {
    return await operation(redis);
  } catch (error) {
    reportError(error);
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
