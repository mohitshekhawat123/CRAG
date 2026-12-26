import { invalidateCatalog } from "../lib/cache.js";
import prisma from "../lib/prisma.js";
import { logAdminAction, slugify, parsePagination, paginationMeta } from "../lib/audit.js";

const productInclude = {
  category: { select: { id: true, name: true, slug: true } },
  subcategory: { select: { id: true, name: true, slug: true } },
  variants: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
};

export const serializeAdminProduct = (product) => ({
  id: product.id,
  name: product.name,
  slug: product.slug,
  description: product.description,
  status: product.status,
  rating: product.rating,
  reviewCount: product.reviewCount,
  images: product.images,
  categoryId: product.categoryId,
  category: product.category,
  subcategoryId: product.subcategoryId,
  subcategory: product.subcategory,
  stock: product.variants.reduce((sum, v) => sum + v.stock, 0),
  variants: product.variants.map((v) => ({
    id: v.id,
    sku: v.sku,
    pricePaise: v.pricePaise,
    price: v.pricePaise / 100,
    compareAtPricePaise: v.compareAtPricePaise,
    stock: v.stock,
    attributes: v.attributes,
    isDefault: v.isDefault,
  })),
  createdAt: product.createdAt,
  updatedAt: product.updatedAt,
});

const isNonNegInt = (v) => Number.isInteger(v) && v >= 0;

// Validates the shared create/update payload. Returns { error } or
// { data } with normalized product fields + variants.
const validateProductPayload = async (body, { existingId = null } = {}) => {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return { error: "Product name is required" };

  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const slug = slugify(body?.slug || name);
  if (!slug) return { error: "A valid slug is required" };

  const status = body?.status ?? "ACTIVE";
  if (!["DRAFT", "ACTIVE", "ARCHIVED"].includes(status)) {
    return { error: "status must be DRAFT, ACTIVE or ARCHIVED" };
  }

  const images = body?.images ?? [];
  if (!Array.isArray(images) || images.some((i) => typeof i !== "string" || !/^https?:\/\//.test(i))) {
    return { error: "images must be an array of http(s) URLs" };
  }

  const categoryId = body?.categoryId;
  if (!categoryId) return { error: "categoryId is required" };
  const category = await prisma.category.findUnique({ where: { id: String(categoryId) } });
  if (!category) return { error: "Category not found" };
  if (category.parentId) return { error: "categoryId must be a top-level category" };

  let subcategoryId = body?.subcategoryId || null;
  if (subcategoryId) {
    const sub = await prisma.category.findUnique({ where: { id: String(subcategoryId) } });
    if (!sub) return { error: "Subcategory not found" };
    if (sub.parentId !== category.id) {
      return { error: "Subcategory does not belong to the selected category" };
    }
    subcategoryId = sub.id;
  }

  const slugClash = await prisma.product.findUnique({ where: { slug } });
  if (slugClash && slugClash.id !== existingId) {
    return { error: `Slug "${slug}" is already used by another product`, status: 409 };
  }

  const variants = body?.variants;
  if (!Array.isArray(variants) || variants.length === 0) {
    return { error: "At least one variant is required" };
  }
  const seenSkus = new Set();
  const normalizedVariants = [];
  for (const [i, v] of variants.entries()) {
    const sku = typeof v?.sku === "string" ? v.sku.trim() : "";
    if (!sku) return { error: `Variant ${i + 1}: SKU is required` };
    if (seenSkus.has(sku)) return { error: `Duplicate SKU "${sku}" in variants`, status: 409 };
    seenSkus.add(sku);
    if (!isNonNegInt(v.pricePaise)) {
      return { error: `Variant ${sku}: pricePaise must be a non-negative integer` };
    }
    const compareAt = v.compareAtPricePaise ?? null;
    if (compareAt !== null && (!isNonNegInt(compareAt) || compareAt < v.pricePaise)) {
      return { error: `Variant ${sku}: compareAtPricePaise must be >= pricePaise` };
    }
    const stock = v.stock ?? 0;
    if (!isNonNegInt(stock)) return { error: `Variant ${sku}: stock must be a non-negative integer` };
    const attributes = v.attributes ?? {};
    if (typeof attributes !== "object" || Array.isArray(attributes)) {
      return { error: `Variant ${sku}: attributes must be an object` };
    }
    normalizedVariants.push({
      id: v.id ? String(v.id) : null,
      sku,
      pricePaise: v.pricePaise,
      compareAtPricePaise: compareAt,
      stock,
      attributes,
      isDefault: Boolean(v.isDefault),
    });
  }
  const defaults = normalizedVariants.filter((v) => v.isDefault);
  if (defaults.length === 0) normalizedVariants[0].isDefault = true;
  if (defaults.length > 1) return { error: "Exactly one variant can be the default" };

  // SKU uniqueness against other products' variants.
  const skuOwners = await prisma.productVariant.findMany({
    where: { sku: { in: [...seenSkus] } },
    select: { sku: true, productId: true },
  });
  const clash = skuOwners.find((o) => o.productId !== existingId);
  if (clash) return { error: `SKU "${clash.sku}" is already used by another product`, status: 409 };

  return {
    data: { name, slug, description, status, images, categoryId: category.id, subcategoryId, variants: normalizedVariants },
  };
};

// GET /api/admin/products — all statuses, search/filter/pagination.
export const listAdminProducts = async (req, res) => {
  try {
    const { q, status, categoryId } = req.query;
    const { page, limit, skip } = parsePagination(req.query);
    const where = {};
    if (status) {
      if (!["DRAFT", "ACTIVE", "ARCHIVED"].includes(status)) {
        return res.status(400).json({ error: "Invalid status filter" });
      }
      where.status = status;
    }
    if (categoryId) where.categoryId = String(categoryId);
    if (typeof q === "string" && q.trim()) {
      where.OR = [
        { name: { contains: q.trim(), mode: "insensitive" } },
        { slug: { contains: q.trim(), mode: "insensitive" } },
        { variants: { some: { sku: { contains: q.trim(), mode: "insensitive" } } } },
      ];
    }
    const [total, products] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        include: productInclude,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
    ]);
    res.json({ products: products.map(serializeAdminProduct), pagination: paginationMeta(total, page, limit) });
  } catch (err) {
    console.error("Admin products error:", err.message);
    res.status(500).json({ error: "Server error fetching products" });
  }
};

