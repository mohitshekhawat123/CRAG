import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { adminFetch } from "./adminApi";

const emptyVariant = () => ({
  sku: "", price: "", compareAt: "", stock: "0", size: "", color: "", isDefault: false,
});

const inputCls =
  "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium outline-none focus:border-[#111111]";
const labelCls = "mb-1.5 block text-xs font-bold uppercase tracking-widest text-gray-400";

// Add / edit product with dynamic image URLs and variant rows.
// Prices are entered in rupees and converted to paise for the API.
const AdminProductForm = () => {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState({
    name: "", slug: "", description: "", categoryId: "", subcategoryId: "",
    status: "ACTIVE", images: [""], variants: [{ ...emptyVariant(), isDefault: true }],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const catData = await adminFetch("/api/admin/categories");
        setCategories(catData.categories);
        if (isEdit) {
          const data = await adminFetch(`/api/admin/products/${id}`);
          const p = data.product;
          setForm({
            name: p.name, slug: p.slug, description: p.description || "",
            categoryId: p.categoryId, subcategoryId: p.subcategoryId || "",
            status: p.status,
            images: p.images.length ? p.images : [""],
            variants: p.variants.map((v) => ({
              id: v.id, sku: v.sku,
              price: String(v.pricePaise / 100),
              compareAt: v.compareAtPricePaise ? String(v.compareAtPricePaise / 100) : "",
              stock: String(v.stock),
              size: v.attributes?.size || "", color: v.attributes?.color || "",
              isDefault: v.isDefault,
            })),
          });
        } else if (catData.categories.length) {
          setForm((prev) => ({ ...prev, categoryId: catData.categories[0].id }));
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [id, isEdit]);

  const [canUpload, setCanUpload] = useState(false);
  const [uploading, setUploading] = useState(null);
  useEffect(() => {
    adminFetch("/api/admin/images/config").then(data => setCanUpload(data.enabled)).catch(() => {});
  }, []);

  async function uploadImage(file, index) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setError("Choose an image up to 5 MB.");
    setUploading(index);
    setError("");
    try {
      const result = await adminFetch("/api/admin/images", {
        method: "POST", body: file, headers: { "Content-Type": file.type },
      });
      setForm(prev => ({ ...prev, images: prev.images.map((url, j) => j === index ? result.url : url) }));
    } catch (err) { setError(err.message); }
    finally { setUploading(null); }
  }

  const subcategories = categories.find((c) => c.id === form.categoryId)?.children || [];

  const setVariant = (index, patch) =>
    setForm((prev) => ({
      ...prev,
      variants: prev.variants.map((v, i) => (i === index ? { ...v, ...patch } : v)),
    }));

  const setDefault = (index) =>
    setForm((prev) => ({
      ...prev,
      variants: prev.variants.map((v, i) => ({ ...v, isDefault: i === index })),
    }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    const payload = {
      name: form.name.trim(),
      slug: form.slug.trim() || undefined,
      description: form.description.trim(),
      categoryId: form.categoryId,
      subcategoryId: form.subcategoryId || null,
      status: form.status,
      images: form.images.map((i) => i.trim()).filter(Boolean),
      variants: form.variants.map((v) => ({
        id: v.id,
        sku: v.sku.trim(),
        pricePaise: Math.round(parseFloat(v.price || "0") * 100),
        compareAtPricePaise: v.compareAt ? Math.round(parseFloat(v.compareAt) * 100) : null,
        stock: parseInt(v.stock || "0", 10),
        attributes: {
          ...(v.size.trim() ? { size: v.size.trim() } : {}),
          ...(v.color.trim() ? { color: v.color.trim() } : {}),
        },
        isDefault: v.isDefault,
      })),
    };
    try {
      await adminFetch(isEdit ? `/api/admin/products/${id}` : "/api/admin/products", {
        method: isEdit ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      navigate("/admin/products", {
        state: { notice: `Product "${payload.name}" ${isEdit ? "updated" : "created"}.` },
      });
    } catch (err) {
      setError(err.message);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-[#111111]" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/admin/products" className="mb-4 inline-flex items-center gap-2 text-sm font-bold text-gray-500 hover:text-[#111111]">
        <ArrowLeft className="h-4 w-4" /> Back to products
      </Link>
      <h1 className="text-3xl font-extrabold tracking-tight text-[#111111]">
        {isEdit ? "Edit product" : "Add product"}
      </h1>

      {error && <p className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">{error}</p>}

      <form onSubmit={handleSubmit} className="mt-8 space-y-8">
        <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="mb-5 text-lg font-bold text-[#111111]">Basic details</h2>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label className={labelCls}>Name *</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="Oversized Graphic Tee" />
            </div>
            <div>
              <label className={labelCls}>Slug (auto if empty)</label>
              <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} className={inputCls} placeholder="oversized-graphic-tee" />
            </div>
            <div>
              <label className={labelCls}>Category *</label>
              <select required value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value, subcategoryId: "" })} className={inputCls}>
                <option value="">Select category</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Subcategory</label>
              <select value={form.subcategoryId} onChange={(e) => setForm({ ...form, subcategoryId: e.target.value })} className={inputCls}>
                <option value="">None</option>
                {subcategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputCls}>
                <option value="ACTIVE">Active (visible in store)</option>
                <option value="DRAFT">Draft (hidden)</option>
                <option value="ARCHIVED">Archived (hidden)</option>
              </select>
            </div>
          </div>
          <div className="mt-5">
            <label className={labelCls}>Description</label>
            <textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} placeholder="What makes this product great…" />
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="mb-1 text-lg font-bold text-[#111111]">Images</h2>
          <p className="mb-5 text-sm text-gray-500">Paste image URLs. The first image is the storefront cover. {canUpload ? "Upload JPEG, PNG or WebP up to 5 MB." : "Uploads disabled. Use a public image URL."}</p>
          <div className="space-y-3">
            {form.images.map((url, i) => (
              <div key={i} className="flex flex-wrap items-center gap-3">
                {url ? (
                  <img src={url} alt={`Product preview ${i + 1}`} className="h-14 w-14 shrink-0 rounded-xl object-cover" onError={(e) => { e.currentTarget.style.opacity = 0.2; }} />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-xs text-gray-400">Preview</div>
                )}
                <input
                  aria-label={`Image URL ${i + 1}`}
                  disabled={uploading !== null}
                  value={url}
                  onChange={(e) => setForm({ ...form, images: form.images.map((img, j) => (j === i ? e.target.value : img)) })}
                  className={inputCls}
                  placeholder="https://…/product.jpg"
                />
                {canUpload && <label className="cursor-pointer rounded-xl border px-4 py-3 text-sm font-semibold focus-within:ring-2">
                  {uploading === i ? "Uploading…" : "Upload"}
                  <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp"
                    disabled={uploading !== null} onChange={e => { uploadImage(e.target.files[0], i); e.target.value = ""; }} />
                </label>}
                <button aria-label="Remove image" type="button" disabled={uploading !== null || form.images.length === 1} onClick={() => setForm({ ...form, images: form.images.filter((_, j) => j !== i) })} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setForm({ ...form, images: [...form.images, ""] })} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-gray-200 px-4 py-2 text-sm font-bold hover:border-[#111111]">
            <Plus className="h-4 w-4" /> Add image
          </button>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="mb-1 text-lg font-bold text-[#111111]">Variants</h2>
          <p className="mb-5 text-sm text-gray-500">Each size/color is a variant with its own SKU, price and stock. Mark one as default — its price shows in the store.</p>
          <div className="space-y-4">
            {form.variants.map((v, i) => (
              <div key={i} className="rounded-2xl border border-gray-100 bg-[#f8f8f8] p-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={labelCls}>SKU *</label>
                    <input required value={v.sku} onChange={(e) => setVariant(i, { sku: e.target.value })} className={inputCls} placeholder="CRAG-TEE-M-BLK" />
                  </div>
                  <div>
                    <label className={labelCls}>Price ₹ *</label>
                    <input required type="number" min="0" step="0.01" value={v.price} onChange={(e) => setVariant(i, { price: e.target.value })} className={inputCls} placeholder="1499" />
                  </div>
                  <div>
                    <label className={labelCls}>Compare-at ₹</label>
                    <input type="number" min="0" step="0.01" value={v.compareAt} onChange={(e) => setVariant(i, { compareAt: e.target.value })} className={inputCls} placeholder="1999" />
                  </div>
                  <div>
                    <label className={labelCls}>Stock *</label>
                    <input required type="number" min="0" step="1" value={v.stock} onChange={(e) => setVariant(i, { stock: e.target.value })} className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Size</label>
                    <input value={v.size} onChange={(e) => setVariant(i, { size: e.target.value })} className={inputCls} placeholder="M" />
                  </div>
                  <div>
                    <label className={labelCls}>Color</label>
                    <input value={v.color} onChange={(e) => setVariant(i, { color: e.target.value })} className={inputCls} placeholder="Black" />
                  </div>
                  <label className="flex items-end gap-2 pb-3 text-sm font-bold text-[#111111]">
                    <input type="radio" name="defaultVariant" checked={v.isDefault} onChange={() => setDefault(i)} className="h-4 w-4 accent-[#111111]" />
                    Default
                  </label>
                  <div className="flex items-end pb-1">
                    <button type="button" disabled={form.variants.length === 1} onClick={() => setForm({ ...form, variants: form.variants.filter((_, j) => j !== i) })} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-bold text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30">
                      <Trash2 className="h-4 w-4" /> Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setForm({ ...form, variants: [...form.variants, emptyVariant()] })} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-gray-200 px-4 py-2 text-sm font-bold hover:border-[#111111]">
            <Plus className="h-4 w-4" /> Add variant
          </button>
        </section>

        <div className="flex gap-3 pb-10">
          <button type="submit" disabled={saving || uploading !== null} className="rounded-xl bg-[#111111] px-8 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-gray-800 disabled:opacity-50">
            {saving ? "Saving…" : isEdit ? "Save changes" : "Create product"}
          </button>
          <Link to="/admin/products" className="rounded-xl border border-gray-200 bg-white px-8 py-3.5 text-sm font-bold hover:border-[#111111]">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
};

export default AdminProductForm;
