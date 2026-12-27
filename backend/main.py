"""Main FastAPI application for LOAMY Garden Workwear full-stack store."""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.database import init_db
from backend.routers import admin, auth, cart, catalog, engagement, orders

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT_DIR / "frontend"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    (FRONTEND_DIR / "assets" / "uploads").mkdir(parents=True, exist_ok=True)
    init_db()
    yield


app = FastAPI(
    title="The 2H Garden Workwear API",
    version="1.1.0",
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
    return response

app.include_router(catalog.router)
app.include_router(cart.router)
app.include_router(orders.router)
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(engagement.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "loamy-fullstack"}


# Static assets
app.mount("/assets", StaticFiles(directory=FRONTEND_DIR / "assets"), name="assets")
app.mount("/css", StaticFiles(directory=FRONTEND_DIR / "css"), name="css")
app.mount("/js", StaticFiles(directory=FRONTEND_DIR / "js"), name="js")


@app.get("/")
def serve_storefront():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/admin")
def serve_admin():
    return FileResponse(FRONTEND_DIR / "admin.html")
