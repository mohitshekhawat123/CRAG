import { notifyOrder } from "../lib/email.js";
import { requestRefund, RefundError } from "../lib/refunds.js";
import { log } from "../lib/log.js";
import prisma from "../lib/prisma.js";
import { logAdminAction, parsePagination, paginationMeta } from "../lib/audit.js";
import { serializeOrder, orderInclude, canTransition } from "../lib/orders.js";
import { cancelOrderById, CheckoutError, ORDER_STATUSES } from "./orderController.js";

const PAYMENT_STATUSES = ["PENDING", "PAID", "FAILED"];

export async function refundAdminOrder(req, res) {
  try {
    await requestRefund(req.params.id, req.user);
    return getAdminOrder(req, res);
  } catch (error) {
    if (error instanceof RefundError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
}
const adminOrderInclude = {
  ...orderInclude,
  user: { select: { id: true, email: true, name: true } },
};

// GET /api/admin/orders?q=&status=&page=&limit=
export const listAdminOrders = async (req, res) => {
  const { q, status } = req.query;
  if (status !== undefined && !ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: "Invalid status filter" });
  }
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const where = {
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { orderNumber: { contains: String(q), mode: "insensitive" } },
              { user: { email: { contains: String(q), mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    const [total, orders] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        include: adminOrderInclude,
        orderBy: { placedAt: "desc" },
        skip,
        take: limit,
      }),
    ]);
    res.json({
      orders: orders.map((o) => serializeOrder(o, { includeUser: true })),
      pagination: paginationMeta(total, page, limit),
    });
  } catch (err) {
    log("error", "listAdminOrders error");
    res.status(500).json({ error: "Failed to fetch orders" });
  }
};

export const getAdminOrder = async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: adminOrderInclude,
    });
    if (!order) return res.status(404).json({ error: "Order not found" });
    res.json({ order: serializeOrder(order, { includeUser: true }) });
  } catch (err) {
    log("error", "getAdminOrder error");
    res.status(500).json({ error: "Failed to fetch order" });
  }
};

// PATCH /api/admin/orders/:id/status { status }
// Flow: PENDING -> CONFIRMED -> SHIPPED -> DELIVERED; CANCELLED only
// from PENDING/CONFIRMED (restores stock). DELIVERED on a COD order
// marks payment PAID and stamps deliveredAt.
export const updateAdminOrderStatus = async (req, res) => {
  const { status } = req.body ?? {};
  if (!ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: "Invalid status" });
  }
  try {
    const existing = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Order not found" });
    if (!canTransition(existing.status, status)) {
      return res.status(400).json({
        error: `Cannot move order from ${existing.status} to ${status}`,
      });
    }

    if (existing.paymentStatus === "REFUND_PENDING" ||
        (status !== "CANCELLED" && existing.paymentMethod === "RAZORPAY" && existing.paymentStatus !== "PAID"))
      return res.status(409).json({ error: "Payment must be settled before fulfilment" });
    let order;
    if (status === "CANCELLED") {
      order = await cancelOrderById(existing.id, req.user.id, "Cancelled by admin");
      order = await prisma.order.findUnique({
        where: { id: existing.id },
        include: adminOrderInclude,
      });
    } else {
      order = await prisma.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: existing.id, status: existing.status, paymentStatus: existing.paymentStatus },
          data: {
            status,
            ...(status === "DELIVERED"
              ? { deliveredAt: new Date(), paymentStatus: "PAID" }
              : {}),
          },
        });
        await tx.orderStatusHistory.create({
          data: {
            orderId: existing.id,
            status,
            note: `Marked ${status.toLowerCase()} by admin`,
            changedById: req.user.id,
          },
        });
        return tx.order.findUnique({
          where: { id: existing.id },
          include: adminOrderInclude,
        });
      });
    }

    await notifyOrder(order);
    await logAdminAction(req.user.id, "order.status", "Order", order.id, {
      orderNumber: order.orderNumber,
      from: existing.status,
      to: status,
    });
    res.json({ order: serializeOrder(order, { includeUser: true }) });
  } catch (err) {
    if (err instanceof CheckoutError) {
      return res.status(err.status).json({ error: err.message });
    }
    log("error", "updateAdminOrderStatus error");
    res.status(500).json({ error: "Failed to update order status" });
  }
};

// PATCH /api/admin/orders/:id/payment { paymentStatus }
export const updateAdminOrderPayment = async (req, res) => {
  const { paymentStatus } = req.body ?? {};
  if (!PAYMENT_STATUSES.includes(paymentStatus)) {
    return res.status(400).json({ error: "Invalid paymentStatus" });
  }
  try {
    const existing = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Order not found" });
    if (existing.paymentMethod !== "COD" || !["PENDING", "FAILED"].includes(existing.paymentStatus) ||
        existing.status === "CANCELLED") return res.status(409).json({ error: "Payment is locked" });
    const order = await prisma.order.update({
      where: { id: existing.id, status: existing.status, paymentStatus: existing.paymentStatus },
      data: { paymentStatus },
      include: adminOrderInclude,
    });
    await logAdminAction(req.user.id, "order.payment", "Order", order.id, {
      orderNumber: order.orderNumber,
      from: existing.paymentStatus,
      to: paymentStatus,
    });
    res.json({ order: serializeOrder(order, { includeUser: true }) });
  } catch (err) {
    log("error", "updateAdminOrderPayment error");
    res.status(500).json({ error: "Failed to update payment status" });
  }
};
