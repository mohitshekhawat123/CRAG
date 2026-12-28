import crypto from "crypto";
import Razorpay from "razorpay";

// Razorpay integration behind a small wrapper so the rest of the app
// never talks to the SDK directly and tests can inject a fake.
//
// Env (set by the store owner in Backend/.env, never in chat/repo):
//   RAZORPAY_KEY_ID          public key id (rzp_test_... / rzp_live_...)
//   RAZORPAY_KEY_SECRET      secret, backend only
//   RAZORPAY_WEBHOOK_SECRET  secret for webhook signature checks
//   RAZORPAY_FAKE=true       test-only fake adapter (refused in production)
//
// Without key id + secret, online payments are disabled and COD keeps
// working; checkout answers 503 for online attempts.

export const razorpayConfig = () => ({
  keyId: (process.env.RAZORPAY_KEY_ID || "").trim(),
  keySecret: (process.env.RAZORPAY_KEY_SECRET || "").trim(),
  webhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || "").trim(),
  fake: process.env.RAZORPAY_FAKE === "true",
  production: process.env.NODE_ENV === "production",
});

export const isFakeMode = () => {
  const { fake, production } = razorpayConfig();
  return fake && !production;
};

export const isOnlineEnabled = () => {
  const { keyId, keySecret, fake, production } = razorpayConfig();
  if (fake && production) return false; // fake adapter never runs live
  return Boolean(keyId && keySecret);
};

let fakeCounter = 0;

// Creates a Razorpay order for an exact server-calculated amount.
// Returns { id, amount, currency, receipt } like the real API.
export const createRazorpayOrder = async ({ amountPaise, receipt, notes = {} }) => {
  const { keyId, keySecret } = razorpayConfig();
  if (!isOnlineEnabled()) {
    const err = new Error("Online payments not configured");
    err.status = 503;
    throw err;
  }
  if (isFakeMode()) {
    fakeCounter += 1;
    const digest = crypto
      .createHash("sha256")
      .update(`${receipt}:${amountPaise}:${fakeCounter}`)
      .digest("hex")
      .slice(0, 14);
    return {
      id: `order_fake_${digest}`,
      amount: amountPaise,
      currency: "INR",
      receipt,
      status: "created",
      notes,
    };
  }
  const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
  return client.orders.create({
    amount: amountPaise,
    currency: "INR",
    receipt,
    notes,
  });
};

// Keep both the receipt and gateway idempotency key stable across retries.
export async function refundPayment(paymentId, amount, orderId) {
  const receipt = "refund_" + orderId;
  if (isFakeMode()) return { id: "rfnd_fake_" + orderId, amount, payment_id: paymentId };
  const { keyId, keySecret } = razorpayConfig();
  const response = await fetch("https://api.razorpay.com/v1/payments/" +
    encodeURIComponent(paymentId) + "/refund", {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(keyId + ":" + keySecret).toString("base64"),
      "Content-Type": "application/json",
      "X-Refund-Idempotency": receipt,
    },
    body: JSON.stringify({ amount, receipt }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Refund submission failed");
  return response.json();
}

const timingSafeHexEqual = (expectedHex, provided) => {
  if (!provided || typeof provided !== "string") return false;
  const expected = Buffer.from(expectedHex, "utf8");
  const actual = Buffer.from(provided.trim(), "utf8");
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
};

// Checkout success signature: HMAC_SHA256(order_id + "|" + payment_id)
// signed with the key secret (Razorpay docs: verify payment signature).
export const verifyCheckoutSignature = ({ razorpayOrderId, razorpayPaymentId, signature }) => {
  const { keySecret } = razorpayConfig();
  if (!keySecret) return false;
  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");
  return timingSafeHexEqual(expected, signature);
};

// Webhook signature: HMAC_SHA256(raw request body) signed with the
// webhook secret. Must run on the exact raw bytes, before JSON parsing.
export const verifyWebhookSignature = (rawBody, signature) => {
  const { webhookSecret } = razorpayConfig();
  if (!webhookSecret || !rawBody) return false;
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");
  return timingSafeHexEqual(expected, signature);
};
