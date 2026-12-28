"""Main FastAPI application for The 2H Garden Workwear full-stack store."""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.database import cleanup_stale_sessions, init_db
from backend.routers import admin, auth, cart, catalog, engagement, orders

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT_DIR / "frontend"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    (FRONTEND_DIR / "assets" / "uploads").mkdir(parents=True, exist_ok=True)
    init_db()
    cleanup_stale_sessions()
    yield


app = FastAPI(
    title="The 2H Garden Workwear API",
    version="2.0.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def security_and_cache_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    if request.url.path.startswith("/assets/"):
        response.headers.setdefault("Cache-Control", "public, max-age=86400")
    elif request.url.path in ("/", "/admin", "/login", "/register", "/admin/login"):
        response.headers["Cache-Control"] = "no-cache"
    return response


app.include_router(catalog.router)
app.include_router(cart.router)
app.include_router(orders.router)
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(engagement.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "the2h-shop"}


# Static assets
app.mount("/assets", StaticFiles(directory=FRONTEND_DIR / "assets"), name="assets")
app.mount("/css", StaticFiles(directory=FRONTEND_DIR / "css"), name="css")
app.mount("/js", StaticFiles(directory=FRONTEND_DIR / "js"), name="js")


@app.get("/")
def serve_storefront():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/login")
@app.get("/register")
@app.get("/admin/login")
def serve_login():
    return FileResponse(FRONTEND_DIR / "login.html")


@app.get("/admin")
def serve_admin():
    return FileResponse(FRONTEND_DIR / "admin.html")
