"""Customer reviews (Field Notes) and newsletter subscription endpoints for The 2H."""
from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, HTTPException, Request

from backend.database import db_session, utc_now
from backend.models import CreateReviewRequest, NewsletterRequest
from backend.security import enforce_rate_limit, get_current_user

router = APIRouter(tags=["engagement"])


@router.get("/api/reviews")
def list_reviews(product_id: Optional[int] = None):
    with db_session() as conn:
        if product_id is not None:
            rows = conn.execute(
                """
                SELECT r.*, p.name AS product_name
                FROM reviews r
                JOIN products p ON p.id = r.product_id
                WHERE r.product_id = ?
                ORDER BY r.id DESC
                """,
                (product_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT r.*, p.name AS product_name
                FROM reviews r
                JOIN products p ON p.id = r.product_id
                ORDER BY r.id DESC
                """
            ).fetchall()

        stats = conn.execute(
            "SELECT COUNT(*) AS cnt, COALESCE(AVG(rating), 0) AS avg_rating FROM reviews"
        ).fetchone()

    return {
        "reviews": [dict(r) for r in rows],
        "total_count": stats["cnt"],
        "avg_rating": round(float(stats["avg_rating"]), 1) if stats["cnt"] else 0.0,
    }


@router.post("/api/reviews")
def create_review(payload: CreateReviewRequest, request: Request):
    enforce_rate_limit(request, "reviews_post", limit=5, window_seconds=600)
    user = get_current_user(request)
    with db_session() as conn:
        prod = conn.execute(
            "SELECT id, name FROM products WHERE id = ?", (payload.product_id,)
        ).fetchone()
        if not prod:
            raise HTTPException(status_code=404, detail="Garment not found.")

        verified = 0
        if user:
            # Verify strictly by user_id (never unverified guest email match)
            bought = conn.execute(
                """
                SELECT 1 FROM orders o
                JOIN order_items oi ON oi.order_id = o.id
                WHERE o.user_id = ? AND oi.product_id = ? AND o.status != 'cancelled'
                LIMIT 1
                """,
                (user["id"], payload.product_id),
            ).fetchone()
            verified = 1 if bought else 0

        cur = conn.execute(
            """
            INSERT INTO reviews (product_id, author_name, author_location, rating, title, body, verified_purchase, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.product_id,
                payload.author_name.strip(),
                payload.author_location.strip() or "The 2H Studio",
                payload.rating,
                payload.title.strip(),
                payload.body.strip(),
                verified,
                utc_now(),
            ),
        )
        row = conn.execute(
            """
            SELECT r.*, p.name AS product_name
            FROM reviews r
            JOIN products p ON p.id = r.product_id
            WHERE r.id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
    return {"review": dict(row)}


@router.post("/api/newsletter")
def subscribe_newsletter(payload: NewsletterRequest, request: Request):
    enforce_rate_limit(request, "newsletter_post", limit=5, window_seconds=600)
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    with db_session() as conn:
        existing = conn.execute(
            "SELECT id, email FROM subscribers WHERE email = ?", (email,)
        ).fetchone()
        if existing:
            return {"subscribed": True, "already": True, "email": email}
        conn.execute(
            "INSERT INTO subscribers (email, lang, created_at) VALUES (?, ?, ?)",
            (email, payload.lang, utc_now()),
        )
    return {"subscribed": True, "already": False, "email": email}
