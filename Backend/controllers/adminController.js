import prisma from "../lib/prisma.js";
import { logAdminAction, parsePagination, paginationMeta } from "../lib/audit.js";

const publicUser = (user) => ({
  id: user.id,
  email: user.email,
  name: user.name ?? null,
  role: user.role,
  isActive: user.isActive,
  createdAt: user.createdAt,
});

// Dashboard numbers. Revenue = sum of totalPaise over PAID orders
// (COD orders become PAID on delivery), so cancelled/unpaid orders
// never inflate it.
export const getAdminStats = async (req, res) => {
  try {
    const [
      users,
      customers,
      admins,
      products,
      categories,
      cartItems,
      wishlistItems,
      stock,
      lowStock,
      archivedProducts,
      lowStockProducts,
      orders,
      pendingOrders,
      revenue,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: "CUSTOMER" } }),
      prisma.user.count({ where: { role: "ADMIN" } }),
      prisma.product.count(),
      prisma.category.count(),
      prisma.cartItem.count(),
      prisma.wishlistItem.count(),
      prisma.productVariant.aggregate({ _sum: { stock: true } }),
      prisma.productVariant.count({
        where: { stock: { lte: 5 }, product: { status: "ACTIVE" } },
      }),
      prisma.product.count({ where: { status: "ARCHIVED" } }),
      prisma.productVariant.findMany({
        where: { stock: { lte: 5 }, product: { status: "ACTIVE" } },
        select: {
          id: true, sku: true, stock: true,
          product: { select: { id: true, name: true, slug: true } },
        },
        orderBy: { stock: "asc" },
        take: 10,
      }),
      prisma.order.count(),
      prisma.order.count({ where: { status: "PENDING" } }),
      prisma.order.aggregate({
        where: { paymentStatus: "PAID" },
        _sum: { totalPaise: true },
      }),
    ]);

    res.status(200).json({
      stats: {
        users,
        customers,
        admins,
        products,
        categories,
        cartItems,
        wishlistItems,
        totalStock: stock._sum.stock ?? 0,
        lowStock,
        archivedProducts,
        orders,
        pendingOrders,
        revenuePaise: revenue._sum.totalPaise ?? 0,
        revenue: (revenue._sum.totalPaise ?? 0) / 100,
      },
      lowStockProducts,
    });
  } catch (err) {
    console.error("Admin stats error:", err.message);
    res.status(500).json({ error: "Server error fetching admin stats" });
  }
};

// User list for the admin dashboard. passwordHash is never selected.
export const listUsers = async (req, res) => {
  const role = req.query.role;
  if (role !== undefined && !["CUSTOMER", "ADMIN"].includes(role)) {
    return res.status(400).json({ error: "role must be CUSTOMER or ADMIN" });
  }

  try {
    const users = await prisma.user.findMany({
      where: role ? { role } : undefined,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.status(200).json({ users: users.map(publicUser) });
  } catch (err) {
    console.error("Admin users error:", err.message);
    res.status(500).json({ error: "Server error fetching users" });
  }
};

// Promote/demote a user. An admin cannot demote themselves, and the last
// remaining admin cannot be demoted, so the store can never lock itself
// out of admin access.
export const updateUserRole = async (req, res) => {
  const { id } = req.params;
  const { role } = req.body ?? {};

  if (!["CUSTOMER", "ADMIN"].includes(role)) {
    return res.status(400).json({ error: "role must be CUSTOMER or ADMIN" });
  }
  if (id === req.user.id && role !== "ADMIN") {
    return res.status(400).json({ error: "You cannot demote yourself" });
  }

  try {
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      return res.status(404).json({ error: "User not found" });
    }

    if (target.role === "ADMIN" && role === "CUSTOMER") {
      const adminCount = await prisma.user.count({
        where: { role: "ADMIN" },
      });
      if (adminCount <= 1) {
        return res
          .status(400)
          .json({ error: "Cannot demote the last admin" });
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { role },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });
    await logAdminAction(req.user.id, "user.role", "User", updated.id, {
      email: updated.email, from: target.role, to: role,
    });
    res.status(200).json({ user: publicUser(updated) });
  } catch (err) {
    console.error("Admin role update error:", err.message);
    res.status(500).json({ error: "Server error updating user role" });
  }
};

// Disable/enable a user. Disabling revokes every refresh token, and
// requireAuth rejects the still-valid access token with 403, so the
// account is locked out immediately. Self-disable and disabling the
// last active admin are blocked.
export const updateUserStatus = async (req, res) => {
  const { id } = req.params;
  const { isActive } = req.body ?? {};
  if (typeof isActive !== "boolean") {
    return res.status(400).json({ error: "isActive must be true or false" });
  }
  if (id === req.user.id && !isActive) {
    return res.status(400).json({ error: "You cannot disable yourself" });
  }
  try {
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) return res.status(404).json({ error: "User not found" });

    if (!isActive && target.role === "ADMIN") {
      const activeAdmins = await prisma.user.count({
        where: { role: "ADMIN", isActive: true },
      });
      if (activeAdmins <= 1) {
        return res.status(400).json({ error: "Cannot disable the last active admin" });
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { isActive },
      select: { id: true, email: true, name: true, role: true, isActive: true, createdAt: true },
    });
    if (!isActive) {
      await prisma.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await logAdminAction(req.user.id, "user.status", "User", updated.id, {
      email: updated.email, isActive,
    });
    res.status(200).json({ user: publicUser(updated) });
  } catch (err) {
    console.error("Admin user status error:", err.message);
    res.status(500).json({ error: "Server error updating user status" });
  }
};

// GET /api/admin/audit-logs — newest first, paginated, with admin email.
export const listAuditLogs = async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const [total, logs] = await Promise.all([
      prisma.adminAuditLog.count(),
      prisma.adminAuditLog.findMany({
        include: { admin: { select: { email: true, name: true } } },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
    ]);
    res.json({
      logs: logs.map((log) => ({
        id: log.id,
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        details: log.details,
        adminEmail: log.admin.email,
        adminName: log.admin.name,
        createdAt: log.createdAt,
      })),
      pagination: paginationMeta(total, page, limit),
    });
  } catch (err) {
    console.error("Admin audit logs error:", err.message);
    res.status(500).json({ error: "Server error fetching audit logs" });
  }
};
