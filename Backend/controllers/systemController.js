import prisma from "../lib/prisma.js";
import { snapshot } from "../lib/metrics.js";
import { redisHealth } from "../lib/redis.js";

async function postgresHealth() {
  const start = performance.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { status: "ok", pingMs: Math.round((performance.now() - start) * 10) / 10 };
  } catch {
    return { status: "unavailable" };
  }
}

async function todayOrders() {
  // Business day starts at midnight in India, independent of server timezone.
  const offset = 330 * 60000;
  const day = 86400000;
  const start = Math.floor((Date.now() + offset) / day) * day - offset;
  const rows = await prisma.order.groupBy({
    by: ["paymentMethod"], _count: true,
    where: { placedAt: { gte: new Date(start), lt: new Date(start + day) } },
  });
  const counts = Object.fromEntries(rows.map(row => [row.paymentMethod, row._count]));
  return { online: counts.RAZORPAY ?? 0, cod: counts.COD ?? 0 };
}

export async function getSystem(req, res) {
  const [postgres, redis] = await Promise.all([postgresHealth(), redisHealth()]);
  const today = postgres.status === "ok" ? await todayOrders() : null;
  res.set("Cache-Control", "no-store").json({
    ...snapshot(), today, services: { uptimeSeconds: Math.floor(process.uptime()), postgres, redis },
    sampledAt: Date.now(),
  });
}
