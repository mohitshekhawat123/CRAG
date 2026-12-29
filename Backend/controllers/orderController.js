import { reserveCoupon, CouponError, releaseCoupon } from "../lib/coupons.js";
import { requestRefund, RefundError } from "../lib/refunds.js";
import { ordersPlaced } from "../lib/metrics.js";
import { log } from "../lib/log.js";
import { invalidateCatalog } from "../lib/cache.js";
import prisma from "../lib/prisma.js";
import { parsePagination, paginationMeta } from "../lib/audit.js";
import {
  shippingForSubtotal,
  generateOrderNumber,
  validateAddressInput,
  serializeOrder,
  orderInclude,
  canTransition,
  restoreOrderStock,
} from "../lib/orders.js";
import { createRazorpayOrder, isOnlineEnabled, razorpayConfig } from "../lib/razorpay.js";

// Unpaid online orders hold their stock reservation for 30 minutes.
export const PAYMENT_WINDOW_MS = 30 * 60 * 1000;

// What the frontend needs to open Razorpay Checkout. Amount and key id
// come from the server; the secret never leaves the backend.
export const razorpayCheckoutPayload = (order) => {
  const payment = (order.payments ?? []).find((p) => p.status === "CREATED");
  if (!payment) return null;
  return {
    keyId: razorpayConfig().keyId,
    razorpayOrderId: payment.providerOrderId,
    amountPaise: payment.amountPaise,
    currency: payment.currency,
    orderNumber: order.orderNumber,
  };
};

// Creates the Razorpay order + Payment row for an existing unpaid order.
// The external call stays outside the checkout transaction; if it fails
// the order remains PENDING/unpaid and payment can be retried, with the
// stock reservation released by the expiry sweep if never paid.
export const attachRazorpayPayment = async (order) => {
  const rzpOrder = await createRazorpayOrder({
    amountPaise: order.totalPaise,
    receipt: order.orderNumber,
    notes: { orderId: order.id, orderNumber: order.orderNumber },
  });
  await prisma.payment.create({
    data: {
      orderId: order.id,
      providerOrderId: rzpOrder.id,
      amountPaise: order.totalPaise,
      currency: "INR",
      status: "CREATED",
    },
  });
  return prisma.order.findUnique({ where: { id: order.id }, include: orderInclude });
};

const ORDER_STATUSES = ["PENDING", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED"];

class CheckoutError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const findByIdempotencyKey = (userId, key) =>
  prisma.order.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey: key } },
    include: orderInclude,
  });

