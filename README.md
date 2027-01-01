# CRAG

<p>
  <a href="https://crag-navy.vercel.app/"><img src="https://img.shields.io/badge/Live_Demo-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Live demo"/></a>
  <img src="https://img.shields.io/badge/React-000000?style=for-the-badge&logo=react&logoColor=white" alt="React"/>
  <img src="https://img.shields.io/badge/Node.js-000000?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js"/>
  <img src="https://img.shields.io/badge/PostgreSQL-000000?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL"/>
  <img src="https://img.shields.io/badge/Redis-000000?style=for-the-badge&logo=redis&logoColor=white" alt="Redis"/>
  <img src="https://img.shields.io/badge/Docker-000000?style=for-the-badge&logo=docker&logoColor=white" alt="Docker"/>
</p>

**Live demo:** https://crag-navy.vercel.app/ · **API:** https://crag-fqqa.onrender.com (Razorpay in test mode)

A full-stack e-commerce application built with React (Frontend) and Node.js/Express (Backend) with PostgreSQL via Prisma.

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS
- **Backend:** Node.js, Express
- **Database:** PostgreSQL (Supabase) with Prisma ORM
- **Auth:** JWT in httpOnly cookies

For the local container stack, see [Phase 7](#phase-7--docker-and-deployment).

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
Product images support pasted URLs and optional server-signed Cloudinary uploads.

## Orders & Checkout (Phases 4–5 — COD + Razorpay)

Checkout places **Cash on Delivery** orders, and **online orders via
Razorpay** (UPI/cards/netbanking) when Razorpay keys are configured.

- **Money:** integer paise everywhere, always calculated server-side from
  the cart. Frontend totals are display-only. Prices include tax (no
  separate tax line). See Phase 8 for coupon rules.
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
- **Refunds** follow the full-refund process described in Phase 8.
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
   `payment.captured`, `payment.failed`, `order.paid`, `refund.created`,
   `refund.processed`. Set a secret and
   put it in `Backend/.env` as `RAZORPAY_WEBHOOK_SECRET`.
5. Without keys, online checkout returns 503 and COD keeps working.
   `RAZORPAY_FAKE=true` is a test-only fake adapter for local
   development; it is refused in production — never enable it on a
   real deployment. Live keys + KYC are only for real selling.

---

## Phase 6 — caching, traffic controls and system health

PostgreSQL remains the source of truth for stock, cart contents, orders and
payments. Redis shares short-lived catalog responses and request counters
across API replicas. No additional database tables are required.

### Run locally

Run `npm ci` in Backend after switching branches. To try Redis, run
`docker run --rm --name crag-redis -p 127.0.0.1:6379:6379 redis:7-alpine`
in another terminal. Set `REDIS_URL=redis://127.0.0.1:6379` in
`Backend/.env` and restart the API with `npm start`. For hosted Redis use
the provider's TLS connection string (`rediss://`). Keep credentials out
of Git. Use the same optional `REDIS_PREFIX` on all replicas and scheduled
jobs for one store, and different prefixes for environments sharing a server.

Leave `REDIS_URL` empty to skip Redis. `GET /ready` reports Redis as
`disabled`, `unavailable` or `ok` with ping time. PostgreSQL failure returns
503. Redis failure alone keeps readiness at 200. During an outage reads go
to PostgreSQL and rate counters live in each API process. The client retries
automatically. Local counters are independent and reset on restart.

### Catalog consistency

Only successful public reads populate Redis. Product lists (including
filters, pagination and sorting) and product details by ID or slug expire
after 60 seconds. Category trees expire after 300 seconds. Inspect
`X-Cache` for `HIT`, `MISS` or `BYPASS`. Cart, auth, order and admin responses
never enter the catalog cache.

Every committed admin product, variant stock or category write, new order,
cancellation or payment-related stock restoration rotates one generation
key. This deliberately invalidates all catalog views, including old slugs
and query combinations, without scanning Redis. Earlier reads can only
write to their previous generation. Old entries expire by TTL. A writer
that loses Redis retries invalidation on reconnection. If that writer
exits first, another replica can serve old data until TTL expiry.
Checkout always checks stock in the database transaction.

### Rate limits

| Scope | Fixed window | Key |
| --- | --- | --- |
| General API | 600 per minute | Client IP |
| Login and registration combined | 10 per 15 minutes | IP and normalized email |
| Order creation | 20 per minute | Authenticated user |
| Payment verification | 30 per minute | Authenticated user |

Redis increments counters and sets expiry atomically. Identities are hashed
in keys. The general limit also applies before the narrower limits.
`POST /api/payments/webhook` is exempt and retains raw-body signature checks.
Read `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (seconds)
and `RateLimit-Policy` on responses. A 429 includes `Retry-After` in seconds.
Express uses the socket IP by default. Behind a proxy, configure trusted
proxy addresses for the actual network topology or clients can share a limit.

### Logs and monitoring

Run `node server.js` for a pure JSON stdout stream without npm's startup
banner. Forward stdout to platform logs. Requests include timestamp, level,
request ID, method, route pattern, status, duration in milliseconds and
user ID when available. The server echoes a safe `X-Request-Id` or generates
one. Use opaque IDs. Request bodies, query strings, cookies, payment
signatures and raw exception messages are excluded.

Prometheus can scrape `GET /metrics` directly in development. In production
set a private `METRICS_TOKEN` in the backend and configure Prometheus
authorization with type `Bearer` and a `credentials_file` containing the same
token. Missing configuration or an invalid bearer token yields 401.
Scrape each replica separately. Use `http_requests_total` for status rates,
`http_request_duration_seconds` for latency, `cache_hits_total` and
`cache_misses_total` for cache effectiveness, `rate_limit_rejected_total`
for blocks and `orders_placed_total` for new orders by payment method.
`process_resident_memory_bytes` and `process_uptime_seconds` describe the API.
For example, use this PromQL query for five-minute p95 latency by route in seconds.

```promql
histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket[5m])))
```

Open **Admin → System Health** at `/admin/system`. The page polls the
admin-only `GET /api/admin/system` every 15 seconds. Traffic, errors,
security events, top route and p95 cover 60 in-memory minute buckets on
the responding replica. The latest bucket is still accumulating. Restarting
clears the window. Latencies round up to milliseconds and cap at 60 seconds.
Cache ratio excludes bypasses. Today's online and COD counts include all
orders placed since midnight IST, across replicas, including later cancellations.

### Verification and local load test

From Backend, set `TEST_DATABASE_URL` to a local direct PostgreSQL URL
with schema creation privileges and `TEST_REDIS_URL` to a local Redis URL.
Run `node tests/system.mjs` with Node 22+. The suite uses loopback services,
a random PostgreSQL schema and an isolated Redis prefix. It runs migrations,
seeds fixtures, exercises two replicas and both fallback modes, checks
authorization and telemetry, then drops its own schema.

With k6 installed and a seeded development API running, run this from the
repository root. Only use a local instance with a development database.

```sh
k6 run -e BASE_URL=http://127.0.0.1:5000 load-tests/catalog.js
```

The test accepts only loopback HTTP URLs and disables redirects. It ramps
from one to five virtual users, holds for 20 seconds and ramps down over
10 seconds. Each iteration fetches a list, product detail and category tree,
then pauses for two seconds. The `http_req_duration` p(95) is the time
within which 95% of requests completed. The target is under 500 ms.
`http_req_failed` should be below 1% and response checks above 99%.
Inspect 429s for throttling and compare cache counters between runs.

## Phase 7 — Docker and deployment

```text
Browser -> 127.0.0.1:8080 -> Nginx
                              |-- /                 -> frontend (Nginx + Vite dist)
                              |-- /api/, /health, /ready
                              |     -> least_conn -> api1 or api2
                              |                        |-- PostgreSQL (pgdata)
                              |                        |-- Redis
                              +-- /metrics          -> 404
