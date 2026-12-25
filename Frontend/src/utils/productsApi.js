import customFetch from "./api";

// Storefront product data comes from the backend now — admin changes
// (add/archive/delete/stock) reflect here immediately.
export async function fetchProducts(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") qs.set(key, value);
  }
  const res = await customFetch(`/api/products${qs.toString() ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error("Failed to load products");
  const data = await res.json();
  return Array.isArray(data) ? data : data.products;
}

export async function fetchProduct(idOrSlug) {
  const res = await customFetch(`/api/products/${encodeURIComponent(idOrSlug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Failed to load product");
  const data = await res.json();
  return data.product;
}

export async function fetchCategories() {
  const res = await customFetch("/api/categories");
  if (!res.ok) throw new Error("Failed to load categories");
  const data = await res.json();
  return data.categories;
}
