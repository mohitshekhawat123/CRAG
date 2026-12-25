import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { adminFetch } from "./adminApi";
import { useAuth } from "../../context/AuthContext";

const AdminUsers = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminFetch("/api/admin/users");
      setUsers(data.users);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(
    () => users.filter((u) =>
      `${u.email} ${u.name || ""}`.toLowerCase().includes(q.trim().toLowerCase())
    ),
    [users, q]
  );

  const act = async (target, path, body, confirmMsg, doneMsg) => {
    if (!window.confirm(confirmMsg)) return;
    setBusyId(target.id); setError(""); setNotice("");
    try {
      const data = await adminFetch(path, { method: "PATCH", body: JSON.stringify(body) });
      setUsers((prev) => prev.map((u) => (u.id === target.id ? data.user : u)));
      setNotice(doneMsg);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const toggleRole = (u) => {
    const next = u.role === "ADMIN" ? "CUSTOMER" : "ADMIN";
    act(u, `/api/admin/users/${u.id}/role`, { role: next },
      `${next === "ADMIN" ? "Promote" : "Demote"} ${u.email} to ${next}?`,
      `${u.email} is now ${next}.`);
  };

  const toggleStatus = (u) => {
    const next = !u.isActive;
    act(u, `/api/admin/users/${u.id}/status`, { isActive: next },
      next ? `Enable ${u.email}?` : `Disable ${u.email}? They will be logged out everywhere immediately.`,
      `${u.email} ${next ? "enabled" : "disabled"}.`);
  };

  return (
    <div>
      <h1 className="text-3xl font-extrabold tracking-tight text-[#111111]">Users</h1>
      <p className="mt-1 text-sm text-gray-500">{users.length} registered user(s). Disabling locks an account out immediately.</p>

      {notice && <p className="mt-6 rounded-2xl bg-green-50 px-4 py-3 text-sm font-medium text-green-700">{notice}</p>}
      {error && <p className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">{error}</p>}

      <label className="relative mt-6 block max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by email or name…"
          className="w-full rounded-xl border border-gray-200 bg-white py-3 pl-10 pr-4 text-sm font-medium outline-none focus:border-[#111111]"
        />
      </label>

      <div className="mt-6 overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-xs uppercase tracking-widest text-gray-400">
              <th className="px-5 py-4 font-bold">User</th>
              <th className="px-5 py-4 font-bold">Role</th>
              <th className="px-5 py-4 font-bold">Status</th>
              <th className="px-5 py-4 font-bold">Joined</th>
              <th className="px-5 py-4 font-bold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} className="px-5 py-10 text-center text-gray-400">Loading…</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={5} className="px-5 py-10 text-center text-gray-400">No users match.</td></tr>
            ) : filtered.map((u) => {
              const isSelf = u.id === currentUser?.id;
              return (
                <tr key={u.id} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60">
                  <td className="px-5 py-4">
                    <p className="font-bold text-[#111111]">
                      {u.email}
                      {isSelf && <span className="ml-2 text-xs font-medium text-gray-400">(you)</span>}
                    </p>
                    <p className="text-xs text-gray-400">{u.name || "—"}</p>
                  </td>
                  <td className="px-5 py-4">
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${u.role === "ADMIN" ? "bg-[#111111] text-white" : "bg-gray-100 text-gray-600"}`}>
                      {u.role}
                    </span>
                  </td>
                  <td className="px-5 py-4">
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${u.isActive ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"}`}>
                      {u.isActive ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-gray-600">{new Date(u.createdAt).toLocaleDateString()}</td>
                  <td className="px-5 py-4">
                    <div className="flex gap-2">
                      <button
                        disabled={busyId === u.id || isSelf}
                        onClick={() => toggleRole(u)}
                        className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-bold hover:border-[#111111] disabled:opacity-40"
                      >
                        {u.role === "ADMIN" ? "Demote" : "Make admin"}
                      </button>
                      <button
                        disabled={busyId === u.id || isSelf}
                        onClick={() => toggleStatus(u)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-40 ${u.isActive ? "border-red-200 text-red-600 hover:bg-red-50" : "border-green-200 text-green-700 hover:bg-green-50"}`}
                      >
                        {u.isActive ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminUsers;
