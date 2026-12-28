"""Catalog API endpoints for The 2H products and looks."""
from __future__ import annotations

import json
from fastapi import APIRouter, HTTPException

from backend.database import HALF_SHEETS, SHEETS, db_session

router = APIRouter(prefix="/api/catalog", tags=["catalog"])


def _parse_custom_img(raw_val) -> dict | None:
    if not raw_val:
        return None
    try:
        parsed = json.loads(raw_val)
        if isinstance(parsed, dict) and parsed.get("url"):
            return {
                "url": str(parsed["url"]),
                "w": max(1, int(parsed.get("w") or 760)),
                "h": max(1, int(parsed.get("h") or 1020)),
            }
    except Exception:
        return None
    return None


def _serialize_product(row, variants, rating_info=None, dynamic_sheets: dict | None = None) -> dict:
    sizes = [v["size_label"] for v in variants]
    stock_map = {v["size_label"]: v["stock"] for v in variants}
    r_info = rating_info or {"review_count": 0, "avg_rating": 0.0}
    default_front = json.loads(row["front_box_json"])
    default_back = json.loads(row["back_box_json"])
    front_box = default_front
    back_box = default_back

    row_keys = row.keys()
    custom_front = _parse_custom_img(row["custom_front_image"]) if "custom_front_image" in row_keys else None
    custom_back = _parse_custom_img(row["custom_back_image"]) if "custom_back_image" in row_keys else None

    if custom_front:
        ck = f"cf_{row['id']}"
        front_box = [ck, 0, 0, custom_front["w"], custom_front["h"]]
        if dynamic_sheets is not None:
            dynamic_sheets[ck] = [custom_front["url"], custom_front["w"], custom_front["h"]]
    if custom_back:
        bk = f"cb_{row['id']}"
        back_box = [bk, 0, 0, custom_back["w"], custom_back["h"]]
        if dynamic_sheets is not None:
            dynamic_sheets[bk] = [custom_back["url"], custom_back["w"], custom_back["h"]]

    return {
        "id": row["id"],
        "slug": row["slug"],
        "name": row["name"],
        "category": row["category"],
        "price_eur": row["price_eur"],
        "material_html": row["material_html"],
        "short_desc": row["short_desc"],
        "long_desc_html": row["long_desc_html"],
        "composition": row["composition"],
        "rail_height": row["rail_height"],
        "is_tall": bool(row["is_tall"]),
        "front_box": front_box,
        "back_box": back_box,
        "default_front_box": default_front,
        "default_back_box": default_back,
        "custom_front_url": custom_front["url"] if custom_front else None,
        "custom_back_url": custom_back["url"] if custom_back else None,
        "hanger_style": (row["hanger_style"] if "hanger_style" in row_keys and row["hanger_style"] else "auto"),
        "clip": json.loads(row["clip_json"]),
        "bunch_box": json.loads(row["bunch_box_json"]),
        "default_size_idx": row["default_size_idx"],
        "active": bool(row["active"]),
        "sizes": sizes,
        "stock_by_size": stock_map,
        "total_stock": sum(stock_map.values()),
        "review_count": r_info["review_count"],
        "avg_rating": r_info["avg_rating"],
        "variants": [
            {"id": v["id"], "size_label": v["size_label"], "stock": v["stock"]}
            for v in variants
        ],
    }


@router.get("")
def get_catalog():
    with db_session() as conn:
        product_rows = conn.execute(
            "SELECT * FROM products WHERE active = 1 ORDER BY sort_order ASC, id ASC"
        ).fetchall()
        variant_rows = conn.execute(
            "SELECT * FROM product_variants ORDER BY product_id ASC, sort_order ASC, id ASC"
        ).fetchall()
        look_rows = conn.execute(
            "SELECT * FROM looks ORDER BY sort_order ASC, id ASC"
        ).fetchall()
        promo_rows = conn.execute(
            "SELECT code, description, discount_type, discount_value, min_subtotal FROM promo_codes WHERE active = 1"
        ).fetchall()
        rating_rows = conn.execute(
            "SELECT product_id, COUNT(*) AS cnt, AVG(rating) AS avg_r FROM reviews GROUP BY product_id"
        ).fetchall()

    variants_by_product: dict[int, list] = {}
    for v in variant_rows:
        variants_by_product.setdefault(v["product_id"], []).append(v)

    ratings_by_product = {
        r["product_id"]: {"review_count": r["cnt"], "avg_rating": round(float(r["avg_r"]), 1)}
        for r in rating_rows
    }

    sheets = dict(SHEETS)
    products = [
        _serialize_product(
            p,
            variants_by_product.get(p["id"], []),
            ratings_by_product.get(p["id"]),
            dynamic_sheets=sheets,
        )
        for p in product_rows
    ]
    active_ids = {p["id"] for p in products}

    looks = []
    for lk in look_rows:
        gids = json.loads(lk["garment_ids_json"])
        if all(gid in active_ids for gid in gids):
            looks.append(
                {
                    "id": lk["id"],
                    "who": lk["who"],
                    "alt_text": lk["alt_text"],
                    "front_box": json.loads(lk["front_box_json"]),
                    "back_box": json.loads(lk["back_box_json"]),
                    "center_x": json.loads(lk["center_x_json"]),
                    "garment_ids": gids,
                }
            )

    return {
        "sheets": sheets,
        "half_sheets": HALF_SHEETS,
        "products": products,
        "looks": looks,
        "active_promos": [dict(r) for r in promo_rows],
    }


@router.get("/products/{product_id}")
def get_product(product_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Garment not found.")
        variants = conn.execute(
            "SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort_order ASC",
            (product_id,),
        ).fetchall()
    return _serialize_product(row, variants)
