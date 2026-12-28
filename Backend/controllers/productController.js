import { log } from "../lib/log.js";
import { sendCatalog } from "../lib/cache.js";
import prisma from "../lib/prisma.js";
import { parsePagination, paginationMeta } from "../lib/audit.js";

const categoryFilter = (value) => ({
  OR: [
    { name: { equals: value, mode: "insensitive" } },
    { slug: { equals: value, mode: "insensitive" } },
  ],
});

const productInclude = {
  category: true,
  subcategory: true,
  variants: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
};

// Storefront shape: old field names (price rupees, category/subcategory
// names, image, reviews) plus slug, images, stock, inStock, originalPrice,
// sizes/colors derived from variant attributes, and full variants.
export const serializePublicProduct = (product) => {
  const defaultVariant =
    product.variants.find((v) => v.isDefault) ?? product.variants[0];
  const stock = product.variants.reduce((sum, v) => sum + v.stock, 0);
  const sizes = [...new Set(product.variants.map((v) => v.attributes?.size).filter(Boolean))];
  const colors = [...new Set(product.variants.map((v) => v.attributes?.color).filter(Boolean))];
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    price: defaultVariant ? defaultVariant.pricePaise / 100 : 0,
    originalPrice: defaultVariant?.compareAtPricePaise
      ? defaultVariant.compareAtPricePaise / 100
      : null,
    category: product.category.name,
    categorySlug: product.category.slug,
    subcategory: product.subcategory?.name ?? null,
    subcategorySlug: product.subcategory?.slug ?? null,
    image: product.images[0] ?? null,
    images: product.images,
    description: product.description,
    rating: product.rating,
    reviews: product.reviewCount,
    reviewList: product.reviews,
    stock,
    inStock: stock > 0,
    sizes,
    colors,
    createdAt: product.createdAt,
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
  };
};

// GET /api/products — ACTIVE only. Filters: category, subcategory
// (name or slug), q (name/description search). Sort: price_asc,
// price_desc, rating, newest (default). Without page/limit returns a
// plain array (back-compatible); with them returns { products, pagination }.
export const getProducts = async (req, res) => {
  try {
    const { category, subcategory, q, sort } = req.query;
    const where = { status: "ACTIVE" };
    if (typeof category === "string" && category.trim()) {
      where.category = categoryFilter(category.trim());
    }
    if (typeof subcategory === "string" && subcategory.trim()) {
      where.subcategory = categoryFilter(subcategory.trim());
    }
    if (typeof q === "string" && q.trim()) {
      where.OR = [
        { name: { contains: q.trim(), mode: "insensitive" } },
        { description: { contains: q.trim(), mode: "insensitive" } },
      ];
    }

    const products = await prisma.product.findMany({
      where,
      include: productInclude,
      orderBy: { createdAt: "desc" },
    });
    let serialized = products.map(serializePublicProduct);

    if (sort === "price_asc") serialized.sort((a, b) => a.price - b.price);
    else if (sort === "price_desc") serialized.sort((a, b) => b.price - a.price);
    else if (sort === "rating") serialized.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
    // newest is the DB order already.

    if (req.query.page !== undefined || req.query.limit !== undefined) {
      const { page, limit, skip } = parsePagination(req.query);
      return await sendCatalog(res, {
        products: serialized.slice(skip, skip + limit),
        pagination: paginationMeta(serialized.length, page, limit),
      });
    }
    await sendCatalog(res, serialized);
  } catch (error) {
    log("error", "Error fetching products");
    res.status(500).json({ error: "Server error fetching products" });
  }
};

// GET /api/products/:idOrSlug — single ACTIVE product.
export const getProductByIdOrSlug = async (req, res) => {
  try {
    const { idOrSlug } = req.params;
    const product = await prisma.product.findFirst({
      where: {
        status: "ACTIVE",
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
      },
      include: {
        ...productInclude,
        reviews: { where: { hidden: false }, orderBy: { updatedAt: "desc" },
          select: { id: true, rating: true, text: true, updatedAt: true } },
      },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });
    await sendCatalog(res, { product: serializePublicProduct(product) });
  } catch (error) {
    log("error", "Error fetching product");
    res.status(500).json({ error: "Server error fetching product" });
  }
};
