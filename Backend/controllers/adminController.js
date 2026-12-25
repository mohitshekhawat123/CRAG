import prisma from "../lib/prisma.js";

const publicUser = (user) => ({
  id: user.id,
  email: user.email,
  name: user.name ?? null,
  role: user.role,
  createdAt: user.createdAt,
});

// Dashboard numbers. Orders/revenue join this once the orders phase lands.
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
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { role: "CUSTOMER" } }),
      prisma.user.count({ where: { role: "ADMIN" } }),
      prisma.product.count(),
      prisma.category.count(),
      prisma.cartItem.count(),
      prisma.wishlistItem.count(),
      prisma.productVariant.aggregate({ _sum: { stock: true } }),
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
      },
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
        createdAt: true,
      },
    });
    res.status(200).json({ user: publicUser(updated) });
  } catch (err) {
    console.error("Admin role update error:", err.message);
    res.status(500).json({ error: "Server error updating user role" });
  }
};
