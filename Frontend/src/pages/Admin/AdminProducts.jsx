import React, { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Pencil, Archive, ArchiveRestore, Trash2, Search } from "lucide-react";
import { adminFetch, formatRupees } from "./adminApi";

const STATUS_STYLES = {
  ACTIVE: "bg-green-100 text-green-700",
  DRAFT: "bg-amber-100 text-amber-700",
  ARCHIVED: "bg-gray-200 text-gray-600",
};

const AdminProducts = () => {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(searchParams.get("status") || "");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice || "");
  const [stockDrafts, setStockDrafts] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page, limit: 20 });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      const data = await adminFetch(`/api/admin/products?${params}`);
      setProducts(data.products);
      setPagination(data.pagination);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [q, status, page]);

  useEffect(() => {
    const t = setTimeout(load, q ? 350 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const changeStatus = (value) => {
    setStatus(value);
    setPage(1);
    setSearchParams(value ? { status: value } : {});
  };

  const setProductStatus = async (product, next) => {
    if (!window.confirm(`${next === "ARCHIVED" ? "Archive" : "Restore"} "${product.name}"?`)) return;
    try {
      await adminFetch(`/api/admin/products/${product.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      setNotice(`"${product.name}" is now ${next}.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteProduct = async (product) => {
    if (!window.confirm(`Delete "${product.name}" permanently? If it is in customer carts it will be archived instead.`)) return;
    try {
      const data = await adminFetch(`/api/admin/products/${product.id}`, { method: "DELETE" });
      setNotice(data.archived ? data.reason : `"${product.name}" deleted.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const saveStock = async (variant) => {
    const value = stockDrafts[variant.id];
    if (value === undefined || value === "" || Number(value) === variant.stock) return;
    try {
      await adminFetch(`/api/admin/variants/${variant.id}/stock`, {
        method: "PATCH",
        body: JSON.stringify({ stock: Number(value) }),
      });
      setNotice(`Stock for ${variant.sku} updated to ${value}.`);
      setStockDrafts((prev) => ({ ...prev, [variant.id]: undefined }));
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#111111]">Products</h1>
          <p className="mt-1 text-sm text-gray-500">{pagination.total} product(s) in the catalog</p>
        </div>
        <Link to="/admin/products/new" className="rounded-xl bg-[#111111] px-5 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-gray-800">
          + Add Product
        </Link>
      </div>

      {notice && <p className="mt-6 rounded-2xl bg-green-50 px-4 py-3 text-sm font-medium text-green-700">{notice}</p>}
      {error && <p className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">{error}</p>}

      <div className="mt-6 flex flex-wrap gap-3">
        <label className="relative flex-1 min-w-56">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            placeholder="Search name, slug or SKU…"
            className="w-full rounded-xl border border-gray-200 bg-white py-3 pl-10 pr-4 text-sm font-medium outline-none focus:border-[#111111]"
          />
        </label>
        <select
          value={status}
          onChange={(e) => changeStatus(e.target.value)}
          className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-bold outline-none focus:border-[#111111]"
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="DRAFT">Draft</option>
          <option value="ARCHIVED">Archived</option>
        </select>
      </div>

      <div className="mt-6 overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-xs uppercase tracking-widest text-gray-400">
              <th className="px-5 py-4 font-bold">Product</th>
              <th className="px-5 py-4 font-bold">Category</th>
              <th className="px-5 py-4 font-bold">Price</th>
              <th className="px-5 py-4 font-bold">Stock (default variant)</th>
              <th className="px-5 py-4 font-bold">Status</th>
              <th className="px-5 py-4 font-bold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="px-5 py-10 text-center text-gray-400">Loading…</td></tr>
            ) : products.length === 0 ? (
              <tr><td colSpan={6} className="px-5 py-10 text-center text-gray-400">No products match. Add your first product.</td></tr>
            ) : products.map((p) => {
              const def = p.variants.find((v) => v.isDefault) || p.variants[0];
              return (
                <tr key={p.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60">
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      {p.images[0] ? (
                        <img src={p.images[0]} alt="" className="h-12 w-12 rounded-xl object-cover" />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gray-100 text-xs text-gray-400">No img</div>
                      )}
                      <div>
                        <p className="font-bold text-[#111111]">{p.name}</p>
                        <p className="text-xs text-gray-400">
                          {p.variants.map((v) => v.sku).join(", ")} · {p.variants.length} variant(s)
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4 text-gray-600">
                    {p.category.name}{p.subcategory ? ` / ${p.subcategory.name}` : ""}
                  </td>
                  <td className="px-5 py-4 font-bold text-[#111111]">{def ? formatRupees(def.pricePaise) : "—"}</td>
                  <td className="px-5 py-4">
                    {def && (
                      <span className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          value={stockDrafts[def.id] ?? def.stock}
                          onChange={(e) => setStockDrafts((prev) => ({ ...prev, [def.id]: e.target.value }))}
                          onBlur={() => saveStock(def)}
                          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          className={`w-20 rounded-lg border px-2 py-1.5 text-sm font-bold outline-none focus:border-[#111111] ${def.stock === 0 ? "border-red-200 bg-red-50 text-red-600" : def.stock <= 5 ? "border-amber-200 bg-amber-50 text-amber-700" : "border-gray-200"}`}
                        />
                        <span className="text-xs text-gray-400">total {p.stock}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_STYLES[p.status]}`}>{p.status}</span>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-1">
                      <Link to={`/admin/products/${p.id}/edit`} title="Edit" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-[#111111]">
                        <Pencil className="h-4 w-4" />
                      </Link>
                      {p.status === "ARCHIVED" ? (
                        <button title="Restore" onClick={() => setProductStatus(p, "ACTIVE")} className="rounded-lg p-2 text-gray-500 hover:bg-green-50 hover:text-green-600">
                          <ArchiveRestore className="h-4 w-4" />
                        </button>
                      ) : (
                        <button title="Archive" onClick={() => setProductStatus(p, "ARCHIVED")} className="rounded-lg p-2 text-gray-500 hover:bg-amber-50 hover:text-amber-600">
                          <Archive className="h-4 w-4" />
                        </button>
                      )}
                      <button title="Delete" onClick={() => deleteProduct(p)} className="rounded-lg p-2 text-gray-500 hover:bg-red-50 hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {pagination.totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3 text-sm font-bold">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-xl border border-gray-200 bg-white px-4 py-2 disabled:opacity-40">← Prev</button>
          <span className="text-gray-500">Page {pagination.page} of {pagination.totalPages}</span>
          <button disabled={page >= pagination.totalPages} onClick={() => setPage(page + 1)} className="rounded-xl border border-gray-200 bg-white px-4 py-2 disabled:opacity-40">Next →</button>
        </div>
      )}
    </div>
  );
};

export default AdminProducts;