// POST /api/orders — checkout the server cart as a COD or Razorpay order.
// Requires an Idempotency-Key header: replaying the same key returns the
// original order (200) without touching stock or cart again, so double
// clicks and network retries can never double-order.
export const createOrder = async (req, res) => {
  const idempotencyKey = String(req.get("Idempotency-Key") ?? "").trim();
  if (idempotencyKey.length < 8) {
    return res.status(400).json({ error: "Idempotency-Key header is required" });
  }
  const { addressId, address, saveAddress, paymentMethod = "COD" } = req.body ?? {};
  if (!["COD", "RAZORPAY"].includes(paymentMethod)) {
    return res.status(400).json({ error: "Invalid payment method" });
  }
  if (paymentMethod === "RAZORPAY" && !isOnlineEnabled()) {
    return res.status(503).json({ error: "Online payments not configured" });
  }

  try {
    const existing = await findByIdempotencyKey(req.user.id, idempotencyKey);
    if (existing) {
      return res.status(200).json({
        order: serializeOrder(existing),
        replayed: true,
        ...(existing.paymentMethod === "RAZORPAY" && existing.paymentStatus !== "PAID"
          ? { payment: razorpayCheckoutPayload(existing) }
          : {}),
      });
    }

    // Resolve the shipping address: saved address book entry or inline.
    let shippingAddress;
    let inlineAddress = null;
    if (addressId) {
      const saved = await prisma.address.findFirst({
        where: { id: String(addressId), userId: req.user.id },
      });
      if (!saved) return res.status(404).json({ error: "Address not found" });
      const { id, userId, isDefault, createdAt, updatedAt, ...snapshot } = saved;
      shippingAddress = snapshot;
    } else if (address) {
      const { error, value } = validateAddressInput(address);
      if (error) return res.status(400).json({ error });
      inlineAddress = value;
      shippingAddress = value;
    } else {
      return res.status(400).json({ error: "addressId or address is required" });
    }

    // Retry the whole transaction only on orderNumber clashes.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const order = await prisma.$transaction(async (tx) => {
          const cartItems = await tx.cartItem.findMany({
            where: { userId: req.user.id },
            include: { variant: { include: { product: true } } },
            orderBy: { createdAt: "asc" },
          });
          if (cartItems.length === 0) {
            throw new CheckoutError(400, "Cart is empty");
          }
          for (const item of cartItems) {
            if (item.variant.product.status !== "ACTIVE") {
              throw new CheckoutError(
                400,
                `${item.variant.product.name} is no longer available`
              );
            }
          }

          // Conditional decrement: the UPDATE only succeeds while enough
          // stock remains, so two checkouts racing for the last unit
          // cannot both succeed (no oversell).
          for (const item of cartItems) {
            const updated = await tx.productVariant.updateMany({
              where: { id: item.variantId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity } },
            });
            if (updated.count === 0) {
              throw new CheckoutError(
                409,
                `Insufficient stock for ${item.variant.product.name}`
              );
            }
          }

          const subtotalPaise = cartItems.reduce(
            (sum, item) => sum + item.variant.pricePaise * item.quantity,
            0
          );
          const shippingPaise = shippingForSubtotal(subtotalPaise);

          const savings = await reserveCoupon(tx, req.body.couponCode, subtotalPaise);
          const totalPaise = subtotalPaise + shippingPaise - savings.discountPaise;
          if (paymentMethod === "RAZORPAY" && totalPaise < 100)
            throw new CheckoutError(400, "Use COD for orders below ₹1.");

          if (inlineAddress && saveAddress) {
            const count = await tx.address.count({ where: { userId: req.user.id } });
            await tx.address.create({
              data: { ...inlineAddress, userId: req.user.id, isDefault: count === 0 },
            });
          }

          const created = await tx.order.create({
            data: {
              orderNumber: generateOrderNumber(),
              userId: req.user.id,
              status: "PENDING",
              paymentMethod,
              paymentStatus: "PENDING",
              paymentExpiresAt:
                paymentMethod === "RAZORPAY"
                  ? new Date(Date.now() + PAYMENT_WINDOW_MS)
                  : null,
              subtotalPaise,
              shippingPaise,
              ...savings,
              totalPaise,
              shippingAddress,
              idempotencyKey,
              items: {
                create: cartItems.map((item) => ({
                  productId: item.variant.productId,
                  variantId: item.variantId,
                  productName: item.variant.product.name,
                  sku: item.variant.sku,
                  image: item.variant.product.images?.[0] ?? null,
                  attributes: item.variant.attributes ?? {},
                  unitPricePaise: item.variant.pricePaise,
                  quantity: item.quantity,
                  lineTotalPaise: item.variant.pricePaise * item.quantity,
                })),
              },
              history: {
                create: {
                  status: "PENDING",
                  note:
                    paymentMethod === "RAZORPAY"
                      ? "Order placed, awaiting online payment"
                      : "Order placed (Cash on Delivery)",
                  changedById: req.user.id,
                },
              },
            },
            include: orderInclude,
          });

          await tx.cartItem.deleteMany({ where: { userId: req.user.id } });
          return created;
        });
        ordersPlaced.inc({ payment_method: order.paymentMethod });
        await invalidateCatalog();
        if (paymentMethod === "RAZORPAY") {
          try {
            const withPayment = await attachRazorpayPayment(order);
            return res.status(201).json({
              order: serializeOrder(withPayment),
              payment: razorpayCheckoutPayload(withPayment),
            });
          } catch (payErr) {
            log("error", "Razorpay order creation failed");
            return res.status(502).json({
              error: "Could not start online payment. Your order is saved — retry payment from My Orders.",
              order: serializeOrder(order),
            });
          }
        }
        return res.status(201).json({ order: serializeOrder(order) });
      } catch (err) {
        if (err instanceof CheckoutError) throw err;
        // Concurrent replay with the same key: unique constraint fired.
        if (err.code === "P2002" && String(err.meta?.target ?? "").includes("idempotencyKey")) {
          const replay = await findByIdempotencyKey(req.user.id, idempotencyKey);
          if (replay) {
            return res.status(200).json({
              order: serializeOrder(replay),
              replayed: true,
              ...(replay.paymentMethod === "RAZORPAY" && replay.paymentStatus !== "PAID"
                ? { payment: razorpayCheckoutPayload(replay) }
                : {}),
            });
          }
        }
        if (err.code === "P2002" && attempt < 2) continue; // orderNumber clash
        throw err;
      }
    }
    return res.status(500).json({ error: "Failed to place order" });
  } catch (err) {
    if (err instanceof CouponError) return res.status(400).json({ error: err.message });
    if (err instanceof CheckoutError) {
      return res.status(err.status).json({ error: err.message });
    }
    log("error", "createOrder error");
    res.status(500).json({ error: "Failed to place order" });
  }
};

