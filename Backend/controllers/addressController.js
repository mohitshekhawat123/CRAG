import prisma from "../lib/prisma.js";
import { validateAddressInput, serializeAddress } from "../lib/orders.js";

// Address book. Every query is scoped to req.user.id, so another user's
// address id simply looks like it does not exist (404, no leakage).

export const listAddresses = async (req, res) => {
  try {
    const addresses = await prisma.address.findMany({
      where: { userId: req.user.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
    res.json({ addresses: addresses.map(serializeAddress) });
  } catch (err) {
    console.error("listAddresses error:", err.message);
    res.status(500).json({ error: "Failed to fetch addresses" });
  }
};

export const createAddress = async (req, res) => {
  const { error, value } = validateAddressInput(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const makeDefault = req.body?.isDefault === true;
  try {
    const address = await prisma.$transaction(async (tx) => {
      const count = await tx.address.count({ where: { userId: req.user.id } });
      const isDefault = makeDefault || count === 0;
      if (isDefault) {
        await tx.address.updateMany({
          where: { userId: req.user.id },
          data: { isDefault: false },
        });
      }
      return tx.address.create({
        data: { ...value, userId: req.user.id, isDefault },
      });
    });
    res.status(201).json({ address: serializeAddress(address) });
  } catch (err) {
    console.error("createAddress error:", err.message);
    res.status(500).json({ error: "Failed to create address" });
  }
};

export const updateAddress = async (req, res) => {
  const { error, value } = validateAddressInput(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const makeDefault = req.body?.isDefault === true;
  try {
    const existing = await prisma.address.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!existing) return res.status(404).json({ error: "Address not found" });

    const address = await prisma.$transaction(async (tx) => {
      if (makeDefault) {
        await tx.address.updateMany({
          where: { userId: req.user.id },
          data: { isDefault: false },
        });
      }
      return tx.address.update({
        where: { id: existing.id },
        data: { ...value, isDefault: makeDefault || existing.isDefault },
      });
    });
    res.json({ address: serializeAddress(address) });
  } catch (err) {
    console.error("updateAddress error:", err.message);
    res.status(500).json({ error: "Failed to update address" });
  }
};

export const deleteAddress = async (req, res) => {
  try {
    const existing = await prisma.address.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!existing) return res.status(404).json({ error: "Address not found" });

    await prisma.$transaction(async (tx) => {
      await tx.address.delete({ where: { id: existing.id } });
      // Keep exactly one default when addresses remain.
      if (existing.isDefault) {
        const next = await tx.address.findFirst({
          where: { userId: req.user.id },
          orderBy: { createdAt: "asc" },
        });
        if (next) {
          await tx.address.update({
            where: { id: next.id },
            data: { isDefault: true },
          });
        }
      }
    });
    res.json({ message: "Address deleted" });
  } catch (err) {
    console.error("deleteAddress error:", err.message);
    res.status(500).json({ error: "Failed to delete address" });
  }
};