export const getAdminProduct = async (req, res) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: productInclude,
    });
    if (!product) return res.status(404).json({ error: "Product not found" });
    res.json({ product: serializeAdminProduct(product) });
  } catch (err) {
    console.error("Admin product error:", err.message);
    res.status(500).json({ error: "Server error fetching product" });
  }
};

export const createAdminProduct = async (req, res) => {
  try {
    const { error, status, data } = await validateProductPayload(req.body);
    if (error) return res.status(status || 400).json({ error });

    const product = await prisma.product.create({
      data: {
        name: data.name,
        slug: data.slug,
        description: data.description,
        status: data.status,
        images: data.images,
        categoryId: data.categoryId,
        subcategoryId: data.subcategoryId,
        variants: {
          create: data.variants.map(({ id, ...v }) => v),
        },
      },
      include: productInclude,
    });
    await invalidateCatalog();
    await logAdminAction(req.user.id, "product.create", "Product", product.id, {
      name: product.name, slug: product.slug, status: product.status,
    });
    res.status(201).json({ product: serializeAdminProduct(product) });
  } catch (err) {
    if (err.code === "P2002") return res.status(409).json({ error: "Slug or SKU already exists" });
    console.error("Admin create product error:", err.message);
    res.status(500).json({ error: "Server error creating product" });
  }
};

