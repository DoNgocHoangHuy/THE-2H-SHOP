"""Run The 2H Garden Workwear full-stack application."""
from __future__ import annotations

import os
from pathlib import Path

import uvicorn


def _load_dotenv() -> None:
    env_file = Path(__file__).resolve().parent / ".env"
    if not env_file.is_file():
        return
    for raw in env_file.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


if __name__ == "__main__":
    _load_dotenv()
    reload_flag = os.environ.get("THE2H_RELOAD", "1").strip().lower() in ("1", "true", "yes")
    uvicorn.run(
        "backend.main:app",
        host=os.environ.get("THE2H_HOST", "127.0.0.1"),
        port=int(os.environ.get("THE2H_PORT", "8000")),
        reload=reload_flag,
        reload_dirs=["backend"] if reload_flag else None,
    )
