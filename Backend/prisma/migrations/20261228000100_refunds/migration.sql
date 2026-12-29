ALTER TYPE "OrderStatus" ADD VALUE 'REFUNDED';
ALTER TYPE "PaymentRecordStatus" ADD VALUE 'REFUNDED';
ALTER TYPE "PaymentStatus" ADD VALUE 'REFUND_PENDING';
ALTER TABLE "Order" ADD COLUMN "refundRequestedAt" TIMESTAMP(3), ADD COLUMN "refundId" TEXT;
CREATE UNIQUE INDEX "Order_refundId_key" ON "Order"("refundId");
