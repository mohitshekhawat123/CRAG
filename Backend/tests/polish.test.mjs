import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID, createHmac } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import jwt from "jsonwebtoken";

const db = new URL(process.env.TEST_DATABASE_URL);
assert(["127.0.0.1", "localhost"].includes(db.hostname));
assert(["postgresql:", "postgres:"].includes(db.protocol));
const schema = "phase8_" + randomUUID().replaceAll("-", "");
db.searchParams.set("schema", schema);
const env = {
  ...process.env, DATABASE_URL: db.href, DIRECT_URL: db.href, PORT: "0", HOST: "127.0.0.1",
  REDIS_URL: "", JWT_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(),
  CLOUDINARY_CLOUD_NAME: "", CLOUDINARY_API_KEY: "", CLOUDINARY_API_SECRET: "",
  RESEND_API_KEY: "", EMAIL_FROM: "", RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "",
  RAZORPAY_WEBHOOK_SECRET: "", RAZORPAY_FAKE: "false", NODE_ENV: "test",
};
const fake = {
  RAZORPAY_KEY_ID: "fake", RAZORPAY_KEY_SECRET: randomUUID(), RAZORPAY_WEBHOOK_SECRET: randomUUID(),
  RAZORPAY_FAKE: "true", CLOUDINARY_FAKE: "true", RESEND_FAKE: "true",
};
const prisma = new PrismaClient({ datasourceUrl: db.href });
const processes = [];

