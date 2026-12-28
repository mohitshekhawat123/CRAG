import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./adminApi";

export default function AdminReviews() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => adminFetch("/api/admin/reviews?page=" + page)
    .then(setData).catch(err => setError(err.message)), [page]);
  useEffect(() => { load(); }, [load]);

  async function toggle(review) {
    try {
      await adminFetch("/api/admin/reviews/" + review.id, {
        method: "PATCH", body: JSON.stringify({ hidden: !review.hidden }),
      });
      await load();
    } catch (err) { setError(err.message); }
  }

  return <section>
    <h1 className="text-3xl font-black">Reviews</h1>
    <p className="my-3 text-gray-600">Hidden reviews do not count toward product ratings.</p>
    <p role="alert">{error}</p>
    {data?.pagination.total === 0 && <p>No reviews yet.</p>}
    {data?.reviews.map(review => <article className="rounded-xl bg-white border p-5 mb-3 break-words" key={review.id}>
      <strong>{review.product.name}</strong> · {review.rating} / 5 ★ · {review.hidden ? "Hidden" : "Published"}
      <p className="my-3">{review.text}</p>
      <button className="rounded-lg border px-4 py-3 font-bold" onClick={() => toggle(review)}>
        {review.hidden ? "Unhide" : "Hide"} review
      </button>
    </article>)}
    {page > 1 && <button className="p-3" onClick={() => setPage(page - 1)}>Previous</button>}
    {page < data?.pagination.totalPages && <button className="p-3" onClick={() => setPage(page + 1)}>Next</button>}
  </section>;
}
