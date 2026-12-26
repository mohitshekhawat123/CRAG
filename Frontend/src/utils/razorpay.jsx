import { apiJson } from "./ordersApi.jsx";

// Loads Razorpay Checkout.js once and opens the payment modal with
// server-provided key id / amount / Razorpay order id. On success the
// signature is verified by our backend before resolving — the modal
// callback alone is never trusted as proof of payment.
let scriptPromise = null;

const loadCheckoutScript = () => {
  if (window.Razorpay) return Promise.resolve(true);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  }
  return scriptPromise;
};

// payment: { keyId, razorpayOrderId, amountPaise, currency, orderNumber }
// Resolves with the verified order; rejects with Error on dismiss,
// payment failure, or verification failure (order stays unpaid and can
// be retried from My Orders until its payment window expires).
export async function openRazorpayCheckout({ payment, orderId, user }) {
  const loaded = await loadCheckoutScript();
  if (!loaded) throw new Error("Could not load the payment window. Check your connection and retry.");

  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: payment.keyId,
      amount: payment.amountPaise,
      currency: payment.currency || "INR",
      name: "CRAG",
      description: `Order ${payment.orderNumber}`,
      order_id: payment.razorpayOrderId,
      prefill: {
        name: user?.name || "",
        email: user?.email || "",
      },
      theme: { color: "#111111" },
      modal: {
        ondismiss: () =>
          reject(new Error("Payment window closed. Your order is saved — pay from My Orders within 30 minutes.")),
      },
      handler: async (response) => {
        try {
          const data = await apiJson("/api/payments/verify", {
            method: "POST",
            body: JSON.stringify({
              orderId,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }),
          });
          resolve(data.order);
        } catch (err) {
          reject(
            new Error(
              `Payment verification failed (${err.message}). If money was deducted, it will be confirmed automatically or refunded by Razorpay.`
            )
          );
        }
      },
    });
    rzp.on("payment.failed", (response) => {
      reject(
        new Error(
          response?.error?.description ||
            "Payment failed. Your order is saved — retry from My Orders."
        )
      );
    });
    rzp.open();
  });
}
