import crypto from "crypto";

// Phase 4 money rules. All amounts are integer paise, always calculated
// on the server — frontend totals/prices are never trusted. Prices
// include tax; there is no separate tax line.
export const FREE_SHIPPING_THRESHOLD_PAISE = 99900; // ₹999
export const SHIPPING_FEE_PAISE = 7900; // ₹79

export const shippingForSubtotal = (subtotalPaise) =>
  subtotalPaise >= FREE_SHIPPING_THRESHOLD_PAISE ? 0 : SHIPPING_FEE_PAISE;

// Valid order status transitions. CANCELLED is only reachable before
// shipping; DELIVERED and CANCELLED are terminal.
export const ORDER_TRANSITIONS = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const canTransition = (from, to) =>
  (ORDER_TRANSITIONS[from] ?? []).includes(to);

export const generateOrderNumber = () => {
  const now = new Date();
  const ymd = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `CRAG-${ymd}-${suffix}`;
};

// Shared address validation for the address book and inline checkout
// addresses. Returns { error } or { value } with trimmed fields.
export const validateAddressInput = (input = {}) => {
  const value = {
    fullName: String(input.fullName ?? "").trim(),
    phone: String(input.phone ?? "").replace(/[\s-]/g, "").replace(/^\+91/, ""),
    line1: String(input.line1 ?? "").trim(),
    line2: String(input.line2 ?? "").trim() || null,
    city: String(input.city ?? "").trim(),
    state: String(input.state ?? "").trim(),
    pincode: String(input.pincode ?? "").trim(),
    country: String(input.country ?? "India").trim() || "India",
  };
  if (value.fullName.length < 2) return { error: "Full name is required" };
  if (!/^[6-9]\d{9}$/.test(value.phone)) {
    return { error: "Phone must be a valid 10-digit Indian mobile number" };
  }
  if (!value.line1) return { error: "Address line 1 is required" };
  if (!value.city) return { error: "City is required" };
  if (!value.state) return { error: "State is required" };
  if (!/^\d{6}$/.test(value.pincode)) {
    return { error: "Pincode must be 6 digits" };
  }
  return { value };
};

export const serializeAddress = (a) => ({
  id: a.id,
  fullName: a.fullName,
  phone: a.phone,
  line1: a.line1,
  line2: a.line2,
  city: a.city,
  state: a.state,
  pincode: a.pincode,
  country: a.country,
  isDefault: a.isDefault,
  createdAt: a.createdAt,
  updatedAt: a.updatedAt,
});

export const orderInclude = {
  items: { orderBy: { createdAt: "asc" } },
  history: { orderBy: { createdAt: "asc" } },
  payments: { orderBy: { createdAt: "desc" } },
};

export const serializePayment = (payment) => ({
  id: payment.id,
  provider: payment.provider,
  providerOrderId: payment.providerOrderId,
  providerPaymentId: payment.providerPaymentId,
  amountPaise: payment.amountPaise,
  amount: payment.amountPaise / 100,
  currency: payment.currency,
  status: payment.status,
  method: payment.method,
  createdAt: payment.createdAt,
  updatedAt: payment.updatedAt,
});

export const serializeOrder = (order, { includeUser = false } = {}) => ({
  id: order.id,
  orderNumber: order.orderNumber,
  status: order.status,
  paymentMethod: order.paymentMethod,
  paymentStatus: order.paymentStatus,
  refundId: order.refundId,
  refundRequestedAt: order.refundRequestedAt,
  couponCode: order.couponCode,
  discountPaise: order.discountPaise,
  subtotalPaise: order.subtotalPaise,
  shippingPaise: order.shippingPaise,
  totalPaise: order.totalPaise,
  subtotal: order.subtotalPaise / 100,
  shipping: order.shippingPaise / 100,
  total: order.totalPaise / 100,
  shippingAddress: order.shippingAddress,
  paymentExpiresAt: order.paymentExpiresAt ?? null,
  placedAt: order.placedAt,
  deliveredAt: order.deliveredAt,
  cancelledAt: order.cancelledAt,
  createdAt: order.createdAt,
  updatedAt: order.updatedAt,
  ...(includeUser && order.user
    ? { user: { id: order.user.id, email: order.user.email, name: order.user.name } }
    : {}),
  items: (order.items ?? []).map((item) => ({
    id: item.id,
    productId: item.productId,
    variantId: item.variantId,
    productName: item.productName,
    sku: item.sku,
    image: item.image,
    attributes: item.attributes,
    unitPricePaise: item.unitPricePaise,
    unitPrice: item.unitPricePaise / 100,
    quantity: item.quantity,
    lineTotalPaise: item.lineTotalPaise,
    lineTotal: item.lineTotalPaise / 100,
  })),
  payments: (order.payments ?? []).map(serializePayment),
  history: (order.history ?? []).map((h) => ({
    id: h.id,
    status: h.status,
    note: h.note,
    createdAt: h.createdAt,
  })),
});

// Restore stock for a cancelled order inside the caller's transaction.
// Variants deleted since checkout (variantId null) are skipped.
export const restoreOrderStock = async (tx, order) => {
  for (const item of order.items ?? []) {
    if (!item.variantId) continue;
    await tx.productVariant.updateMany({
      where: { id: item.variantId },
      data: { stock: { increment: item.quantity } },
    });
  }
};
