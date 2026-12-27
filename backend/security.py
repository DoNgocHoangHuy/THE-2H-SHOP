"""Authentication, session cookies, rate limiting, and cart token helpers for The 2H."""
from __future__ import annotations

import os
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from fastapi import HTTPException, Request, Response

from backend.database import cleanup_stale_sessions, db_session, utc_now

SESSION_COOKIE = "the2h_session"
ADMIN_SESSION_COOKIE = "the2h_admin_session"
CART_COOKIE = "the2h_cart"
SESSION_DAYS = 14

_rl_lock = threading.Lock()
_rl_buckets: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_last_cleanup_ts = 0.0
_cleanup_lock = threading.Lock()


def reset_rate_limits() -> None:
    """Clear in-memory rate-limit counters (used by automated test fixtures)."""
    with _rl_lock:
        _rl_buckets.clear()


def enforce_rate_limit(request: Request, bucket: str, limit: int, window_seconds: int) -> None:
    """Sliding-window per-IP rate limiter protecting auth, lookup, and public forms."""
    if os.environ.get("THE2H_DISABLE_RATELIMIT", "").strip().lower() in ("1", "true", "yes"):
        return
    fwd = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    ip = fwd or (request.client.host if request.client else "unknown")
    now = time.monotonic()
    cutoff = now - window_seconds
    key = (bucket, ip)
    with _rl_lock:
        q = _rl_buckets[key]
        while q and q[0] <= cutoff:
            q.popleft()
        if len(q) >= limit:
            retry_after = max(1, int(window_seconds - (now - q[0])))
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait a moment and try again.",
                headers={"Retry-After": str(retry_after)},
            )
        q.append(now)


def is_secure_cookie(request: Request) -> bool:
    """Enable Secure cookie attribute automatically over HTTPS or when THE2H_COOKIE_SECURE=1."""
    flag = os.environ.get("THE2H_COOKIE_SECURE", "").strip().lower()
    if flag in ("1", "true", "yes"):
        return True
    if flag in ("0", "false", "no"):
        return False
    proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    return request.url.scheme == "https" or proto == "https"


def _maybe_cleanup_stale() -> None:
    global _last_cleanup_ts
    now = time.monotonic()
    if now - _last_cleanup_ts < 3600:
        return
    with _cleanup_lock:
        if now - _last_cleanup_ts < 3600:
            return
        _last_cleanup_ts = now
    try:
        cleanup_stale_sessions()
    except Exception:
        pass


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def create_user_session(
    user_id: int,
    request: Request,
    response: Response,
    cookie_name: str = SESSION_COOKIE,
) -> str:
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires = (now + timedelta(days=SESSION_DAYS)).isoformat(timespec="seconds")
    with db_session() as conn:
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            (token, user_id, expires, now.isoformat(timespec="seconds")),
        )
    response.set_cookie(
        key=cookie_name,
        value=token,
        httponly=True,
        secure=is_secure_cookie(request),
        samesite="lax",
        max_age=SESSION_DAYS * 86400,
        path="/",
    )
    return token


def clear_user_session(
    request: Request,
    response: Response,
    cookie_name: str = SESSION_COOKIE,
) -> None:
    token = request.cookies.get(cookie_name)
    if token:
        with db_session() as conn:
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
    response.delete_cookie(cookie_name, path="/")


def get_current_user(request: Request, cookie_name: str = SESSION_COOKIE) -> Optional[dict]:
    token = request.cookies.get(cookie_name)
    if not token:
        return None
    with db_session() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.email, u.full_name, u.phone, u.address, u.city,
                   u.postal_code, u.country, u.role, u.email_verified, u.created_at, s.expires_at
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
        # Keep member sessions strictly isolated from admin sessions
        if cookie_name == SESSION_COOKIE and user["role"] != "customer":
            return None
        if cookie_name == ADMIN_SESSION_COOKIE and user["role"] != "admin":
            return None
        return user


def get_current_admin(request: Request) -> Optional[dict]:
    return get_current_user(request, cookie_name=ADMIN_SESSION_COOKIE)


def get_active_actor(request: Request) -> Optional[dict]:
    """Return signed-in member session, or active studio admin session when browsing storefront."""
    return get_current_user(request) or get_current_admin(request)


def require_user(request: Request) -> dict:
    user = get_active_actor(request)
    if not user:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    return user


def require_admin(request: Request) -> dict:
    user = get_current_admin(request)
    if not user or user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    return user


def get_or_create_cart_token(request: Request, response: Response) -> str:
    _maybe_cleanup_stale()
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
        secure=is_secure_cookie(request),
        samesite="lax",
        max_age=30 * 86400,
        path="/",
    )
    return token
