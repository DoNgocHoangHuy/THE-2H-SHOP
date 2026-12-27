# The 2H | Garden Workwear — Full-Stack E-Commerce

A complete full-stack e-commerce storefront and admin ledger for **The 2H** (built from the original interactive rail & looks HTML `e:\loamy-garden-workwear.html`), powered by **FastAPI + SQLite + Modular Vanilla ES Modules**.

## Features

- **Theme & Bilingual Support**
  - Instant **Light / Dark (`Sáng / Tối`)** theme switching persisted in `localStorage` across both Storefront and Admin Ledger.
  - Full **English / Vietnamese (`EN / VI`)** localization with local variable **Archivo** Vietnamese font subsets (`archivo-vi.woff2`, `archivo-latin-ext.woff2`, `archivo.woff2`).
- **Complete 6-Section Storefront (`/`)**
  1. **The Shed (`#rail`)**: 32 hanging garments in boutique interleaved order (front & back studio cutouts) with pendulum physics, rail navigation controls, Web Worker sprite cutting, take-down zoom, front/back flip, live stock availability per size, and live review rating link.
  2. **The Looks (`#looks`)**: 18 walking **youthful editorial lookbook models** (9 Her / 9 Him, each matched accurately to the 2–3 garments worn by the model), bilingual editorial look titles, `All / Her / Him` filter pills, interactive look progress strip, live `01 / 18` counter, synced mini-rail with two-way hover sway, and one-click whole-kit addition with savings badge.
  3. **Full Catalogue (`#catalogue`)**: Search, 8 balanced categories × 4 pieces each (**32 pieces total**: Coats, Shirts, Dungarees, Aprons, Trousers, Vests, Knitwear, Shorts), sorting, live sprite canvas thumbnails, inline size picker, quick add, and **Inspect on Rail** jump.
  4. **Craft, Materials & Size Guide (`#craft`)**: 4 fabric/repair pillars, interactive cm measurement tables (Tops & Trousers), and garment care instructions.
  5. **Field Notes (`#notes`)**: SQLite-backed customer reviews (`GET/POST /api/reviews`, 10 seeded notes), garment filter, automatic verified-buyer badge, and live review submission form.
  6. **The Planting Ledger & Footer (`#footer`)**: SQLite-backed newsletter signup (`POST /api/newsletter`) and full multi-column editorial footer.
- **Persistent Shopping Tote, Checkout & Accounts**
  - Slide-over **Tote Drawer** with garment cutout thumbnails, live quantity controls, automatic **Whole Kit (~7%)** bundle discount, promo codes (`PLANT2027`, `SHED15`, `LOAMY20`, `THE2H20`), and free shipping over €250.
  - Atomic **Checkout** with stock validation/deduction, order confirmation receipt (`LMY-2027-XXXX`), and public **Track Order** timeline.
  - **Customer Accounts** with `bcrypt` password hashing, `HttpOnly` session cookies, editable saved shipping address (`PATCH /api/auth/me`), and order history.
- **Admin Ledger (`/admin`)**
  - 5 KPI metrics (Net Revenue, Orders, Low Stock Alerts, Customers, Subscribers).
  - Order search, status filter, status updates (with automatic stock restore on cancel), and UTF-8 BOM **CSV Export** (`/api/admin/orders/export.csv`).
  - **Full Product CRUD**: Create new products (`+ Add New Product`), search & filter by category, edit all product details (name, category, price, composition, descriptions, visibility), delete products, add/remove size variants & update stock, and upload/URL-override/reset Front & Back product images.
  - Promo code manager, Customers directory, and Reviews & Subscribers moderation.

## Quick Start

```powershell
cd E:\loamy-fullstack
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

## Demo Accounts & Codes

- **Admin**: `admin@loamy.garden` / `loamy2027`
- **Customer**: `gardener@loamy.garden` / `plant2027`
- **Promo codes**: `PLANT2027` (10% off), `SHED15` (€15 off €150+), `LOAMY20` (20% off €300+)
- **Trackable orders**: `LMY-2027-1001`, `LMY-2027-1002`
