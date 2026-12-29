CREATE TABLE "Coupon" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('PERCENT','FLAT')),
  "value" INTEGER NOT NULL CHECK ("value" > 0 AND ("kind" <> 'PERCENT' OR "value" <= 100)),
  "minimumPaise" INTEGER NOT NULL DEFAULT 0 CHECK ("minimumPaise" >= 0),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usageLimit" INTEGER NOT NULL CHECK ("usageLimit" > 0),
  "usedCount" INTEGER NOT NULL DEFAULT 0 CHECK ("usedCount" BETWEEN 0 AND "usageLimit"),
  "active" BOOLEAN NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");
ALTER TABLE "Order" ADD COLUMN "couponId" TEXT REFERENCES "Coupon"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "couponCode" TEXT, ADD COLUMN "discountPaise" INTEGER NOT NULL DEFAULT 0;