```

Any request can land on either replica. Both verify the same signed cookies.
PostgreSQL holds refresh-token hashes, users, carts, stock, orders and payments.
Redis shares catalogue entries, invalidations and rate counters. If Redis fails,
the API bypasses cache and limits per process. Metrics and recent traffic are
also per process. No sticky sessions or local uploads are required. Replication
here covers API failure only. The gateway and both data services are singletons.

### Local demo

Use Docker with Linux containers and Compose v2 or newer. From the repository
root, copy `.env.example` to `.env` once (`Copy-Item .env.example .env` in
PowerShell or `cp .env.example .env` in a POSIX shell). Keep the placeholders
strictly local. Compose uses HTTP development cookies and binds only to loopback.
It ignores `Backend/.env`. Check for exported variables overriding the root file,
especially database URLs, before starting.

```sh
docker compose up --build
```

The migration job runs `npm run db:deploy` (Prisma migrate deploy) once before
both replicas start. Exit code zero is expected. No seed runs automatically.
Open a second terminal in the same directory. Seed before browsing to avoid
caching an empty catalogue for 60 seconds.

```sh
docker compose ps -a
docker compose exec api1 npm run db:seed
# Optional sample customer and orders, demo database only
docker compose exec -e SEED_DEMO_DATA=true api1 npm run db:seed:demo
```

Open [the storefront](http://localhost:8080/products). To provision a local
admin yourself, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in your terminal environment,
run `docker compose exec -e ADMIN_EMAIL -e ADMIN_PASSWORD api1 npm run db:seed:admin`,
then unset both. Use a unique password of at least ten characters. The command
can promote an existing user and reset their password.

Run **`node verify-compose.mjs`** with Node 22+ on the host while the seeded
local stack is otherwise idle. It checks both hostnames via /health, correlates
request IDs with container logs, checks MISS then HIT and a shared counter,
and expects login attempt 11 to return 429 despite spoofed forwarding headers.
It checks gzip, SPA fallback, the 100 KiB cap and metrics denial. It creates
a temporary local admin fixture, runs `docker compose stop api1`, tests products,
old cookies and fresh login through Nginx, runs `docker compose start api1`,
checks both hostnames again and removes the fixture. Use only on disposable data.

Nginx resolves names at startup to keep the retry list stable during a stop.
After **recreating** a service with a different IP, wait for both APIs and
frontend to be healthy and run `docker compose restart nginx`. Stop the stack
with `docker compose down` to retain PostgreSQL data.

Compose defaults both Prisma URLs to the local postgres service and
`REDIS_URL` to `redis://redis:6379`. Use a URL-safe local Postgres password.
To test Supabase instead, set **both** URL overrides as below before startup.
The local Postgres dependency still starts. The migration job will change
the selected external database. Use a separate demo project and fresh Redis
when switching datasets. Never aim this stack at a buyer database.

