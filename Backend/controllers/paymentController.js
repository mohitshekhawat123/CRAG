import { receiveRefund } from "../lib/refunds.js";
import { log } from "../lib/log.js";
import prisma from "../lib/prisma.js";
import { serializeOrder } from "../lib/orders.js";
import {
  attachRazorpayPayment,
  razorpayCheckoutPayload,
  PAYMENT_WINDOW_MS,
} from "./orderController.js";
import { confirmPaidOrder, failUnpaidOrder, expireUnpaidOrders } from "../lib/payments.js";
import {
  isOnlineEnabled,
  razorpayConfig,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "../lib/razorpay.js";

// GET /api/payments/config — public. Tells the frontend whether to show
// the online option. Only the public key id is exposed, never secrets.
export const getPaymentConfig = (req, res) => {
  const onlineEnabled = isOnlineEnabled();
  res.json({
    onlineEnabled,
    keyId: onlineEnabled ? razorpayConfig().keyId : null,
    currency: "INR",
  });
};

// POST /api/payments/verify (auth)
// { orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature }
// The signature proves Razorpay collected the payment for this exact
// Razorpay order; amount/order ownership are checked against our DB.
// Idempotent: replaying a successful verify returns the paid order.
export const verifyPayment = async (req, res) => {
  const { orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature } =
    req.body ?? {};
  if (!orderId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: "Missing payment verification fields" });
  }
  try {
    const order = await prisma.order.findFirst({
      where: { id: String(orderId), userId: req.user.id },
      include: { payments: true },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.paymentMethod !== "RAZORPAY") {
      return res.status(400).json({ error: "Order was not placed with online payment" });
    }
    const payment = order.payments.find(
      (p) => p.providerOrderId === String(razorpay_order_id)
    );
    if (!payment) {
      return res.status(400).json({ error: "Payment does not belong to this order" });
    }
    if (payment.amountPaise !== order.totalPaise) {
      return res.status(400).json({ error: "Payment amount does not match order total" });
    }
    const valid = verifyCheckoutSignature({
      razorpayOrderId: String(razorpay_order_id),
      razorpayPaymentId: String(razorpay_payment_id),
      signature: String(razorpay_signature),
    });
    if (!valid) {
      return res.status(400).json({ error: "Invalid payment signature" });
    }
    const confirmed = await confirmPaidOrder({
      orderId: order.id,
      providerOrderId: payment.providerOrderId,
      providerPaymentId: String(razorpay_payment_id),
      note: "Online payment confirmed",
    });
    res.json({ order: serializeOrder(confirmed) });
  } catch (err) {
    log("error", "verifyPayment error");
    res.status(500).json({ error: "Failed to verify payment" });
  }
};

