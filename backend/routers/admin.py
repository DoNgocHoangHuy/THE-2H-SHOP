"""Admin management API for products, inventory, orders, and promo codes."""
from __future__ import annotations

import csv
import io
import json
import re
import secrets
import struct
import time
import unicodedata
from pathlib import Path
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response

from backend.database import BASE_DIR, HALF_SHEETS, SEED_PRODUCTS, SHEETS, db_session
from backend.models import (
    AdminOrderStatusRequest,
    AdminProductCreateRequest,
    AdminProductImageUrlRequest,
    AdminProductUpdateRequest,
    AdminPromoCreateRequest,
    AdminStockUpdateRequest,
    AdminVariantInput,
)
from backend.routers.catalog import _parse_custom_img, _serialize_product
from backend.routers.orders import _serialize_order
from backend.security import require_admin

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

ASSETS_DIR = BASE_DIR / "frontend" / "assets"
UPLOAD_DIR = ASSETS_DIR / "uploads"
MAX_IMAGE_BYTES = 8 * 1024 * 1024  # 8 MB


def _inspect_image(data: bytes) -> tuple[str, int, int]:
    """Validate image magic bytes and extract exact (ext, width, height) for PNG, JPEG, WebP, GIF."""
    if not data or len(data) < 12:
        raise HTTPException(status_code=400, detail="Invalid or empty image file.")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Image exceeds 8 MB limit.")

    # PNG
    if data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) >= 24:
        w, h = struct.unpack(">II", data[16:24])
        return "png", max(1, w), max(1, h)

    # GIF
    if data[:6] in (b"GIF87a", b"GIF89a") and len(data) >= 10:
        w, h = struct.unpack("<HH", data[6:10])
        return "gif", max(1, w), max(1, h)

    # WebP
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP" and len(data) >= 30:
        chunk = data[12:16]
        if chunk == b"VP8X" and len(data) >= 30:
            w = 1 + int.from_bytes(data[24:27], "little")
            h = 1 + int.from_bytes(data[27:30], "little")
            return "webp", max(1, w), max(1, h)
        if chunk == b"VP8 " and len(data) >= 30:
            w, h = struct.unpack("<HH", data[26:30])
            return "webp", max(1, w & 0x3FFF), max(1, h & 0x3FFF)
        if chunk == b"VP8L" and len(data) >= 25:
            bits = struct.unpack("<I", data[21:25])[0]
            w = (bits & 0x3FFF) + 1
            h = ((bits >> 14) & 0x3FFF) + 1
            return "webp", max(1, w), max(1, h)
        return "webp", 800, 1000

    # JPEG
    if data[:2] == b"\xff\xd8":
        i = 2
        n = len(data)
        while i + 9 < n:
            if data[i] != 0xFF:
                i += 1
                continue
            while i < n and data[i] == 0xFF:
                i += 1
            if i >= n:
                break
            marker = data[i]
            i += 1
            if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                continue
            if i + 2 > n:
                break
            seg_len = struct.unpack(">H", data[i:i + 2])[0]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                if i + 7 <= n:
                    h, w = struct.unpack(">HH", data[i + 3:i + 7])
                    return "jpg", max(1, w), max(1, h)
                break
            if seg_len < 2:
                break
            i += seg_len
        return "jpg", 800, 1000

    raise HTTPException(status_code=400, detail="Unsupported image format. Please upload PNG, JPG, WebP, or GIF.")


def _cleanup_old_upload(raw_custom_val) -> None:
    """Safely remove a previously uploaded file inside frontend/assets/uploads."""
    parsed = _parse_custom_img(raw_custom_val)
    if not parsed:
        return
    url = parsed["url"].split("?", 1)[0]
    if not url.startswith("/assets/uploads/"):
        return
    fname = Path(url).name
    if not fname:
        return
    target = (UPLOAD_DIR / fname).resolve()
    try:
        if UPLOAD_DIR.resolve() in target.parents and target.is_file():
            target.unlink(missing_ok=True)
    except Exception:
        pass