### Owner checklist for a public deployment

1. **Choose the environment.** Review and push the intended revision yourself.
   Use separate projects, databases, Redis instances, signing keys and payment
   credentials for demo and buyer. Both can use the same commit. Never copy the
   local environment file into hosting. Use each provider's environment settings.
2. **Data services.** Create a dedicated [Supabase project](https://supabase.com/docs/guides/database/connecting-to-postgres).
   In Connect, take the transaction pooler on port 6543 for `DATABASE_URL`
   with `pgbouncer=true&connection_limit=1`. Use direct port 5432 for
   `DIRECT_URL` or session pooler port 5432 for IPv4-only hosts. Encode password
   characters, require TLS and keep database tables private from anonymous
   Data API clients. Create [Upstash Redis](https://upstash.com/docs/redis/howto/connectclient)
   near the API. Use the TLS Redis protocol URI (`rediss://`) for `REDIS_URL`.
   The REST endpoint is incompatible with ioredis.
3. **Storefront.** Import the repository into [Vercel](https://vercel.com/docs/frameworks/frontend/vite).
   Select the reviewed branch, root `Frontend`, Vite preset, `npm ci`,
   `npm run build` and output `dist`. Reserve the production vercel.app
   origin. Set only `VITE_API_URL` and `VITE_DEMO_MODE` for this app.
   Supply the HTTPS API origin without /api after step 4 and rebuild.
   All Vite variables are public. The existing vercel.json handles SPA routes.
4. **API.** Choose one Docker host below. Use production mode, bind all
   interfaces, use the platform port and set the exact HTTPS storefront
   origin in the CORS list (comma-separated, no paths or trailing slash).
   Generate independent, high-entropy access and refresh signing keys.
   Share them across replicas. Set proxy depth only for a verified fixed
   trusted ingress path that sanitizes forwarding headers and prevents direct
   access. Compose trusts one edge. Check the hosted path separately.
   Leave the metrics token absent to deny scrapes or configure a private token.
   Keep the fake adapter disabled.

   | API environment | Names |
   | --- | --- |
   | Runtime and ingress | `NODE_ENV`, `HOST`, `PORT`, `CLIENT_URLS`, `TRUST_PROXY_HOPS` |
   | Data and signing | `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET` |
   | Optional isolation and monitoring | `REDIS_PREFIX`, `METRICS_TOKEN` |
   | Payments | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |

   - **[Render](https://render.com/docs/docker)** — New Web Service, connect the
     repo, root `Backend`, Docker runtime, Dockerfile `./Dockerfile`, context
     `.`, default CMD, health path `/ready`. On a plan supporting pre-deploy
     commands run `npm run db:deploy` there. Otherwise run that command once
     from a trusted checkout in Backend after `npm ci` with both destination
     URLs configured before releasing. Deploy and copy the onrender.com URL.
   - **[Railway](https://docs.railway.com/deployments/pre-deploy-command)** —
     New Project → GitHub repo, root `/Backend`, Dockerfile builder,
     pre-deploy `npm run db:deploy`, default start, health path `/ready`.
     Generate Domain under Networking and use the service port.
   - **[Fly.io](https://fly.io/docs/reference/configuration/)** — from Backend
     run `fly launch --no-deploy`. In fly.toml set the HTTP service internal
     port to 5000, force HTTPS, add an HTTP GET check on `/ready` and set
     `release_command = "npm run db:deploy"` under `[deploy]`. Configure
     secrets in Fly, run `fly deploy` and use the fly.dev origin.

   Use the platform load balancer with two web instances where supported.
   Confirm /health and /ready, including Redis status. Finish step 3 and
   confirm login, refresh and admin access. Free subdomains can trigger
   third-party cookie blocking. Test target browsers before taking orders.
5. **Provision data once.** In a private backend shell configure temporary
   `ADMIN_EMAIL`, `ADMIN_PASSWORD` and optional `ADMIN_NAME`. Verify the
   address, run `npm run db:seed:admin` and remove those variables.
   For a **demo**, enable the Vite demo banner, run `npm run db:seed`,
   enable `SEED_DEMO_DATA` just for `npm run db:seed:demo`, and use only
   fake data and Razorpay test keys. For a **buyer**, begin with a clean
   migrated database, leave demo flags off, skip both sample seeds, load
   real inventory through admin and use live keys only after activation.
6. **Payments.** Once the public API exists, open the matching Razorpay
   mode and [add a webhook](https://razorpay.com/docs/webhooks/setup-edit-payments/)
   at `https://<backend>/api/payments/webhook`. Select `payment.captured`,
   `payment.failed`, `order.paid`, `refund.created` and `refund.processed`. Generate a separate webhook secret,
   save it as `RAZORPAY_WEBHOOK_SECRET` in API settings, redeploy and check
   successful deliveries and order reconciliation in test mode first.
7. **Expiry.** Schedule one job per environment every five minutes
   (`*/5 * * * *`, UTC). Use [Render Cron Job](https://render.com/docs/cronjobs)
   with the same Backend Docker build and Advanced → Docker Command
   `npm run payments:expire`, or a separate [Railway cron service](https://docs.railway.com/cron-jobs)
   with that start command. On Fly use a single [Supercronic worker](https://fly.io/docs/blueprints/supercronic)
   with that crontab command, installing Supercronic in the worker image.
   Share `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL` and any `REDIS_PREFIX`.
   Run once manually and check logs for the expired count and successful exit.
8. **Domains.** Start with the free provider URLs. Later add shop and API
   subdomains under one parent domain in each provider's Domains settings,
   publish the displayed DNS records and wait for HTTPS certificates.
   Update `CLIENT_URLS`, rebuild Vercel with the new `VITE_API_URL`, update
   the webhook URL and retest cookies, products and payments before removing
   old origins. Configure database backups and verify restore before launch.

## Phase 8 — Vendor features

Use the Phase 7 local setup. From a previous installation, rebuild the API
and storefront and apply all migrations with `npm run db:deploy` in Backend.
Compose runs the migration job automatically. Back up an existing database
first. Migration 7 resets legacy sample ratings so only published, verified
reviews contribute to the storefront.

### Store operations

- **Refunds.** Open Admin → Orders, select a paid order and confirm the full
  amount. Customers can cancel before shipping in My Orders. Razorpay receives
  the stored payment ID and order total in paise. Each retry uses the same
  receipt and [refund idempotency key](https://razorpay.com/blog/payment-gateway-webhooks-india/).
  In case of an uncertain submission, check Razorpay before retrying after
  30 seconds. An accepted request stays pending until the signed
  `refund.processed` event. Check delivery logs and replay failed events
  if a refund remains pending. For paid COD orders, return the funds manually
  and only then confirm the refund in Admin. Pre-shipment refunds restore
  inventory once. Inspect returns yourself for shipped or delivered items.
- **Images.** In Admin → Products, paste an image URL or upload a JPEG, PNG
  or WebP file up to 5 MiB and 24 megapixels. The server validates and
  re-encodes the image, signs the upload, and returns its HTTPS URL.
  The first image is the cover. Save the product after uploading.
- **Email.** Resend delivers CRAG HTML and plain text at confirmation,
  shipment, delivery and completed refund. Failures produce structured log
  events and do not undo the transaction. Check provider logs for delivery.
- **Reviews.** Customers with a delivered purchase can submit or edit one
  rating and comment per product. Admin → Reviews controls visibility.
  Edits retain moderation status. Hidden reviews do not affect ratings.
- **Coupons.** Admin → Coupons manages codes, percentage or flat discounts,
  minimum subtotal, local expiry time, total uses and activation. Flat
  amounts and thresholds use integer paise. Percentage discounts round down
  to a whole paise. Shipping uses the pre-discount subtotal. The discount
  cannot exceed merchandise value. Use COD for totals below ₹1. Applying a
  quote uses no quota. The order transaction claims one use, released on
  cancellation, expiry or completed refund. Deactivate redeemed codes to
  retain their history. Unused codes can be deleted.

### Optional integrations

Set these only in the backend's private environment (`Backend/.env` locally
or the root `.env` for Compose). Restart the API after changing values.
Leave the entire group blank to disable it. No provider credentials belong in Vite.

| Provider | Variables |
| --- | --- |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| Resend | `RESEND_API_KEY`, `EMAIL_FROM` (test sender or verified domain) |

### Resend order emails

In the Resend team used by the backend, publish four templates with aliases
`crag-order-confirmed`, `crag-order-shipped`, `crag-order-delivered` and
`crag-order-refunded`. Each needs a subject, HTML, plain text and two string
variables, `{{{ORDER_NUMBER}}}` and `{{{TOTAL}}}` (formatted INR).
These templates must also exist in any new team before enabling email.

Set a sending-only key in the ignored root `.env` for Compose or
`Backend/.env` for standalone Node. Leave the key blank to disable sending.
With `EMAIL_FROM="CRAG <onboarding@resend.dev>"`, CRAG skips all recipients
except `delivered@resend.dev` and its labeled versions such as
`delivered+crag@resend.dev`. Use synthetic data only. Place a COD order
with that address, then confirm, ship, deliver and manually refund it.
Match the four `Order email accepted` log IDs to the Resend dashboard.
Provider acceptance alone does not confirm delivery.

For customer mail, verify your sending domain in Resend, restrict a new
sending-only key to that domain, and configure both variables on the API
service. Restart all API instances after changing their environment.
Keep keys out of Vite and frontend hosting settings.

### Tests and CI

Run Node 22 and install dependencies with `npm ci` in each app.
Provide `TEST_DATABASE_URL` and `TEST_REDIS_URL` pointing only to local
PostgreSQL and Redis test instances. The database role must be able to create
schemas. Both suites isolate their data in random schemas and remove them
afterwards. No external accounts or provider credentials are required.

```sh
npm --prefix Backend test
npm --prefix Frontend run build
```

The workflow in `.github/workflows/ci.yml` runs both commands on pushes
and pull requests. The integration suite uses test-only Cloudinary and
Resend adapters and fake Razorpay fixtures, including signed webhook replays.
Never enable fake adapters in a vendor environment.

### Going live for a vendor

- [ ] Use a clean, backed-up PostgreSQL database and separate Redis namespace.
      Apply migrations, provision a private admin once, remove the admin
      password from service settings and load real inventory. Skip all demo seeds.
- [ ] Edit the policy templates in `Frontend/src/pages/Policies.jsx` and verify
      fees, delivery windows, return conditions and support contacts with the vendor.
- [ ] Connect the shop and API domains, verify TLS, set production mode,
      configure `CLIENT_URLS` for the exact shop origin and check proxy trust,
      authentication cookies, rate limits and protected metrics.
- [ ] Set `VITE_SITE_URL` to the public storefront origin and `VITE_API_URL` to
      the API origin. Set `VITE_DEMO_MODE=false` and rebuild. Static builds
      fetch active product slugs, titles and images for sharing and sitemap
      generation. Rebuild when the catalogue changes or when the build warns
      the API is unavailable. Compose serves current slugs at `/sitemap.xml`
      using the first allowed client origin.
- [ ] Verify the optional upload and sender settings if enabled. Check one
      test order through delivery, coupon limits, cancellation and a full
      test refund before switching to live payment keys.
- [ ] Activate the vendor's Razorpay account. Set live `RAZORPAY_KEY_ID`,
      `RAZORPAY_KEY_SECRET` and a separate `RAZORPAY_WEBHOOK_SECRET`.
      Register `https://<backend>/api/payments/webhook` in live mode for
      `payment.captured`, `payment.failed`, `order.paid`, `refund.created`
      and `refund.processed`. Check signed delivery and reconciliation.
- [ ] Schedule `npm run payments:expire` every five minutes, test restore
      from backup and monitor failed payments, refunds and email failures.

## Deployment & Security Readiness

To ensure the application is secure and ready for deployment to platforms like Render or Vercel, the following changes have been made:

1. **Environment Variables** — Configure `VITE_API_URL` for the frontend and `CLIENT_URLS` for the backend.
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



