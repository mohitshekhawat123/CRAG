import { releaseCoupon } from "./coupons.js";
import { notifyOrder } from "./email.js";
import { invalidateCatalog } from "./cache.js";
import prisma from "./prisma.js";
import { orderInclude, restoreOrderStock } from "./orders.js";

// Shared payment state transitions used by checkout verification and
// the webhook, so both paths confirm/fail an order identically and
// idempotently. The webhook is authoritative; verify is the fast path.

// Marks an order paid + confirmed. Safe to call repeatedly (verify
// replay, duplicate webhook, verify-then-webhook): already-paid orders
// return unchanged. A payment landing after cancellation is recorded
// as PAID with a refund-needed note instead of resurrecting the order.
export const confirmPaidOrder = async ({
  orderId,
  providerOrderId,
  providerPaymentId,
  method = null,
  rawEvent = null,
  note = "Payment confirmed",
}) => {
  let newlyConfirmed = false;
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (["REFUND_PENDING", "REFUNDED"].includes(order?.paymentStatus))
      return tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
    if (!order) return null;

    if (providerOrderId) {
      await tx.payment.updateMany({
        where: { providerOrderId, orderId },
        data: {
          status: "PAID",
          ...(providerPaymentId ? { providerPaymentId } : {}),
          ...(method ? { method } : {}),
          ...(rawEvent ? { rawEvent } : {}),
        },
      });
    }

    if (order.paymentStatus === "PAID") {
      return tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
    }

    newlyConfirmed = order.status === "PENDING";
    const cancelled = order.status === "CANCELLED";
    const nextStatus = order.status === "PENDING" ? "CONFIRMED" : order.status;
    await tx.order.update({
      where: { id: orderId },
      data: { paymentStatus: "PAID", status: nextStatus, paymentExpiresAt: null },
    });
    await tx.orderStatusHistory.create({
      data: {
        orderId,
        status: nextStatus,
        note: cancelled
          ? "Payment received after cancellation — refund required"
          : note,
        changedById: null,
      },
    });
    return tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
  });
  if (newlyConfirmed) await notifyOrder(result);
  return result;
};

// Marks an unpaid order's payment failed, cancels it and restores the
// reserved stock. No-op if the order is already paid or not pending
// (a late failure event must never undo a captured payment).
export const failUnpaidOrder = async ({
  orderId,
  providerOrderId,
  providerPaymentId = null,
  method = null,
  rawEvent = null,
  note = "Payment failed, order cancelled",
}) => {
  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) return null;

    if (providerOrderId) {
      await tx.payment.updateMany({
        where: { providerOrderId, orderId, status: { in: ["CREATED", "FAILED"] } },
        data: {
          status: "FAILED",
          ...(providerPaymentId ? { providerPaymentId } : {}),
          ...(method ? { method } : {}),
          ...(rawEvent ? { rawEvent } : {}),
        },
      });
    }

    if (order.paymentStatus !== "PENDING" || order.status !== "PENDING") {
      return tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
    }

    const updated = await tx.order.updateMany({
      where: { id: orderId, status: "PENDING", paymentStatus: "PENDING" },
      data: {
        status: "CANCELLED",
        paymentStatus: "FAILED",
        cancelledAt: new Date(),
        paymentExpiresAt: null,
      },
    });
    if (updated.count === 0) {
      return tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
    }
    await restoreOrderStock(tx, order);
    await releaseCoupon(tx, order);
    await tx.orderStatusHistory.create({
      data: { orderId, status: "CANCELLED", note, changedById: null },
    });
    return tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
  });
  if (result?.status === "CANCELLED") await invalidateCatalog();
  return result;
};

// Cancels PENDING online orders whose payment window has passed and
// restores their reserved stock. Paid orders are never touched.
// Run via npm run payments:expire, the admin endpoint, or cron later.
export const expireUnpaidOrders = async (now = new Date()) => {
  const stale = await prisma.order.findMany({
    where: {
      paymentMethod: "RAZORPAY",
      status: "PENDING",
      paymentStatus: "PENDING",
      paymentExpiresAt: { lt: now },
    },
    select: { id: true, orderNumber: true },
  });
  const expired = [];
  for (const { id, orderNumber } of stale) {
    const result = await failUnpaidOrder({
      orderId: id,
      providerOrderId: null,
      note: "Payment window expired, order cancelled",
    });
    if (result?.status === "CANCELLED") {
      await prisma.payment.updateMany({
        where: { orderId: id, status: "CREATED" },
        data: { status: "FAILED" },
      });
      expired.push(orderNumber);
    }
  }
  return expired;
};
