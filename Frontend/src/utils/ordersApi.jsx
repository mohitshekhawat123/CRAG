import customFetch from "./api";

// Shipping rule mirrors the server (Backend/lib/orders.js): free at or
// above ₹999, else ₹79. The server recalculates everything at checkout,
// so this is display-only.
export const FREE_SHIPPING_THRESHOLD = 999;
export const SHIPPING_FEE = 79;
export const shippingFor = (subtotal) =>
  subtotal >= FREE_SHIPPING_THRESHOLD || subtotal === 0 ? 0 : SHIPPING_FEE;

export const formatRupees = (value) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export const STATUS_STYLES = {
  PENDING: "bg-amber-100 text-amber-800",
  CONFIRMED: "bg-blue-100 text-blue-800",
  SHIPPED: "bg-purple-100 text-purple-800",
  DELIVERED: "bg-green-100 text-green-800",
  REFUNDED: "bg-indigo-100 text-indigo-800",
  CANCELLED: "bg-red-100 text-red-700",
};

export const StatusBadge = ({ status }) => (
  <span
    className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ${STATUS_STYLES[status] ?? "bg-gray-100 text-gray-700"}`}
  >
    {status}
  </span>
);

export async function apiJson(path, options = {}) {
  const res = await customFetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.order = data.order;
    throw error;
  }
  return data;
}
