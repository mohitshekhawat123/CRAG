// Node 22+. Run from Backend with a local TEST_DATABASE_URL and TEST_REDIS_URL.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";

const db = new URL(process.env.TEST_DATABASE_URL);
const redis = new URL(process.env.TEST_REDIS_URL);
for (const url of [db, redis]) assert(["localhost", "127.0.0.1"].includes(url.hostname));
assert(["postgres:", "postgresql:"].includes(db.protocol));
assert.equal(redis.protocol, "redis:");
const schema = "test_" + randomUUID().replaceAll("-", "");
db.searchParams.set("schema", schema);
const env = {
  ...process.env, DATABASE_URL: db.href, DIRECT_URL: db.href, NODE_ENV: "test",
  JWT_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(), METRICS_TOKEN: randomUUID(),
  RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "", RAZORPAY_WEBHOOK_SECRET: "", RAZORPAY_FAKE: "false",
  CLOUDINARY_CLOUD_NAME: "", CLOUDINARY_API_KEY: "", CLOUDINARY_API_SECRET: "",
  RESEND_API_KEY: "", EMAIL_FROM: "", CLOUDINARY_FAKE: "", RESEND_FAKE: "",
  REDIS_PREFIX: schema + ":",
};
const prisma = new PrismaClient({ datasourceUrl: db.href });
const password = randomUUID();
const processes = [];
const logs = [];
const forbidden = [password, env.JWT_SECRET, env.JWT_REFRESH_SECRET, env.METRICS_TOKEN, schema, "private-signature"];
async function start(url, mode = "test") {
  const child = spawn(process.execPath, ["server.js"], {
    env: { ...env, PORT: "0", HOST: "127.0.0.1", REDIS_URL: url, NODE_ENV: mode },
  });
  processes.push(child);
  let stdout = "";
  child.stdout.on("data", b => { stdout += b; });
  child.stderr.on("data", () => { child.stderrSeen = true; });
  logs.push(() => stdout);
  for (let i = 0; !stdout.includes('"listening"'); i++) {
    assert(i < 150 && child.exitCode === null, "Test API failed to start");
    await wait(100);
  }
  const port = stdout.trim().split("\n").map(line => JSON.parse(line))
    .find(line => line.event === "listening").port;
  return async (path, { method, body, cookie, status = 200, headers } = {}) => {
    const response = await fetch("http://127.0.0.1:" + port + path, {
      method: method ?? (body ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", cookie: cookie || "", ...headers },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, status, path);
    assert(response.headers.get("x-request-id"));
    const data = path === "/metrics" ? await response.text() : await response.json();
    const session = response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    if (session) forbidden.push(...session.split("; "));
    return { data, cookie: session, headers: response.headers, cache: response.headers.get("x-cache") };
  };
}

async function checkLoginLimit(api, second = api) {
  for (let i = 0; i <= 10; i++) {
    const request = i % 2 ? second : api;
    const { headers } = await request("/api/auth/login", {
      body: { email: i % 2 ? " LIMIT@example.test " : "limit@example.test", password },
      status: i === 10 ? 429 : 401,
    });
    assert.equal(headers.get("ratelimit-limit"), "10");
    if (i === 10) assert(Number(headers.get("retry-after")) > 0);
  }
}

const address = {
  fullName: "Local Test", phone: "9000000000", line1: "Test Road",
  city: "Pune", state: "Maharashtra", pincode: "411001",
};
const customer = { email: "buyer@example.test", password };
async function checkout(api, product, cookie) {
  const cart = await api("/api/cart/add", {
    cookie, body: { productId: product.id, variantId: product.variants[0].id, quantity: 1 },
  });
  assert.equal(cart.cache, null);
  const options = { cookie, body: { address }, headers: { "Idempotency-Key": randomUUID() } };
  const { data } = await api("/api/orders", { ...options, status: 201 });
  assert.equal((await api("/api/orders", options)).data.order.id, data.order.id);
  return data.order.id;
}

try {
  for (const args of [["node_modules/prisma/build/index.js", "migrate", "deploy"], ["prisma/seed.js"]]) {
    execFileSync(process.execPath, args, { env, stdio: "ignore" });
  }
  const api = await start(redis.href);
  const peer = await start(`REDIS_URL="${redis.href}"`);
  for (const request of [api, peer]) {
    for (let i = 0; i < 20 && (await request("/ready")).data.redis.status !== "ok"; i++) await wait(100);
    assert.equal((await request("/ready")).data.redis.status, "ok");
  }
  const list = "/api/products";
  const initial = await api(list, { headers: { "x-request-id": "catalog-check" } });
  assert.equal(initial.headers.get("x-request-id"), "catalog-check");
  assert.equal(initial.cache, "MISS");
  assert.equal((await peer(list)).cache, "HIT");
  assert.equal((await api(list + "?limit=1")).cache, "MISS");
  assert.equal((await api(list + "?limit=1")).cache, "HIT");
  const item = initial.data[0];
  const detail = list + "/" + item.id;
  const categories = "/api/categories";
  for (const path of [detail, categories]) {
    assert.equal((await api(path)).cache, "MISS");
    assert.equal((await peer(path)).cache, "HIT");
  }
  const buyer = (await api("/api/auth/register", { body: customer, status: 201 })).cookie;
  assert.equal((await api(list, { cookie: buyer })).cache, "HIT");
  const admin = (await api("/api/auth/register", {
    body: { email: "admin@example.test", password }, status: 201,
  })).cookie;
  await prisma.user.update({ where: { email: "admin@example.test" }, data: { role: "ADMIN" } });
  const system = "/api/admin/system";
  await api(system, { cookie: buyer, status: 403 });
  const edit = "/api/admin/products/" + item.id;
  const product = (await api(edit, { cookie: admin })).data.product;
  product.name = "Updated product";
  await api(edit, { cookie: admin, method: "PUT", body: product });
  const updated = await peer(list);
  assert.equal(updated.cache, "MISS");
  assert.equal(updated.data.find(p => p.id === item.id).name, product.name);
  assert.equal((await peer(detail)).data.product.name, product.name);
  assert.equal((await peer(categories)).cache, "MISS");
  const id = await checkout(api, item, buyer);
  assert.equal((await peer(detail)).data.product.stock, item.stock - 1);
  await api("/api/orders/" + id + "/cancel", { cookie: buyer, body: {} });
  assert.equal((await peer(detail)).data.product.stock, item.stock);
  await api("/api/admin/categories/" + product.categoryId, {
    cookie: admin, method: "PUT", body: { name: "Renamed category" },
  });
  assert.equal((await peer(detail)).data.product.category, "Renamed category");
  await api("/api/admin/variants/" + item.variants[0].id + "/stock", {
    cookie: admin, method: "PATCH", body: { stock: 42 },
  });
  assert.equal((await peer(detail)).data.product.stock, 42);
  const verify = await api("/api/payments/verify", {
    cookie: buyer, body: { razorpay_signature: "private-signature" }, status: 400,
  });
  assert.equal(verify.headers.get("ratelimit-limit"), "30");
  await checkLoginLimit(api, peer);
  const webhook = await api("/api/payments/webhook", {
    body: {}, headers: { "x-razorpay-signature": "private-signature" }, status: 400,
  });
  assert.equal(webhook.headers.get("ratelimit-limit"), null);
  const health = await api(system, { cookie: admin });
  assert.equal(health.cache, null);
  assert.equal(health.data.traffic.length, 60);
  assert.equal(health.data.services.postgres.status, "ok");
  assert.equal(health.data.services.redis.status, "ok");
  assert.equal(health.data.today.cod, 1);
  assert.equal(health.data.today.online, 0);
  assert.equal(health.data.rateLimitBlocks, 1);
  assert.equal(health.data.failedLogins, 5);
  assert(health.data.cacheHitRatio > 0 && health.data.p95Ms > 0 && health.data.topRoute);
  const { data: metrics } = await api("/metrics");
  for (const name of ["http_requests_total", "http_request_duration_seconds_bucket", "cache_hits_total",
    "cache_misses_total", "rate_limit_rejected_total", "orders_placed_total", "process_resident_memory_bytes",
    "process_uptime_seconds", "/api/products/:idOrSlug"]) assert(metrics.includes(name), name);
  assert(metrics.includes('orders_placed_total{payment_method="COD"} 1'));
  assert(!metrics.includes(item.id));
  for (const [path, limit] of [["/api/payments/verify", 30], ["/api/orders", 20]]) {
    for (let n = 1; n <= limit + 1; n++) {
      const result = await (n % 2 ? api : peer)(path, {
        cookie: admin, body: {}, status: n <= limit ? 400 : 429,
      });
      assert.equal(Number(result.headers.get("ratelimit-limit")), limit);
    }
  }
  process.stdout.write("PASS Redis, two replicas, invalidation, stock, RBAC, limits, webhook, metrics\n");

  for (const [url, state] of [["", "disabled"], ["redis://127.0.0.1:1", "unavailable"]]) {
    const local = await start(url);
    assert.equal((await local("/ready")).data.redis.status, state);
    assert.equal((await local(list)).cache, "BYPASS");
    const login = await local("/api/auth/login", { body: customer });
    await checkout(local, item, login.cookie);
    await checkLoginLimit(local);
    process.stdout.write("PASS " + state + " Redis: catalog, login, checkout, local limits\n");
  }
  const invalid = await start("https://default:" + password + "@example.invalid");
  assert.equal((await invalid("/ready")).data.redis.status, "unavailable");
  const prod = await start("", "production");
  await prod("/metrics", { status: 401 });
  await prod("/metrics", { headers: { authorization: "Bearer " + env.METRICS_TOKEN } });
  await wait(100);
  const text = logs.map(read => read()).join("");
  for (const secret of forbidden) assert(!text.includes(secret), "Sensitive log field");
  const lines = text.trim().split("\n").map(line => JSON.parse(line));
  assert(lines.some(line => line.event === "Redis ready"));
  const warnings = lines.filter(line => line.event === "Redis unavailable");
  assert(warnings.some(line => line.reason === "invalid_url"));
  assert.equal(warnings.filter(line => line.reason === "ECONNREFUSED").length, 1);
  assert(lines.some(line => line.userId && line.route === list && line.cache === "HIT"));
  assert(lines.some(line => line.userId && line.route === system));
  assert(lines.every(line => line.timestamp && line.level && (line.event !== "request" ||
    (line.requestId && line.method && line.route && line.status && line.durationMs >= 0))));
  assert(processes.every(child => !child.stderrSeen));
  process.stdout.write("PASS production metrics access and " + lines.length + " JSON lines\n");
} finally {
  for (const child of processes) child.kill();
  // Only the random schema created for this run, on the loopback-only test DB.
  await prisma.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
  await prisma.$disconnect();
}
