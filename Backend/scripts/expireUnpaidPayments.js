// Cancels unpaid Razorpay orders past their 30-minute payment window
// and restores reserved stock. Run manually or from cron/scheduler:
//   npm run payments:expire
import { config } from "dotenv";
config();
const { expireUnpaidOrders } = await import("../lib/payments.js");
const { default: prisma } = await import("../lib/prisma.js");

const expired = await expireUnpaidOrders();
console.log(`Expired ${expired.length} unpaid order(s)${expired.length ? `: ${expired.join(", ")}` : ""}`);
await prisma.$disconnect();
