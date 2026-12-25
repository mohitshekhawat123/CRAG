// Creates (or promotes) the store admin from environment variables.
// The admin email/password are set by the store owner in Backend/.env —
// they are never hardcoded, logged, or committed. Run once:
//   npm run db:seed:admin
// Afterwards ADMIN_PASSWORD can be removed from .env.
import { config } from "dotenv";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

config();

const prisma = new PrismaClient();

const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || "";
const name = (process.env.ADMIN_NAME || "").trim() || null;

async function main() {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error(
      "ADMIN_EMAIL is missing or invalid. Set it in Backend/.env and run again."
    );
    process.exit(1);
  }
  if (password.length < 10) {
    console.error(
      "ADMIN_PASSWORD is missing or too short (minimum 10 characters). Set it in Backend/.env and run again."
    );
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const admin = await prisma.user.upsert({
    where: { email },
    update: { role: "ADMIN", passwordHash, ...(name ? { name } : {}) },
    create: { email, passwordHash, name, role: "ADMIN" },
    select: { id: true, email: true, role: true },
  });

  console.log(`Admin ready: ${admin.email} (role ${admin.role})`);
  console.log("You can now remove ADMIN_PASSWORD from Backend/.env.");
}

main()
  .catch((err) => {
    console.error("Admin seed failed:", err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
