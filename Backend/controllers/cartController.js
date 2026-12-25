import prisma from "../lib/prisma.js";

const cartInclude = {
  variant: { include: { product: true } },
};

const serializeCart = (items) =>
  items.map((item) => ({
    productId: item.variant.productId,
    variantId: item.variantId,
    quantity: item.quantity,
    attributes: item.variant.attributes,
    pricePaise: item.variant.pricePaise,
  }));

const fetchCart = async (userId) => {
  const items = await prisma.cartItem.findMany({
    where: { userId },
    include: cartInclude,
    orderBy: { createdAt: "asc" },
  });
  return serializeCart(items);
};

const isValidQuantity = (quantity) =>
  Number.isInteger(quantity) && quantity >= 1;

// Resolve the variant to act on: an explicit variantId wins, otherwise the
// product's default (or first) variant. Returns null when the product or
// variant does not exist or the product is not ACTIVE.
const resolveVariant = async ({ productId, variantId }) => {
  if (variantId) {
    const variant = await prisma.productVariant.findUnique({
      where: { id: String(variantId) },
      include: { product: true },
    });
    if (!variant || variant.product.status !== "ACTIVE") return null;
    if (productId && variant.productId !== String(productId)) return null;
    return variant;
  }

  if (!productId) return null;
  const product = await prisma.product.findUnique({
    where: { id: String(productId) },
    include: {
      variants: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
    },
  });
  if (!product || product.status !== "ACTIVE" || product.variants.length === 0) {
    return null;
  }
  return { ...product.variants[0], product };
};

export const getCart = async (req, res) => {
  try {
    res.json({ cart: await fetchCart(req.user.id) });
  } catch (error) {
    console.error("getCart error:", error.message);
    res.status(500).json({ error: "Failed to fetch cart" });
  }
};

export const addToCart = async (req, res) => {
  try {
    const { productId, variantId, quantity = 1 } = req.body ?? {};
    if (!isValidQuantity(quantity)) {
      return res
        .status(400)
        .json({ error: "Quantity must be a positive integer" });
    }

    const variant = await resolveVariant({ productId, variantId });
    if (!variant) {
      return res.status(404).json({ error: "Product not found" });
    }

    const existing = await prisma.cartItem.findUnique({
      where: {
        userId_variantId: { userId: req.user.id, variantId: variant.id },
      },
    });
    const newQuantity = (existing?.quantity ?? 0) + quantity;
    if (newQuantity > variant.stock) {
      return res
        .status(400)
        .json({ error: "Quantity exceeds available stock" });
    }

    await prisma.cartItem.upsert({
      where: {
        userId_variantId: { userId: req.user.id, variantId: variant.id },
      },
      update: { quantity: newQuantity },
      create: { userId: req.user.id, variantId: variant.id, quantity },
    });

    res.json({
      cart: await fetchCart(req.user.id),
      message: "Item added to cart successfully.",
    });
  } catch (error) {
    console.error("addToCart error:", error.message);
    res.status(500).json({ error: "Failed to add to cart" });
  }
};

export const updateCartItem = async (req, res) => {
  try {
    const { productId, variantId, quantity } = req.body ?? {};
    if (!isValidQuantity(quantity)) {
      return res
        .status(400)
        .json({ error: "Quantity must be a positive integer" });
    }

    const variant = await resolveVariant({ productId, variantId });
    if (!variant) {
      return res.status(404).json({ error: "Product not found" });
    }
    if (quantity > variant.stock) {
      return res
        .status(400)
        .json({ error: "Quantity exceeds available stock" });
    }

    const existing = await prisma.cartItem.findUnique({
      where: {
        userId_variantId: { userId: req.user.id, variantId: variant.id },
      },
    });
    if (!existing) {
      return res.status(404).json({ error: "Cart item not found" });
    }

    await prisma.cartItem.update({
      where: { id: existing.id },
      data: { quantity },
    });

    res.json({ cart: await fetchCart(req.user.id) });
  } catch (error) {
    console.error("updateCartItem error:", error.message);
    res.status(500).json({ error: "Failed to update cart" });
  }
};

export const removeFromCart = async (req, res) => {
  try {
    const { productId } = req.params;
    const { variantId } = req.query;
    await prisma.cartItem.deleteMany({
      where: {
        userId: req.user.id,
        variant: { productId: String(productId) },
        ...(variantId ? { variantId: String(variantId) } : {}),
      },
    });
    res.json({
      cart: await fetchCart(req.user.id),
      message: "Removed from cart.",
    });
  } catch (error) {
    console.error("removeFromCart error:", error.message);
    res.status(500).json({ error: "Failed to remove from cart" });
  }
};

export const moveToWishlist = async (req, res) => {
  try {
    const { productId } = req.body ?? {};
    const product = productId
      ? await prisma.product.findUnique({ where: { id: String(productId) } })
      : null;
    if (!product || product.status !== "ACTIVE") {
      return res.status(404).json({ error: "Product not found" });
    }

    await prisma.$transaction([
      prisma.wishlistItem.upsert({
        where: {
          userId_productId: { userId: req.user.id, productId: product.id },
        },
        update: {},
        create: { userId: req.user.id, productId: product.id },
      }),
      prisma.cartItem.deleteMany({
        where: { userId: req.user.id, variant: { productId: product.id } },
      }),
    ]);

    const wishlist = await prisma.wishlistItem.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: "asc" },
    });
    res.json({
      cart: await fetchCart(req.user.id),
      wishlist: wishlist.map((item) => ({ productId: item.productId })),
      message: "Moved item to wishlist.",
    });
  } catch (error) {
    console.error("moveToWishlist error:", error.message);
    res.status(500).json({ error: "Failed to move item to wishlist" });
  }
};
