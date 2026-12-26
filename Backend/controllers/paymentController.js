import { isOnlineEnabled, razorpayConfig } from "../lib/razorpay.js";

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
