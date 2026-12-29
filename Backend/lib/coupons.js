export class CouponError extends Error {}

export function normalizeCode(value) {
  if (typeof value !== "string" || !/^[a-z0-9_-]{1,32}$/i.test(value.trim()))
    throw new CouponError("Enter a valid coupon code.");
  return value.trim().toUpperCase();
}

export function quote(coupon, subtotalPaise) {
  if (!coupon?.active) throw new CouponError("Coupon is invalid or inactive.");
  if (coupon.expiresAt.getTime() <= Date.now()) throw new CouponError("Coupon has expired.");
  if (coupon.usedCount >= coupon.usageLimit) throw new CouponError("Coupon usage limit reached.");
  if (subtotalPaise < coupon.minimumPaise)
    throw new CouponError("Minimum subtotal is ₹" + (coupon.minimumPaise / 100).toFixed(2));
  const discountPaise = coupon.kind === "FLAT" ? Math.min(subtotalPaise, coupon.value)
    : Math.floor(subtotalPaise * coupon.value / 100);
  if (!discountPaise) throw new CouponError("Coupon does not apply to this subtotal.");
  return { couponId: coupon.id, couponCode: coupon.code, discountPaise };
}

export async function reserveCoupon(tx, input, subtotalPaise) {
  if (input === undefined) return { discountPaise: 0 };
  const code = normalizeCode(input);
  // Serialize the last redemption against both other buyers and admin edits.
  await tx.$queryRaw`SELECT id FROM "Coupon" WHERE code = ${code} FOR UPDATE`;
  const coupon = await tx.coupon.findUnique({ where: { code } });
  const snapshot = quote(coupon, subtotalPaise);
  await tx.coupon.update({ where: { code }, data: { usedCount: { increment: 1 } } });
  return snapshot;
}

// Called only after winning the order transition inside the transaction.
export async function releaseCoupon(tx, order) {
  if (order.couponId && order.status !== "CANCELLED") {
    await tx.coupon.update({ where: { id: order.couponId }, data: { usedCount: { decrement: 1 } } });
  }
}
