import { sendCatalog, invalidateCatalog } from "../lib/cache.js";
import prisma from "../lib/prisma.js";
import { logAdminAction, slugify } from "../lib/audit.js";

// Tree with product counts. Counts include products where the category is
// the main category or the subcategory.
const fetchCategoryTree = async () => {
  const categories = await prisma.category.findMany({
    include: {
      _count: { select: { products: true, subcategorizedProducts: true } },
    },
    orderBy: [{ parentId: "asc" }, { name: "asc" }],
  });
  const serialize = (c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    parentId: c.parentId,
    productCount: c._count.products + c._count.subcategorizedProducts,
    children: [],
  });
  const byId = new Map(categories.map((c) => [c.id, serialize(c)]));
  const roots = [];
  for (const c of categories) {
    const node = byId.get(c.id);
    if (c.parentId && byId.has(c.parentId)) byId.get(c.parentId).children.push(node);
    else roots.push(node);
  }
  return roots;
};

// Public: GET /api/categories — storefront filters/navigation.
export const getPublicCategories = async (req, res) => {
  try {
    await sendCatalog(res, { categories: await fetchCategoryTree() });
  } catch (err) {
    console.error("Categories error:", err.message);
    res.status(500).json({ error: "Server error fetching categories" });
  }
};

export const listAdminCategories = async (req, res) => {
  try {
    res.json({ categories: await fetchCategoryTree() });
  } catch (err) {
    console.error("Admin categories error:", err.message);
    res.status(500).json({ error: "Server error fetching categories" });
  }
};

const validateCategory = async ({ name, slugInput, parentId, existingId = null }) => {
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName) return { error: "Category name is required" };

  let parent = null;
  if (parentId) {
    parent = await prisma.category.findUnique({ where: { id: String(parentId) } });
    if (!parent) return { error: "Parent category not found" };
    if (parent.parentId) return { error: "Parent must be a top-level category" };
    if (parent.id === existingId) return { error: "A category cannot be its own parent" };
  }

  const slug = slugify(slugInput || (parent ? `${parent.slug}-${cleanName}` : cleanName));
  if (!slug) return { error: "A valid slug is required" };
  const clash = await prisma.category.findUnique({ where: { slug } });
  if (clash && clash.id !== existingId) {
    return { error: `Slug "${slug}" is already used`, status: 409 };
  }
  return { data: { name: cleanName, slug, parentId: parent?.id ?? null } };
};

export const createAdminCategory = async (req, res) => {
  try {
    const { error, status, data } = await validateCategory({
      name: req.body?.name,
      slugInput: req.body?.slug,
      parentId: req.body?.parentId,
    });
    if (error) return res.status(status || 400).json({ error });
    const category = await prisma.category.create({ data });
    await invalidateCatalog();
    await logAdminAction(req.user.id, "category.create", "Category", category.id, {
      name: category.name, slug: category.slug, parentId: category.parentId,
    });
    res.status(201).json({ category });
  } catch (err) {
    if (err.code === "P2002") return res.status(409).json({ error: "Category slug already exists" });
    console.error("Admin create category error:", err.message);
    res.status(500).json({ error: "Server error creating category" });
  }
};

export const updateAdminCategory = async (req, res) => {
  try {
    const existing = await prisma.category.findUnique({
      where: { id: req.params.id },
      include: { children: { select: { id: true } } },
    });
    if (!existing) return res.status(404).json({ error: "Category not found" });

    const parentId = req.body?.parentId !== undefined ? req.body.parentId : existing.parentId;
    // A category with children cannot become a subcategory (would create
    // a third level / cycle).
    if (parentId && existing.children.length > 0) {
      return res.status(409).json({
        error: "Category has subcategories and cannot become a subcategory itself",
      });
    }
    const { error, status, data } = await validateCategory({
      name: req.body?.name ?? existing.name,
      slugInput: req.body?.slug ?? existing.slug,
      parentId,
      existingId: existing.id,
    });
    if (error) return res.status(status || 400).json({ error });

    const category = await prisma.category.update({ where: { id: existing.id }, data });
    await invalidateCatalog();
    await logAdminAction(req.user.id, "category.update", "Category", category.id, {
      name: category.name, slug: category.slug, parentId: category.parentId,
    });
    res.json({ category });
  } catch (err) {
    if (err.code === "P2002") return res.status(409).json({ error: "Category slug already exists" });
    console.error("Admin update category error:", err.message);
    res.status(500).json({ error: "Server error updating category" });
  }
};

export const deleteAdminCategory = async (req, res) => {
  try {
    const existing = await prisma.category.findUnique({
      where: { id: req.params.id },
      include: {
        children: { select: { id: true } },
        _count: { select: { products: true, subcategorizedProducts: true } },
      },
    });
    if (!existing) return res.status(404).json({ error: "Category not found" });
    if (existing.children.length > 0) {
      return res.status(409).json({ error: "Category has subcategories; delete or move them first" });
    }
    const productCount = existing._count.products + existing._count.subcategorizedProducts;
    if (productCount > 0) {
      return res.status(409).json({
        error: `Category has ${productCount} product(s); move them first`,
      });
    }
    await prisma.category.delete({ where: { id: existing.id } });
    await invalidateCatalog();
    await logAdminAction(req.user.id, "category.delete", "Category", existing.id, {
      name: existing.name, slug: existing.slug,
    });
    res.json({ deleted: true });
  } catch (err) {
    console.error("Admin delete category error:", err.message);
    res.status(500).json({ error: "Server error deleting category" });
  }
};
