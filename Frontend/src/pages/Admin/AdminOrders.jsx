import React, { useCallback, useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { adminFetch, formatRupees } from "./adminApi";
import { StatusBadge } from "../../utils/ordersApi.jsx";

const STATUSES = ["", "PENDING", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED"];
// Mirrors server transition rules; server still validates every change.
const NEXT_ACTIONS = {
  PENDING: [["CONFIRMED", "Confirm"], ["CANCELLED", "Cancel order"]],
  CONFIRMED: [["SHIPPED", "Mark shipped"], ["CANCELLED", "Cancel order"]],
  SHIPPED: [["DELIVERED", "Mark delivered"]],
  DELIVERED: [],
  CANCELLED: [],
};

const AdminOrders = () => {
  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, limit: 20 });
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      const data = await adminFetch(`/api/admin/orders?${params}`);
      setOrders(data.orders || []);
      setPagination(data.pagination);
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [q, status, page]);

  useEffect(() => { load(); }, [load]);

  const openDetail = async (order) => {
    try {
      const data = await adminFetch(`/api/admin/orders/${order.id}`);
      setSelected(data.order);
    } catch (err) {
      setError(err.message);
    }
  };

  const changeStatus = async (next) => {
    if (!selected || acting) return;
    if (next === "CANCELLED" && !window.confirm("Cancel this order? Stock will be restored.")) return;
    setActing(true);
    try {
      const data = await adminFetch(`/api/admin/orders/${selected.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      setSelected(data.order);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setActing(false);
    }
  };

  const changePayment = async (paymentStatus) => {
    if (!selected || acting) return;
    setActing(true);
    try {
      const data = await adminFetch(`/api/admin/orders/${selected.id}/payment`, {
        method: "PATCH",
        body: JSON.stringify({ paymentStatus }),
      });
      setSelected(data.order);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setActing(false);
    }
  };

  const refund = async () => {
    const manual = selected.paymentMethod === "COD";
    const amount = formatRupees(selected.totalPaise);
    if (!window.confirm(manual ? `Confirm you returned ${amount} manually?` : `Refund ${amount} via Razorpay?`)) return;
    setActing(true);
    try {
      const data = await adminFetch(`/api/admin/orders/${selected.id}/refund`, { method: "POST" });
      setSelected(data.order);
      await load();
    } catch (err) {
      window.alert(err.message);
      await openDetail(selected);
    } finally { setActing(false); }
  };

  const addr = selected?.shippingAddress || {};

  return (
    <div>
      <h1 className="text-3xl font-extrabold tracking-tight text-[#111111]">Orders</h1>
      <p className="mt-1 text-sm text-gray-500">
        Fulfil COD and online orders: confirm, ship, deliver. COD delivery marks payment as paid; online orders confirm automatically on payment.
      </p>

      <div className="mt-6 flex flex-wrap gap-3">
        <label className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            aria-label="Find orders"
            placeholder="Search order number or customer email…"
            className="w-full rounded-xl border border-gray-200 bg-white py-3 pl-10 pr-4 text-sm font-medium outline-none focus:border-[#111111]"
          />
        </label>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-bold outline-none focus:border-[#111111]"
        >
          {STATUSES.map((s) => (
            <option key={s || "ALL"} value={s}>{s || "All statuses"}</option>
          ))}
        </select>
      </div>

      {error && (
        <p className="mt-5 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">{error}</p>
      )}

      <div className="mt-6 overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-xs uppercase tracking-widest text-gray-400">
              <th className="px-5 py-4 font-bold">Order</th>
              <th className="px-5 py-4 font-bold">Customer</th>
              <th className="px-5 py-4 font-bold">Items</th>
              <th className="px-5 py-4 font-bold">Total</th>
              <th className="px-5 py-4 font-bold">Payment</th>
              <th className="px-5 py-4 font-bold">Status</th>
              <th className="px-5 py-4 font-bold">Placed</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="px-5 py-10 text-center text-gray-400">Loading orders…</td></tr>
            ) : orders.length === 0 ? (
              <tr><td colSpan={7} className="px-5 py-10 text-center text-gray-400">No orders found.</td></tr>
            ) : orders.map((order) => (
              <tr
                key={order.id}
                onClick={() => openDetail(order)}
                tabIndex={0}
                onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openDetail(order);
                  }
                }}
                className="cursor-pointer border-b border-gray-50 hover:bg-[#f8f8f8]"
              >
                <td className="px-5 py-4 font-extrabold text-[#111111]">{order.orderNumber}</td>
                <td className="px-5 py-4 text-gray-600">{order.user?.email}</td>
                <td className="px-5 py-4 text-gray-600">
                  {order.items.reduce((n, i) => n + i.quantity, 0)}
                </td>
                <td className="px-5 py-4 font-bold text-[#111111]">{formatRupees(order.totalPaise)}</td>
                <td className="px-5 py-4 text-gray-600">{order.paymentMethod === "RAZORPAY" ? "Online" : "COD"} • {order.paymentStatus}</td>
                <td className="px-5 py-4"><StatusBadge status={order.status} /></td>
                <td className="px-5 py-4 text-gray-500">
                  {new Date(order.placedAt).toLocaleDateString("en-IN")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pagination && pagination.totalPages > 1 && (
        <div className="mt-5 flex items-center justify-between text-sm font-bold">
          <button
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-gray-500">Page {pagination.page} of {pagination.totalPages}</span>
          <button
            disabled={page >= pagination.totalPages}
            onClick={() => setPage(page + 1)}
            className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}

      {/* Detail drawer */}
      {selected && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/50" onClick={() => setSelected(null)} />
          <aside className="absolute right-0 top-0 h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold text-[#111111]">{selected.orderNumber}</h2>
                <p className="text-xs text-gray-400 mt-1">
                  {selected.user?.name ? `${selected.user.name} • ` : ""}{selected.user?.email}
                </p>
              </div>
              <button onClick={() => setSelected(null)} aria-label="Close" className="rounded-xl border border-gray-200 p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <StatusBadge status={selected.status} />
              <span className="text-xs font-bold text-gray-500">{selected.paymentMethod === "RAZORPAY" ? "Online" : "COD"} • {selected.paymentStatus}</span>
            </div>

            <h3 className="mt-6 text-sm font-extrabold uppercase tracking-widest text-gray-400">Items</h3>
            <ul className="mt-3 space-y-3">
              {selected.items.map((item) => (
                <li key={item.id} className="flex justify-between gap-3 text-sm">
                  <span>
                    <span className="font-bold text-[#111111]">{item.productName}</span>
                    <span className="block text-xs text-gray-400">
                      SKU {item.sku} • {formatRupees(item.unitPricePaise)} × {item.quantity}
                    </span>
                  </span>
                  <span className="font-bold">{formatRupees(item.lineTotalPaise)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 space-y-1.5 border-t border-gray-100 pt-4 text-sm">
              <p className="flex justify-between"><span className="text-gray-500">Subtotal</span><span className="font-semibold">{formatRupees(selected.subtotalPaise)}</span></p>
              {selected.couponCode && <p className="flex justify-between gap-2 break-all text-green-800"><span>Discount ({selected.couponCode})</span><span>−{formatRupees(selected.discountPaise)}</span></p>}
              <p className="flex justify-between"><span className="text-gray-500">Shipping</span><span className="font-semibold">{selected.shippingPaise === 0 ? "Free" : formatRupees(selected.shippingPaise)}</span></p>
              <p className="flex justify-between text-base font-black"><span>Total</span><span>{formatRupees(selected.totalPaise)}</span></p>
            </div>

            {(selected.payments ?? []).length > 0 && (
              <>
                <h3 className="mt-6 text-sm font-extrabold uppercase tracking-widest text-gray-400">Payments</h3>
                <ul className="mt-3 space-y-3">
                  {selected.payments.map((pay) => (
                    <li key={pay.id} className="rounded-xl border border-gray-100 bg-[#f8f8f8] p-3 text-xs text-gray-600">
                      <span className="font-bold text-[#111111]">
                        {pay.provider} • {pay.status}
                        {pay.method ? ` • ${pay.method}` : ""}
                      </span>
                      <span className="block mt-1 break-all">Order: {pay.providerOrderId}</span>
                      {pay.providerPaymentId && (
                        <span className="block break-all">Payment: {pay.providerPaymentId}</span>
                      )}
                      <span className="block mt-1">
                        {formatRupees(pay.amountPaise)} • {new Date(pay.createdAt).toLocaleString("en-IN")}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h3 className="mt-6 text-sm font-extrabold uppercase tracking-widest text-gray-400">Deliver to</h3>
            <p className="mt-2 text-sm text-gray-600">
              <span className="font-bold text-[#111111]">{addr.fullName}</span><br />
              {addr.line1}{addr.line2 ? `, ${addr.line2}` : ""}<br />
              {addr.city}, {addr.state} — {addr.pincode}, {addr.country}<br />
              Phone: {addr.phone}
            </p>

            <h3 className="mt-6 text-sm font-extrabold uppercase tracking-widest text-gray-400">Timeline</h3>
            <ol className="mt-3 space-y-3">
              {selected.history.map((h) => (
                <li key={h.id} className="text-sm">
                  <StatusBadge status={h.status} />
                  {h.note && <span className="ml-2 text-gray-500">{h.note}</span>}
                  <span className="block text-xs text-gray-400 mt-0.5">
                    {new Date(h.createdAt).toLocaleString("en-IN")}
                  </span>
                </li>
              ))}
            </ol>

            <div className="mt-8 space-y-3">
              {selected.paymentStatus === "REFUND_PENDING" && (
                <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">
                  {selected.paymentMethod === "COD" ? "Return the money manually before marking refunded." :
                    selected.refundId ? "Refund submitted. Waiting for Razorpay confirmation." : "Submission pending. Check Razorpay before retrying after 30 seconds."}
                </p>
              )}
              {(selected.paymentStatus === "PAID" || (selected.paymentStatus === "REFUND_PENDING" && !selected.refundId)) &&
                <button disabled={acting} onClick={refund} className="w-full rounded-xl border border-red-300 py-3 font-bold text-red-700">
                  {selected.paymentMethod === "COD" ? "Mark manually refunded" : "Refund full amount"}
                </button>}
              {selected.paymentStatus !== "REFUND_PENDING" && (NEXT_ACTIONS[selected.status] ?? [])
                .filter(([next]) => next === "CANCELLED" ? selected.paymentStatus !== "PAID" :
                  selected.paymentMethod === "COD" || selected.paymentStatus === "PAID").map(([next, label]) => (
                <button
                  key={next}
                  disabled={acting}
                  onClick={() => changeStatus(next)}
                  className={`w-full rounded-xl py-3.5 text-sm font-bold disabled:opacity-50 ${
                    next === "CANCELLED"
                      ? "border border-red-200 text-red-600 hover:bg-red-50"
                      : "bg-[#111111] text-white hover:bg-black/90"
                  }`}
                >
                  {label}
                </button>
              ))}
              {selected.paymentMethod === "COD" && ["PENDING", "FAILED"].includes(selected.paymentStatus) &&
              selected.status !== "CANCELLED" && <label className="block">
                <span className="mb-1.5 block text-xs font-bold uppercase tracking-widest text-gray-400">
                  Payment status
                </span>
                <select
                  value={selected.paymentStatus}
                  disabled={acting}
                  onChange={(e) => changePayment(e.target.value)}
                  className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-bold outline-none focus:border-[#111111]"
                >
                  {["PENDING", "PAID", "FAILED"].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

export default AdminOrders;
