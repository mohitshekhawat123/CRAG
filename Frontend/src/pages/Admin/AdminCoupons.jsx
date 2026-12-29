import { useEffect, useState } from "react";
import { adminFetch, formatRupees } from "./adminApi";

const empty = { code: "", kind: "PERCENT", value: 10, minimumPaise: 0, usageLimit: 100, expiresAt: "", active: true };
const field = "mt-1 block w-full min-w-0 rounded-lg border p-3 text-base font-normal";

function localDate(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function AdminCoupons() {
  const [coupons, setCoupons] = useState([]);
  const [form, setForm] = useState(empty);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try { setCoupons((await adminFetch("/api/admin/coupons")).coupons); }
    catch (err) { setMessage(err.message); }
  }
  useEffect(() => { load(); }, []);

  async function change(method, id, data) {
    setBusy(true);
    setMessage("");
    try {
      await adminFetch("/api/admin/coupons" + (id ? "/" + id : ""), { method, body: JSON.stringify(data) });
      setForm(empty);
      setMessage(method === "DELETE" ? "Coupon deleted." : "Coupon saved.");
      await load();
    } catch (err) { setMessage(err.message); }
    finally { setBusy(false); }
  }

  function save(e) {
    e.preventDefault();
    const { code, kind, value, minimumPaise, usageLimit, expiresAt, active, id } = form;
    change(id ? "PATCH" : "POST", id, { code, kind, active, value: Number(value),
      minimumPaise: Number(minimumPaise), usageLimit: Number(usageLimit), expiresAt: new Date(expiresAt).toISOString() });
  }

  return <section>
    <h1 className="text-3xl font-black mb-6">Coupons</h1>
    <form onSubmit={save} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 rounded-xl bg-white border p-5 text-sm font-semibold">
      <label>Code<input required pattern="[A-Za-z0-9_\-]{1,32}" className={field + " uppercase"}
        value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} /></label>
      <label>Discount type<select className={field} value={form.kind}
        onChange={e => setForm({ ...form, kind: e.target.value })}>
        <option value="PERCENT">Percentage</option><option value="FLAT">Flat amount</option>
      </select></label>
      {[["value", form.kind === "FLAT" ? "Discount (paise)" : "Discount (%)"],
        ["minimumPaise", "Minimum subtotal (paise)"], ["usageLimit", "Total uses allowed"]].map(([key, label]) =>
        <label key={key}>{label}<input type="number" className={field} required min={key === "minimumPaise" ? 0 : 1}
          max={key === "value" && form.kind === "PERCENT" ? 100 : 2147483647}
          value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} /></label>)}
      <label className="min-w-0">Expires (local time)<input required type="datetime-local" className={field}
        value={form.expiresAt} onChange={e => setForm({ ...form, expiresAt: e.target.value })} /></label>
      <label className="flex gap-2 items-center"><input type="checkbox" checked={form.active}
        onChange={e => setForm({ ...form, active: e.target.checked })}/> Active</label>
      <button disabled={busy} className="rounded-xl bg-black text-white py-3">{form.id ? "Save changes" : "Create coupon"}</button>
      {form.id && <button type="button" onClick={() => setForm(empty)}>Cancel edit</button>}
    </form>
    <p role="status" className="my-4 font-medium">{message}</p>
    {coupons.map(c => <article key={c.id} className="mb-3 rounded-xl bg-white border p-4">
      <h2 className="font-bold break-all">{c.code} · {c.kind === "FLAT" ? formatRupees(c.value) : c.value + "%"} off</h2>
      <p className="text-sm text-gray-600">Minimum {formatRupees(c.minimumPaise)} · {c.usedCount}/{c.usageLimit} used · Expires {new Date(c.expiresAt).toLocaleString()}</p>
      <div className="flex flex-wrap gap-4 text-sm font-bold">
        <button disabled={busy} onClick={() => { setForm({ ...c, expiresAt: localDate(c.expiresAt) }); window.scrollTo(0,0); }}>Edit</button>
        <button disabled={busy} onClick={() => change("PATCH", c.id, { active: !c.active })}>{c.active ? "Deactivate" : "Activate"}</button>
        <button disabled={busy} className="text-red-700" onClick={() => window.confirm("Delete " + c.code + "?") && change("DELETE", c.id)}>Delete</button>
      </div>
    </article>)}
  </section>;
}
