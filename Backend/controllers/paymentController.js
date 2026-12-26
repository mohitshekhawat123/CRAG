import prisma from "../lib/prisma.js";
import { serializeOrder } from "../lib/orders.js";
import { confirmPaidOrder } from "../lib/payments.js";
import {
  isOnlineEnabled,
  razorpayConfig,
  verifyCheckoutSignature,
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
    console.error("verifyPayment error:", err.message);
    res.status(500).json({ error: "Failed to verify payment" });
  }
};
