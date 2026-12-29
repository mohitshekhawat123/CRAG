import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Banknote, CheckCircle2, CreditCard, MapPin, Plus, ShieldCheck, Truck } from "lucide-react";
import { useCart } from "../../context/CartContext";
import {
  apiJson,
  formatRupees,
  shippingFor,
  FREE_SHIPPING_THRESHOLD,
} from "../../utils/ordersApi.jsx";
import { openRazorpayCheckout } from "../../utils/razorpay.jsx";
import { useAuth } from "../../context/AuthContext";

const EMPTY_FORM = {
  fullName: "", phone: "", line1: "", line2: "",
  city: "", state: "", pincode: "", country: "India",
};

const inputCls =
  "w-full rounded-xl border border-gray-200 bg-[#f8f8f8] px-4 py-3 text-sm font-medium text-[#111111] outline-none focus:border-[#111111]";

// Checkout: pick a saved address or add a new one, pay COD or online
// via Razorpay (UPI/cards/netbanking) when the server enables it.
// Totals shown here are display-only; the server recalculates from the
// cart in paise. One Idempotency-Key per checkout attempt makes double
// clicks / retries safe.
const Checkout = () => {
  const { cartItems, cartSubtotal, clearCart } = useCart();
  const { user } = useAuth();
  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saveAddress, setSaveAddress] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  const [placedOrder, setPlacedOrder] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("COD");
  const [onlineEnabled, setOnlineEnabled] = useState(false);
  const [params, setParams] = useSearchParams();
  const orderId = params.get("order");
  const order = placedOrder?.id === orderId ? placedOrder : null;
  const pending = orderId && (!order || (order.paymentMethod === "RAZORPAY" &&
    order.paymentStatus === "PENDING" && order.status === "PENDING"));
  const idempotencyKeyRef = useRef(crypto.randomUUID());

  const shipping = shippingFor(cartSubtotal);
  const [code, setCode] = useState("");
  const [coupon, setCoupon] = useState(null);
  const [couponError, setCouponError] = useState("");
  const [checking, setChecking] = useState(false);
  const subtotalPaise = Math.round(cartSubtotal * 100);
  const applied = coupon?.subtotalPaise === subtotalPaise ? coupon : null;
  const total = (subtotalPaise + shipping * 100 - (applied?.discountPaise || 0)) / 100;

  async function applyCoupon() {
    setChecking(true);
    setCouponError("");
    try {
      const result = await apiJson("/api/orders/coupon", {
        method: "POST", body: JSON.stringify({ couponCode: code }),
      });
      setCoupon(result);
      setCode(result.couponCode);
    } catch (err) { setCouponError(err.message); }
    finally { setChecking(false); }
  }
  const awayFromFree = FREE_SHIPPING_THRESHOLD - cartSubtotal;

  useEffect(() => {
    apiJson("/api/payments/config")
      .then((cfg) => setOnlineEnabled(Boolean(cfg.onlineEnabled)))
      .catch(() => setOnlineEnabled(false));
    (async () => {
      try {
        const data = await apiJson("/api/addresses");
        setAddresses(data.addresses || []);
        const def = (data.addresses || []).find((a) => a.isDefault) || data.addresses?.[0];
        if (def) setSelectedAddressId(def.id);
        else setShowForm(true);
      } catch {
        setShowForm(true);
      }
    })();
  }, []);

  // Recover from a missed callback, delayed webhook or a page reload.
  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer;
    let attempts = 0;
    const check = async () => {
      try {
        const data = await apiJson(`/api/orders/${encodeURIComponent(orderId)}`);
        if (!stopped && data.order?.id === orderId) setPlacedOrder(data.order);
      } catch {
        if (!stopped) setError("Could not refresh payment status. Check My Orders before paying again.");
      }
      if (!stopped && ++attempts < 20) timer = setTimeout(check, 3000);
    };
    check();
    return () => { stopped = true; clearTimeout(timer); };
  }, [orderId, pending, placing]);

  const showOrder = (saved) => {
    setPlacedOrder(saved);
    setParams({ order: saved.id }, { replace: true });
    clearCart();
    window.scrollTo(0, 0);
  };

  const placeOrder = async () => {
    if (placing || checking) return;
    if (code.trim() && !applied) return setCouponError("Apply or clear the code before placing your order.");
    setError("");
    if (!showForm && !selectedAddressId) {
      setError("Please select or add a delivery address.");
      return;
    }
    setPlacing(true);
    try {
      const body = showForm
        ? { address: form, saveAddress, paymentMethod }
        : { addressId: selectedAddressId, paymentMethod };
      if (applied) body.couponCode = applied.couponCode;
      const data = await apiJson("/api/orders", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKeyRef.current },
        body: JSON.stringify(body),
      });
      showOrder(data.order);
      if (data.payment && data.order.paymentStatus !== "PAID") {
        const verified = await openRazorpayCheckout({
          payment: data.payment,
          orderId: data.order.id,
          user,
        });
        setPlacedOrder(verified);
      }
    } catch (err) {
      if (err.order?.id) showOrder(err.order);
      setError(err.message);
      // A failed attempt may still have created the order server-side;
      // keeping the same key makes the retry return that order instead
      // of duplicating it. Only rotate the key for validation errors
      // the user must fix with different input.
      if (/address|phone|pincode|name|city|state/i.test(err.message)) {
        idempotencyKeyRef.current = crypto.randomUUID();
      }
    } finally {
      setPlacing(false);
    }
  };

  const refund = ["REFUNDED", "REFUND_PENDING"].includes(order?.paymentStatus);
  if (refund || pending || order?.status === "CANCELLED") {
    return (
      <div className="min-h-[70vh] bg-[#f8f8f8] flex items-center justify-center p-4">
        <div className="bg-white max-w-lg w-full rounded-3xl p-10 text-center shadow-sm" role="status">
          <h1 className="text-2xl font-bold mb-3">
            {refund ? (order.paymentStatus === "REFUNDED" ? "Refund processed" : "Refund pending") :
              order?.status === "CANCELLED" ? "Order cancelled" : order ? "Payment pending" : "Checking order status"}
          </h1>
          {order && <p className="mb-4">Order {order.orderNumber} · {formatRupees(order.total)}</p>}
          {error && <p className="mb-4 text-sm text-amber-800">{error}</p>}
          <Link className="font-bold underline" to={order ? `/orders/${order.id}` : "/orders"}>
            {order ? "View order and payment status" : "My orders"}
          </Link>
        </div>
      </div>
    );
  }

  if (order) {
    return (
      <div className="min-h-[70vh] bg-[#f8f8f8] flex items-center justify-center p-4">
        <div className="bg-white max-w-lg w-full rounded-3xl p-10 text-center shadow-sm border border-gray-100">
          <CheckCircle2 className="w-16 h-16 text-green-500 mx-auto mb-6" />
          <h1 className="text-3xl font-extrabold tracking-tight text-[#111111] mb-3">
            Order placed!
          </h1>
          <p className="text-[#6b7280] mb-2">
            Order number{" "}
            <span className="font-bold text-[#111111]">{placedOrder.orderNumber}</span>
          </p>
          <p className="text-[#6b7280] mb-8">
            {placedOrder.paymentStatus === "PAID"
              ? `Paid online — ${formatRupees(placedOrder.total)}. We will confirm and ship your order soon.`
              : `Pay ${formatRupees(placedOrder.total)} in cash when your order arrives.`}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              to={`/orders/${placedOrder.id}`}
              className="rounded-xl bg-[#111111] px-6 py-3.5 text-sm font-bold text-white hover:bg-black/90"
            >
              Track your order
            </Link>
            <Link
              to="/products"
              className="rounded-xl border border-gray-200 px-6 py-3.5 text-sm font-bold text-[#111111] hover:bg-[#f8f8f8]"
            >
              Continue shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (cartItems.length === 0) {
    return (
      <div className="min-h-[70vh] bg-[#f8f8f8] flex items-center justify-center p-4">
        <div className="bg-white max-w-lg w-full rounded-3xl p-10 text-center shadow-sm border border-gray-100">
          <h1 className="text-3xl font-extrabold tracking-tight text-[#111111] mb-4">
            Your cart is empty
          </h1>
          <p className="text-[#6b7280] mb-8">Add something to your cart before checking out.</p>
          <Link
            to="/products"
            className="inline-block rounded-xl bg-[#111111] px-8 py-3.5 text-sm font-bold text-white hover:bg-black/90"
          >
            Start shopping
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="checkout min-h-screen bg-[#f8f8f8] py-8 md:py-16">
      <div className="container mx-auto px-4 md:px-8 max-w-6xl">
        <h1 className="text-3xl md:text-4xl font-extrabold text-[#111111] mb-10 tracking-tight">
          Checkout
        </h1>
        <div className="flex flex-col lg:flex-row gap-8 items-start">
          <div className="w-full lg:w-[62%] space-y-6">
            {/* Delivery address */}
            <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
              <h2 className="flex items-center gap-2 text-xl font-bold text-[#111111] mb-5">
                <MapPin className="w-5 h-5" /> Delivery address
              </h2>
              {!showForm && (
                <div className="space-y-3">
                  {addresses.map((a) => (
                    <label
                      key={a.id}
                      className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition ${
                        selectedAddressId === a.id
                          ? "border-[#111111] bg-[#f8f8f8]"
                          : "border-gray-200 hover:border-gray-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="address"
                        checked={selectedAddressId === a.id}
                        onChange={() => setSelectedAddressId(a.id)}
                        className="mt-1 accent-black"
                      />
                      <span className="text-sm">
                        <span className="font-bold text-[#111111]">{a.fullName}</span>
                        {a.isDefault && (
                          <span className="ml-2 rounded-full bg-[#111111] px-2 py-0.5 text-[10px] font-bold text-white">
                            DEFAULT
                          </span>
                        )}
                        <span className="block text-[#6b7280] mt-1">
                          {a.line1}{a.line2 ? `, ${a.line2}` : ""}, {a.city}, {a.state} — {a.pincode}
                        </span>
                        <span className="block text-[#6b7280]">Phone: {a.phone}</span>
                      </span>
                    </label>
                  ))}
                  <button
                    onClick={() => setShowForm(true)}
                    className="flex items-center gap-2 rounded-xl border border-dashed border-gray-300 px-4 py-3 text-sm font-bold text-[#111111] hover:border-[#111111]"
                  >
                    <Plus className="w-4 h-4" /> Add a new address
                  </button>
                </div>
              )}
              {showForm && (
                <div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[
                      ["fullName", "Full name", "sm:col-span-1"],
                      ["phone", "Phone (10-digit mobile)", "sm:col-span-1"],
                      ["line1", "Address line 1", "sm:col-span-2"],
                      ["line2", "Address line 2 (optional)", "sm:col-span-2"],
                      ["city", "City", ""],
                      ["state", "State", ""],
                      ["pincode", "Pincode (6 digits)", ""],
                      ["country", "Country", ""],
                    ].map(([field, label, span]) => (
                      <label key={field} className={`block ${span}`}>
                        <span className="mb-1.5 block text-xs font-bold uppercase tracking-widest text-gray-400">
                          {label}
                        </span>
                        <input
                          className={inputCls}
                          autoComplete={({ fullName: "name", phone: "tel", line1: "address-line1", line2: "address-line2", city: "address-level2", state: "address-level1", pincode: "postal-code", country: "country-name" })[field]}
                          inputMode={["phone", "pincode"].includes(field) ? "numeric" : undefined}
                          value={form[field]}
                          onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                  <label className="mt-4 flex items-center gap-2 text-sm font-medium text-[#111111]">
                    <input
                      type="checkbox"
                      checked={saveAddress}
                      onChange={(e) => setSaveAddress(e.target.checked)}
                      className="accent-black"
                    />
                    Save this address for next time
                  </label>
                  {addresses.length > 0 && (
                    <button
                      onClick={() => setShowForm(false)}
                      className="mt-4 text-sm font-bold text-[#111111] underline"
                    >
                      Use a saved address instead
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* Payment */}
            <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
              <h2 className="flex items-center gap-2 text-xl font-bold text-[#111111] mb-5">
                <Banknote className="w-5 h-5" /> Payment method
              </h2>
              <div className="space-y-3">
                <label className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition ${paymentMethod === "COD" ? "border-[#111111] bg-[#f8f8f8]" : "border-gray-200 hover:border-gray-300"}`}>
                  <input
                    type="radio"
                    name="payment"
                    checked={paymentMethod === "COD"}
                    onChange={() => setPaymentMethod("COD")}
                    className="mt-1 accent-black"
                  />
                  <span className="text-sm">
                    <span className="flex items-center gap-2 font-bold text-[#111111]">
                      <Banknote className="w-4 h-4" /> Cash on Delivery
                    </span>
                    <span className="block text-[#6b7280] mt-1">
                      Pay in cash when your order is delivered.
                    </span>
                  </span>
                </label>
                <label className={`flex gap-3 rounded-xl border p-4 transition ${onlineEnabled ? "cursor-pointer" : "cursor-not-allowed opacity-50"} ${paymentMethod === "RAZORPAY" ? "border-[#111111] bg-[#f8f8f8]" : "border-gray-200 hover:border-gray-300"}`}>
                  <input
                    type="radio"
                    name="payment"
                    disabled={!onlineEnabled}
                    checked={paymentMethod === "RAZORPAY"}
                    onChange={() => setPaymentMethod("RAZORPAY")}
                    className="mt-1 accent-black"
                  />
                  <span className="text-sm">
                    <span className="flex items-center gap-2 font-bold text-[#111111]">
                      <CreditCard className="w-4 h-4" /> Pay online
                    </span>
                    <span className="block text-[#6b7280] mt-1">
                      {onlineEnabled
                        ? "UPI, cards and netbanking via Razorpay. Secure payment window opens after placing the order."
                        : "Online payments are not enabled yet."}
                    </span>
                  </span>
                </label>
              </div>
            </section>
          </div>

          {/* Summary */}
          <aside className="w-full lg:w-[38%] bg-white rounded-2xl border border-gray-100 shadow-sm p-5 sm:p-8 lg:sticky lg:top-24">
            <h2 className="text-xl font-bold text-[#111111] mb-5">Order summary</h2>
            <ul className="space-y-3 mb-5">
              {cartItems.map((item) => (
                <li key={`${item.id}-${item.variantId}`} className="flex justify-between gap-3 text-sm">
                  <span className="text-[#6b7280]">
                    {item.name} <span className="font-semibold">× {item.qty}</span>
                  </span>
                  <span className="font-semibold text-[#111111]">
                    {formatRupees(item.price * item.qty)}
                  </span>
                </li>
              ))}
            </ul>
            {awayFromFree > 0 ? (
              <div className="mb-5">
                <p className="text-xs font-medium text-[#6b7280] mb-2">
                  Add {formatRupees(awayFromFree)} more for free shipping
                </p>
                <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                  <div
                    className="h-full bg-[#111111] transition-all"
                    style={{ width: `${Math.min(100, (cartSubtotal / FREE_SHIPPING_THRESHOLD) * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="mb-5 flex items-center gap-2 text-xs font-bold text-green-600">
                <Truck className="w-4 h-4" /> You unlocked free shipping
              </p>
            )}
            <label className="text-sm font-semibold" htmlFor="coupon">Coupon code</label>
            <div className="flex gap-2 mt-1 mb-3">
              <input id="coupon" value={code} maxLength={32} disabled={checking || placing || !!applied}
                className={inputCls + " min-w-0 uppercase"}
                onChange={e => { setCode(e.target.value); setCoupon(null); setCouponError(""); }} />
              <button type="button" className="border rounded-xl px-4 font-semibold disabled:opacity-50"
                disabled={placing || checking || !code.trim()}
                onClick={applied ? () => { setCoupon(null); setCode(""); } : applyCoupon}>
                {applied ? "Remove" : checking ? "Checking…" : "Apply"}
              </button>
            </div>
            <p role="alert" className="text-sm text-red-700 mb-3">{couponError}</p>
            <ul className="text-sm space-y-3 border-t border-gray-100 pt-4">
              <li className="flex justify-between">
                <span className="text-[#6b7280]">Subtotal</span>
                <span className="font-semibold text-[#111111]">{formatRupees(cartSubtotal)}</span>
              </li>
              {applied && <li className="flex justify-between text-green-800 break-all gap-2">
                <span>Discount ({applied.couponCode})</span>
                <span>−{formatRupees(applied.discountPaise / 100)}</span>
              </li>}
              <li className="flex justify-between">
                <span className="text-[#6b7280]">Shipping</span>
                <span className="font-semibold text-[#111111]">
                  {shipping === 0 ? "Free" : formatRupees(shipping)}
                </span>
              </li>
              <li className="text-xs text-gray-400">Prices include taxes.</li>
            </ul>
            <div className="flex justify-between items-end border-t border-gray-100 mt-4 pt-4 mb-6">
              <span className="font-bold text-[#111111]">Total</span>
              <span className="text-2xl font-black text-[#111111]">{formatRupees(total)}</span>
            </div>
            {error && (
              <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
                {error}
              </p>
            )}
            <button
              onClick={placeOrder}
              disabled={placing || checking}
              className="w-full rounded-xl bg-[#111111] py-4 text-base font-bold text-white hover:bg-black/90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {placing
                ? "Placing order…"
                : paymentMethod === "RAZORPAY"
                  ? `Pay ${formatRupees(total)} online`
                  : `Place order • ${formatRupees(total)}`}
            </button>
            <p className="mt-4 flex items-center justify-center gap-2 text-xs font-medium text-gray-400">
              <ShieldCheck className="w-4 h-4 text-green-600" />
              {paymentMethod === "RAZORPAY"
                ? "Payments secured by Razorpay"
                : "Cash on delivery — pay only when it arrives"}
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default Checkout;
