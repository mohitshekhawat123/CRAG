import { Resend } from "resend";
import prisma from "./prisma.js";
import { log } from "./log.js";

const templates = {
  CONFIRMED: "crag-order-confirmed",
  SHIPPED: "crag-order-shipped",
  DELIVERED: "crag-order-delivered",
  REFUNDED: "crag-order-refunded",
};

export function allowedRecipient(from, email) {
  if (!/@resend\.dev/i.test(from)) return true;
  return /^delivered(?:\+[a-z0-9_-]+)?@resend\.dev$/i.test(email);
}

const fake = () => process.env.NODE_ENV === "test" && process.env.RESEND_FAKE === "true";
const enabled = () => fake() || Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export function reportEmailConfig() {
  if (!enabled()) log("info", "Order email disabled");
}

// Run only after commit. Avoid putting addresses, API responses or keys in logs.
export async function notifyOrder(order) {
  const template = templates[order.status];
  if (!enabled() || !template) return;
  try {
    const { email } = await prisma.user.findUniqueOrThrow({
      where: { id: order.userId }, select: { email: true },
    });
    const from = process.env.EMAIL_FROM;
    if (!fake() && !allowedRecipient(from, email)) {
      log("info", "Skipped non-test order email", { status: order.status });
      return;
    }
    if (fake()) {
      if (process.env.RESEND_FAKE_FAIL === "true") throw new Error("Simulated failure");
      log("info", "Fake order email", { status: order.status });
      return;
    }
    const total = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" })
      .format(order.totalPaise / 100);
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from, to: [email],
      template: { id: template, variables: { ORDER_NUMBER: order.orderNumber, TOTAL: total } },
    }, { idempotencyKey: order.id + "-" + order.status, signal: AbortSignal.timeout(8000) });
    if (error || !data?.id) throw new Error("Resend unavailable");
    log("info", "Order email accepted", { status: order.status, emailId: data.id });
  } catch {
    log("error", "Order email failed", { orderId: order.id, status: order.status });
  }
}
