"""Order checkout, customer history, and verified public order tracking endpoints."""
from __future__ import annotations

import hmac
import re
import secrets
from fastapi import APIRouter, HTTPException, Query, Request, Response

from backend.database import db_session, utc_now
from backend.models import CheckoutRequest, OrderLookupRequest
from backend.routers.cart import compute_cart
from backend.security import (
    enforce_rate_limit,
    get_current_user,
    get_or_create_cart_token,
    require_user,
)

router = APIRouter(prefix="/api/orders", tags=["orders"])

_ORDER_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _generate_order_code(conn) -> str:
    """Generate an unguessable 8-character alphanumeric order reference (32^8 space)."""
    for _ in range(20):
        suffix = "".join(secrets.choice(_ORDER_ALPHABET) for _ in range(8))
        code = f"2H-2027-{suffix}"
        if not conn.execute("SELECT 1 FROM orders WHERE order_code = ?", (code,)).fetchone():
            return code
    return f"2H-2027-{secrets.token_hex(5).upper()}"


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


def _normalize_phone(phone: str) -> str:
    return re.sub(r"\D+", "", phone or "")


def _contact_matches(order_row, contact: str) -> bool:
    c = (contact or "").strip()
    if not c:
        return False
    if "@" in c:
        return hmac.compare_digest(c.lower(), (order_row["email"] or "").strip().lower())
    c_digits = _normalize_phone(c)
    o_digits = _normalize_phone(order_row["phone"] or "")
    return len(c_digits) >= 6 and hmac.compare_digest(c_digits, o_digits)


def _mask_public_order(order: dict) -> dict:
    """Mask personal details on public tracking responses even after contact verification."""
    em = order.get("email") or ""
    if "@" in em:
        local, domain = em.split("@", 1)
        order["email"] = (local[:2] + "***@" + domain) if len(local) > 2 else ("***@" + domain)
    ph = order.get("phone") or ""
    order["phone"] = "***" + ph[-4:] if len(ph) >= 4 else "***"
    addr = order.get("address") or ""
    order["address"] = (addr[:4] + "***") if len(addr) > 4 else "***"
    name = order.get("full_name") or ""
    parts = name.split()
    order["full_name"] = " ".join(p[0] + "***" if len(p) > 1 else p for p in parts) if parts else "***"
    return order


@router.post("")
def place_order(payload: CheckoutRequest, request: Request, response: Response):
    # Guests may browse and fill their tote freely, but purchasing strictly requires a signed-in member account
    user = require_user(request)
    token = get_or_create_cart_token(request, response)

    # Acquire IMMEDIATE write lock so concurrent checkouts serialize cleanly with zero overselling
    with db_session(immediate=True) as conn:
        cart = compute_cart(conn, token)
        if not cart["items"]:
            raise HTTPException(status_code=400, detail="Your tote is empty.")

        # Validate active visibility and deduct stock atomically using conditional WHERE stock >= ?
        for item in cart["items"]:
            prod = conn.execute(
                "SELECT active FROM products WHERE id = ?",
                (item["product_id"],),
            ).fetchone()
            if not prod or not prod["active"]:
                raise HTTPException(
                    status_code=409,
                    detail=f"{item['name']} is no longer available for purchase.",
                )

            upd = conn.execute(
                """
                UPDATE product_variants
                SET stock = stock - ?
                WHERE product_id = ? AND size_label = ? AND stock >= ?
                """,
                (item["quantity"], item["product_id"], item["size_label"], item["quantity"]),
            )
            if upd.rowcount != 1:
                var = conn.execute(
                    "SELECT stock FROM product_variants WHERE product_id = ? AND size_label = ?",
                    (item["product_id"], item["size_label"]),
                ).fetchone()
                avail = var["stock"] if var else 0
                raise HTTPException(
                    status_code=409,
                    detail=f"Not enough stock for {item['name']} ({item['size_label']}). Available: {avail}.",
                )

        order_code = _generate_order_code(conn)
        now = utc_now()
        # All newly placed orders start as 'pending' until payment/fulfillment is confirmed
        cur = conn.execute(
            """
            INSERT INTO orders (
                order_code, user_id, email, full_name, phone, address, city, postal_code, country,
                payment_method, status, subtotal_eur, kit_discount_eur, promo_code, promo_discount_eur,
                shipping_eur, total_eur, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)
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
    """Return ONLY orders belonging to this authenticated user_id (never unverified guest email match)."""
    user = require_user(request)
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC",
            (user["id"],),
        ).fetchall()
        return {"orders": [_serialize_order(conn, r) for r in rows]}


def _do_verified_lookup(order_code: str, contact: str, request: Request) -> dict:
    enforce_rate_limit(request, "order_lookup", limit=10, window_seconds=300)
    code = order_code.strip().upper()
    if not contact or not contact.strip():
        raise HTTPException(
            status_code=400,
            detail="Please provide the email or phone number used when placing this order.",
        )
    with db_session() as conn:
        row = conn.execute("SELECT * FROM orders WHERE order_code = ?", (code,)).fetchone()
        if not row or not _contact_matches(row, contact):
            # Uniform 404 prevents enumerating whether an order code exists
            raise HTTPException(
                status_code=404,
                detail="Order not found or email/phone does not match.",
            )
        order = _serialize_order(conn, row)
        return {"order": _mask_public_order(order)}


@router.post("/lookup")
def lookup_order_post(payload: OrderLookupRequest, request: Request):
    return _do_verified_lookup(payload.order_code, payload.contact, request)


@router.get("/lookup/{order_code}")
def lookup_order_get(
    order_code: str,
    request: Request,
    contact: str = Query(default="", min_length=0, max_length=120),
):
    return _do_verified_lookup(order_code, contact, request)
