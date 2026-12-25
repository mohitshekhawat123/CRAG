import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const slugify = (value) =>
  value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

// Demo catalogue carried over from the old Mongo seed. Prices are in rupees
// here for readability and stored as paise on the default variant.
const demoProducts = [
  { name: "Gear 5 Oversized Graphic Tee", price: 1499, category: "Men", subcategory: "T-Shirts", image: "https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?q=80&w=1887&auto=format&fit=crop", description: "Oversized fit, 100% heavy cotton", rating: 4.8, reviews: 124 },
  { name: "Straw Hat Classic Denim", price: 2899, category: "Men", subcategory: "Jeans", image: "https://images.unsplash.com/photo-1542272604-787c3835535d?q=80&w=1926&auto=format&fit=crop", description: "Classic straight fit denim", rating: 4.6, reviews: 210 },
  { name: "Sanji's Signature Suit Jacket", price: 4999, category: "Men", subcategory: "Shirts", image: "https://images.unsplash.com/photo-1593030761757-71fae45fa0e7?q=80&w=2080&auto=format&fit=crop", description: "Formal attire for any grand line occasion", rating: 4.5, reviews: 34 },
  { name: "Zoro's Combat Boots", price: 3499, category: "Men", subcategory: "Shoes", image: "https://images.unsplash.com/photo-1608256246200-53e635b5b65f?q=80&w=1974&auto=format&fit=crop", description: "Sturdy boots for sword fighting", rating: 4.9, reviews: 88 },
  { name: "Nami Navigator Crop Top", price: 2499, category: "Women", subcategory: "Tops", image: "https://images.unsplash.com/photo-1503342394128-c104d54dba01?q=80&w=1974&auto=format&fit=crop", description: "Comfortable crop top for hot weather", rating: 5.0, reviews: 84 },
  { name: "Hancock Elegance Dress", price: 5499, category: "Women", subcategory: "Dresses", image: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1964&auto=format&fit=crop", description: "Premium evening dress", rating: 4.9, reviews: 112 },
  { name: "Robin's Vintage Handbag", price: 2999, category: "Women", subcategory: "Handbags", image: "https://images.unsplash.com/photo-1584916201218-f4242ceb4809?q=80&w=2015&auto=format&fit=crop", description: "Leather handbag with archaeological designs", rating: 4.7, reviews: 65 },
  { name: "Chopper Youth Hoodie", price: 1899, category: "Children", subcategory: "Clothing", image: "https://images.unsplash.com/photo-1622290291468-a28f7a7dc6a8?q=80&w=1972&auto=format&fit=crop", description: "Cute toddler hoodie", rating: 4.9, reviews: 430 },
  { name: "Thousand Sunny Plushi Toy", price: 899, category: "Children", subcategory: "Toys", image: "https://images.unsplash.com/photo-1558066118-bfbe2fbaaa96?q=80&w=1965&auto=format&fit=crop", description: "Soft toy ship", rating: 4.8, reviews: 320 },
  { name: "Law's Beanie", price: 899, category: "Accessories", subcategory: "Hats", image: "https://images.unsplash.com/photo-1576871337622-98d48d1cf531?q=80&w=2187&auto=format&fit=crop", description: "Polar tang themed beanie", rating: 4.9, reviews: 430 },
  { name: "Doflamingo Sunglasses", price: 1599, category: "Accessories", subcategory: "Sunglasses", image: "https://images.unsplash.com/photo-1511499767150-a48a237f0083?q=80&w=2080&auto=format&fit=crop", description: "Pink tinted sunglasses", rating: 4.7, reviews: 215 },
  { name: "Log Pose Watch", price: 4199, category: "Accessories", subcategory: "Watches", image: "https://images.unsplash.com/photo-1523275323863-8a30aa0cc0c1?q=80&w=1974&auto=format&fit=crop", description: "Never get lost", rating: 4.6, reviews: 48 },
];

async function upsertCategory(name, parent = null) {
  const slug = parent ? `${parent.slug}-${slugify(name)}` : slugify(name);
  return prisma.category.upsert({
    where: { slug },
    update: { name, parentId: parent?.id ?? null },
    create: { name, slug, parentId: parent?.id ?? null },
  });
}

async function main() {
  for (const [index, item] of demoProducts.entries()) {
    const category = await upsertCategory(item.category);
    const subcategory = await upsertCategory(item.subcategory, category);
    const slug = slugify(item.name);

    const product = await prisma.product.upsert({
      where: { slug },
      update: {
        name: item.name,
        description: item.description,
        categoryId: category.id,
        subcategoryId: subcategory.id,
        status: "ACTIVE",
        rating: item.rating,
        reviewCount: item.reviews,
        images: [item.image],
      },
      create: {
        name: item.name,
        slug,
        description: item.description,
        categoryId: category.id,
        subcategoryId: subcategory.id,
        status: "ACTIVE",
        rating: item.rating,
        reviewCount: item.reviews,
        images: [item.image],
      },
    });

    const sku = `CRAG-${String(index + 1).padStart(3, "0")}`;
    await prisma.productVariant.upsert({
      where: { sku },
      update: {
        productId: product.id,
        pricePaise: item.price * 100,
        stock: 25,
        isDefault: true,
      },
      create: {
        productId: product.id,
        sku,
        pricePaise: item.price * 100,
        stock: 25,
        attributes: {},
        isDefault: true,
      },
    });
  }

  const [categories, products, variants] = await Promise.all([
    prisma.category.count(),
    prisma.product.count(),
    prisma.productVariant.count(),
  ]);
  console.log(`Seed complete: ${categories} categories, ${products} products, ${variants} variants`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