export const updateAdminProduct = async (req, res) => {
  try {
    const existing = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { variants: true },
    });
    if (!existing) return res.status(404).json({ error: "Product not found" });

    const { error, status, data } = await validateProductPayload(req.body, { existingId: existing.id });
    if (error) return res.status(status || 400).json({ error });

    const keepIds = new Set(data.variants.map((v) => v.id).filter(Boolean));
    const keepSkus = new Set(data.variants.map((v) => v.sku));
    const toRemove = existing.variants.filter((v) => !keepIds.has(v.id) && !keepSkus.has(v.sku));

    // A variant sitting in someone's cart cannot just vanish.
    for (const variant of toRemove) {
      const inCart = await prisma.cartItem.count({ where: { variantId: variant.id } });
      if (inCart > 0) {
        return res.status(409).json({
          error: `Variant ${variant.sku} is in ${inCart} cart(s) and cannot be removed`,
        });
      }
    }

    const product = await prisma.$transaction(async (tx) => {
      for (const variant of toRemove) {
        await tx.productVariant.delete({ where: { id: variant.id } });
      }
      for (const v of data.variants) {
        const { id, ...fields } = v;
        const match =
          existing.variants.find((e) => e.id === id) ||
          existing.variants.find((e) => e.sku === v.sku);
        if (match) {
          await tx.productVariant.update({ where: { id: match.id }, data: fields });
        } else {
          await tx.productVariant.create({ data: { ...fields, productId: existing.id } });
        }
      }
      return tx.product.update({
        where: { id: existing.id },
        data: {
          name: data.name,
          slug: data.slug,
          description: data.description,
          status: data.status,
          images: data.images,
          categoryId: data.categoryId,
          subcategoryId: data.subcategoryId,
        },
        include: productInclude,
      });
    });

    await invalidateCatalog();
    await logAdminAction(req.user.id, "product.update", "Product", product.id, {
      name: product.name, slug: product.slug, status: product.status,
    });
    res.json({ product: serializeAdminProduct(product) });
  } catch (err) {
    if (err.code === "P2002") return res.status(409).json({ error: "Slug or SKU already exists" });
    console.error("Admin update product error:", err.message);
    res.status(500).json({ error: "Server error updating product" });
  }
};

export const updateProductStatus = async (req, res) => {
  const { status } = req.body ?? {};
  if (!["ACTIVE", "DRAFT", "ARCHIVED"].includes(status)) {
    return res.status(400).json({ error: "status must be ACTIVE, DRAFT or ARCHIVED" });
  }
  try {
    const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Product not found" });
    const product = await prisma.product.update({
      where: { id: existing.id },
      data: { status },
      include: productInclude,
    });
    await invalidateCatalog();
    await logAdminAction(req.user.id, "product.status", "Product", product.id, {
      from: existing.status, to: status, name: product.name,
    });
    res.json({ product: serializeAdminProduct(product) });
  } catch (err) {
    console.error("Admin product status error:", err.message);
    res.status(500).json({ error: "Server error updating product status" });
  }
};

// DELETE: hard delete only when nobody has it in a cart. If it is in carts,
// archive instead so checkout/history never point at a missing product.
export const deleteAdminProduct = async (req, res) => {
  try {
    const existing = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { variants: { select: { id: true } } },
    });
    if (!existing) return res.status(404).json({ error: "Product not found" });

    const cartCount = await prisma.cartItem.count({
      where: { variantId: { in: existing.variants.map((v) => v.id) } },
    });
    if (cartCount > 0) {
      const product = await prisma.product.update({
        where: { id: existing.id },
        data: { status: "ARCHIVED" },
        include: productInclude,
      });
      await invalidateCatalog();
      await logAdminAction(req.user.id, "product.archive_on_delete", "Product", product.id, {
        name: product.name, cartCount,
      });
      return res.json({
        archived: true,
        reason: `Product is in ${cartCount} cart(s), so it was archived instead of deleted`,
        product: serializeAdminProduct(product),
      });
    }

    await prisma.product.delete({ where: { id: existing.id } });
    await invalidateCatalog();
    await logAdminAction(req.user.id, "product.delete", "Product", existing.id, {
      name: existing.name, slug: existing.slug,
    });
    res.json({ deleted: true });
  } catch (err) {
    console.error("Admin delete product error:", err.message);
    res.status(500).json({ error: "Server error deleting product" });
  }
};

export const updateVariantStock = async (req, res) => {
  const { stock } = req.body ?? {};
  if (!isNonNegInt(stock)) {
    return res.status(400).json({ error: "stock must be a non-negative integer" });
  }
  try {
    const variant = await prisma.productVariant.findUnique({ where: { id: req.params.id } });
    if (!variant) return res.status(404).json({ error: "Variant not found" });
    const updated = await prisma.productVariant.update({
      where: { id: variant.id },
      data: { stock },
    });
    await invalidateCatalog();
    await logAdminAction(req.user.id, "variant.stock", "ProductVariant", updated.id, {
      sku: updated.sku, from: variant.stock, to: stock,
    });
    res.json({
      variant: {
        id: updated.id, sku: updated.sku, stock: updated.stock,
        pricePaise: updated.pricePaise, isDefault: updated.isDefault,
      },
    });
  } catch (err) {
    console.error("Admin variant stock error:", err.message);
    res.status(500).json({ error: "Server error updating stock" });
  }
};
