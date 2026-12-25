import React, { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./adminApi";

const describe = (log) => {
  const d = log.details || {};
  const parts = [];
  if (d.name) parts.push(d.name);
  if (d.email) parts.push(d.email);
  if (d.sku) parts.push(d.sku);
  if (d.from !== undefined && d.to !== undefined) parts.push(`${d.from} → ${d.to}`);
  if (d.isActive !== undefined) parts.push(d.isActive ? "enabled" : "disabled");
  if (d.reason) parts.push(d.reason);
  return parts.join(" · ") || "—";
};

const AdminAuditLogs = () => {
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminFetch(`/api/admin/audit-logs?page=${page}&limit=25`);
      setLogs(data.logs);
      setPagination(data.pagination);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <h1 className="text-3xl font-extrabold tracking-tight text-[#111111]">Audit Log</h1>
      <p className="mt-1 text-sm text-gray-500">Every admin change, newest first ({pagination.total} entries).</p>

      {error && <p className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">{error}</p>}

      <div className="mt-8 overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-xs uppercase tracking-widest text-gray-400">
              <th className="px-5 py-4 font-bold">When</th>
              <th className="px-5 py-4 font-bold">Admin</th>
              <th className="px-5 py-4 font-bold">Action</th>
              <th className="px-5 py-4 font-bold">Details</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-400">Loading…</td></tr>
            ) : logs.length === 0 ? (
              <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-400">No admin actions recorded yet.</td></tr>
            ) : logs.map((log) => (
              <tr key={log.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60">
                <td className="whitespace-nowrap px-5 py-4 text-gray-600">
                  {new Date(log.createdAt).toLocaleString()}
                </td>
                <td className="px-5 py-4 font-medium text-[#111111]">{log.adminEmail}</td>
                <td className="px-5 py-4">
                  <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-gray-700">
                    {log.action}
                  </span>
                </td>
                <td className="px-5 py-4 text-gray-600">{describe(log)}</td>
              </tr>
            ))}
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

export default AdminAuditLogs;
