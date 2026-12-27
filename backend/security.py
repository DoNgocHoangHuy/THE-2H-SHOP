"""Authentication, session cookies, and cart token helpers."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from fastapi import HTTPException, Request, Response

from backend.database import db_session, utc_now

SESSION_COOKIE = "loamy_session"
CART_COOKIE = "loamy_cart"
SESSION_DAYS = 14


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def create_user_session(user_id: int, response: Response) -> str:
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires = (now + timedelta(days=SESSION_DAYS)).isoformat(timespec="seconds")
    with db_session() as conn:
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            (token, user_id, expires, now.isoformat(timespec="seconds")),
        )
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=SESSION_DAYS * 86400,
        path="/",
    )
    return token


def clear_user_session(request: Request, response: Response) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with db_session() as conn:
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
    response.delete_cookie(SESSION_COOKIE, path="/")


def get_current_user(request: Request) -> Optional[dict]:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    with db_session() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.email, u.full_name, u.phone, u.address, u.city,
                   u.postal_code, u.country, u.role, u.created_at, s.expires_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ?
            """,
            (token,),
        ).fetchone()
        if not row:
            return None
        if row["expires_at"] < utc_now():
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
            return None
        user = dict(row)
        user.pop("expires_at", None)
        return user


def require_user(request: Request) -> dict:
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    return user


def require_admin(request: Request) -> dict:
    user = get_current_user(request)
    if not user or user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    return user


def get_or_create_cart_token(request: Request, response: Response) -> str:
    token = request.cookies.get(CART_COOKIE)
    user = get_current_user(request)
    user_id = user["id"] if user else None

    with db_session() as conn:
        if token:
            existing = conn.execute(
                "SELECT cart_token, user_id FROM cart_sessions WHERE cart_token = ?", (token,)
            ).fetchone()
            if existing:
                if user_id and existing["user_id"] is None:
                    conn.execute(
                        "UPDATE cart_sessions SET user_id = ?, updated_at = ? WHERE cart_token = ?",
                        (user_id, utc_now(), token),
                    )
                return token

        token = secrets.token_urlsafe(24)
        conn.execute(
            "INSERT INTO cart_sessions (cart_token, user_id, promo_code, updated_at) VALUES (?, ?, NULL, ?)",
            (token, user_id, utc_now()),
        )

    response.set_cookie(
        key=CART_COOKIE,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=30 * 86400,
        path="/",
    )
    return token
