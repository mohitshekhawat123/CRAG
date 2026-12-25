import prisma from "../lib/prisma.js";

const fetchWishlist = async (userId) => {
  const items = await prisma.wishlistItem.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  return items.map((item) => ({ productId: item.productId }));
};

export const getWishlist = async (req, res) => {
  try {
    res.json({ wishlist: await fetchWishlist(req.user.id) });
  } catch (error) {
    console.error("getWishlist error:", error.message);
    res.status(500).json({ error: "Failed to fetch wishlist" });
  }
};

export const addToWishlist = async (req, res) => {
  try {
    const { productId } = req.body ?? {};
    const product = productId
      ? await prisma.product.findUnique({ where: { id: String(productId) } })
      : null;
    if (!product || product.status !== "ACTIVE") {
      return res.status(404).json({ error: "Product not found" });
    }

    const existing = await prisma.wishlistItem.findUnique({
      where: {
        userId_productId: { userId: req.user.id, productId: product.id },
      },
    });
    if (!existing) {
      await prisma.wishlistItem.create({
        data: { userId: req.user.id, productId: product.id },
      });
    }

    res.json({
      wishlist: await fetchWishlist(req.user.id),
      message: existing
        ? "Item is already in wishlist."
        : "Added to wishlist.",
    });
  } catch (error) {
    console.error("addToWishlist error:", error.message);
    res.status(500).json({ error: "Failed to add to wishlist" });
  }
};

export const removeFromWishlist = async (req, res) => {
  try {
    const { productId } = req.params;
    await prisma.wishlistItem.deleteMany({
      where: { userId: req.user.id, productId: String(productId) },
    });
    res.json({
      wishlist: await fetchWishlist(req.user.id),
      message: "Removed from wishlist.",
    });
  } catch (error) {
    console.error("removeFromWishlist error:", error.message);
    res.status(500).json({ error: "Failed to remove from wishlist" });
  }
};
