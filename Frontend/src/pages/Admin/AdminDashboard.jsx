import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Package, Users, FolderTree, AlertTriangle, Archive, ShoppingCart, Heart, Boxes, ClipboardList, IndianRupee, Clock } from "lucide-react";
import { adminFetch } from "./adminApi";

const CARDS = [
  ["orders", "Total orders", ClipboardList, "/admin/orders"],
  ["pendingOrders", "Pending orders", Clock, "/admin/orders?status=PENDING"],
  ["revenue", "Revenue (paid)", IndianRupee, "/admin/orders", "rupees"],
  ["products", "Products", Package, "/admin/products"],
  ["users", "Total users", Users, "/admin/users"],
  ["categories", "Categories", FolderTree, "/admin/categories"],
  ["totalStock", "Total stock", Boxes, "/admin/products"],
  ["lowStock", "Low-stock variants", AlertTriangle, "/admin/products"],
  ["archivedProducts", "Archived products", Archive, "/admin/products?status=ARCHIVED"],
  ["cartItems", "Items in carts", ShoppingCart, null],
  ["wishlistItems", "Wishlist items", Heart, null],
];

const AdminDashboard = () => {
  const [stats, setStats] = useState(null);
  const [lowStockProducts, setLowStockProducts] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const data = await adminFetch("/api/admin/stats");
        setStats(data.stats);
        setLowStockProducts(data.lowStockProducts || []);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-[#111111]" />
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#111111]">Dashboard</h1>
          <p className="mt-1 text-sm text-gray-500">Your store at a glance — orders, revenue, products and stock.</p>
        </div>
        <Link
          to="/admin/products/new"
          className="rounded-xl bg-[#111111] px-5 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-gray-800"
        >
          + Add Product
        </Link>
      </div>

      {error && (
        <p className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">{error}</p>
      )}

      {stats && (
        <div className="mt-8 grid grid-cols-2 gap-4 xl:grid-cols-4">
          {CARDS.map(([key, label, Icon, to, format]) => {
            const card = (
              <div className="h-full rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition hover:shadow-md">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold uppercase tracking-widest text-gray-400">{label}</p>
                  <Icon className={`h-5 w-5 ${key === "lowStock" && stats[key] > 0 ? "text-red-500" : "text-gray-300"}`} />
                </div>
                <p className="mt-2 text-3xl font-extrabold text-[#111111]">
                  {format === "rupees"
                    ? `₹${(stats[key] ?? 0).toLocaleString("en-IN")}`
                    : (stats[key] ?? 0)}
                </p>
              </div>
            );
            return to ? (
              <Link key={key} to={to}>{card}</Link>
            ) : (
              <div key={key}>{card}</div>
            );
          })}
        </div>
      )}

      <div className="mt-10 rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#111111]">
            <AlertTriangle className="h-5 w-5 text-red-500" /> Low stock
          </h2>
          <Link to="/admin/products" className="text-sm font-bold text-gray-500 hover:text-[#111111]">
            Manage products →
          </Link>
        </div>
        {lowStockProducts.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-gray-400">
            Nothing low on stock. Variants with 5 or fewer units will show up here.
          </p>
        ) : (
          <ul className="divide-y divide-gray-50">
            {lowStockProducts.map((v) => (
              <li key={v.id} className="flex items-center justify-between px-6 py-3 text-sm">
                <span className="font-medium text-[#111111]">
                  {v.product.name} <span className="text-gray-400">({v.sku})</span>
                </span>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${v.stock === 0 ? "bg-red-100 text-red-600" : "bg-amber-100 text-amber-700"}`}>
                  {v.stock === 0 ? "Out of stock" : `${v.stock} left`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;
