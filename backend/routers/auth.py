"""Customer authentication and profile endpoints for The 2H."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, Response

from backend.database import db_session, utc_now
from backend.models import LoginRequest, RegisterRequest, UpdateProfileRequest
from backend.security import (
    clear_user_session,
    create_user_session,
    enforce_rate_limit,
    get_current_user,
    hash_password,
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


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response):
    enforce_rate_limit(request, "auth_login", limit=10, window_seconds=300)
    email = payload.email.strip().lower()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password.")

        user = {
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

    create_user_session(user["id"], request, response)
    return {"user": user}


@router.post("/logout")
def logout(request: Request, response: Response):
    clear_user_session(request, response)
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
