import prisma from "../lib/prisma.js";

const categoryFilter = (value) => ({
  OR: [
    { name: { equals: value, mode: "insensitive" } },
    { slug: { equals: value, mode: "insensitive" } },
  ],
});

// GET /api/products — ACTIVE products only, optional category/subcategory
// filters matched case-insensitively against category name or slug.
// Response keeps the old field names (price in rupees, category/subcategory
// names, image, reviews) and adds slug, images, stock and variants.
export const getProducts = async (req, res) => {
  try {
    const { category, subcategory } = req.query;

    const where = { status: "ACTIVE" };
    if (typeof category === "string" && category.trim()) {
      where.category = categoryFilter(category.trim());
    }
    if (typeof subcategory === "string" && subcategory.trim()) {
      where.subcategory = categoryFilter(subcategory.trim());
    }

    const products = await prisma.product.findMany({
      where,
      include: {
        category: true,
        subcategory: true,
        variants: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
      },
      orderBy: { createdAt: "asc" },
    });

    res.status(200).json(
      products.map((product) => {
        const defaultVariant =
          product.variants.find((variant) => variant.isDefault) ??
          product.variants[0];
        return {
          id: product.id,
          name: product.name,
          slug: product.slug,
          price: defaultVariant ? defaultVariant.pricePaise / 100 : 0,
          category: product.category.name,
          subcategory: product.subcategory?.name ?? null,
          image: product.images[0] ?? null,
          images: product.images,
          description: product.description,
          rating: product.rating,
          reviews: product.reviewCount,
          stock: product.variants.reduce(
            (sum, variant) => sum + variant.stock,
            0
          ),
          variants: product.variants.map((variant) => ({
            id: variant.id,
            sku: variant.sku,
            pricePaise: variant.pricePaise,
            price: variant.pricePaise / 100,
            compareAtPricePaise: variant.compareAtPricePaise,
            stock: variant.stock,
            attributes: variant.attributes,
            isDefault: variant.isDefault,
          })),
        };
      })
    );
  } catch (error) {
    console.error("Error fetching products:", error.message);
    res.status(500).json({ message: "Server error fetching products" });
  }
};
