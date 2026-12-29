import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Package } from "lucide-react";
import { apiJson, formatRupees, StatusBadge } from "../../utils/ordersApi.jsx";

const FILTERS = ["", "PENDING", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED"];

const MyOrders = () => {
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const qs = filter ? `?status=${filter}` : "";
        const data = await apiJson(`/api/orders${qs}`);
        setOrders(data.orders || []);
        setError("");
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [filter]);

  return (
    <div className="min-h-screen bg-[#f8f8f8] py-12 md:py-16">
      <div className="container mx-auto px-4 md:px-8 max-w-5xl">
        <h1 className="text-3xl md:text-4xl font-extrabold text-[#111111] tracking-tight mb-8">
          My Orders
        </h1>
        <div className="flex flex-wrap gap-2 mb-8">
          {FILTERS.map((f) => (
            <button
              key={f || "ALL"}
              onClick={() => setFilter(f)}
              className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                filter === f
                  ? "bg-[#111111] text-white"
                  : "bg-white border border-gray-200 text-[#111111] hover:border-[#111111]"
              }`}
            >
              {f || "All"}
            </button>
          ))}
        </div>

        {error && (
          <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600 mb-6">
            {error}
          </p>
        )}
        {loading ? (
          <div className="flex min-h-[40vh] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-[#111111]" />
          </div>
        ) : orders.length === 0 ? (
          <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-10 text-center">
            <Package className="w-14 h-14 text-gray-300 mx-auto mb-4" />
            <p className="text-lg font-bold text-[#111111] mb-2">No orders yet</p>
            <p className="text-[#6b7280] mb-6">When you place an order, it will show up here.</p>
            <Link
              to="/products"
              className="inline-block rounded-xl bg-[#111111] px-6 py-3 text-sm font-bold text-white hover:bg-black/90"
            >
              Start shopping
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <Link
                key={order.id}
                to={`/orders/${order.id}`}
                className="block bg-white rounded-2xl border border-gray-100 shadow-sm p-5 sm:p-6 hover:shadow-md transition"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-extrabold text-[#111111]">{order.orderNumber}</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {new Date(order.placedAt).toLocaleString("en-IN")} •{" "}
                      {order.items.reduce((n, i) => n + i.quantity, 0)} item(s) •{" "}
                      {order.paymentMethod === "RAZORPAY" ? "Online" : "COD"} •{" "}
                      {order.paymentStatus}
                      {order.paymentMethod === "RAZORPAY" &&
                      order.status === "PENDING" &&
                      order.paymentStatus === "PENDING" ? (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          PAY NOW
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={order.status} />
                    <span className="text-lg font-black text-[#111111]">
                      {formatRupees(order.total)}
                    </span>
                  </div>
                </div>
                <p className="mt-3 text-sm text-[#6b7280] truncate">
                  {order.items.map((i) => `${i.productName} × ${i.quantity}`).join(", ")}
                </p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default MyOrders;
