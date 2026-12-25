import React, { useCallback, useEffect, useState } from "react";
import customFetch from "../../utils/api";
import { useAuth } from "../../context/AuthContext";
import { Button } from "@/components/ui/button";

const STAT_LABELS = [
  ["users", "Total users"],
  ["customers", "Customers"],
  ["admins", "Admins"],
  ["products", "Products"],
  ["categories", "Categories"],
  ["cartItems", "Cart items"],
  ["wishlistItems", "Wishlist items"],
  ["totalStock", "Total stock"],
];

const AdminDashboard = () => {
  const { user: currentUser } = useAuth();
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [statsRes, usersRes] = await Promise.all([
        customFetch("/api/admin/stats"),
        customFetch("/api/admin/users"),
      ]);
      if (statsRes.status === 403 || usersRes.status === 403) {
        setError("Access denied. Admin role required.");
        return;
      }
      if (!statsRes.ok || !usersRes.ok) {
        throw new Error("Failed to load admin data");
      }
      const statsData = await statsRes.json();
      const usersData = await usersRes.json();
      setStats(statsData.stats);
      setUsers(usersData.users);
    } catch (err) {
      setError(err.message || "Failed to load admin data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleRole = async (target) => {
    const nextRole = target.role === "ADMIN" ? "CUSTOMER" : "ADMIN";
    const verb = nextRole === "ADMIN" ? "promote" : "demote";
    if (!window.confirm(`${verb} ${target.email} to ${nextRole}?`)) return;

    setUpdatingId(target.id);
    setError("");
    try {
      const res = await customFetch(`/api/admin/users/${target.id}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Role update failed");
      setUsers((prev) =>
        prev.map((u) => (u.id === target.id ? data.user : u))
      );
      load();
    } catch (err) {
      setError(err.message || "Role update failed");
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 min-h-[70vh] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-4 border-gray-200 border-t-[#111111] animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 md:px-8 py-10">
      <h1 className="text-3xl font-bold text-[#111111]">Admin dashboard</h1>
      <p className="mt-1 text-sm text-gray-500">
        Signed in as {currentUser?.email}
      </p>

      {error && (
        <p className="mt-6 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600">
          {error}
        </p>
      )}

      {stats && (
        <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-4">
          {STAT_LABELS.map(([key, label]) => (
            <div
              key={key}
              className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"
            >
              <p className="text-xs font-bold uppercase tracking-widest text-gray-400">
                {label}
              </p>
              <p className="mt-2 text-3xl font-bold text-[#111111]">
                {stats[key]}
              </p>
            </div>
          ))}
        </div>
      )}

      <h2 className="mt-12 text-xl font-bold text-[#111111]">Users</h2>
      <div className="mt-4 overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-xs uppercase tracking-widest text-gray-400">
              <th className="px-5 py-4 font-bold">Email</th>
              <th className="px-5 py-4 font-bold">Name</th>
              <th className="px-5 py-4 font-bold">Role</th>
              <th className="px-5 py-4 font-bold">Joined</th>
              <th className="px-5 py-4 font-bold">Action</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-gray-50 last:border-0">
                <td className="px-5 py-4 font-medium text-[#111111]">
                  {u.email}
                  {u.id === currentUser?.id && (
                    <span className="ml-2 text-xs text-gray-400">(you)</span>
                  )}
                </td>
                <td className="px-5 py-4 text-gray-600">{u.name || "—"}</td>
                <td className="px-5 py-4">
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      u.role === "ADMIN"
                        ? "bg-[#111111] text-white"
                        : "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {u.role}
                  </span>
                </td>
                <td className="px-5 py-4 text-gray-600">
                  {new Date(u.createdAt).toLocaleDateString()}
                </td>
                <td className="px-5 py-4">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={updatingId === u.id || u.id === currentUser?.id}
                    onClick={() => toggleRole(u)}
                  >
                    {u.role === "ADMIN" ? "Demote" : "Promote"}
                  </Button>
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-gray-400">
                  No users yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminDashboard;
