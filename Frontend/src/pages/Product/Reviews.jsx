import { useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { apiJson } from "../../utils/ordersApi";

export default function Reviews({ product, refresh }) {
  const { user } = useAuth();
  const [mine, setMine] = useState(null);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const path = "/api/products/" + product.id + "/review";
  useEffect(() => {
    if (user?.role !== "CUSTOMER") return;
    let active = true;
    apiJson(path).then(data => {
      if (!active) return;
      setMine(data);
      setRating(data.review?.rating || 0);
      setText(data.review?.text || "");
    }).catch(err => { if (active) setMessage(err.message); });
    return () => { active = false; };
  }, [path, user?.id, user?.role]);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await apiJson(path, { method: "PUT", body: JSON.stringify({ rating, text }) });
      setMine({ eligible: true, ...data });
      setMessage(data.review.hidden ? "Saved. Your review is hidden by moderation." : "Review saved.");
      await refresh();
    } catch (err) { setMessage(err.message); }
    finally { setSaving(false); }
  }
  return <section id="reviews" className="mt-12 border-t pt-8 grid md:grid-cols-2 gap-8">
    <div>
      <h2 className="text-2xl font-bold">Verified reviews ({product.reviews})</h2>
      {!mine?.eligible ? <p className="mt-3 text-sm">Customers can write a review after delivery.</p> :
        <form onSubmit={save} className="mt-4 space-y-4">
          <fieldset><legend>Your rating</legend>
            {[1,2,3,4,5].map(n => <button key={n} type="button" aria-pressed={rating === n}
              aria-label={n + " stars"} onClick={() => setRating(n)}
              className={`size-11 text-3xl ${rating >= n ? "text-amber-600" : "text-gray-300"}`}>★</button>)}
          </fieldset>
          <textarea aria-label="Your review" required maxLength={2000} value={text} rows={4}
            onChange={e => setText(e.target.value)} placeholder="How was the fit and quality?"
            className="w-full rounded-xl border p-3" />
          <button disabled={saving || !rating || !text.trim()} className="rounded-xl bg-black text-white px-6 py-3 disabled:opacity-50">
            {mine.review ? "Update review" : "Post review"}
          </button>
        </form>}
      <p role="status">{message}</p>
    </div>
    <div className="divide-y min-w-0">{product.reviewList?.map(review =>
      <article key={review.id} className="py-4">
        <strong>{review.rating} / 5 ★</strong> · Verified purchase
        <p className="mt-2 whitespace-pre-wrap break-words">{review.text}</p>
      </article>)}</div>
  </section>;
}
