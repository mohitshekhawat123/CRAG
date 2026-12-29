import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, MapPin } from "lucide-react";
import { apiJson, formatRupees, StatusBadge } from "../../utils/ordersApi.jsx";
import { openRazorpayCheckout } from "../../utils/razorpay.jsx";
import { useAuth } from "../../context/AuthContext";

const OrderDetail = () => {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [paying, setPaying] = useState(false);
  const { user } = useAuth();

  const load = useCallback(async () => {
    try {
      const data = await apiJson(`/api/orders/${id}`);
      setOrder(data.order);
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const cancel = async () => {
    if (!window.confirm(order.paymentStatus === "PAID" ? "Cancel and request a full refund?" : "Cancel this order?")) return;
    setCancelling(true);
    try {
      const data = await apiJson(`/api/orders/${id}/cancel`, { method: "POST" });
      setOrder(data.order);
    } catch (err) {
      setError(err.message);
    } finally {
      setCancelling(false);
    }
  };

  const payNow = async () => {
    if (paying) return;
    setPaying(true);
    setError("");
    try {
      const data = await apiJson(`/api/orders/${id}/payment/retry`, { method: "POST" });
      const verified = await openRazorpayCheckout({
        payment: data.payment,
        orderId: id,
        user,
      });
      setOrder(verified);
    } catch (err) {
      setError(err.message);
      load();
    } finally {
      setPaying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-[#111111]" />
      </div>
    );
  }
  if (!order) {
    return (
      <div className="min-h-[60vh] bg-[#f8f8f8] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-10 text-center">
          <p className="text-lg font-bold text-[#111111] mb-4">{error || "Order not found"}</p>
          <Link to="/orders" className="font-bold text-[#111111] underline">Back to my orders</Link>
        </div>
      </div>
    );
  }

  const addr = order.shippingAddress || {};
  const canCancel =
    ["PENDING", "CONFIRMED"].includes(order.status) &&
    order.paymentStatus !== "REFUND_PENDING";
  const canPay =
    order.paymentMethod === "RAZORPAY" &&
    order.status === "PENDING" &&
    order.paymentStatus === "PENDING";

  return (
    <div className="min-h-screen bg-[#f8f8f8] py-12 md:py-16">
      <div className="container mx-auto px-4 md:px-8 max-w-5xl">
        <Link to="/orders" className="inline-flex items-center gap-2 text-sm font-bold text-[#111111] mb-6 hover:underline">
          <ArrowLeft className="w-4 h-4" /> My Orders
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-[#111111]">
              {order.orderNumber}
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Placed {new Date(order.placedAt).toLocaleString("en-IN")} •{" "}
              {order.paymentMethod === "RAZORPAY" ? "Online payment" : "Cash on Delivery"} •{" "}
              {order.paymentStatus === "REFUND_PENDING" ? "Full refund pending" : order.paymentStatus}
            </p>
          </div>
          <StatusBadge status={order.status} />
        </div>

        {error && (
          <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600 mb-6">
            {error}
          </p>
        )}

        <div className="grid gap-6 lg:grid-cols-[62%_38%] items-start">
          <div className="space-y-6">
            <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
              <h2 className="text-lg font-bold text-[#111111] mb-4">Items</h2>
              <ul className="divide-y divide-gray-100">
                {order.items.map((item) => (
                  <li key={item.id} className="flex gap-4 py-4 first:pt-0 last:pb-0">
                    {item.image ? (
                      <img src={item.image} alt={item.productName} className="h-16 w-16 rounded-xl object-cover bg-[#f8f8f8]" />
                    ) : (
                      <div className="h-16 w-16 rounded-xl bg-[#f8f8f8]" />
                    )}
                    <div className="flex-1">
                      <p className="font-bold text-[#111111] text-sm">{item.productName}</p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        SKU {item.sku}
                        {item.attributes?.size ? ` • Size ${item.attributes.size}` : ""}
                        {item.attributes?.color ? ` • ${item.attributes.color}` : ""}
                      </p>
                      <p className="text-sm text-[#6b7280] mt-1">
                        {formatRupees(item.unitPrice)} × {item.quantity}
                      </p>
                    </div>
                    <p className="font-bold text-[#111111] text-sm">{formatRupees(item.lineTotal)}</p>
                  </li>
                ))}
              </ul>
              <div className="border-t border-gray-100 mt-4 pt-4 space-y-2 text-sm">
                <p className="flex justify-between"><span className="text-[#6b7280]">Subtotal</span><span className="font-semibold">{formatRupees(order.subtotal)}</span></p>
                {order.couponCode && <p className="flex justify-between gap-2 break-all text-green-800"><span>Discount ({order.couponCode})</span><span>−{formatRupees(order.discountPaise / 100)}</span></p>}
                <p className="flex justify-between"><span className="text-[#6b7280]">Shipping</span><span className="font-semibold">{order.shipping === 0 ? "Free" : formatRupees(order.shipping)}</span></p>
                <p className="flex justify-between text-base font-black text-[#111111]"><span>Total</span><span>{formatRupees(order.total)}</span></p>
                <p className="text-xs text-gray-400">Prices include taxes.</p>
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
              <h2 className="flex items-center gap-2 text-lg font-bold text-[#111111] mb-3">
                <MapPin className="w-5 h-5" /> Delivery address
              </h2>
              <p className="text-sm text-[#6b7280]">
                <span className="font-bold text-[#111111]">{addr.fullName}</span><br />
                {addr.line1}{addr.line2 ? `, ${addr.line2}` : ""}<br />
                {addr.city}, {addr.state} — {addr.pincode}, {addr.country}<br />
                Phone: {addr.phone}
              </p>
            </section>
          </div>

          <aside className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
            <h2 className="text-lg font-bold text-[#111111] mb-5">Order timeline</h2>
            <ol className="relative border-l-2 border-gray-100 ml-2 space-y-5">
              {order.history.map((h) => (
                <li key={h.id} className="pl-5 relative">
                  <span className="absolute -left-[7px] top-1 h-3 w-3 rounded-full bg-[#111111]" />
                  <StatusBadge status={h.status} />
                  {h.note && <p className="text-sm text-[#6b7280] mt-1.5">{h.note}</p>}
                  <p className="text-xs text-gray-400 mt-0.5">
                    {new Date(h.createdAt).toLocaleString("en-IN")}
                  </p>
                </li>
              ))}
            </ol>
            {canPay && (
              <div className="mt-8">
                <button
                  onClick={payNow}
                  disabled={paying}
                  className="w-full rounded-xl bg-[#111111] py-3.5 text-sm font-bold text-white hover:bg-black/90 disabled:opacity-50"
                >
                  {paying ? "Opening payment…" : `Pay now • ${formatRupees(order.total)}`}
                </button>
                {order.paymentExpiresAt && (
                  <p className="mt-2 text-center text-xs text-gray-400">
                    Stock reserved until{" "}
                    {new Date(order.paymentExpiresAt).toLocaleTimeString("en-IN")}
                  </p>
                )}
              </div>
            )}
            {canCancel && (
              <button
                onClick={cancel}
                disabled={cancelling}
                className="mt-8 w-full rounded-xl border border-red-200 py-3.5 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                {cancelling ? "Cancelling…" : order.paymentStatus === "PAID" ? "Cancel and request refund" : "Cancel order"}
              </button>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};

export default OrderDetail;
