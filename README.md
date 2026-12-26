# CRAG

A full-stack e-commerce application built with React (Frontend) and Node.js/Express (Backend) with PostgreSQL via Prisma.

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS
- **Backend:** Node.js, Express
- **Database:** PostgreSQL (Supabase) with Prisma ORM
- **Auth:** JWT in httpOnly cookies

## Local Setup

The database is a **separate Supabase project created for CRAG** — do not reuse another app's project or database.

1. Create a new project at [supabase.com](https://supabase.com) and note the database password you set.
2. In the Supabase dashboard, open the **Connect** button (or Project Settings → Database) and copy both connection strings:
   - **Pooled** (transaction pooler, port `6543`) → `DATABASE_URL`, keeping `?pgbouncer=true&connection_limit=1` at the end.
   - **Direct** (port `5432`) → `DIRECT_URL`, used only for migrations.
   - If your database password contains special characters (`@`, `#`, `/`, …), URL-encode them in both strings (e.g. `@` → `%40`).
3. Backend:

   ```bash
   cd Backend
   cp .env.example .env   # paste DATABASE_URL / DIRECT_URL, set JWT_SECRET
   npm install
   npx prisma migrate deploy
   npm run db:seed
   # Create your admin account: set ADMIN_EMAIL / ADMIN_PASSWORD (min 10
   # chars) in Backend/.env yourself, run this once, then remove
   # ADMIN_PASSWORD from .env. Registration always creates CUSTOMERs;
   # this script is the only way an ADMIN is created.
   npm run db:seed:admin
   npm start              # http://localhost:5000, check /health and /ready
   ```

4. Frontend:

   ```bash
   cd Frontend
   cp .env.example .env   # VITE_API_URL=http://localhost:5000
   npm install
   npm run dev            # http://localhost:5173
   ```

Never commit `.env` files or paste database passwords/secrets into chat or code.

## Admin Panel

Log in with the seeded admin account and open `/admin`. Admins have full
control; every admin API route is enforced server-side (`ADMIN` role only,
customers get 403).

- **Dashboard** — store stats, low-stock variants, archived count.
- **Products** — add/edit products with variants (SKU, price, stock,
  size/color), inline stock editing, archive/restore, delete.
  Deleting a product that is in customer carts **archives** it instead of
  hard-deleting, so carts and history never point at a missing product.
  Archived/draft products disappear from the storefront immediately.
- **Categories** — create/rename/delete categories and subcategories
  (delete is blocked while products or subcategories exist).
- **Users** — promote/demote roles, disable/enable accounts (disabling
  logs the user out everywhere immediately).
- **Audit Log** — every admin change with who did it and when.

The storefront (home, shop, search, product pages, cart, wishlist) reads
from the same API, so admin changes reflect on the shop instantly.
Product images are URL-based for now; file-upload storage is a later phase.

## Orders & Checkout (Phases 4–5 — COD + Razorpay)

Checkout places **Cash on Delivery** orders, and **online orders via
Razorpay** (UPI/cards/netbanking) when Razorpay keys are configured.

- **Money:** integer paise everywhere, always calculated server-side from
  the cart. Frontend totals are display-only. Prices include tax (no
  separate tax line). Coupons/discounts are a later phase.
- **Shipping:** free on subtotal ≥ ₹999, otherwise ₹79.
- **Idempotency:** `POST /api/orders` requires an `Idempotency-Key`
  header. Replaying the same key returns the original order without
  touching stock or cart again — double clicks/retries cannot
  double-order.
- **Stock:** decremented inside the checkout transaction with a
  conditional update (`stock >= quantity`), so two checkouts racing for
  the last unit cannot both succeed. Cancelling restores stock.
- **Status flow:** `PENDING → CONFIRMED → SHIPPED → DELIVERED`;
  `CANCELLED` only from `PENDING`/`CONFIRMED` (customer or admin).
  Invalid jumps are rejected. Marking a COD order delivered sets
  payment status `PAID`. Revenue in admin stats = sum of PAID orders.
- **Snapshots:** order items copy product name/SKU/image/price at
  checkout, so later product edits/deletes never rewrite history.
- **Online payment flow:** checkout creates the order `PENDING`/unpaid
  with stock reserved for **30 minutes** (`paymentExpiresAt`), the server
  creates a Razorpay order for the exact total, and the frontend opens
  Razorpay Checkout. Success is confirmed two ways — signature verify
  (`POST /api/payments/verify`, fast path) and the signed webhook
  (`POST /api/payments/webhook`, authoritative) — both idempotent, both
  checking amount and HMAC signature. The browser callback alone is
  never trusted. Unpaid orders can retry from My Orders ("Pay now");
  after the window, `npm run payments:expire` (or the admin endpoint
  `POST /api/admin/orders/expire-unpaid`) cancels them and restores
  stock. A `payment.failed` webhook cancels + restores immediately.
- **Refunds:** not automated yet. Cancelling a PAID online order is
  blocked (400) so stock/money never diverge; refund manually from the
  Razorpay Dashboard if ever needed.
- **Demo data (optional):** set `SEED_DEMO_DATA=true` in `Backend/.env`
  and run `npm run db:seed:demo` to create a demo customer + 3 sample
  orders for showing the UI. **Demo only — never enable on a
  buyer/production database.**

### Razorpay test setup (store owner does this)

1. Create a Razorpay account, stay in **Test Mode**.
2. Dashboard → Settings → API Keys → generate test keys. Put them in
   `Backend/.env` yourself (never in chat, frontend, or git):
   `RAZORPAY_KEY_ID=rzp_test_...`, `RAZORPAY_KEY_SECRET=...`.
   Restart the backend; checkout's "Pay online" option enables itself.
3. Test payments: UPI `success@razorpay`, card `4111 1111 1111 1111`
   (any future expiry/CVV). Failure UPI: `failure@razorpay`.
4. Webhook (needs a public backend URL, so after deployment):
   Dashboard → Settings → Webhooks → add
   `https://<your-backend>/api/payments/webhook`, events
   `payment.captured`, `payment.failed`, `order.paid`, set a secret and
   put it in `Backend/.env` as `RAZORPAY_WEBHOOK_SECRET`.
5. Without keys, online checkout returns 503 and COD keeps working.
   `RAZORPAY_FAKE=true` is a test-only fake adapter for local
   development; it is refused in production — never enable it on a
   real deployment. Live keys + KYC are only for real selling.

---

## Deployment & Security Readiness

To ensure the application is secure and ready for deployment to platforms like Render or Vercel, the following changes have been made:

1. **Environment Variables**: Replaced hardcoded `localhost:5000` strings with dynamic environment variables (`VITE_API_URL` for the frontend and `CLIENT_URL` for the backend).
2. **HttpOnly Cookies for Auth**: Moved away from storing JWTs in `localStorage` to prevent Cross-Site Scripting (XSS) attacks. Both the short-lived `accessToken` and long-lived `refreshToken` are now securely set as HttpOnly cookies by the backend.
3. **Automated Token Refresh**: Implemented a custom API interceptor (`api.js`) on the frontend that automatically catches 401 Unauthorized errors and seamlessly calls a `/refresh` endpoint to obtain a new access token, ensuring uninterrupted user experience.
4. **Auto-Logout via Idle Timeout**: Added a `useIdleTimeout` hook that tracks user inactivity. If a user is inactive for a defined period (e.g., 15 minutes), the application automatically calls the backend `/logout` endpoint to clear cookies and redirects the user to the login screen.

---

## 🚀 Production-Grade Improvements

We're upgrading this project to production quality. Here's the roadmap — tackling one at a time:

### UI/UX Overhaul

- [ ] **1. Dashboard Redesign** — Complete redesign of the dashboard with modern aesthetics (glassmorphism, smooth gradients, premium card layouts, micro-animations)
- [ ] **2. Logo** — Design and integrate a proper brand logo across the app
- [ ] **3. Navbar Enhancement** — Add elevation, borders, polished styling, and smooth transitions to the navbar

### Planned (Future)

- [ ] Product listing & detail pages
- [ ] Cart & checkout flow
- [ ] User profile & order history
- [x] Admin panel
- [ ] Payment gateway integration
- [ ] Responsive mobile design
- [ ] Performance optimization & SEO



### Planned (Todo)
-[ ] Make shop by category responsive
-[ ] Scrape real data with proper descriptions and images
-[ ] Make the load more button functional



