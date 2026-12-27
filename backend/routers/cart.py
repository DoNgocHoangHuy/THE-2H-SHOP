"""Database-backed Shopping Tote (cart) API with automatic Look kit discounts and promo codes."""
from __future__ import annotations

import json
from fastapi import APIRouter, HTTPException, Request, Response

from backend.database import db_session, utc_now
from backend.models import AddCartItemRequest, AddKitRequest, ApplyPromoRequest, UpdateCartItemRequest
from backend.security import get_or_create_cart_token

router = APIRouter(prefix="/api/cart", tags=["cart"])

FREE_SHIPPING_THRESHOLD = 250
STANDARD_SHIPPING_EUR = 12


def compute_cart(conn, cart_token: str) -> dict:
    session_row = conn.execute(
        "SELECT promo_code FROM cart_sessions WHERE cart_token = ?", (cart_token,)
    ).fetchone()
    promo_code = session_row["promo_code"] if session_row else None

    rows = conn.execute(
        """
        SELECT ci.id, ci.product_id, ci.size_label, ci.quantity,
               p.name, p.category, p.price_eur, p.front_box_json, p.active,
               pv.stock AS available_stock
        FROM cart_items ci
        JOIN products p ON p.id = ci.product_id
        LEFT JOIN product_variants pv
          ON pv.product_id = ci.product_id AND pv.size_label = ci.size_label
        WHERE ci.cart_token = ?
        ORDER BY ci.id ASC
        """,
        (cart_token,),
    ).fetchall()

    items = []
    subtotal = 0
    item_count = 0
    product_qty: dict[int, int] = {}
    price_map: dict[int, int] = {}

    for r in rows:
        is_active = bool(r["active"])
        line_total = r["price_eur"] * r["quantity"]
        subtotal += line_total
        item_count += r["quantity"]
        if is_active:
            product_qty[r["product_id"]] = product_qty.get(r["product_id"], 0) + r["quantity"]
            price_map[r["product_id"]] = r["price_eur"]
        items.append(
            {
                "id": r["id"],
                "product_id": r["product_id"],
                "name": r["name"],
                "category": r["category"],
                "size_label": r["size_label"],
                "unit_price_eur": r["price_eur"],
                "quantity": r["quantity"],
                "line_total_eur": line_total,
                "available_stock": r["available_stock"] if r["available_stock"] is not None else 0,
                "active": is_active,
                "front_box": json.loads(r["front_box_json"]),
            }
        )

    # Compute automatic Look kit bundle discount (round(sum * 0.93 / 5) * 5)
    # Guard strictly against empty looks (gids == []) to prevent infinite loop!
    look_rows = conn.execute("SELECT id, who, garment_ids_json FROM looks ORDER BY id ASC").fetchall()
    look_defs = []
    for lk in look_rows:
        gids = json.loads(lk["garment_ids_json"])
        if gids and all(gid in price_map for gid in gids):
            kit_sum = sum(price_map[gid] for gid in gids)
            discounted = round(kit_sum * 0.93 / 5) * 5
            saving = max(0, kit_sum - discounted)
            look_defs.append((saving, lk["id"], lk["who"], gids))
    # Prefer highest saving kits first
    look_defs.sort(key=lambda x: x[0], reverse=True)

    rem = dict(product_qty)
    kit_discount = 0
    matched_kits = []
    for saving, look_id, who, gids in look_defs:
        if not gids:
            continue
        while all(rem.get(gid, 0) > 0 for gid in gids):
            for gid in gids:
                rem[gid] -= 1
            kit_discount += saving
            matched_kits.append({"look_id": look_id, "who": who, "saving_eur": saving})

    after_kit = max(0, subtotal - kit_discount)

    # Validate promo code
    promo_discount = 0
    promo_description = None
    active_promo_code = None
    if promo_code and subtotal > 0:
        prow = conn.execute(
            "SELECT * FROM promo_codes WHERE code = ? AND active = 1", (promo_code.upper(),)
        ).fetchone()
        if prow and after_kit >= prow["min_subtotal"]:
            active_promo_code = prow["code"]
            promo_description = prow["description"]
            if prow["discount_type"] == "percent":
                promo_discount = round(after_kit * prow["discount_value"] / 100)
            else:
                promo_discount = min(after_kit, prow["discount_value"])
        elif prow is None:
            conn.execute(
                "UPDATE cart_sessions SET promo_code = NULL WHERE cart_token = ?",
                (cart_token,),
            )

    after_discounts = max(0, after_kit - promo_discount)
    shipping = 0 if (item_count == 0 or after_discounts >= FREE_SHIPPING_THRESHOLD) else STANDARD_SHIPPING_EUR
    free_shipping_remaining = 0 if (item_count == 0 or after_discounts >= FREE_SHIPPING_THRESHOLD) else (FREE_SHIPPING_THRESHOLD - after_discounts)
    total = after_discounts + shipping

    return {
        "items": items,
        "item_count": item_count,
        "subtotal_eur": subtotal,
        "kit_discount_eur": kit_discount,
        "matched_kits": matched_kits,
        "promo_code": active_promo_code,
        "promo_description": promo_description,
        "promo_discount_eur": promo_discount,
        "shipping_eur": shipping,
        "free_shipping_threshold": FREE_SHIPPING_THRESHOLD,
        "free_shipping_remaining": free_shipping_remaining,
        "total_eur": total,
    }


