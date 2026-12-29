import { reportEmailConfig } from "./lib/email.js";
import { hostname } from "node:os";
import { observeRequest } from "./middlewares/observe.js";
import { scrape } from "./lib/metrics.js";
import { log } from "./lib/log.js";
import { apiLimit } from "./middlewares/limits.js";
import express from "express";
import { redisHealth } from "./lib/redis.js";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";

import prisma from "./lib/prisma.js";
import authRoutes from "./routes/auth.js";
import cartRoutes from "./routes/cart.js";
import wishlistRoutes from "./routes/wishlist.js";
import productRoutes from "./routes/productRoutes.js";
import adminRoutes from "./routes/admin.js";
import categoryRoutes from "./routes/categoryRoutes.js";
import addressRoutes from "./routes/addresses.js";
import orderRoutes from "./routes/orders.js";
import paymentRoutes from "./routes/payments.js";


const app = express();
// Only enable behind a private ingress that sets the client address.
if (process.env.TRUST_PROXY_HOPS) {
  const hops = Number(process.env.TRUST_PROXY_HOPS);
  if (!Number.isSafeInteger(hops) || hops < 0) throw new Error("Invalid TRUST_PROXY_HOPS");
  app.set("trust proxy", hops);
}
app.disable("x-powered-by");
app.use(observeRequest);
app.use(helmet());
const PORT = process.env.PORT || 5000;

const allowedOrigins = (process.env.CLIENT_URLS || "http://localhost:5173,https://e-commerce-website-cyan-two.vercel.app")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Middleware
app.use(cors({
  origin: function(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  exposedHeaders: ["X-Cache", "X-Request-Id", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset", "RateLimit-Policy", "Retry-After"],
  credentials: true
}));
app.use("/api", apiLimit);
// Webhook signature is computed over the raw body, so this route gets
// a raw parser BEFORE the JSON parser touches anything.
app.use("/api/payments/webhook", express.raw({ type: "application/json", limit: "100kb" }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.get("/metrics", scrape);

// Static hosts build a sitemap at release time. Compose can use live slugs.
app.get("/sitemap.xml", async (_req, res) => {
  const origin = new URL(allowedOrigins[0]).origin;
  const paths = ["/", "/products", "/categories", "/new-arrivals", "/collections", "/sale",
    "/contacts", "/about", "/terms", "/privacy", "/refunds", "/shipping"];
  const products = await prisma.product.findMany({ where: { status: "ACTIVE" }, select: { slug: true } });
  for (const { slug } of products) paths.push("/product/" + encodeURIComponent(slug));
  res.type("application/xml").send('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    paths.map(path => "<url><loc>" + origin + path + "</loc></url>").join("") + "</urlset>");
});

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/products", productRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/addresses", addressRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);

app.get("/", (req, res) => {
  res.send("API is running...");
});

// Liveness: the process is up. Readiness: the database answers too.
app.get("/health", (req, res) => {
  res.json({ status: "ok", instance: hostname() });
});

app.get("/ready", async (req, res) => {
  const redis = await redisHealth();
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", redis });
  } catch (err) {
    log("error", "Readiness check failed");
    res.status(503).json({ status: "error", redis, error: "Database unavailable" });
  }
});

app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.message === "Not allowed by CORS" ? 403 : err.status || err.statusCode || 500;
  if (status >= 500) {
    log("error", "Server error");
  }
  res.status(status).json({
    error: status >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err.message || "Internal server error",
  });
});

const server = app.listen(Number(PORT), process.env.HOST || undefined, error => {
  if (error) {
    log("error", "listen failed", { code: error.code });
    process.exit(1);
  }
  log("info", "listening", { port: server.address().port });
  reportEmailConfig();
});
