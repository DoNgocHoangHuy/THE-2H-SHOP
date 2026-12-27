"""Order checkout, customer history, and public order tracking endpoints."""
from __future__ import annotations

import secrets
from fastapi import APIRouter, HTTPException, Request, Response

from backend.database import db_session, utc_now
from backend.models import CheckoutRequest
from backend.routers.cart import compute_cart
from backend.security import get_current_user, get_or_create_cart_token, require_user

router = APIRouter(prefix="/api/orders", tags=["orders"])


def _generate_order_code(conn) -> str:
    for _ in range(20):
        code = f"LMY-2027-{secrets.randbelow(9000) + 1000}"
        if not conn.execute("SELECT 1 FROM orders WHERE order_code = ?", (code,)).fetchone():
            return code
    return f"LMY-2027-{secrets.token_hex(3).upper()}"


def _serialize_order(conn, row) -> dict:
    items = conn.execute(
        """
        SELECT id, product_id, product_name, size_label, unit_price_eur, quantity
        FROM order_items
        WHERE order_id = ?
        ORDER BY id ASC
        """,
        (row["id"],),
    ).fetchall()
    data = dict(row)
    data["items"] = [dict(i) for i in items]
    return data


@router.post("")
def place_order(payload: CheckoutRequest, request: Request, response: Response):
    token = get_or_create_cart_token(request, response)
    user = get_current_user(request)

    with db_session() as conn:
        cart = compute_cart(conn, token)
        if not cart["items"]:
            raise HTTPException(status_code=400, detail="Your tote is empty.")

        # Verify stock atomically before committing order
        for item in cart["items"]:
            var = conn.execute(
                "SELECT id, stock FROM product_variants WHERE product_id = ? AND size_label = ?",
                (item["product_id"], item["size_label"]),
            ).fetchone()
            if not var or var["stock"] < item["quantity"]:
                avail = var["stock"] if var else 0
                raise HTTPException(
                    status_code=409,
                    detail=f"Not enough stock for {item['name']} ({item['size_label']}). Available: {avail}.",
                )

        # Deduct stock
        for item in cart["items"]:
            conn.execute(
                "UPDATE product_variants SET stock = stock - ? WHERE product_id = ? AND size_label = ?",
                (item["quantity"], item["product_id"], item["size_label"]),
            )

        order_code = _generate_order_code(conn)
        now = utc_now()
        cur = conn.execute(
            """
            INSERT INTO orders (
                order_code, user_id, email, full_name, phone, address, city, postal_code, country,
                payment_method, status, subtotal_eur, kit_discount_eur, promo_code, promo_discount_eur,
                shipping_eur, total_eur, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                order_code,
                user["id"] if user else None,
                payload.email.strip().lower(),
                payload.full_name.strip(),
                payload.phone.strip(),
                payload.address.strip(),
                payload.city.strip(),
                payload.postal_code.strip(),
                payload.country.strip(),
                payload.payment_method,
                cart["subtotal_eur"],
                cart["kit_discount_eur"],
                cart["promo_code"],
                cart["promo_discount_eur"],
                cart["shipping_eur"],
                cart["total_eur"],
                payload.notes.strip(),
                now,
            ),
        )
        order_id = cur.lastrowid

        for item in cart["items"]:
            conn.execute(
                """
                INSERT INTO order_items (order_id, product_id, product_name, size_label, unit_price_eur, quantity)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    order_id,
                    item["product_id"],
                    item["name"],
                    item["size_label"],
                    item["unit_price_eur"],
                    item["quantity"],
                ),
            )

        # Save shipping details to customer profile if signed in and fields were blank
        if user:
            conn.execute(
                """
                UPDATE users
                SET phone = CASE WHEN phone = '' THEN ? ELSE phone END,
                    address = CASE WHEN address = '' THEN ? ELSE address END,
                    city = CASE WHEN city = '' THEN ? ELSE city END,
                    postal_code = CASE WHEN postal_code = '' THEN ? ELSE postal_code END,
                    country = CASE WHEN country = '' THEN ? ELSE country END
                WHERE id = ?
                """,
                (
                    payload.phone.strip(),
                    payload.address.strip(),
                    payload.city.strip(),
                    payload.postal_code.strip(),
                    payload.country.strip(),
                    user["id"],
                ),
            )

        # Clear cart
        conn.execute("DELETE FROM cart_items WHERE cart_token = ?", (token,))
        conn.execute(
            "UPDATE cart_sessions SET promo_code = NULL, updated_at = ? WHERE cart_token = ?",
            (now, token),
        )

        order_row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        return {"order": _serialize_order(conn, order_row)}


@router.get("")
def list_my_orders(request: Request):
    user = require_user(request)
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM orders WHERE user_id = ? OR email = ? ORDER BY id DESC",
            (user["id"], user["email"]),
        ).fetchall()
        return {"orders": [_serialize_order(conn, r) for r in rows]}


@router.get("/lookup/{order_code}")
def lookup_order(order_code: str):
    code = order_code.strip().upper()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM orders WHERE order_code = ?", (code,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"No order found with code '{code}'.")
        order = _serialize_order(conn, row)
        # Mask personal email & phone for public lookup
        em = order["email"]
        if "@" in em:
            local, domain = em.split("@", 1)
            order["email"] = (local[:2] + "***@" + domain) if len(local) > 2 else ("***@" + domain)
        order["phone"] = "***" + order["phone"][-4:] if len(order["phone"]) >= 4 else "***"
        return {"order": order}
