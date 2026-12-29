import { releaseCoupon } from "./coupons.js";
import { notifyOrder } from "./email.js";
import prisma from "./prisma.js";
import { orderInclude, restoreOrderStock } from "./orders.js";
import { isOnlineEnabled, razorpayConfig, refundPayment } from "./razorpay.js";
import { invalidateCatalog } from "./cache.js";
import { logAdminAction } from "./audit.js";

export class RefundError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Serialize shipment, customer cancellation and competing gateway events.
async function lockOrder(tx, id) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id} FOR UPDATE`;
  return tx.order.findUnique({ where: { id }, include: orderInclude });
}

async function finish(tx, order, refundId, actor) {
  if (["PENDING", "CONFIRMED"].includes(order.status)) await restoreOrderStock(tx, order);
  await releaseCoupon(tx, order);
  return tx.order.update({
    where: { id: order.id },
    data: {
      paymentStatus: "REFUNDED", status: "REFUNDED", refundId,
      history: { create: { status: "REFUNDED", changedById: actor, note: "Full refund processed" } },
    },
    include: orderInclude,
  });
}

export async function requestRefund(id, user, customer = false) {
  const result = await prisma.$transaction(async tx => {
    const order = await lockOrder(tx, id);
    if (!order || (customer && order.userId !== user.id)) throw new RefundError(404, "Order not found");
    if (customer && !["PENDING", "CONFIRMED"].includes(order.status))
      throw new RefundError(409, "Orders cannot be cancelled after shipping");
    if (order.paymentStatus === "REFUNDED") return { order };
    if (!["PAID", "REFUND_PENDING"].includes(order.paymentStatus))
      throw new RefundError(409, "Only paid orders can be refunded");
    const online = order.paymentMethod === "RAZORPAY";
    if (!online && !customer) {
      return { order: await finish(tx, order, null, user.id), changed: true };
    }
    if (order.paymentStatus === "REFUND_PENDING" &&
        (!online || order.refundId || Date.now() - order.refundRequestedAt < 30000)) return { order };
    const payment = order.payments.find(p => p.status === "PAID" && p.providerPaymentId);
    if (online && (!payment || payment.amountPaise !== order.totalPaise))
      throw new RefundError(409, "No matching captured payment");
    if (online && (!isOnlineEnabled() || !razorpayConfig().webhookSecret))
      throw new RefundError(503, "Online refunds are not configured");
    const updated = await tx.order.update({
      where: { id },
      data: {
        paymentStatus: "REFUND_PENDING", refundRequestedAt: new Date(),
        history: { create: { status: order.status, changedById: user.id,
          note: online ? "Full refund requested" : "Cancellation requested, manual COD refund required" } },
      },
      include: orderInclude,
    });
    return { order: updated, payment, changed: true };
  });
  if (result.changed && !customer) await logAdminAction(user.id, "order.refund", "Order", id);
  if (result.order.paymentStatus === "REFUNDED" && result.changed) {
    await invalidateCatalog();
    await notifyOrder(result.order);
  }
  if (!result.payment) return result.order;

  // Do not hold a database transaction over the network. A lost response can
  // be retried with the same receipt after the short submission lease.
  try {
    const refund = await refundPayment(result.payment.providerPaymentId, result.order.totalPaise, id);
    if (!refund.id) throw new Error("Missing refund id");
    await prisma.order.updateMany({
      where: { id, paymentStatus: "REFUND_PENDING", refundId: null },
      data: { refundId: refund.id },
    });
  } catch {
    throw new RefundError(502, "Refund submission uncertain. Check status and retry after 30 seconds.");
  }
  return prisma.order.findUnique({ where: { id }, include: orderInclude });
}

export async function receiveRefund(entity, event) {
  const processed = event.eventType === "refund.processed";
  const changed = await prisma.$transaction(async tx => {
    await tx.paymentEvent.create({ data: event });
    if (!entity?.id || !entity.payment_id || (processed && entity.status !== "processed")) return false;
    const payment = await tx.payment.findFirst({
      where: { providerPaymentId: entity.payment_id, status: "PAID" },
    });
    if (!payment || entity.amount !== payment.amountPaise ||
        (entity.currency && entity.currency !== payment.currency)) return false;
    const order = await lockOrder(tx, payment.orderId);
    if (!order || order.totalPaise !== entity.amount ||
        !["PAID", "REFUND_PENDING"].includes(order.paymentStatus) ||
        (order.refundId && order.refundId !== entity.id)) return false;
    if (!processed) {
      await tx.order.update({ where: { id: order.id }, data: {
        refundId: entity.id, paymentStatus: "REFUND_PENDING",
        refundRequestedAt: order.refundRequestedAt ?? new Date(),
      } });
    } else {
      await tx.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } });
      return finish(tx, order, entity.id, null);
    }
    return true;
  });
  if (changed && processed) {
    await invalidateCatalog();
    await notifyOrder(changed);
  }
  return Boolean(changed);
}