async function start(extra = {}) {
  const child = spawn(process.execPath, ["server.js"], { env: { ...env, ...extra } });
  processes.push(child);
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.resume();
  for (let i = 0; !output.includes('"listening"'); i++) {
    assert(i < 120 && child.exitCode === null, "API startup failed");
    await sleep(100);
  }
  const port = JSON.parse(output.split("\n").find(l => l.includes('"listening"'))).port;
  const request = async (path, user, body, status = 200, method, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    const response = await fetch("http://127.0.0.1:" + port + path, {
      method: method || (body ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", cookie: user || "", ...headers },
      body: raw ? body : JSON.stringify(body), signal: AbortSignal.timeout(12000),
    });
    const data = path === "/sitemap.xml" ? await response.text() : await response.json();
    if (status) assert.equal(response.status, status, path + " " + (data.error || ""));
    return status ? data : response.status;
  };
  request.logs = () => output.trim().split("\n").map(line => JSON.parse(line));
  return request;
}

let api, plain, buyer, other, admin, item, variant;
const address = { fullName: "Demo Buyer", line1: "Test Street", city: "Pune", state: "Maharashtra",
  pincode: "411001", phone: "9000000000" };
before(async () => {
  for (const args of [["node_modules/prisma/build/index.js", "migrate", "deploy"], ["prisma/seed.js"]])
    execFileSync(process.execPath, args, { env, stdio: "ignore" });
  const fixture = async role => {
    const user = await prisma.user.create({ data: { email: randomUUID() + "@example.invalid", role, passwordHash: "disabled" } });
    return "token=" + jwt.sign({ id: user.id }, env.JWT_SECRET, { expiresIn: "10m" });
  };
  [buyer, other, admin] = await Promise.all([fixture("CUSTOMER"), fixture("CUSTOMER"), fixture("ADMIN")]);
  api = await start(fake);
  plain = await start();
  item = (await api("/api/products"))[0];
  variant = item.variants[0].id;
  await prisma.productVariant.update({ where: { id: variant }, data: { stock: 100, pricePaise: 123457 } });
});
after(async () => {
  for (const child of processes) child.kill();
  await prisma.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
  await prisma.$disconnect();
});

const stock = async () => (await prisma.productVariant.findUnique({ where: { id: variant } })).stock;
const add = (user, app = api) => app("/api/cart/add", user, { productId: item.id, variantId: variant });
const checkout = (user, body = {}, app = api, status = 201, key = randomUUID()) =>
  app("/api/orders", user, { address, ...body }, status, "POST", { "Idempotency-Key": key });
const transition = (id, status, app = api, expected = 200) =>
  app("/api/admin/orders/" + id + "/status", admin, { status }, expected, "PATCH");
const refund = (id, user = admin, status = 200) =>
  api("/api/admin/orders/" + id + "/refund", user, { amount: 1 }, status);
const cancel = (id, user = buyer, status = 200) => api("/api/orders/" + id + "/cancel", user, {}, status);
const details = async id => (await api("/api/admin/orders/" + id, admin)).order;

function webhook(event, payload, eventId = randomUUID(), valid = true) {
  const body = { event, payload };
  const signature = createHmac("sha256", fake.RAZORPAY_WEBHOOK_SECRET).update(JSON.stringify(body)).digest("hex");
  return api("/api/payments/webhook", null, body, valid ? 200 : 400, "POST", {
    "x-razorpay-event-id": eventId, "x-razorpay-signature": valid ? signature : "invalid",
  });
}
async function paid(couponCode) {
  await add(buyer);
  const { order, payment } = await checkout(buyer, { paymentMethod: "RAZORPAY", couponCode });
  const entity = { id: "pay_" + randomUUID(), order_id: payment.razorpayOrderId, amount: order.totalPaise };
  await webhook("payment.captured", { payment: { entity } });
  return { id: order.id, entity };
}
const refundPayload = ({ id, entity }, amount = entity.amount) => ({
  refund: { entity: { id: "rfnd_fake_" + id, payment_id: entity.id, status: "processed", amount, currency: "INR" } },
});

test("unsigned, partial and replayed refunds cannot settle or restock twice", async () => {
  const initial = await stock();
  const p = await paid();
  await refund(p.id, buyer, 403);
  await Promise.all([refund(p.id), refund(p.id)]);
  const order = await details(p.id);
  assert.equal(order.paymentStatus, "REFUND_PENDING");
  assert.equal(order.refundId, "rfnd_fake_" + p.id);
  assert.equal(order.history.filter(h => h.note === "Full refund requested").length, 1);
  await transition(p.id, "SHIPPED", api, 409);
  const body = refundPayload(p);
  await webhook("refund.processed", body, randomUUID(), false);
  await webhook("refund.created", body);
  assert.ok((await webhook("refund.processed", refundPayload(p, 1))).ignored);
  assert.equal(await stock(), initial - 1);
  const eventId = randomUUID();
  await webhook("refund.processed", body, eventId);
  assert.ok((await webhook("refund.processed", body, eventId)).duplicate);
  await webhook("refund.processed", body);
  await webhook("payment.captured", { payment: { entity: p.entity } });
  const final = await details(p.id);
  assert.equal(final.status, "REFUNDED");
  assert.equal(final.payments[0].status, "REFUNDED");
  assert.equal(await stock(), initial);
  assert.equal(await prisma.adminAuditLog.count({ where: { action: "order.refund", entityId: p.id } }), 1);
});

test("paid cancellation is owner-only and awaits processed event", async () => {
  const p = await paid();
  await cancel(p.id, other, 404);
  assert.equal((await cancel(p.id)).order.paymentStatus, "REFUND_PENDING");
  await webhook("refund.processed", refundPayload(p));
  assert.equal((await details(p.id)).paymentStatus, "REFUNDED");
});

test("shipped orders block customer cancellation and never restock on refund", async () => {
  const p = await paid();
  await transition(p.id, "SHIPPED");
  const before = await stock();
  await cancel(p.id, buyer, 409);
  await refund(p.id);
  await webhook("refund.processed", refundPayload(p));
  assert.equal(await stock(), before);
  assert.equal((await details(p.id)).status, "REFUNDED");
});

test("COD manual refunds require payment and do not restock delivered items", async () => {
  await add(buyer);
  const { order } = await checkout(buyer);
  await refund(order.id, admin, 409);
  await api("/api/admin/orders/" + order.id + "/payment", admin, { paymentStatus: "REFUNDED" }, 400, "PATCH");
  for (const s of ["CONFIRMED", "SHIPPED", "DELIVERED"]) await transition(order.id, s);
  const before = await stock();
  assert.equal((await refund(order.id)).order.status, "REFUNDED");
  assert.equal((await refund(order.id)).order.payments.length, 0);
  assert.equal(await stock(), before);
});

test("image endpoint requires administrator access and works without credentials", async () => {
  await api("/api/admin/images", null, {}, 401);
  await api("/api/admin/images", other, {}, 403);
  assert.deepEqual(await plain("/api/admin/images/config", admin), { enabled: false });
  await plain("/api/admin/images", admin, {}, 503);
});
test("image validation enforces size, content, format and signed provider boundary", async () => {
  const upload = (file, type, status) => api("/api/admin/images", admin, file, status, "POST", { "Content-Type": type });
  await upload(Buffer.alloc(5242881), "image/jpeg", 413);
  await upload(Buffer.from("<svg/>"), "image/svg+xml", 415);
  await upload(Buffer.from("fake"), "image/png", 415);
  for (const type of ["png", "webp", "jpeg"]) {
    const file = await sharp({ create: { width: 4, height: 4, channels: 3, background: "red" } }).toFormat(type).toBuffer();
    if (type === "png") await upload(file, "image/jpeg", 415);
    assert.match((await upload(file, "image/" + type, 201)).url, /^https:/);
  }
  assert.equal(await prisma.adminAuditLog.count({ where: { action: "image.upload" } }), 3);
});

test("missing integrations log once and leave COD fulfilment operational", async () => {
  await add(other, plain);
  const { order } = await checkout(other, {}, plain);
  await transition(order.id, "CONFIRMED", plain);
  assert.equal(plain.logs().filter(l => l.event === "Order email disabled").length, 1);
  assert.equal((await plain("/api/payments/config")).onlineEnabled, false);
  await cancel(order.id, other);
});

test("Resend test sender only permits simulated delivery recipients", async () => {
  const { allowedRecipient } = await import("../lib/email.js");
  const from = "CRAG <onboarding@resend.dev>";
  for (const address of ["delivered@resend.dev", "delivered+crag-123@resend.dev"])
    assert.equal(allowedRecipient(from, address), true);
  for (const address of ["buyer@example.com", "delivered@resend.dev.example.com",
    "delivered@resend.dev,buyer@example.com", "bounced@resend.dev"])
    assert.equal(allowedRecipient(from, address), false);
  assert.equal(allowedRecipient("CRAG <orders@mail.example.com>", "buyer@example.com"), true);
});

test("fake email adapter receives each of the four order events", () => {
  const sent = api.logs().filter(l => l.event === "Fake order email");
  for (const state of ["CONFIRMED", "SHIPPED", "DELIVERED", "REFUNDED"])
    assert(sent.some(l => l.status === state));
});

test("email errors are logged without rolling back fulfilment", async () => {
  const failing = await start({ ...fake, RESEND_FAKE_FAIL: "true" });
  await add(other, failing);
  const { order } = await checkout(other, {}, failing);
  await transition(order.id, "CONFIRMED", failing);
  assert.equal((await details(order.id)).status, "CONFIRMED");
  assert(failing.logs().some(l => l.event === "Order email failed"));
  await cancel(order.id, other);
});

test("production rejects fake adapters", async () => {
  const prod = await start({ ...fake, NODE_ENV: "production" });
  assert.equal((await prod("/api/payments/config")).onlineEnabled, false);
  assert.equal((await prod("/api/admin/images/config", admin)).enabled, false);
  assert(prod.logs().some(l => l.event === "Order email disabled"));
});

test("only delivered purchases can review, edits preserve moderation and averages", async () => {
  const path = "/api/products/" + item.id;
  const save = (rating, expected = 200) => api(path + "/review", buyer, { rating, text: "Good fit" }, expected, "PUT");
  const product = async () => (await api(path)).product;
  await save(4, 403);
  await add(buyer);
  const { order } = await checkout(buyer);
  await transition(order.id, "CONFIRMED");
  await transition(order.id, "SHIPPED");
  await save(4, 403);
  await transition(order.id, "DELIVERED");
  await save(6, 400);
  await save(0, 400);
  await api(path + "/review", buyer, { rating: 5, text: " " }, 400, "PUT");
  const { review } = await save(5);
  assert.equal((await save(4)).review.id, review.id);
  assert.equal((await product()).reviews, 1);
  assert.equal((await product()).rating, 4);
  const url = "/api/admin/reviews/" + review.id;
  await api(url, other, { hidden: true }, 403, "PATCH");
  await api(url, admin, { hidden: true }, 200, "PATCH");
  await save(3);
  assert.equal((await product()).reviewList.length, 0);
  assert.equal((await product()).rating, 0);
  await api(url, admin, { hidden: false }, 200, "PATCH");
  assert.equal((await product()).rating, 3);
  assert.equal(await prisma.adminAuditLog.count({ where: { entityId: review.id } }), 2);
});

const coupons = "/api/admin/coupons";
const config = { kind: "PERCENT", value: 15, minimumPaise: 100, usageLimit: 1,
  expiresAt: new Date(Date.now() + 86400000).toISOString() };
async function create(code, extra) {
  return (await api(coupons, admin, { ...config, code, ...extra }, 201)).coupon;
}
const usage = async code => (await prisma.coupon.findUnique({ where: { code } })).usedCount;

test("admin coupon CRUD enforces access, ranges, uniqueness and audit", async () => {
  await api(coupons, buyer, {}, 403);
  await api(coupons, admin, { ...config, code: "BAD", value: 101 }, 400);
  const c = await create("summer");
  await api(coupons, admin, { ...config, code: "SUMMER" }, 409);
  assert.equal(c.code, "SUMMER");
  const url = coupons + "/" + c.id;
  assert.equal((await api(url, admin, { active: false }, 200, "PATCH")).coupon.active, false);
  await api(url, admin, undefined, 200, "DELETE");
  assert.equal(await prisma.adminAuditLog.count({ where: { entityId: c.id } }), 3);
});

test("coupon errors roll back stock for invalid, inactive, expired and below-minimum codes", async () => {
  await create("OFF", { active: false });
  await create("OLD", { expiresAt: "2020-01-01T00:00:00Z" });
  await create("HIGH", { minimumPaise: 123458 });
  const before = await stock();
  await add(buyer);
  for (const code of ["UNKNOWN", "OFF", "OLD", "HIGH"]) {
    const result = await checkout(buyer, { couponCode: code }, api, 400);
    assert.match(result.error, /coupon|minimum/i);
  }
  assert.equal(await stock(), before);
  await cancel((await checkout(buyer)).order.id);
});

test("server rounds down percentage paise, ignores supplied amounts and releases cancelled usage", async () => {
  await create("SAVE");
  await add(buyer);
  const body = { couponCode: " save ", totalPaise: 1, discountPaise: 999999 };
  const preview = await api("/api/orders/coupon", buyer, body);
  assert.equal(preview.discountPaise, 18518);
  assert.equal(await usage("SAVE"), 0);
  const key = randomUUID();
  const { order } = await checkout(buyer, body, api, 201, key);
  assert.equal(order.totalPaise, 104939);
  assert.equal((await checkout(buyer, body, api, 200, key)).order.id, order.id);
  assert.equal(await usage("SAVE"), 1);
  await cancel(order.id);
  assert.equal(await usage("SAVE"), 0);
});

test("flat coupon is held during refund processing and released once on settlement", async () => {
  await create("FLAT", { kind: "FLAT", value: 5000 });
  const p = await paid("FLAT");
  assert.equal(p.entity.amount, 118457);
  await refund(p.id);
  assert.equal(await usage("FLAT"), 1);
  await webhook("refund.processed", refundPayload(p));
  await webhook("refund.processed", refundPayload(p));
  assert.equal(await usage("FLAT"), 0);
});

test("two customers racing for the final coupon cannot oversubscribe it", async () => {
  await create("LAST");
  await Promise.all([add(other), add(buyer)]);
  const before = await stock();
  const results = await Promise.all([buyer, other].map(user => checkout(user, { couponCode: "LAST" }, api, null)));
  assert.deepEqual(results.sort(), [201, 400]);
  assert.equal(await stock(), before - 1);
  assert.equal(await usage("LAST"), 1);
});

test("expired online checkout releases one coupon use and restores stock once", async () => {
  const initial = await stock();
  await create("TIMED");
  await add(other);
  const { order } = await checkout(other, { paymentMethod: "RAZORPAY", couponCode: "TIMED" });
  await prisma.order.update({ where: { id: order.id }, data: { paymentExpiresAt: new Date(0) } });
  await api("/api/admin/orders/expire-unpaid", admin, {});
  await api("/api/admin/orders/expire-unpaid", admin, {});
  assert.equal((await details(order.id)).status, "CANCELLED");
  assert.equal(await usage("TIMED"), 0);
  assert.equal(await stock(), initial);
});

test("paid COD customer cancellation awaits admin acknowledgement and releases stock once", async () => {
  const initial = await stock();
  await add(other);
  const { order } = await checkout(other);
  await api("/api/admin/orders/" + order.id + "/payment", admin, { paymentStatus: "PAID" }, 200, "PATCH");
  assert.equal((await cancel(order.id, other)).order.paymentStatus, "REFUND_PENDING");
  assert.equal(await stock(), initial - 1);
  await refund(order.id);
  await refund(order.id);
  assert.equal(await stock(), initial);
});

test("Razorpay submission retries use the same amount, receipt and idempotency header", async t => {
  const { refundPayment } = await import("../lib/razorpay.js");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, key: options.headers["X-Refund-Idempotency"], body: JSON.parse(options.body) });
    return Response.json({ id: "rfnd_test" });
  });
  const previous = process.env.RAZORPAY_FAKE;
  process.env.RAZORPAY_FAKE = "false";
  try {
    const id = randomUUID().replaceAll("-", "").slice(0, 25);
    await refundPayment("pay_test", 45678, id);
    await refundPayment("pay_test", 45678, id);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], calls[1]);
    assert.equal(calls[0].body.amount, 45678);
    assert.equal(calls[0].key, "refund_" + id);
    assert.equal(calls[0].body.receipt, calls[0].key);
    assert.match(calls[0].url, /payments\/pay_test\/refund$/);
  } finally {
    if (previous === undefined) delete process.env.RAZORPAY_FAKE;
    else process.env.RAZORPAY_FAKE = previous;
  }
});

test("sitemap includes public policy paths and active product slugs", async () => {
  const xml = await api("/sitemap.xml");
  for (const path of ["terms", "privacy", "shipping", "refunds", "product/" + item.slug])
    assert(xml.includes("/" + path + "</loc>"));
  assert(!xml.includes("/admin"));
});
