import customFetch from "../../utils/api";

// Small helper: call the admin API and throw with the server's message.
export async function adminFetch(path, options = {}) {
  const res = await customFetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const formatRupees = (paise) =>
  `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
