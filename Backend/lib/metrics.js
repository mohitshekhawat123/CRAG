import { Counter, Gauge, Histogram, register } from "prom-client";

const counter = (name, help, labelNames = []) => new Counter({ name, help, labelNames });
const requests = counter("http_requests_total", "Completed requests", ["method", "route", "status"]);
const durations = new Histogram({
  name: "http_request_duration_seconds", help: "Request duration in seconds",
  labelNames: ["method", "route"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
});
const hits = counter("cache_hits_total", "Public catalog hits");
const misses = counter("cache_misses_total", "Public catalog misses");
const blocks = counter("rate_limit_rejected_total", "Requests rejected by rate limits");
export const ordersPlaced = counter("orders_placed_total", "Committed orders", ["payment_method"]);
for (const payment_method of ["COD", "RAZORPAY"]) ordersPlaced.inc({ payment_method }, 0);

new Gauge({
  name: "process_resident_memory_bytes", help: "Resident memory in bytes",
  collect() { this.set(process.memoryUsage().rss); },
});
new Gauge({
  name: "process_uptime_seconds", help: "API process uptime in seconds",
  collect() { this.set(process.uptime()); },
});

export async function scrape(req, res) {
  const token = process.env.METRICS_TOKEN?.trim();
  if (process.env.NODE_ENV === "production" &&
      (!token || req.get("authorization") !== `Bearer ${token}`)) {
    return res.sendStatus(401);
  }
  res.set("Content-Type", register.contentType).send(await register.metrics());
}

// Fixed-size minute ring. Millisecond bins bound memory independently of traffic.
const minutes = Array(60);
const currentMinute = () => Math.floor(Date.now() / 60000);
function bucket(minute) {
  const index = minute % 60;
  if (minutes[index]?.minute !== minute) {
    minutes[index] = {
      minute, requests: 0, errors: 0, failedLogins: 0, blocks: 0, hits: 0, misses: 0,
      routes: new Map(), latency: new Map(),
    };
  }
  return minutes[index];
}

function add(map, key, count = 1) {
  map.set(key, (map.get(key) || 0) + count);
}

export function observe({ method, route, status, durationMs, cache }) {
  requests.inc({ method, route, status });
  durations.observe({ method, route }, durationMs / 1000);
  const b = bucket(currentMinute());
  b.requests++;
  add(b.routes, route);
  add(b.latency, Math.min(60000, Math.ceil(durationMs)));
  if (status >= 500) b.errors++;
  if (route === "/api/auth/login" && [400, 401, 403].includes(status)) b.failedLogins++;
  if (status === 429) { b.blocks++; blocks.inc(); }
  if (cache === "HIT") { b.hits++; hits.inc(); }
  if (cache === "MISS") { b.misses++; misses.inc(); }
}

export function snapshot() {
  const now = currentMinute();
  const routes = new Map();
  const times = new Map();
  const totals = { requests: 0, errors: 0, failedLogins: 0, blocks: 0, hits: 0, misses: 0 };
  const traffic = Array.from({ length: 60 }, (_, i) => {
    const b = bucket(now - 59 + i);
    for (const name of Object.keys(totals)) totals[name] += b[name];
    for (const [route, count] of b.routes) add(routes, route, count);
    for (const [ms, count] of b.latency) add(times, ms, count);
    return { minute: b.minute * 60000, requests: b.requests };
  });
  let rank = Math.ceil(totals.requests * 0.95);
  const p95Ms = [...times.keys()].sort((a, b) => a - b).find(ms => (rank -= times.get(ms)) <= 0) ?? 0;
  const attempts = totals.hits + totals.misses;
  return {
    traffic, p95Ms, requestsPerMinute: traffic.at(-1).requests,
    cacheHitRatio: attempts ? totals.hits / attempts : null,
    errors5xx: totals.errors, failedLogins: totals.failedLogins, rateLimitBlocks: totals.blocks,
    topRoute: [...routes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
  };
}
