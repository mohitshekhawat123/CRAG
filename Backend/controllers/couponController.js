import prisma from "../lib/prisma.js";
import { logAdminAction } from "../lib/audit.js";
import { CouponError, normalizeCode, quote } from "../lib/coupons.js";

export async function previewCoupon(req, res) {
  try {
    const code = normalizeCode(req.body?.couponCode);
    const coupon = await prisma.coupon.findUnique({ where: { code } });
    const items = await prisma.cartItem.findMany({ where: { userId: req.user.id }, include: { variant: true } });
    const subtotalPaise = items.reduce((sum, item) => sum + item.variant.pricePaise * item.quantity, 0);
    const { couponCode, discountPaise } = quote(coupon, subtotalPaise);
    res.json({ couponCode, discountPaise, subtotalPaise });
  } catch (error) {
    if (error instanceof CouponError) return res.status(400).json({ error: error.message });
    throw error;
  }
}

export async function listCoupons(_req, res) {
  res.json({ coupons: await prisma.coupon.findMany({ orderBy: { code: "asc" } }) });
}

function validate(body) {
  const { kind, value, minimumPaise = 0, usageLimit, active = true } = body;
  const expiresAt = new Date(body.expiresAt);
  if (!["FLAT", "PERCENT"].includes(kind) || typeof active !== "boolean" ||
      ![value, minimumPaise, usageLimit].every(n => Number.isInteger(n) && n >= 0 && n <= 2147483647) ||
      !usageLimit || !value || (kind === "PERCENT" && value > 100) ||
      typeof body.expiresAt !== "string" || !Number.isFinite(expiresAt.getTime()))
    throw new CouponError("Check the discount, minimum subtotal, expiry and usage limit.");
  return { code: normalizeCode(body.code), kind, value, minimumPaise, expiresAt, usageLimit, active };
}

export async function changeCoupon(req, res) {
  const id = req.params.id;
  const remove = req.method === "DELETE";
  try {
    const coupon = await prisma.$transaction(async tx => {
      if (!id) return tx.coupon.create({ data: validate(req.body ?? {}) });
      await tx.$queryRaw`SELECT id FROM "Coupon" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.coupon.findUnique({ where: { id } });
      if (!current) return null;
      if (remove) {
        if (current.usedCount) throw new CouponError("Deactivate a redeemed coupon instead of deleting it.");
        return tx.coupon.delete({ where: { id } });
      }
      const data = validate({ ...current, expiresAt: current.expiresAt.toISOString(), ...req.body });
      if (data.usageLimit < current.usedCount) throw new CouponError("Limit cannot be below current usage.");
      return tx.coupon.update({ where: { id }, data });
    });
    if (!coupon) return res.status(404).json({ error: "Coupon not found" });
    const action = remove ? "delete" : id ? "update" : "create";
    await logAdminAction(req.user.id, "coupon." + action, "Coupon", coupon.id, { code: coupon.code });
    res.status(id ? 200 : 201).json({ coupon });
  } catch (error) {
    if (error instanceof CouponError) return res.status(400).json({ error: error.message });
    if (error.code === "P2002") return res.status(409).json({ error: "Coupon code already exists." });
    throw error;
  }
}