@router.get("/overview")
def admin_overview():
    with db_session() as conn:
        rev_row = conn.execute(
            "SELECT COALESCE(SUM(total_eur), 0) AS revenue, COUNT(*) AS active_orders FROM orders WHERE status != 'cancelled'"
        ).fetchone()
        total_orders = conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0]
        customers = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'customer'").fetchone()[0]
        subscribers = conn.execute("SELECT COUNT(*) FROM subscribers").fetchone()[0]
        reviews_count = conn.execute("SELECT COUNT(*) FROM reviews").fetchone()[0]
        low_stock = conn.execute(
            """
            SELECT pv.id, pv.product_id, p.name AS product_name, pv.size_label, pv.stock
            FROM product_variants pv
            JOIN products p ON p.id = pv.product_id
            WHERE pv.stock <= 3
            ORDER BY pv.stock ASC, p.id ASC
            """
        ).fetchall()
        status_rows = conn.execute(
            "SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status"
        ).fetchall()

    return {
        "revenue_eur": rev_row["revenue"],
        "active_orders": rev_row["active_orders"],
        "total_orders": total_orders,
        "customers": customers,
        "subscribers": subscribers,
        "reviews_count": reviews_count,
        "low_stock_count": len(low_stock),
        "low_stock_items": [dict(r) for r in low_stock],
        "orders_by_status": {r["status"]: r["cnt"] for r in status_rows},
    }


@router.get("/products")
def admin_list_products():
    with db_session() as conn:
        products = conn.execute("SELECT * FROM products ORDER BY sort_order ASC, id ASC").fetchall()
        variants = conn.execute(
            "SELECT * FROM product_variants ORDER BY product_id ASC, sort_order ASC, id ASC"
        ).fetchall()
    vmap: dict[int, list] = {}
    for v in variants:
        vmap.setdefault(v["product_id"], []).append(v)
    sheets = dict(SHEETS)
    return {
        "sheets": sheets,
        "half_sheets": HALF_SHEETS,
        "products": [
            _serialize_product(p, vmap.get(p["id"], []), dynamic_sheets=sheets)
            for p in products
        ],
    }


def _slugify(name: str) -> str:
    norm = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", norm).strip("-").lower()
    return slug or "garment"


def _default_template_for_category(category: str) -> dict:
    for p in SEED_PRODUCTS:
        if p["category"].lower() == category.strip().lower():
            return p
    return SEED_PRODUCTS[0]


def _resolve_image_url_meta(url: str) -> str:
    if not (url.startswith("https://") or url.startswith("http://") or url.startswith("/assets/")):
        raise HTTPException(
            status_code=400,
            detail="Image URL must start with https://, http://, or /assets/.",
        )
    w, h = 760, 1020
    if url.startswith("/assets/"):
        rel = url.split("?", 1)[0].removeprefix("/assets/")
        local_path = (ASSETS_DIR / rel).resolve()
        if ASSETS_DIR.resolve() in local_path.parents and local_path.is_file():
            try:
                _, w, h = _inspect_image(local_path.read_bytes())
            except HTTPException:
                pass
    return json.dumps({"url": url, "w": w, "h": h})


