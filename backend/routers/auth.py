"""Customer authentication and profile endpoints for The 2H."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, Response

from backend.database import db_session, utc_now
from backend.models import (
    AdminPasswordChangeRequest,
    AdminProfileUpdateRequest,
    LoginRequest,
    RegisterRequest,
    UpdateProfileRequest,
)
from backend.security import (
    ADMIN_SESSION_COOKIE,
    clear_user_session,
    create_user_session,
    enforce_rate_limit,
    get_current_admin,
    get_current_user,
    hash_password,
    require_admin,
    require_user,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/me")
def me(request: Request):
    user = get_current_user(request)
    return {"user": user}


@router.post("/register")
def register(payload: RegisterRequest, request: Request, response: Response):
    enforce_rate_limit(request, "auth_register", limit=5, window_seconds=900)
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    with db_session() as conn:
        exists = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")

        cur = conn.execute(
            """
            INSERT INTO users (email, password_hash, full_name, phone, address, city, postal_code, country, role, email_verified, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'customer', 0, ?)
            """,
            (
                email,
                hash_password(payload.password),
                payload.full_name.strip(),
                payload.phone.strip(),
                payload.address.strip(),
                payload.city.strip(),
                payload.postal_code.strip(),
                payload.country.strip() or "United Kingdom",
                utc_now(),
            ),
        )
        user_id = cur.lastrowid
        row = conn.execute(
            "SELECT id, email, full_name, phone, address, city, postal_code, country, role, email_verified, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()

    create_user_session(user_id, request, response)
    return {"user": dict(row)}


def _serialize_user_row(row) -> dict:
    return {
        "id": row["id"],
        "email": row["email"],
        "full_name": row["full_name"],
        "phone": row["phone"],
        "address": row["address"],
        "city": row["city"],
        "postal_code": row["postal_code"],
        "country": row["country"],
        "role": row["role"],
        "email_verified": row["email_verified"],
        "created_at": row["created_at"],
    }


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response):
    """Customer/member login endpoint — rejects administrator accounts."""
    enforce_rate_limit(request, "auth_login", limit=10, window_seconds=300)
    email = payload.email.strip().lower()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        if row["role"] != "customer":
            raise HTTPException(
                status_code=403,
                detail="Admin accounts cannot sign in on the member portal. Please use /admin/login.",
            )
        user = _serialize_user_row(row)

    create_user_session(user["id"], request, response)
    return {"user": user}


@router.post("/logout")
def logout(request: Request, response: Response):
    clear_user_session(request, response)
    return {"ok": True}


@router.get("/admin/me")
def admin_me(request: Request):
    admin = get_current_admin(request)
    if not admin:
        return {"user": None}
    with db_session() as conn:
        cnt = conn.execute(
            "SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expires_at >= ?",
            (admin["id"], utc_now()),
        ).fetchone()[0]
    return {"user": {**admin, "active_sessions": int(cnt)}}


@router.patch("/admin/me")
def admin_update_profile(payload: AdminProfileUpdateRequest, request: Request):
    admin = require_admin(request)
    new_email = payload.email.strip().lower()
    if "@" not in new_email or "." not in new_email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    with db_session() as conn:
        conflict = conn.execute(
            "SELECT id FROM users WHERE email = ? AND id != ?",
            (new_email, admin["id"]),
        ).fetchone()
        if conflict:
            raise HTTPException(status_code=409, detail="This email is already in use by another account.")

        conn.execute(
            """
            UPDATE users
            SET full_name = ?, email = ?, phone = ?, address = ?, city = ?, postal_code = ?, country = ?
            WHERE id = ?
            """,
            (
                payload.full_name.strip(),
                new_email,
                payload.phone.strip(),
                payload.address.strip(),
                payload.city.strip(),
                payload.postal_code.strip(),
                payload.country.strip() or "United Kingdom",
                admin["id"],
            ),
        )
        row = conn.execute(
            "SELECT id, email, full_name, phone, address, city, postal_code, country, role, email_verified, created_at FROM users WHERE id = ?",
            (admin["id"],),
        ).fetchone()
        cnt = conn.execute(
            "SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expires_at >= ?",
            (admin["id"], utc_now()),
        ).fetchone()[0]
    return {"user": {**dict(row), "active_sessions": int(cnt)}}


@router.post("/admin/password")
def admin_change_password(payload: AdminPasswordChangeRequest, request: Request):
    admin = require_admin(request)
    enforce_rate_limit(request, "admin_pw_change", limit=5, window_seconds=900)
    current_token = request.cookies.get(ADMIN_SESSION_COOKIE) or ""

    with db_session() as conn:
        row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (admin["id"],)).fetchone()
        if not row or not verify_password(payload.current_password, row["password_hash"]):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")

        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (hash_password(payload.new_password), admin["id"]),
        )
        revoked = conn.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token != ?",
            (admin["id"], current_token),
        ).rowcount

    return {"ok": True, "revoked_other_sessions": int(revoked)}


@router.post("/admin/sessions/revoke-others")
def admin_revoke_other_sessions(request: Request):
    admin = require_admin(request)
    current_token = request.cookies.get(ADMIN_SESSION_COOKIE) or ""
    with db_session() as conn:
        revoked = conn.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token != ?",
            (admin["id"], current_token),
        ).rowcount
    return {"ok": True, "revoked": int(revoked)}


@router.post("/admin/login")
def admin_login(payload: LoginRequest, request: Request, response: Response):
    """Dedicated Studio Admin login endpoint — strictly accepts administrator accounts only."""
    enforce_rate_limit(request, "admin_login", limit=10, window_seconds=300)
    email = payload.email.strip().lower()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        if row["role"] != "admin":
            raise HTTPException(status_code=403, detail="Administrator role required.")
        user = _serialize_user_row(row)

    create_user_session(user["id"], request, response, cookie_name=ADMIN_SESSION_COOKIE)
    return {"user": user}


@router.post("/admin/logout")
def admin_logout(request: Request, response: Response):
    clear_user_session(request, response, cookie_name=ADMIN_SESSION_COOKIE)
    return {"ok": True}


@router.patch("/me")
def update_profile(payload: UpdateProfileRequest, request: Request):
    user = require_user(request)
    with db_session() as conn:
        conn.execute(
            """
            UPDATE users
            SET full_name = ?, phone = ?, address = ?, city = ?, postal_code = ?, country = ?
            WHERE id = ?
            """,
            (
                payload.full_name.strip(),
                payload.phone.strip(),
                payload.address.strip(),
                payload.city.strip(),
                payload.postal_code.strip(),
                payload.country.strip() or "United Kingdom",
                user["id"],
            ),
        )
        row = conn.execute(
            "SELECT id, email, full_name, phone, address, city, postal_code, country, role, email_verified, created_at FROM users WHERE id = ?",
            (user["id"],),
        ).fetchone()
    return {"user": dict(row)}
