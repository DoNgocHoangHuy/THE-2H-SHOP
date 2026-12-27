# The 2H | Garden Workwear — Full-Stack E-Commerce

A complete full-stack e-commerce storefront and admin ledger for **The 2H**, powered by **FastAPI + SQLite + `bcrypt` + Modular Vanilla ES Modules**.

## Features

- **Theme & Bilingual Support**
  - Instant **Light / Dark (`Sáng / Tối`)** theme switching persisted in `localStorage` across both Storefront and Admin Ledger.
  - Full **English / Vietnamese (`EN / VI`)** localization with local variable **Archivo** Vietnamese font subsets (`archivo-vi.woff2`, `archivo-latin-ext.woff2`, `archivo.woff2`).
- **Self-Hosted Optimized WebP Media (~11.4 MB total)**
  - All 32 garment sheets (front & back), 18 lookbook model sheets (full + mobile `_half.webp`), and tote graphics are stored locally as optimized RGBA **WebP** files with zero third-party image CDN dependencies.
- **Complete 6-Section Storefront (`/`)**
  1. **The Shed (`#rail`)**: 32 hanging garments in boutique interleaved order (front & back studio cutouts) with pendulum physics, rail navigation controls, Web Worker sprite cutting, take-down zoom, front/back flip, live stock availability per size, and live review rating link.
  2. **The Looks (`#looks`)**: 18 walking **youthful editorial lookbook models** (9 Her / 9 Him, each matched accurately to the 2–3 garments worn by the model), bilingual editorial look titles, `All / Her / Him` filter pills, interactive look progress strip, live `01 / 18` counter, synced mini-rail with two-way hover sway, and one-click whole-kit addition with savings badge.
  3. **Full Catalogue (`#catalogue`)**: Search, 8 balanced categories × 4 pieces each (**32 pieces total**: Coats, Shirts, Dungarees, Aprons, Trousers, Vests, Knitwear, Shorts), sorting, live sprite canvas thumbnails, inline size picker, quick add, and **Inspect on Rail** jump.
  4. **Craft, Materials & Size Guide (`#craft`)**: 4 fabric/repair pillars, interactive cm measurement tables (Tops & Trousers), and garment care instructions.
  5. **Field Notes (`#notes`)**: SQLite-backed customer reviews (`GET/POST /api/reviews`), garment filter, automatic verified-buyer badge (strictly bound to `user_id`), and live review submission form.
  6. **The Planting Ledger & Footer (`#footer`)**: SQLite-backed newsletter signup (`POST /api/newsletter`) and full multi-column editorial footer.
- **Hardened Checkout, Orders & Accounts**
  - Slide-over **Tote Drawer** with garment cutout thumbnails, live quantity controls, automatic **Whole Kit (~7%)** bundle discount, promo codes (`PLANT2027`, `SHED15`, `THE2H20`), and free shipping over €250.
  - **Atomic Stock Deduction** (`BEGIN IMMEDIATE` + conditional `UPDATE ... SET stock = stock - ? WHERE ... AND stock >= ?` + `CHECK(stock >= 0)`) preventing concurrent overselling and blocking hidden (`active = 0`) items at checkout.
  - **Protected Order Tracking**: Unpredictable `2H-2027-XXXXXXXX` order codes requiring matching email or phone verification (`POST /api/orders/lookup`) with masked PII response and rate limiting.
  - **Customer Accounts** with `bcrypt` password hashing, `HttpOnly` + `SameSite=Lax` + HTTPS-aware `Secure` cookies, strict `user_id` ownership isolation, editable shipping address (`PATCH /api/auth/me`), and order history.
- **Admin Ledger (`/admin`)**
  - 5 KPI metrics (Net Revenue, Orders, Low Stock Alerts, Customers, Subscribers).
  - Order search, status filter, **strict forward-only order status state machine** (`pending → confirmed → packed → shipped → delivered`, with safe stock restore/re-deduct on cancel/reopen), and **formula-injection-safe UTF-8 BOM CSV Export** (`/api/admin/orders/export.csv`).
  - **Full Product CRUD**: Create new products (`+ Add New Product`), search & filter by category, edit all product details, delete products (safely pruning empty looks), add/remove size variants & update stock, and upload/URL-override/reset Front & Back product images.
  - Promo code manager (with percent discount capped at `<= 100%`), Customers directory, and Reviews & Subscribers moderation.
- **Operational Protections**
  - Per-IP sliding-window rate limiting on login, registration, order lookup, reviews, and newsletter signups (`429` + `Retry-After`).
  - Automatic cleanup of stale anonymous cart sessions (>30 days) and expired auth sessions.
  - Zero demo accounts or sample orders created unless `THE2H_SEED_DEMO=1` is explicitly enabled.

## Configuration

Copy `.env.example` to `.env` (never commit `.env` to git) and configure your environment:

```env
THE2H_ADMIN_EMAIL=admin@the2h.shop
THE2H_ADMIN_PASSWORD=replace-with-strong-password
THE2H_SEED_DEMO=0
THE2H_COOKIE_SECURE=auto
```

If `THE2H_ADMIN_PASSWORD` is omitted on first startup, the server generates a cryptographically random 20-character password and logs it once to stderr.

## Quick Start

```powershell
cd E:\loamy-fullstack
copy .env.example .env
# Edit .env with your chosen admin password (and THE2H_SEED_DEMO=1 for local demo data)
python run.py
```

Open:
- Storefront: http://127.0.0.1:8000/
- Admin Ledger: http://127.0.0.1:8000/admin
- OpenAPI / Swagger Docs: http://127.0.0.1:8000/docs

## Automated Tests

```powershell
cd E:\loamy-fullstack
python -m pytest -v
```