@router.post("/products")
def admin_create_product(payload: AdminProductCreateRequest):
    name = payload.name.strip()
    category = payload.category.strip()
    short_desc = payload.short_desc.strip()
    material_html = (payload.material_html or "").strip() or short_desc
    long_desc_html = (payload.long_desc_html or "").strip() or short_desc
    composition = payload.composition.strip() or "100% cotton"

    tmpl = _default_template_for_category(category)
    rail_height = payload.rail_height if payload.rail_height is not None else tmpl["rail_height"]
    is_tall = (1 if payload.is_tall else 0) if payload.is_tall is not None else tmpl["is_tall"]

    custom_front = _resolve_image_url_meta(payload.front_image_url.strip()) if payload.front_image_url and payload.front_image_url.strip() else None
    custom_back = _resolve_image_url_meta(payload.back_image_url.strip()) if payload.back_image_url and payload.back_image_url.strip() else None

    seen_sizes: set[str] = set()
    clean_variants: list[tuple[str, int]] = []
    for v in payload.variants:
        sz = v.size_label.strip().upper()
        if not sz or sz in seen_sizes:
            continue
        seen_sizes.add(sz)
        clean_variants.append((sz, v.stock))
    if not clean_variants:
        raise HTTPException(status_code=400, detail="At least one size variant is required.")

    with db_session() as conn:
        next_id = int(conn.execute("SELECT COALESCE(MAX(id), -1) + 1 FROM products").fetchone()[0])
        next_sort = int(conn.execute("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM products").fetchone()[0])

        base_slug = _slugify(name)
        slug = base_slug
        suffix = 2
        while conn.execute("SELECT 1 FROM products WHERE slug = ?", (slug,)).fetchone():
            slug = f"{base_slug}-{suffix}"
            suffix += 1

        conn.execute(
            """
            INSERT INTO products (
                id, slug, name, category, price_eur, material_html, short_desc,
                long_desc_html, composition, rail_height, is_tall, front_box_json,
                back_box_json, clip_json, bunch_box_json, default_size_idx,
                custom_front_image, custom_back_image, hanger_style, active, sort_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
            """,
            (
                next_id, slug, name, category, payload.price_eur, material_html, short_desc,
                long_desc_html, composition, rail_height, is_tall,
                json.dumps(tmpl["front_box"]), json.dumps(tmpl["back_box"]),
                json.dumps(tmpl["clip"]), json.dumps(tmpl["bunch_box"]),
                custom_front, custom_back, payload.hanger_style, 1 if payload.active else 0, next_sort,
            ),
        )
        for s_idx, (sz, stk) in enumerate(clean_variants):
            conn.execute(
                "INSERT INTO product_variants (product_id, size_label, stock, sort_order) VALUES (?, ?, ?, ?)",
                (next_id, sz, stk, s_idx),
            )

        created = conn.execute("SELECT * FROM products WHERE id = ?", (next_id,)).fetchone()
        variants = conn.execute(
            "SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort_order ASC, id ASC",
            (next_id,),
        ).fetchall()
        sheets = dict(SHEETS)
        return {"product": _serialize_product(created, variants, dynamic_sheets=sheets), "sheets": sheets}


@router.patch("/products/{product_id}")
def admin_update_product(product_id: int, payload: AdminProductUpdateRequest):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Product not found.")

        updates = {}
        if payload.name is not None:
            updates["name"] = payload.name.strip()
        if payload.category is not None:
            updates["category"] = payload.category.strip()
        if payload.price_eur is not None:
            updates["price_eur"] = payload.price_eur
        if payload.short_desc is not None:
            updates["short_desc"] = payload.short_desc.strip()
        if payload.material_html is not None:
            updates["material_html"] = payload.material_html.strip()
        if payload.long_desc_html is not None:
            updates["long_desc_html"] = payload.long_desc_html.strip()
        if payload.composition is not None:
            updates["composition"] = payload.composition.strip()
        if payload.rail_height is not None:
            updates["rail_height"] = payload.rail_height
        if payload.is_tall is not None:
            updates["is_tall"] = 1 if payload.is_tall else 0
        if payload.hanger_style is not None:
            updates["hanger_style"] = payload.hanger_style
        if payload.active is not None:
            updates["active"] = 1 if payload.active else 0

        if updates:
            set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
            conn.execute(
                f"UPDATE products SET {set_clause} WHERE id = ?",
                (*updates.values(), product_id),
            )

        updated = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        variants = conn.execute(
            "SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort_order ASC, id ASC",
            (product_id,),
        ).fetchall()
        sheets = dict(SHEETS)
        return {"product": _serialize_product(updated, variants, dynamic_sheets=sheets), "sheets": sheets}