// POST /api/payments/webhook — Razorpay server-to-server events.
// Authoritative confirmation path: even if the customer's browser dies
// after paying, this marks the order paid. Signature is HMAC over the
// RAW body with the webhook secret; duplicate deliveries (Razorpay
// retries) are deduped by provider event id and state checks.
export const razorpayWebhook = async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
  const signature = req.get("x-razorpay-signature");
  if (!verifyWebhookSignature(rawBody, signature)) {
    return res.status(400).json({ error: "Invalid webhook signature" });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return res.status(400).json({ error: "Invalid webhook payload" });
  }

  const eventType = String(payload.event ?? "");
  const entity = payload.payload?.payment?.entity ?? {};
  const providerOrderId = entity.order_id ? String(entity.order_id) : null;
  const providerPaymentId = entity.id ? String(entity.id) : null;
  const refund = payload.payload?.refund?.entity;
  const eventId =
    req.get("x-razorpay-event-id") ||
    `${eventType}:${refund?.id ?? providerPaymentId ?? providerOrderId ?? "unknown"}`;

  const event = { providerEventId: String(eventId), eventType, payload };
  // Record the refund and its dedupe key together so a crash cannot lose a refund.
  if (["refund.created", "refund.processed"].includes(eventType)) {
    try {
      const accepted = await receiveRefund(refund, event);
      return res.json({ received: true, ignored: !accepted });
    } catch (err) {
      if (err.code === "P2002" && String(err.meta?.target).includes("providerEventId"))
        return res.json({ received: true, duplicate: true });
      log("error", "Refund event failed");
      return res.status(500).json({ error: "Refund event failed" });
    }
  }

  // Record first for dedupe; removed again if processing fails so
  // Razorpay's retry is not swallowed.
  try {
    await prisma.paymentEvent.create({
      data: event,
    });
  } catch (err) {
    if (err.code === "P2002") {
      return res.json({ received: true, duplicate: true });
    }
    log("error", "webhook event store error");
    return res.status(500).json({ error: "Failed to record webhook event" });
  }

  try {
    const handled = ["payment.captured", "order.paid", "payment.failed"];
    if (!handled.includes(eventType) || !providerOrderId) {
      return res.json({ received: true, ignored: true });
    }
    const payment = await prisma.payment.findUnique({
      where: { providerOrderId },
    });
    if (!payment) return res.json({ received: true, ignored: true });

    const rawEvent = {
      event: eventType,
      paymentId: providerPaymentId,
      method: entity.method ?? null,
      status: entity.status ?? null,
    };

    if (eventType === "payment.failed") {
      await failUnpaidOrder({
        orderId: payment.orderId,
        providerOrderId,
        providerPaymentId,
        method: entity.method ?? null,
        rawEvent,
        note: "Online payment failed, order cancelled",
      });
    } else {
      // Never confirm on a mismatched amount.
      if (Number(entity.amount) !== payment.amountPaise) {
        log("error", "webhook amount mismatch for");
        return res.json({ received: true, ignored: true });
      }
      await confirmPaidOrder({
        orderId: payment.orderId,
        providerOrderId,
        providerPaymentId,
        method: entity.method ?? null,
        rawEvent,
        note: "Online payment confirmed (webhook)",
      });
    }
    res.json({ received: true });
  } catch (err) {
    log("error", "razorpayWebhook error");
    await prisma.paymentEvent
      .deleteMany({ where: { providerEventId: String(eventId) } })
      .catch(() => {});
    res.status(500).json({ error: "Failed to process webhook" });
  }
};

// POST /api/orders/:id/payment/retry (auth, owner)
// Fresh Razorpay order for an unpaid PENDING online order (modal
// dismissed/failed earlier). Stock is still reserved while PENDING, so
// retry just extends the payment window. Cancelled/expired-swept
// orders must be placed again.
export const retryPayment = async (req, res) => {
  try {
    const order = await prisma.order.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.paymentMethod !== "RAZORPAY") {
      return res.status(400).json({ error: "Order was not placed with online payment" });
    }
    if (order.paymentStatus !== "PENDING") {
      return res.status(400).json({ error: "Order is already paid" });
    }
    if (order.status !== "PENDING") {
      return res.status(400).json({
        error: "This order can no longer be paid. Please place a new order.",
      });
    }
    if (!isOnlineEnabled()) {
      return res.status(503).json({ error: "Online payments not configured" });
    }
    await prisma.order.update({
      where: { id: order.id },
      data: { paymentExpiresAt: new Date(Date.now() + PAYMENT_WINDOW_MS) },
    });
    const withPayment = await attachRazorpayPayment(order);
    res.json({
      order: serializeOrder(withPayment),
      payment: razorpayCheckoutPayload(withPayment),
    });
  } catch (err) {
    log("error", "retryPayment error");
    res.status(err.status || 500).json({
      error: err.status ? err.message : "Failed to restart payment",
    });
  }
};

// POST /api/admin/orders/expire-unpaid (admin)
// Manual trigger for the same sweep the payments:expire script runs.
export const expireUnpaidAdmin = async (req, res) => {
  try {
    const expired = await expireUnpaidOrders();
    const { logAdminAction } = await import("../lib/audit.js");
    await logAdminAction(req.user.id, "order.expire_unpaid", "Order", null, {
      expiredCount: expired.length,
      orderNumbers: expired,
    });
    res.json({ expiredCount: expired.length, orderNumbers: expired });
  } catch (err) {
    log("error", "expireUnpaidAdmin error");
    res.status(500).json({ error: "Failed to expire unpaid orders" });
  }
};
