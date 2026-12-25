import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// DEMO ONLY. Creates a demo customer, an address and three sample COD
// orders (PENDING / CONFIRMED / DELIVERED+PAID) so the orders UI can be
// shown without placing real orders. Runs ONLY when SEED_DEMO_DATA=true;
// never enable it on a buyer/production database. Idempotent by
// orderNumber — re-running changes nothing. Stock is not decremented
// (these are historical demo orders, not live checkouts).
const prisma = new PrismaClient();

const shippingFor = (subtotalPaise) => (subtotalPaise >= 99900 ? 0 : 7900);

async function main() {
  if (process.env.SEED_DEMO_DATA !== "true") {
    console.log("SEED_DEMO_DATA is not 'true' — skipping demo orders seed.");
    return;
  }

  const email = process.env.DEMO_CUSTOMER_EMAIL || "demo.customer@crag.demo";
  const password = process.env.DEMO_CUSTOMER_PASSWORD || "DemoCustomer@123";
  const customer = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name: "Demo Customer",
      passwordHash: await bcrypt.hash(password, 10),
      role: "CUSTOMER",
    },
  });

  const addressData = {
    fullName: "Demo Customer",
    phone: "9876543210",
    line1: "12 Demo Street, MG Road",
    line2: null,
    city: "Jaipur",
    state: "Rajasthan",
    pincode: "302001",
    country: "India",
  };
  const existingAddress = await prisma.address.findFirst({
    where: { userId: customer.id },
  });
  if (!existingAddress) {
    await prisma.address.create({
      data: { ...addressData, userId: customer.id, isDefault: true },
    });
  }

  const variants = await prisma.productVariant.findMany({
    where: { product: { status: "ACTIVE" } },
    include: { product: true },
    orderBy: { sku: "asc" },
    take: 3,
  });
  if (variants.length === 0) {
    throw new Error("No active products found — run npm run db:seed first");
  }

  const demoOrders = [
    { orderNumber: "CRAG-DEMO-001", status: "PENDING", paymentStatus: "PENDING", variant: variants[0], quantity: 1 },
    { orderNumber: "CRAG-DEMO-002", status: "CONFIRMED", paymentStatus: "PENDING", variant: variants[1] ?? variants[0], quantity: 2 },
    { orderNumber: "CRAG-DEMO-003", status: "DELIVERED", paymentStatus: "PAID", variant: variants[2] ?? variants[0], quantity: 1 },
  ];

  const flow = ["PENDING", "CONFIRMED", "SHIPPED", "DELIVERED"];
  for (const demo of demoOrders) {
    const exists = await prisma.order.findUnique({
      where: { orderNumber: demo.orderNumber },
    });
    if (exists) continue;

    const subtotalPaise = demo.variant.pricePaise * demo.quantity;
    const shippingPaise = shippingFor(subtotalPaise);
    const historyStatuses = flow.slice(0, flow.indexOf(demo.status) + 1);
    await prisma.order.create({
      data: {
        orderNumber: demo.orderNumber,
        userId: customer.id,
        status: demo.status,
        paymentMethod: "COD",
        paymentStatus: demo.paymentStatus,
        subtotalPaise,
        shippingPaise,
        totalPaise: subtotalPaise + shippingPaise,
        shippingAddress: addressData,
        idempotencyKey: `demo-seed-${demo.orderNumber}`,
        deliveredAt: demo.status === "DELIVERED" ? new Date() : null,
        items: {
          create: [{
            productId: demo.variant.productId,
            variantId: demo.variant.id,
            productName: demo.variant.product.name,
            sku: demo.variant.sku,
            image: demo.variant.product.images?.[0] ?? null,
            attributes: demo.variant.attributes ?? {},
            unitPricePaise: demo.variant.pricePaise,
            quantity: demo.quantity,
            lineTotalPaise: subtotalPaise,
          }],
        },
        history: {
          create: historyStatuses.map((status) => ({
            status,
            note: "Demo seed order",
            changedById: customer.id,
          })),
        },
      },
    });
  }

  const orders = await prisma.order.count({
    where: { orderNumber: { startsWith: "CRAG-DEMO-" } },
  });
  console.log(`Demo seed complete: customer ${email}, ${orders} demo orders`);
}

main()
  .catch((error) => {
    console.error("Demo seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