@router.delete("/products/{product_id}")
def admin_delete_product(product_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Product not found.")

        _cleanup_old_upload(row["custom_front_image"])
        _cleanup_old_upload(row["custom_back_image"])

        # Remove product reference from any look; delete the look if it becomes empty
        for lk in conn.execute("SELECT id, garment_ids_json FROM looks").fetchall():
            gids = json.loads(lk["garment_ids_json"])
            if product_id in gids:
                remaining = [g for g in gids if g != product_id]
                if remaining:
                    conn.execute("UPDATE looks SET garment_ids_json = ? WHERE id = ?", (json.dumps(remaining), lk["id"]))
                else:
                    conn.execute("DELETE FROM looks WHERE id = ?", (lk["id"],))

        conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
        return {"deleted": True, "product_id": product_id}


@router.post("/products/{product_id}/variants")
def admin_add_variant(product_id: int, payload: AdminVariantInput):
    sz = payload.size_label.strip().upper()
    if not sz:
        raise HTTPException(status_code=400, detail="Size label cannot be empty.")
    with db_session() as conn:
        if not conn.execute("SELECT 1 FROM products WHERE id = ?", (product_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Product not found.")
        if conn.execute(
            "SELECT 1 FROM product_variants WHERE product_id = ? AND size_label = ?",
            (product_id, sz),
        ).fetchone():
            raise HTTPException(status_code=409, detail=f"Size '{sz}' already exists on this product.")
        next_sort = int(
            conn.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM product_variants WHERE product_id = ?",
                (product_id,),
            ).fetchone()[0]
        )
        cur = conn.execute(
            "INSERT INTO product_variants (product_id, size_label, stock, sort_order) VALUES (?, ?, ?, ?)",
            (product_id, sz, payload.stock, next_sort),
        )
        row = conn.execute("SELECT * FROM product_variants WHERE id = ?", (cur.lastrowid,)).fetchone()
        return {"variant": dict(row)}


@router.delete("/variants/{variant_id}")
def admin_delete_variant(variant_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM product_variants WHERE id = ?", (variant_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Size variant not found.")
        cnt = conn.execute(
            "SELECT COUNT(*) FROM product_variants WHERE product_id = ?",
            (row["product_id"],),
        ).fetchone()[0]
        if cnt <= 1:
            raise HTTPException(status_code=400, detail="Product must keep at least one size variant.")
        conn.execute("DELETE FROM product_variants WHERE id = ?", (variant_id,))
        return {"deleted": True, "variant_id": variant_id}


@router.post("/products/{product_id}/image")
async def admin_upload_product_image(
    product_id: int,
    side: str = Form("front"),
    file: UploadFile = File(...),
):
    side_clean = side.strip().lower()
    if side_clean not in ("front", "back"):
        raise HTTPException(status_code=400, detail="Side must be 'front' or 'back'.")

    raw_bytes = await file.read()
    ext, width, height = _inspect_image(raw_bytes)

    with db_session() as conn:
        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Product not found.")

        col = "custom_front_image" if side_clean == "front" else "custom_back_image"
        old_val = row[col]

        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        fname = f"prod_{product_id}_{side_clean}_{int(time.time())}_{secrets.token_hex(4)}.{ext}"
        dest = UPLOAD_DIR / fname
        dest.write_bytes(raw_bytes)

        meta = json.dumps({"url": f"/assets/uploads/{fname}", "w": width, "h": height})
        conn.execute(f"UPDATE products SET {col} = ? WHERE id = ?", (meta, product_id))
        _cleanup_old_upload(old_val)

        updated = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        variants = conn.execute(
            "SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort_order ASC",
            (product_id,),
        ).fetchall()
        sheets = dict(SHEETS)
        return {
            "product": _serialize_product(updated, variants, dynamic_sheets=sheets),
            "sheets": sheets,
        }


@router.patch("/products/{product_id}/image-url")
def admin_set_product_image_url(product_id: int, payload: AdminProductImageUrlRequest):
    col = "custom_front_image" if payload.side == "front" else "custom_back_image"
    url = (payload.image_url or "").strip()

    with db_session() as conn:
        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Product not found.")

        old_val = row[col]
        if not url:
            conn.execute(f"UPDATE products SET {col} = NULL WHERE id = ?", (product_id,))
            _cleanup_old_upload(old_val)
        else:
            if not (url.startswith("https://") or url.startswith("http://") or url.startswith("/assets/")):
                raise HTTPException(
                    status_code=400,
                    detail="Image URL must start with https://, http://, or /assets/.",
                )
            w, h = 760, 1020
            if url.startswith("/assets/"):
                rel = url.split("?", 1)[0].removeprefix("/assets/")
                local_path = (ASSETS_DIR / rel).resolve()
                if ASSETS_DIR.resolve() in local_path.parents and local_path.is_file():
                    try:
                        _, w, h = _inspect_image(local_path.read_bytes())
                    except HTTPException:
                        pass
            meta = json.dumps({"url": url, "w": w, "h": h})
            conn.execute(f"UPDATE products SET {col} = ? WHERE id = ?", (meta, product_id))
            _cleanup_old_upload(old_val)

        updated = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        variants = conn.execute(
            "SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort_order ASC",
            (product_id,),
        ).fetchall()
        sheets = dict(SHEETS)
        return {
            "product": _serialize_product(updated, variants, dynamic_sheets=sheets),
            "sheets": sheets,
        }


@router.delete("/products/{product_id}/image")
def admin_reset_product_image(
    product_id: int,
    side: str = Query(default="all", pattern="^(front|back|all)$"),
):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Product not found.")

        if side in ("front", "all"):
            _cleanup_old_upload(row["custom_front_image"])
            conn.execute("UPDATE products SET custom_front_image = NULL WHERE id = ?", (product_id,))
        if side in ("back", "all"):
            _cleanup_old_upload(row["custom_back_image"])
            conn.execute("UPDATE products SET custom_back_image = NULL WHERE id = ?", (product_id,))

        updated = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        variants = conn.execute(
            "SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort_order ASC",
            (product_id,),
        ).fetchall()
        sheets = dict(SHEETS)
        return {
            "product": _serialize_product(updated, variants, dynamic_sheets=sheets),
            "sheets": sheets,
        }


@router.patch("/variants/{variant_id}")
def admin_update_stock(variant_id: int, payload: AdminStockUpdateRequest):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM product_variants WHERE id = ?", (variant_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Size variant not found.")
        conn.execute("UPDATE product_variants SET stock = ? WHERE id = ?", (payload.stock, variant_id))
        updated = conn.execute("SELECT * FROM product_variants WHERE id = ?", (variant_id,)).fetchone()
        return {"variant": dict(updated)}


@router.get("/orders")
def admin_list_orders():
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()
        return {"orders": [_serialize_order(conn, r) for r in rows]}


ALLOWED_STATUS_TRANSITIONS = {
    "pending": {"confirmed", "packed", "shipped", "delivered", "cancelled"},
    "confirmed": {"packed", "shipped", "delivered", "cancelled"},
    "packed": {"shipped", "delivered", "cancelled"},
    "shipped": {"delivered"},
    "delivered": set(),
    "cancelled": {"pending"},
}


@router.patch("/orders/{order_id}/status")
def admin_update_order_status(order_id: int, payload: AdminOrderStatusRequest):
    with db_session(immediate=True) as conn:
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Order not found.")

        old_status = row["status"]
        new_status = payload.status
        if new_status != old_status:
            allowed = ALLOWED_STATUS_TRANSITIONS.get(old_status, set())
            if new_status not in allowed:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid status transition: '{old_status}' -> '{new_status}'.",
                )

        # Restore stock when cancelling; atomically re-deduct when re-opening a cancelled order
        if old_status != "cancelled" and new_status == "cancelled":
            items = conn.execute("SELECT product_id, size_label, quantity FROM order_items WHERE order_id = ?", (order_id,)).fetchall()
            for it in items:
                if it["product_id"] is None:
                    continue
                conn.execute(
                    "UPDATE product_variants SET stock = stock + ? WHERE product_id = ? AND size_label = ?",
                    (it["quantity"], it["product_id"], it["size_label"]),
                )
        elif old_status == "cancelled" and new_status != "cancelled":
            items = conn.execute("SELECT product_id, size_label, quantity FROM order_items WHERE order_id = ?", (order_id,)).fetchall()
            for it in items:
                if it["product_id"] is None:
                    continue
                upd = conn.execute(
                    "UPDATE product_variants SET stock = stock - ? WHERE product_id = ? AND size_label = ? AND stock >= ?",
                    (it["quantity"], it["product_id"], it["size_label"], it["quantity"]),
                )
                if upd.rowcount != 1:
                    raise HTTPException(status_code=409, detail="Insufficient stock to re-open this order.")

        conn.execute("UPDATE orders SET status = ? WHERE id = ?", (new_status, order_id))
        updated = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        return {"order": _serialize_order(conn, updated)}


