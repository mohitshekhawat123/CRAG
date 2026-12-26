import { log } from "./log.js";
import prisma from "./prisma.js";

// Records an admin mutation. Audit failures must never break the actual
// operation, so errors are logged and swallowed.
export const logAdminAction = async (adminId, action, entity, entityId, details = {}) => {
  try {
    await prisma.adminAuditLog.create({
      data: { adminId, action, entity, entityId: entityId ?? null, details },
    });
  } catch (err) {
    log("error", "Audit log error");
  }
};

export const slugify = (value) =>
  String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const parsePagination = (query, defaultLimit = 20) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
};

export const paginationMeta = (total, page, limit) => ({
  total,
  page,
  limit,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});