def _add_single_item(conn, cart_token: str, item: AddCartItemRequest) -> None:
    prod = conn.execute(
        "SELECT id, name, active FROM products WHERE id = ?", (item.product_id,)
    ).fetchone()
    if not prod or not prod["active"]:
        raise HTTPException(status_code=404, detail="Selected garment is unavailable.")

    var = conn.execute(
        "SELECT stock FROM product_variants WHERE product_id = ? AND size_label = ?",
        (item.product_id, item.size_label),
    ).fetchone()
    if not var:
        raise HTTPException(status_code=400, detail=f"Size {item.size_label} is not available for {prod['name']}.")

    existing = conn.execute(
        "SELECT id, quantity FROM cart_items WHERE cart_token = ? AND product_id = ? AND size_label = ?",
        (cart_token, item.product_id, item.size_label),
    ).fetchone()

    new_qty = (existing["quantity"] if existing else 0) + item.quantity
    if new_qty > var["stock"]:
        raise HTTPException(
            status_code=409,
            detail=f"Only {var['stock']} left in stock for {prod['name']} ({item.size_label}).",
        )

    if existing:
        conn.execute("UPDATE cart_items SET quantity = ? WHERE id = ?", (new_qty, existing["id"]))
    else:
        conn.execute(
            "INSERT INTO cart_items (cart_token, product_id, size_label, quantity) VALUES (?, ?, ?, ?)",
            (cart_token, item.product_id, item.size_label, item.quantity),
        )


@router.get("")
def get_cart(request: Request, response: Response):
    token = get_or_create_cart_token(request, response)
    with db_session() as conn:
        return compute_cart(conn, token)


@router.post("/items")
def add_cart_item(payload: AddCartItemRequest, request: Request, response: Response):
    token = get_or_create_cart_token(request, response)
    with db_session() as conn:
        _add_single_item(conn, token, payload)
        conn.execute("UPDATE cart_sessions SET updated_at = ? WHERE cart_token = ?", (utc_now(), token))
        return compute_cart(conn, token)


@router.post("/kit")
def add_kit(payload: AddKitRequest, request: Request, response: Response):
    token = get_or_create_cart_token(request, response)
    with db_session() as conn:
        for item in payload.items:
            _add_single_item(conn, token, item)
        conn.execute("UPDATE cart_sessions SET updated_at = ? WHERE cart_token = ?", (utc_now(), token))
        return compute_cart(conn, token)


@router.patch("/items/{item_id}")
def update_cart_item(item_id: int, payload: UpdateCartItemRequest, request: Request, response: Response):
    token = get_or_create_cart_token(request, response)
    with db_session() as conn:
        row = conn.execute(
            """
            SELECT ci.id, ci.product_id, ci.size_label, p.name, pv.stock
            FROM cart_items ci
            JOIN products p ON p.id = ci.product_id
            JOIN product_variants pv ON pv.product_id = ci.product_id AND pv.size_label = ci.size_label
            WHERE ci.id = ? AND ci.cart_token = ?
            """,
            (item_id, token),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Tote item not found.")

        if payload.quantity == 0:
            conn.execute("DELETE FROM cart_items WHERE id = ?", (item_id,))
        else:
            if payload.quantity > row["stock"]:
                raise HTTPException(
                    status_code=409,
                    detail=f"Only {row['stock']} left in stock for {row['name']} ({row['size_label']}).",
                )
            conn.execute("UPDATE cart_items SET quantity = ? WHERE id = ?", (payload.quantity, item_id))
        conn.execute("UPDATE cart_sessions SET updated_at = ? WHERE cart_token = ?", (utc_now(), token))
        return compute_cart(conn, token)


@router.delete("/items/{item_id}")
def delete_cart_item(item_id: int, request: Request, response: Response):
    token = get_or_create_cart_token(request, response)
    with db_session() as conn:
        conn.execute("DELETE FROM cart_items WHERE id = ? AND cart_token = ?", (item_id, token))
        conn.execute("UPDATE cart_sessions SET updated_at = ? WHERE cart_token = ?", (utc_now(), token))
        return compute_cart(conn, token)


@router.delete("")
def clear_cart(request: Request, response: Response):
    token = get_or_create_cart_token(request, response)
    with db_session() as conn:
        conn.execute("DELETE FROM cart_items WHERE cart_token = ?", (token,))
        conn.execute(
            "UPDATE cart_sessions SET promo_code = NULL, updated_at = ? WHERE cart_token = ?",
            (utc_now(), token),
        )
        return compute_cart(conn, token)


@router.post("/promo")
def apply_promo(payload: ApplyPromoRequest, request: Request, response: Response):
    token = get_or_create_cart_token(request, response)
    code = (payload.code or "").strip().upper()
    with db_session() as conn:
        if not code:
            conn.execute(
                "UPDATE cart_sessions SET promo_code = NULL, updated_at = ? WHERE cart_token = ?",
                (utc_now(), token),
            )
            return compute_cart(conn, token)

        prow = conn.execute(
            "SELECT * FROM promo_codes WHERE code = ? AND active = 1", (code,)
        ).fetchone()
        if not prow:
            raise HTTPException(status_code=404, detail=f"Promo code '{code}' is invalid or expired.")

        cart_now = compute_cart(conn, token)
        after_kit = max(0, cart_now["subtotal_eur"] - cart_now["kit_discount_eur"])
        if after_kit < prow["min_subtotal"]:
            raise HTTPException(
                status_code=400,
                detail=f"Code {code} requires a minimum order of €{prow['min_subtotal']}.",
            )

        conn.execute(
            "UPDATE cart_sessions SET promo_code = ?, updated_at = ? WHERE cart_token = ?",
            (code, utc_now(), token),
        )
        return compute_cart(conn, token)