@router.get("/promos")
def admin_list_promos():
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM promo_codes ORDER BY code ASC").fetchall()
        return {"promos": [dict(r) for r in rows]}


@router.post("/promos")
def admin_create_promo(payload: AdminPromoCreateRequest):
    code = payload.code.strip().upper()
    with db_session() as conn:
        exists = conn.execute("SELECT 1 FROM promo_codes WHERE code = ?", (code,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail=f"Promo code '{code}' already exists.")
        conn.execute(
            """
            INSERT INTO promo_codes (code, description, discount_type, discount_value, min_subtotal, active)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                code,
                payload.description.strip(),
                payload.discount_type,
                payload.discount_value,
                payload.min_subtotal,
                1 if payload.active else 0,
            ),
        )
        row = conn.execute("SELECT * FROM promo_codes WHERE code = ?", (code,)).fetchone()
        return {"promo": dict(row)}


@router.patch("/promos/{code}/toggle")
def admin_toggle_promo(code: str):
    c = code.strip().upper()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM promo_codes WHERE code = ?", (c,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Promo code not found.")
        new_active = 0 if row["active"] else 1
        conn.execute("UPDATE promo_codes SET active = ? WHERE code = ?", (new_active, c))
        updated = conn.execute("SELECT * FROM promo_codes WHERE code = ?", (c,)).fetchone()
        return {"promo": dict(updated)}


@router.get("/reviews")
def admin_list_reviews():
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT r.*, p.name AS product_name
            FROM reviews r
            JOIN products p ON p.id = r.product_id
            ORDER BY r.id DESC
            """
        ).fetchall()
    return {"reviews": [dict(r) for r in rows]}


@router.delete("/reviews/{review_id}")
def admin_delete_review(review_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM reviews WHERE id = ?", (review_id,))
    return {"deleted": True}


@router.get("/subscribers")
def admin_list_subscribers():
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM subscribers ORDER BY id DESC").fetchall()
    return {"subscribers": [dict(r) for r in rows]}


@router.delete("/subscribers/{subscriber_id}")
def admin_delete_subscriber(subscriber_id: int):
    with db_session() as conn:
        conn.execute("DELETE FROM subscribers WHERE id = ?", (subscriber_id,))
    return {"deleted": True}


@router.get("/customers")
def admin_list_customers():
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT u.id, u.email, u.full_name, u.phone, u.city, u.country, u.role, u.created_at,
                   COUNT(o.id) AS order_count,
                   COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total_eur ELSE 0 END), 0) AS total_spent_eur,
                   MAX(o.created_at) AS last_order_at
            FROM users u
            LEFT JOIN orders o ON o.user_id = u.id
            GROUP BY u.id
            ORDER BY u.role ASC, u.id DESC
            """
        ).fetchall()
    return {"customers": [dict(r) for r in rows]}


def _csv_safe(val) -> str:
    """Neutralize Excel/Sheets CSV formula injection (=, +, -, @, tab, CR)."""
    s = "" if val is None else str(val)
    if s and (s[0] in ("=", "+", "-", "@", "\t", "\r") or s.lstrip()[:1] in ("=", "+", "-", "@")):
        return "'" + s
    return s


@router.get("/orders/export.csv")
def admin_export_orders_csv():
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()
        orders = [_serialize_order(conn, r) for r in rows]

    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for clean Excel display of Vietnamese text
    writer = csv.writer(buf)
    writer.writerow(
        [
            "order_code", "created_at", "status", "full_name", "email", "phone",
            "address", "city", "postal_code", "country", "payment_method",
            "subtotal_eur", "kit_discount_eur", "promo_code", "promo_discount_eur",
            "shipping_eur", "total_eur", "items",
        ]
    )
    for o in orders:
        items_str = "; ".join(
            f"{it['product_name']} ({it['size_label']}) x{it['quantity']}" for it in o["items"]
        )
        writer.writerow(
            [
                _csv_safe(o["order_code"]), _csv_safe(o["created_at"]), _csv_safe(o["status"]),
                _csv_safe(o["full_name"]), _csv_safe(o["email"]), _csv_safe(o["phone"]),
                _csv_safe(o["address"]), _csv_safe(o["city"]), _csv_safe(o["postal_code"]),
                _csv_safe(o["country"]), _csv_safe(o["payment_method"]),
                o["subtotal_eur"], o["kit_discount_eur"],
                _csv_safe(o["promo_code"] or ""), o["promo_discount_eur"], o["shipping_eur"],
                o["total_eur"], _csv_safe(items_str),
            ]
        )

    return Response(
        content=buf.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="the-2h-orders.csv"'},
    )


