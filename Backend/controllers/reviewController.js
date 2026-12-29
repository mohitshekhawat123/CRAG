import prisma from "../lib/prisma.js";
import { invalidateCatalog } from "../lib/cache.js";
import { logAdminAction, parsePagination, paginationMeta } from "../lib/audit.js";

async function eligible(db, productId, userId) {
  return Boolean(await db.orderItem.findFirst({
    where: { productId, order: { userId, status: "DELIVERED" }, product: { status: "ACTIVE" } },
    select: { id: true },
  }));
}

// Lock the product first so concurrent reviews cannot overwrite a newer average.
async function edit(productId, change) {
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${productId} FOR UPDATE`;
    const review = await change(tx);
    if (!review) return null;
    const stats = await tx.review.aggregate({
      where: { productId, hidden: false }, _avg: { rating: true }, _count: true,
    });
    await tx.product.update({ where: { id: productId },
      data: { rating: stats._avg.rating ?? 0, reviewCount: stats._count } });
    return review;
  });
  if (result) await invalidateCatalog();
  return result;
}

export async function myReview(req, res) {
  const key = { productId: req.params.id, userId: req.user.id };
  const review = await prisma.review.findUnique({ where: { productId_userId: key } });
  res.set("Cache-Control", "no-store").json({ review, eligible: await eligible(prisma, key.productId, key.userId) });
}

export async function saveReview(req, res) {
  const { rating, text } = req.body ?? {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 ||
      typeof text !== "string" || !text.trim() || text.trim().length > 2000)
    return res.status(400).json({ error: "Choose 1–5 stars and write 1–2000 characters." });
  const productId = req.params.id;
  const userId = req.user.id;
  const values = { rating, text: text.trim() };
  const review = await edit(productId, async tx => {
    if (!await eligible(tx, productId, userId)) return null;
    return tx.review.upsert({
      where: { productId_userId: { productId, userId } },
      create: { productId, userId, ...values }, update: values,
    });
  });
  if (!review) return res.status(403).json({ error: "A delivered purchase is required." });
  res.json({ review });
}

export async function listReviews(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const [reviews, total] = await Promise.all([
    prisma.review.findMany({ skip, take: limit, orderBy: { updatedAt: "desc" },
      include: { product: { select: { name: true } } } }),
    prisma.review.count(),
  ]);
  res.json({ reviews, pagination: paginationMeta(total, page, limit) });
}

export async function moderate(req, res) {
  const hidden = req.body?.hidden;
  if (typeof hidden !== "boolean") return res.status(400).json({ error: "Specify hidden" });
  const where = { id: req.params.id };
  const current = await prisma.review.findUnique({ where });
  if (!current) return res.status(404).json({ error: "Review not found" });
  const review = await edit(current.productId, tx => tx.review.update({ where, data: { hidden } }));
  await logAdminAction(req.user.id, hidden ? "review.hide" : "review.unhide", "Review", review.id);
  res.json({ review });
}
