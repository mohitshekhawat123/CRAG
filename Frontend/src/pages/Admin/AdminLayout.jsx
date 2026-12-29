import React, { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  Ticket, Star, Activity, LayoutDashboard, Package, FolderTree, Users, ScrollText, ClipboardList,
  Store, LogOut, Menu, X, ShieldCheck,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";

const NAV = [
  { to: "/admin", label: "Dashboard", icon: <LayoutDashboard size={20} />, end: true },
  { to: "/admin/orders", label: "Orders", icon: <ClipboardList size={20} /> },
  { to: "/admin/products", label: "Products", icon: <Package size={20} /> },
  { to: "/admin/categories", label: "Categories", icon: <FolderTree size={20} /> },
  { to: "/admin/coupons", label: "Coupons", icon: <Ticket size={20} /> },
  { to: "/admin/reviews", label: "Reviews", icon: <Star size={20} /> },
  { to: "/admin/users", label: "Users", icon: <Users size={20} /> },
  { to: "/admin/system", label: "System Health", icon: <Activity size={20} /> },
  { to: "/admin/audit-logs", label: "Audit Log", icon: <ScrollText size={20} /> },
];

// Real admin shell: sidebar navigation + topbar, separate from the
// storefront layout. Rendered only behind AdminRoute.
const AdminLayout = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-5 py-5">
        <ShieldCheck className="h-6 w-6 text-white" />
        <div>
          <p className="text-lg font-extrabold leading-none text-white">CRAG</p>
          <p className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Admin Panel</p>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto space-y-1 px-3">
        {NAV.map(({ to, label, icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold transition-colors ${
                isActive ? "bg-white text-[#111111]" : "text-gray-300 hover:bg-white/10 hover:text-white"
              }`
            }
          >
            {icon}
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-1 px-3 pb-5">
        <Link
          to="/"
          className="flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold text-gray-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          <Store className="h-5 w-5" /> View Store
        </Link>
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-bold text-gray-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-5 w-5" /> Logout
        </button>
      </div>
    </div>
  );

  return (
    <div className="admin-shell min-h-screen bg-[#f8f8f8]">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 bg-[#111111] lg:block">
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-[#111111]">
            <button
              className="absolute right-3 top-4 text-gray-300"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
            >
              <X className="h-6 w-6" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-gray-200 bg-white/90 px-4 py-3 backdrop-blur md:px-8">
          <button
            className="rounded-xl border border-gray-200 p-2 lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <p className="hidden text-sm font-bold text-gray-500 lg:block">Store management</p>
          <div className="flex min-w-0 items-center gap-3 pl-2">
            <div className="min-w-0 truncate text-right [&>p]:truncate">
              <p className="text-sm font-bold leading-tight text-[#111111]">{user?.name || "Admin"}</p>
              <p className="text-xs leading-tight text-gray-500">{user?.email}</p>
            </div>
            <span className="rounded-full bg-[#111111] px-3 py-1 text-xs font-bold text-white">ADMIN</span>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-8 md:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
