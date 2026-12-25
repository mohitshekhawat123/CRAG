import React, { useCallback, useEffect, useState } from "react";
import { Pencil, Trash2, Plus } from "lucide-react";
import { adminFetch } from "./adminApi";

const inputCls =
  "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium outline-none focus:border-[#111111]";
const labelCls = "mb-1.5 block text-xs font-bold uppercase tracking-widest text-gray-400";

const AdminCategories = () => {
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState({ id: null, name: "", parentId: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminFetch("/api/admin/categories");
      setCategories(data.categories);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    setError(""); setNotice("");
    try {
      const payload = { name: form.name.trim(), parentId: form.parentId || null };
      if (form.id) {
        await adminFetch(`/api/admin/categories/${form.id}`, { method: "PUT", body: JSON.stringify(payload) });
        setNotice(`Category "${payload.name}" updated.`);
      } else {
        await adminFetch("/api/admin/categories", { method: "POST", body: JSON.stringify(payload) });
        setNotice(`Category "${payload.name}" created.`);
      }
      setForm({ id: null, name: "", parentId: "" });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async (cat) => {
    if (!window.confirm(`Delete category "${cat.name}"?`)) return;
    setError(""); setNotice("");
    try {
      await adminFetch(`/api/admin/categories/${cat.id}`, { method: "DELETE" });
      setNotice(`Category "${cat.name}" deleted.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const row = (cat, depth = 0) => (
    <React.Fragment key={cat.id}>
      <tr className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60">
        <td className="px-5 py-4" style={{ paddingLeft: `${20 + depth * 28}px` }}>
          <span className={`font-bold ${depth ? "text-gray-600" : "text-[#111111]"}`}>
            {depth ? "↳ " : ""}{cat.name}
          </span>
          <span className="ml-2 text-xs text-gray-400">/{cat.slug}</span>
        </td>
        <td className="px-5 py-4 text-gray-600">{cat.productCount} product(s)</td>
        <td className="px-5 py-4 text-gray-600">{cat.children.length} subcategories</td>
        <td className="px-5 py-4">
          <div className="flex items-center gap-1">
            <button
              title="Edit"
              onClick={() => setForm({ id: cat.id, name: cat.name, parentId: cat.parentId || "" })}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-[#111111]"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button title="Delete" onClick={() => remove(cat)} className="rounded-lg p-2 text-gray-500 hover:bg-red-50 hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </td>
      </tr>
      {cat.children.map((child) => row(child, depth + 1))}
    </React.Fragment>
  );

  return (
    <div>
      <h1 className="text-3xl font-extrabold tracking-tight text-[#111111]">Categories</h1>
      <p className="mt-1 text-sm text-gray-500">Top-level categories with one level of subcategories. A category with products cannot be deleted.</p>

      {notice && <p className="mt-6 rounded-2xl bg-green-50 px-4 py-3 text-sm font-medium text-green-700">{notice}</p>}
      {error && <p className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">{error}</p>}

      <form onSubmit={submit} className="mt-8 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="mb-5 text-lg font-bold text-[#111111]">{form.id ? "Edit category" : "Add category"}</h2>
        <div className="grid gap-5 md:grid-cols-3">
          <div>
            <label className={labelCls}>Name *</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="Men" />
          </div>
          <div>
            <label className={labelCls}>Parent (empty = top-level)</label>
            <select value={form.parentId} onChange={(e) => setForm({ ...form, parentId: e.target.value })} className={inputCls}>
              <option value="">Top-level category</option>
              {categories.filter((c) => c.id !== form.id).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-3">
            <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-[#111111] px-6 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-gray-800">
              <Plus className="h-4 w-4" /> {form.id ? "Save" : "Add"}
            </button>
            {form.id && (
              <button type="button" onClick={() => setForm({ id: null, name: "", parentId: "" })} className="rounded-xl border border-gray-200 px-6 py-3 text-sm font-bold hover:border-[#111111]">
                Cancel
              </button>
            )}
          </div>
        </div>
      </form>

      <div className="mt-8 overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-xs uppercase tracking-widest text-gray-400">
              <th className="px-5 py-4 font-bold">Category</th>
              <th className="px-5 py-4 font-bold">Products</th>
              <th className="px-5 py-4 font-bold">Subcategories</th>
              <th className="px-5 py-4 font-bold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-400">Loading…</td></tr>
            ) : categories.length === 0 ? (
              <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-400">No categories yet.</td></tr>
            ) : categories.map((cat) => row(cat))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminCategories;
