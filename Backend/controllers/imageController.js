import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { logAdminAction } from "../lib/audit.js";
import { log } from "../lib/log.js";

const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key,
  CLOUDINARY_API_SECRET: secret } = process.env;
const fake = process.env.NODE_ENV === "test" && process.env.CLOUDINARY_FAKE === "true";
const enabled = fake || Boolean(cloud && key && secret);
export const imageConfig = (_req, res) => res.json({ enabled });

async function upload(buffer) {
  if (fake) return { secure_url: "https://example.invalid/product.webp", public_id: randomUUID() };
  const timestamp = String(Math.floor(Date.now() / 1000));
  const form = new FormData();
  form.set("timestamp", timestamp);
  form.set("api_key", key);
  form.set("signature", createHash("sha256").update("timestamp=" + timestamp + secret).digest("hex"));
  form.set("file", new Blob([buffer], { type: "image/webp" }), "product.webp");
  const response = await fetch("https://api.cloudinary.com/v1_1/" + encodeURIComponent(cloud) + "/image/upload",
    { method: "POST", body: form, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error("Cloudinary unavailable");
  return response.json();
}

export async function uploadImage(req, res) {
  if (!enabled) return res.status(503).json({ error: "Uploads disabled. Paste an image URL." });
  const type = req.get("content-type")?.split(";")[0].toLowerCase();
  if (!Buffer.isBuffer(req.body) || !["image/jpeg", "image/png", "image/webp"].includes(type))
    return res.status(415).json({ error: "Choose a JPEG, PNG or WebP image" });
  let buffer;
  try {
    const image = sharp(req.body, { limitInputPixels: 24000000, failOn: "warning" });
    const metadata = await image.metadata();
    if ("image/" + metadata.format !== type) throw new Error("Mismatched type");
    buffer = await image.rotate().resize({ width: 2400, withoutEnlargement: true }).webp().toBuffer();
  } catch {
    return res.status(415).json({ error: "Invalid image or resolution above 24 megapixels" });
  }
  try {
    const result = await upload(buffer);
    if (!result.secure_url?.startsWith("https://")) throw new Error("Invalid upload response");
    await logAdminAction(req.user.id, "image.upload", "Image", result.public_id);
    res.status(201).json({ url: result.secure_url });
  } catch {
    log("error", "image upload failed");
    res.status(502).json({ error: "Upload failed. Try again or paste an image URL." });
  }
}
