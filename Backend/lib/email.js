import prisma from "./prisma.js";
import { log } from "./log.js";

const subjects = {
  CONFIRMED: "Your order is confirmed",
  SHIPPED: "Your order has shipped",
  DELIVERED: "Your order was delivered",
  REFUNDED: "Your refund was processed",
};
const fake = () => process.env.NODE_ENV === "test" && process.env.RESEND_FAKE === "true";
const enabled = () => fake() || Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export function reportEmailConfig() {
  if (!enabled()) log("info", "Order email disabled");
}

// Run only after commit. Avoid putting addresses, API responses or keys in logs.
export async function notifyOrder(order) {
  const title = subjects[order.status];
  if (!enabled() || !title) return;
  try {
    const { email } = await prisma.user.findUniqueOrThrow({
      where: { id: order.userId }, select: { email: true },
    });
    const total = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" })
      .format(order.totalPaise / 100);
    const summary = order.orderNumber + " · " + total;
    const message = {
      from: process.env.EMAIL_FROM, to: [email],
      subject: "CRAG | " + title + " · " + order.orderNumber,
      text: "CRAG\n\n" + title + "\n" + summary + "\n\nSee My Orders for details.",
      html: `<main style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:32px;color:#171717">
        <strong style="letter-spacing:5px">CRAG</strong><hr><h1>${title}</h1>
        <p>${summary}</p><p>See My Orders for details.</p></main>`,
    };
    if (fake()) {
      if (process.env.RESEND_FAKE_FAIL === "true") throw new Error("Simulated failure");
      log("info", "Fake order email", { status: order.status });
      return;
    }
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(4000),
      headers: { Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json", "Idempotency-Key": order.id + "-" + order.status },
      body: JSON.stringify(message),
    });
    if (!response.ok) throw new Error("Resend unavailable");
  } catch {
    log("error", "Order email failed", { orderId: order.id, status: order.status });
  }
}