export const listMyOrders = async (req, res) => {
  const { status } = req.query;
  if (status !== undefined && !ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: "Invalid status filter" });
  }
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const where = { userId: req.user.id, ...(status ? { status } : {}) };
    const [total, orders] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        include: orderInclude,
        orderBy: { placedAt: "desc" },
        skip,
        take: limit,
      }),
    ]);
    res.json({
      orders: orders.map((o) => serializeOrder(o)),
      pagination: paginationMeta(total, page, limit),
    });
  } catch (err) {
    log("error", "listMyOrders error");
    res.status(500).json({ error: "Failed to fetch orders" });
  }
};

export const getOrder = async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { ...orderInclude, user: { select: { id: true, email: true, name: true } } },
    });
    // Other customers' orders look like they do not exist.
    if (!order || (order.userId !== req.user.id && req.user.role !== "ADMIN")) {
      return res.status(404).json({ error: "Order not found" });
    }
    res.json({ order: serializeOrder(order, { includeUser: req.user.role === "ADMIN" }) });
  } catch (err) {
    log("error", "getOrder error");
    res.status(500).json({ error: "Failed to fetch order" });
  }
};

// Shared cancel logic (customer + admin). Restores stock and records
// history in one transaction; conditional update prevents double-cancel
// races from restoring stock twice.
export const cancelOrderById = async (orderId, changedById, note) => {
  const cancelled = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw new CheckoutError(404, "Order not found");
    if (["PAID", "REFUND_PENDING", "REFUNDED"].includes(order.paymentStatus))
      throw new CheckoutError(409, "Use the full refund action for a paid order");
    if (!canTransition(order.status, "CANCELLED")) {
      throw new CheckoutError(400, `Order in ${order.status} status cannot be cancelled`);
    }
    const updated = await tx.order.updateMany({
      where: { id: orderId, status: order.status, paymentStatus: order.paymentStatus },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    if (updated.count === 0) {
      throw new CheckoutError(400, "Order status changed, please retry");
    }
    await restoreOrderStock(tx, order);
    await releaseCoupon(tx, order);
    await tx.orderStatusHistory.create({
      data: { orderId, status: "CANCELLED", note, changedById },
    });
    return tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
  });
  await invalidateCatalog();
  return cancelled;
};

export const cancelMyOrder = async (req, res) => {
  try {
    const existing = await prisma.order.findFirst({
      where: { id: req.params.id, userId: req.user.id },
      select: { id: true, paymentStatus: true },
    });
    if (!existing) return res.status(404).json({ error: "Order not found" });
    const order = ["PAID", "REFUND_PENDING", "REFUNDED"].includes(existing.paymentStatus)
      ? await requestRefund(existing.id, req.user, true)
      : await cancelOrderById(existing.id, req.user.id, "Cancelled by customer");
    res.json({ order: serializeOrder(order) });
  } catch (err) {
    if (err instanceof CheckoutError || err instanceof RefundError) {
      return res.status(err.status).json({ error: err.message });
    }
    log("error", "cancelMyOrder error");
    res.status(500).json({ error: "Failed to cancel order" });
  }
};

export { CheckoutError, ORDER_STATUSES };
