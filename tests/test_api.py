"""Comprehensive end-to-end & security regression test suite for The 2H Garden Workwear."""
from __future__ import annotations

import csv
import io
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.database import cleanup_stale_sessions, db_session, init_db
from backend.main import app
from backend.security import reset_rate_limits

TEST_ADMIN_EMAIL = "admin@the2h.shop"
TEST_ADMIN_PASSWORD = "StrongAdminPassword!2027"


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_the2h.db"
    monkeypatch.setenv("THE2H_DB_PATH", str(db_file))
    monkeypatch.setenv("THE2H_ADMIN_EMAIL", TEST_ADMIN_EMAIL)
    monkeypatch.setenv("THE2H_ADMIN_PASSWORD", TEST_ADMIN_PASSWORD)
    monkeypatch.setenv("THE2H_SEED_DEMO", "1")
    monkeypatch.setenv("THE2H_DISABLE_RATELIMIT", "1")
    reset_rate_limits()
    init_db()
    with TestClient(app) as c:
        yield c
    reset_rate_limits()


def test_health_security_headers_and_self_hosted_webp_assets(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "the2h-shop"
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["x-frame-options"] == "SAMEORIGIN"

    # Storefront, Login & Admin HTML + JS must never leak hardcoded admin passwords
    for page_path in ["/", "/login", "/register", "/admin/login", "/admin", "/css/login.css", "/js/login.js", "/js/admin.js", "/js/drawers.js", "/js/hanger.js"]:
        resp = client.get(page_path)
        assert resp.status_code == 200
        text = resp.text
        assert "loamy2027" not in text
        assert "admin@loamy.garden" not in text
        assert TEST_ADMIN_PASSWORD not in text

    # All sprite sheets and tote graphics must be self-hosted local .webp files
    cat = client.get("/api/catalog").json()
    sheet_urls = [
        *((key, spec[0]) for key, spec in cat["sheets"].items()),
        *((f"{key}_half", url) for key, url in cat["half_sheets"].items()),
    ]
    for key, url in sheet_urls:
        assert url.startswith("/assets/"), f"Sheet '{key}' is not self-hosted: {url}"
        assert "higgs.ai" not in url
        assert url.split("?")[0].endswith(".webp"), f"Sheet '{key}' is not WebP: {url}"
        asset_resp = client.get(url)
        assert asset_resp.status_code == 200, f"Missing static asset: {url}"
        assert "max-age=" in asset_resp.headers.get("cache-control", "")

    for extra_asset in ["/assets/archivo-vi.woff2", "/assets/tote/to.webp", "/assets/tote/bu.webp"]:
        r = client.get(extra_asset)
        assert r.status_code == 200, f"Missing static asset: {extra_asset}"


def test_catalog_products_looks_and_ratings(client: TestClient):
    res = client.get("/api/catalog")
    assert res.status_code == 200
    data = res.json()
    assert len(data["products"]) == 32
    cat_counts: dict[str, int] = {}
    for p in data["products"]:
        cat_counts[p["category"]] = cat_counts.get(p["category"], 0) + 1
        assert "thornby" not in p["name"].lower()
        assert "loamy" not in p["name"].lower()
    assert len(cat_counts) == 8
    assert all(cnt == 4 for cnt in cat_counts.values()), f"Expected 4 per category, got {cat_counts}"

    # Verify interleaved rail order: no two adjacent products share the same category
    cats_in_order = [p["category"] for p in data["products"]]
    assert all(cats_in_order[i] != cats_in_order[i + 1] for i in range(len(cats_in_order) - 1))

    assert len(data["looks"]) == 18
    assert all(2 <= len(lk["garment_ids"]) <= 3 for lk in data["looks"])

    chore = data["products"][0]
    assert chore["name"] == "Chore Coat"
    assert chore["price_eur"] == 290
    assert chore["stock_by_size"]["M"] == 12
    assert chore["review_count"] >= 1
    assert chore["avg_rating"] == 5.0

    single = client.get("/api/catalog/products/0")
    assert single.status_code == 200
    assert single.json()["slug"] == "chore-coat"
    assert client.get("/api/catalog/products/999").status_code == 404


def test_cart_kit_discount_promo_and_stock_limits(client: TestClient):
    cart0 = client.get("/api/cart").json()
    assert cart0["item_count"] == 0
    assert cart0["total_eur"] == 0

    # Add Look 1 whole kit: Clay Overshirt (€165, id=1) + Bench Apron (€95, id=3) = €260
    # Kit formula: round(260 * 0.93 / 5) * 5 = 240 -> €20 kit saving
    kit_res = client.post(
        "/api/cart/kit",
        json={
            "items": [
                {"product_id": 1, "size_label": "M", "quantity": 1},
                {"product_id": 3, "size_label": "ONE", "quantity": 1},
            ]
        },
    )
    assert kit_res.status_code == 200
    cart = kit_res.json()
    assert cart["item_count"] == 2
    assert cart["subtotal_eur"] == 260
    assert cart["kit_discount_eur"] == 20
    assert cart["shipping_eur"] == 12
    assert cart["total_eur"] == 252

    # Invalid promo -> 404
    assert client.post("/api/cart/promo", json={"code": "NOPE"}).status_code == 404

    # Min subtotal fail for THE2H20 (€300 min vs €240 after kit) -> 400
    assert client.post("/api/cart/promo", json={"code": "THE2H20"}).status_code == 400

    # Valid promo PLANT2027 (10% of €240 = €24) -> after discounts = €216 + €12 shipping = €228
    promo_res = client.post("/api/cart/promo", json={"code": "PLANT2027"})
    assert promo_res.status_code == 200
    pc = promo_res.json()
    assert pc["promo_discount_eur"] == 24
    assert pc["total_eur"] == 228

    # Exceeding stock returns 409
    over = client.post("/api/cart/items", json={"product_id": 6, "size_label": "XS", "quantity": 5})
    assert over.status_code == 409

    # Update quantity & unlock free shipping over €250
    first_item_id = pc["items"][0]["id"]
    upd = client.patch(f"/api/cart/items/{first_item_id}", json={"quantity": 2})
    assert upd.status_code == 200
    assert upd.json()["item_count"] == 3
    assert upd.json()["shipping_eur"] == 0

    cleared = client.delete("/api/cart")
    assert cleared.status_code == 200
    assert cleared.json()["item_count"] == 0


def test_empty_look_does_not_infinite_loop(client: TestClient):
    """Audit #1: Empty look garment_ids must never trigger an infinite loop in cart computation."""
    with db_session() as conn:
        conn.execute("UPDATE looks SET garment_ids_json = '[]' WHERE id = 0")

    client.post("/api/cart/items", json={"product_id": 0, "size_label": "M", "quantity": 1})
    res = client.get("/api/cart")
    assert res.status_code == 200
    assert res.json()["item_count"] == 1

    # Deleting all products of another look via admin also deletes/prunes the empty look cleanly
    login = client.post("/api/auth/admin/login", json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD})
    assert login.status_code == 200
    for pid in (1, 3):  # Look 1 garments
        assert client.delete(f"/api/admin/products/{pid}").status_code == 200
    assert client.get("/api/cart").status_code == 200


def test_concurrent_checkout_prevents_overselling(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Audit #3: 6 concurrent buyers attempting to buy the last 1 item -> exact 1 succeeds, 5 fail with 409, stock == 0."""
    db_file = tmp_path / "race_test.db"
    monkeypatch.setenv("THE2H_DB_PATH", str(db_file))
    monkeypatch.setenv("THE2H_ADMIN_EMAIL", TEST_ADMIN_EMAIL)
    monkeypatch.setenv("THE2H_ADMIN_PASSWORD", TEST_ADMIN_PASSWORD)
    monkeypatch.setenv("THE2H_SEED_DEMO", "1")
    monkeypatch.setenv("THE2H_DISABLE_RATELIMIT", "1")
    init_db()

    # Create 6 valid member sessions up front so all 6 threads collide at the exact same moment on checkout
    def _attempt_checkout(idx: int) -> int:
        with TestClient(app) as c:
            lg = c.post("/api/auth/login", json={"email": "gardener@the2h.shop", "password": "plant2027"})
            if lg.status_code != 200:
                return lg.status_code
            add = c.post("/api/cart/items", json={"product_id": 6, "size_label": "XS", "quantity": 1})
            if add.status_code != 200:
                return add.status_code
            resp = c.post(
                "/api/orders",
                json={
                    "full_name": f"Race Buyer {idx}",
                    "email": f"buyer{idx}@example.com",
                    "phone": f"+84 900 000 00{idx}",
                    "address": f"{idx} Garden Lane",
                    "city": "Da Lat",
                    "postal_code": "670000",
                    "country": "Vietnam",
                    "payment_method": "card",
                },
            )
            return resp.status_code

    for round_idx in range(3):
        with db_session() as conn:
            conn.execute(
                "UPDATE product_variants SET stock = 1 WHERE product_id = 6 AND size_label = 'XS'"
            )

        with ThreadPoolExecutor(max_workers=6) as pool:
            statuses = list(pool.map(_attempt_checkout, range(round_idx * 6, (round_idx + 1) * 6)))

        assert statuses.count(200) == 1, f"Round {round_idx}: expected exactly 1 winning checkout, got {statuses}"
        assert statuses.count(409) == 5, f"Round {round_idx}: expected 5 stock conflict rejections, got {statuses}"

        with db_session() as conn:
            stock = conn.execute(
                "SELECT stock FROM product_variants WHERE product_id = 6 AND size_label = 'XS'"
            ).fetchone()["stock"]
        assert stock == 0, f"Round {round_idx}: overselling occurred! Final stock = {stock}"


def test_hidden_product_in_cart_blocked_at_checkout(client: TestClient):
    """Audit #7: A product already in the shopper's cart cannot be checked out after admin hides it."""
    # Shopper signs in and adds item to cart
    assert client.post("/api/auth/login", json={"email": "gardener@the2h.shop", "password": "plant2027"}).status_code == 200
    assert client.post("/api/cart/items", json={"product_id": 4, "size_label": "S", "quantity": 1}).status_code == 200
    before_stock = client.get("/api/catalog/products/4").json()["stock_by_size"]["S"]

    # Admin hides product 4 in a separate session
    with TestClient(app) as admin_c:
        assert admin_c.post("/api/auth/admin/login", json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}).status_code == 200
        assert admin_c.patch("/api/admin/products/4", json={"active": False}).status_code == 200

    # Shopper tries to checkout -> rejected with 409 and stock untouched
    res = client.post(
        "/api/orders",
        json={
            "full_name": "Late Buyer", "email": "late@example.com", "phone": "+84 901 234 567",
            "address": "10 Pine St", "city": "Da Lat", "postal_code": "670000",
            "country": "Vietnam", "payment_method": "card",
        },
    )
    assert res.status_code == 409
    with db_session() as conn:
        after_stock = conn.execute(
            "SELECT stock FROM product_variants WHERE product_id = 4 AND size_label = 'S'"
        ).fetchone()["stock"]
    assert after_stock == before_stock


def test_checkout_starts_pending_and_verified_order_lookup(client: TestClient):
    """Guests may add items to tote, must sign in before purchasing (401), cart persists across login, orders start pending & lookup verifies contact."""
    # Guest adds 2 × Quilted Vest XS (initial stock = 2) -> ALLOWED (200)
    assert client.post("/api/cart/items", json={"product_id": 6, "size_label": "XS", "quantity": 2}).status_code == 200

    # Guest attempts to purchase without signing in -> BLOCKED (401), cart & stock untouched
    unauth_order = client.post(
        "/api/orders",
        json={
            "full_name": "Mai Pham", "email": "mai.pham@example.com", "phone": "+84 909 123456",
            "address": "12 Tran Phu", "city": "Da Lat", "postal_code": "670000",
            "country": "Vietnam", "payment_method": "card", "notes": "Call on arrival",
        },
    )
    assert unauth_order.status_code == 401
    assert client.get("/api/cart").json()["item_count"] == 2
    assert client.get("/api/catalog/products/6").json()["stock_by_size"]["XS"] == 2

    # Shopper signs in -> existing tote items remain intact -> checkout now succeeds!
    assert client.post("/api/auth/login", json={"email": "gardener@the2h.shop", "password": "plant2027"}).status_code == 200
    assert client.get("/api/cart").json()["item_count"] == 2

    order_res = client.post(
        "/api/orders",
        json={
            "full_name": "Mai Pham", "email": "mai.pham@example.com", "phone": "+84 909 123456",
            "address": "12 Tran Phu", "city": "Da Lat", "postal_code": "670000",
            "country": "Vietnam", "payment_method": "card", "notes": "Call on arrival",
        },
    )
    assert order_res.status_code == 200
    order = order_res.json()["order"]
    assert re.fullmatch(r"2H-2027-[A-Z2-9]{8}", order["order_code"]), f"Weak order code: {order['order_code']}"
    assert order["total_eur"] == 350
    assert order["status"] == "pending"  # Must NOT auto-confirm unpaid card order

    # Empty tote checkout fails with 400 once signed in
    bad = client.post(
        "/api/orders",
        json={
            "full_name": "Test Buyer", "email": "buyer@example.com", "phone": "+44 7700 900123",
            "address": "1 Garden Way", "city": "Cirencester", "postal_code": "GL7 2PQ",
            "country": "United Kingdom", "payment_method": "card",
        },
    )
    assert bad.status_code == 400

    # Cart cleared & stock is now 0
    assert client.get("/api/cart").json()["item_count"] == 0
    assert client.get("/api/catalog/products/6").json()["stock_by_size"]["XS"] == 0
    assert client.post("/api/cart/items", json={"product_id": 6, "size_label": "XS", "quantity": 1}).status_code == 409

    # Order lookup without contact fails
    assert client.get(f"/api/orders/lookup/{order['order_code']}").status_code == 400
    assert client.post("/api/orders/lookup", json={"order_code": order["order_code"], "contact": ""}).status_code == 422

    # Order lookup with wrong email/phone fails with uniform 404
    assert client.post(
        "/api/orders/lookup",
        json={"order_code": order["order_code"], "contact": "stranger@example.com"},
    ).status_code == 404

    # Lookup with matching email succeeds and masks PII
    lk_email = client.post(
        "/api/orders/lookup",
        json={"order_code": order["order_code"], "contact": "MAI.PHAM@example.com"},
    )
    assert lk_email.status_code == 200
    looked = lk_email.json()["order"]
    assert "***" in looked["email"]
    assert looked["phone"].startswith("***")
    assert looked["address"].endswith("***")
    assert "***" in looked["full_name"]

    # Lookup with matching phone (different formatting) also succeeds
    lk_phone = client.post(
        "/api/orders/lookup",
        json={"order_code": order["order_code"], "contact": "84909123456"},
    )
    assert lk_phone.status_code == 200


def test_guest_order_not_leaked_to_new_registration(client: TestClient):
    """Audit #5: Registering an account with an unlinked/historical guest order email must NOT expose that order or grant verified-buyer status."""
    # Seeded demo order 2H-2027-E5F6G7H8 belongs to unlinked guest email eloise.fenn@example.com (product_id=1, user_id=NULL)
    with TestClient(app) as attacker:
        reg = attacker.post(
            "/api/auth/register",
            json={"email": "eloise.fenn@example.com", "password": "attackerpassword", "full_name": "Impostor"},
        )
        assert reg.status_code == 200

        # Must see ZERO orders!
        orders_res = attacker.get("/api/orders")
        assert orders_res.status_code == 200
        assert orders_res.json()["orders"] == []

        # Posting a review must NOT be marked verified_purchase
        rev = attacker.post(
            "/api/reviews",
            json={
                "product_id": 1, "author_name": "Impostor", "author_location": "Unknown",
                "rating": 5, "title": "Not really mine", "body": "Attempting to spoof a verified purchase review.",
            },
        )
        assert rev.status_code == 200
        assert rev.json()["review"]["verified_purchase"] == 0


def test_auth_profile_orders_and_verified_reviews(client: TestClient):
    reg = client.post(
        "/api/auth/register",
        json={
            "email": "new.gardener@example.com",
            "password": "secretpassword",
            "full_name": "Nam Nguyen",
            "city": "Hanoi",
        },
    )
    assert reg.status_code == 200
    assert reg.json()["user"]["email"] == "new.gardener@example.com"

    # Duplicate register -> 409
    assert client.post(
        "/api/auth/register",
        json={"email": "new.gardener@example.com", "password": "secretpassword", "full_name": "Dup"},
    ).status_code == 409

    # Update profile persists
    upd = client.patch(
        "/api/auth/me",
        json={
            "full_name": "Nam Nguyen",
            "phone": "+84 912 345678",
            "address": "88 Hoang Hoa Tham",
            "city": "Hanoi",
            "postal_code": "100000",
            "country": "Vietnam",
        },
    )
    assert upd.status_code == 200
    assert upd.json()["user"]["address"] == "88 Hoang Hoa Tham"

    # Place an authenticated order for Chore Coat (id=0)
    client.post("/api/cart/items", json={"product_id": 0, "size_label": "M", "quantity": 1})
    client.post(
        "/api/orders",
        json={
            "full_name": "Nam Nguyen", "email": "new.gardener@example.com",
            "phone": "+84 912 345678", "address": "88 Hoang Hoa Tham",
            "city": "Hanoi", "postal_code": "100000", "country": "Vietnam", "payment_method": "bank",
        },
    )

    my_orders = client.get("/api/orders")
    assert my_orders.status_code == 200
    assert len(my_orders.json()["orders"]) == 1

    # Posting a review on product 0 gets verified_purchase = 1 (linked via user_id)
    rev = client.post(
        "/api/reviews",
        json={
            "product_id": 0,
            "author_name": "Nam Nguyen",
            "author_location": "Hanoi",
            "rating": 5,
            "title": "Chất vải rất dày và đứng phom",
            "body": "Mặc đi vườn buổi sáng rất ấm và chắn gió tốt, đường may chắc chắn.",
        },
    )
    assert rev.status_code == 200
    assert rev.json()["review"]["verified_purchase"] == 1

    # Newsletter subscribe & idempotency
    s1 = client.post("/api/newsletter", json={"email": "nam@garden.vn", "lang": "vi"})
    assert s1.status_code == 200 and s1.json()["already"] is False
    s2 = client.post("/api/newsletter", json={"email": "nam@garden.vn", "lang": "vi"})
    assert s2.status_code == 200 and s2.json()["already"] is True

    # Customer cannot access admin routes -> 403
    assert client.get("/api/admin/overview").status_code == 403

    # Logout clears session
    assert client.post("/api/auth/logout").status_code == 200
    assert client.get("/api/auth/me").json()["user"] is None


def test_admin_crud_state_machine_promo_cap_and_csv_formula_safety(client: TestClient):
    """Audits #8, #9, #10 + full admin product CRUD & image upload."""
    assert client.get("/api/admin/overview").status_code == 403

    # Signed-in customer places an order with an Excel formula injection payload in full_name and notes
    assert client.post("/api/auth/login", json={"email": "gardener@the2h.shop", "password": "plant2027"}).status_code == 200
    assert client.post("/api/cart/items", json={"product_id": 1, "size_label": "M", "quantity": 1}).status_code == 200
    evil_ord = client.post(
        "/api/orders",
        json={
            "full_name": '=HYPERLINK("http://evil.test","Click")',
            "email": "csvtest@example.com",
            "phone": "+84909123456",
            "address": "+1+2 Street",
            "city": "-Da Lat",
            "postal_code": "670000",
            "country": "@Vietnam",
            "payment_method": "cod",
            "notes": "=CMD|' /C calc'!A0",
        },
    )
    assert evil_ord.status_code == 200
    evil_order_id = evil_ord.json()["order"]["id"]

    # Admin login strictly through dedicated Admin Portal endpoint
    login = client.post("/api/auth/admin/login", json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD})
    assert login.status_code == 200
    assert login.json()["user"]["role"] == "admin"

    # Overview
    ov = client.get("/api/admin/overview").json()
    assert ov["total_orders"] == 3  # 2 seeded + 1 evil order
    assert ov["subscribers"] == 2

    # Audit #8: Percent promo > 100 must be rejected (422), while 100 succeeds
    bad_promo = client.post(
        "/api/admin/promos",
        json={"code": "FREE500", "description": "500% off bug", "discount_type": "percent", "discount_value": 500, "min_subtotal": 0},
    )
    assert bad_promo.status_code == 422

    ok_promo = client.post(
        "/api/admin/promos",
        json={"code": "FULL100", "description": "100% VIP voucher", "discount_type": "percent", "discount_value": 100, "min_subtotal": 0},
    )
    assert ok_promo.status_code == 200
    tog = client.patch("/api/admin/promos/FULL100/toggle")
    assert tog.status_code == 200 and tog.json()["promo"]["active"] == 0

    # Audit #10: Forward-only order status progression across all 5 stages (never backwards, never cancel after shipped)
    # Forward jump pending -> shipped is allowed, then shipped -> confirmed or cancelled is strictly blocked (400)
    assert client.patch(f"/api/admin/orders/{evil_order_id}/status", json={"status": "shipped"}).status_code == 200
    assert client.patch(f"/api/admin/orders/{evil_order_id}/status", json={"status": "confirmed"}).status_code == 400
    assert client.patch(f"/api/admin/orders/{evil_order_id}/status", json={"status": "cancelled"}).status_code == 400

    # Seeded order 2H-2027-E5F6G7H8 starts as 'confirmed' (contains Clay Overshirt M x1)
    orders = client.get("/api/admin/orders").json()["orders"]
    o2 = [o for o in orders if o["order_code"] == "2H-2027-E5F6G7H8"][0]
    assert client.patch(f"/api/admin/orders/{o2['id']}/status", json={"status": "pending"}).status_code == 400
    stock_before_cancel = client.get("/api/catalog/products/1").json()["stock_by_size"]["M"]
    assert client.patch(f"/api/admin/orders/{o2['id']}/status", json={"status": "cancelled"}).status_code == 200
    assert client.get("/api/catalog/products/1").json()["stock_by_size"]["M"] == stock_before_cancel + 1

    # Re-opening cancelled order moves to 'pending' and atomically re-deducts stock
    assert client.patch(f"/api/admin/orders/{o2['id']}/status", json={"status": "shipped"}).status_code == 400
    assert client.patch(f"/api/admin/orders/{o2['id']}/status", json={"status": "pending"}).status_code == 200
    assert client.get("/api/catalog/products/1").json()["stock_by_size"]["M"] == stock_before_cancel

    # Full 5-stage forward chain: pending -> confirmed -> packed -> shipped -> delivered
    for st in ("confirmed", "packed", "shipped", "delivered"):
        assert client.patch(f"/api/admin/orders/{o2['id']}/status", json={"status": st}).status_code == 200

    # Backward transition from delivered -> pending or cancelled MUST fail (400)
    assert client.patch(f"/api/admin/orders/{o2['id']}/status", json={"status": "pending"}).status_code == 400
    assert client.patch(f"/api/admin/orders/{o2['id']}/status", json={"status": "cancelled"}).status_code == 400

    # Audit #9: CSV export escapes formula cells starting with =, +, -, @
    csv_res = client.get("/api/admin/orders/export.csv")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    rows = list(csv.DictReader(io.StringIO(csv_res.content.decode("utf-8-sig"))))
    evil_row = [r for r in rows if r["email"] == "csvtest@example.com"][0]
    assert evil_row["full_name"].startswith("'=HYPERLINK")
    assert evil_row["phone"].startswith("'+84")
    assert evil_row["address"].startswith("'+1+2")
    assert evil_row["city"].startswith("'-Da Lat")
    assert evil_row["country"].startswith("'@Vietnam")

    # Update product price & variant stock
    up = client.patch("/api/admin/products/0", json={"price_eur": 305})
    assert up.status_code == 200 and up.json()["product"]["price_eur"] == 305
    var_id = up.json()["product"]["variants"][2]["id"]
    assert client.patch(f"/api/admin/variants/{var_id}", json={"stock": 20}).json()["variant"]["stock"] == 20

    # Customers, reviews & subscribers management
    assert len(client.get("/api/admin/customers").json()["customers"]) >= 2
    revs = client.get("/api/admin/reviews").json()["reviews"]
    assert client.delete(f"/api/admin/reviews/{revs[0]['id']}").status_code == 200
    subs = client.get("/api/admin/subscribers").json()["subscribers"]
    assert client.delete(f"/api/admin/subscribers/{subs[0]['id']}").status_code == 200

    # Image upload, URL validation & reset
    tiny_png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x02\x00\x00\x00\x03"
        b"\x08\x06\x00\x00\x00\xf4\x78\xd4\xfa\x00\x00\x00\x0eIDATx\x9ccddbf"
        b"\xa0\x040Q\xa4\x00\x00\x00\x16\x00\x03\x99\x08\x87\xbe\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    up_img = client.post(
        "/api/admin/products/0/image",
        data={"side": "front"},
        files={"file": ("test.png", tiny_png, "image/png")},
    )
    assert up_img.status_code == 200
    uploaded_url = up_img.json()["product"]["custom_front_url"]
    assert uploaded_url and uploaded_url.startswith("/assets/uploads/prod_0_front_")
    assert client.get(uploaded_url).status_code == 200

    assert client.patch(
        "/api/admin/products/0/image-url",
        json={"side": "back", "image_url": "javascript:alert(1)"},
    ).status_code == 400
    assert client.patch(
        "/api/admin/products/0/image-url",
        json={"side": "back", "image_url": "/assets/garments/bc.webp"},
    ).status_code == 200
    assert client.post(
        "/api/admin/products/0/image",
        data={"side": "front"},
        files={"file": ("evil.txt", b"not an image", "text/plain")},
    ).status_code == 400
    rst = client.delete("/api/admin/products/0/image?side=all")
    assert rst.status_code == 200 and rst.json()["product"]["custom_front_url"] is None

    # Full Create -> Edit -> Add/Delete Variant -> Delete Product lifecycle
    cr = client.post(
        "/api/admin/products",
        json={
            "name": "Greenhouse Smock",
            "category": "Shirts",
            "price_eur": 155,
            "short_desc": "Heavy linen smock for potting.",
            "composition": "100% Irish linen",
            "variants": [{"size_label": "S", "stock": 6}, {"size_label": "M", "stock": 10}],
        },
    )
    assert cr.status_code == 200
    assert cr.json()["product"]["hanger_style"] == "auto"
    new_pid = cr.json()["product"]["id"]
    assert len(client.get("/api/catalog").json()["products"]) == 33

    # Update hanger_style across all supported options + reject invalid hanger style (422)
    for hg in ("wood", "clip", "hook", "brass", "none", "auto"):
        hg_res = client.patch(f"/api/admin/products/{new_pid}", json={"hanger_style": hg})
        assert hg_res.status_code == 200 and hg_res.json()["product"]["hanger_style"] == hg
    assert client.patch(f"/api/admin/products/{new_pid}", json={"hanger_style": "invalid_hanger"}).status_code == 422

    ed = client.patch(
        f"/api/admin/products/{new_pid}",
        json={"name": "Greenhouse Linen Smock", "category": "Coats", "price_eur": 170, "hanger_style": "brass"},
    )
    assert ed.status_code == 200 and ed.json()["product"]["price_eur"] == 170
    assert ed.json()["product"]["hanger_style"] == "brass"

    av = client.post(f"/api/admin/products/{new_pid}/variants", json={"size_label": "XL", "stock": 4})
    assert av.status_code == 200
    assert client.delete(f"/api/admin/variants/{av.json()['variant']['id']}").status_code == 200

    assert client.delete(f"/api/admin/products/{new_pid}").status_code == 200
    assert len(client.get("/api/catalog").json()["products"]) == 32


def test_rate_limiting_and_https_secure_cookie(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    """Audits #12 & #13: Sliding-window rate limiter enforces 429 + Retry-After; HTTPS sets Secure cookies."""
    monkeypatch.setenv("THE2H_DISABLE_RATELIMIT", "0")
    reset_rate_limits()

    # 10 failed login attempts allowed (401), 11th blocked (429 + Retry-After)
    for _ in range(10):
        r = client.post("/api/auth/login", json={"email": TEST_ADMIN_EMAIL, "password": "wrongpassword"})
        assert r.status_code == 401
    blocked = client.post("/api/auth/login", json={"email": TEST_ADMIN_EMAIL, "password": "wrongpassword"})
    assert blocked.status_code == 429
    assert "retry-after" in blocked.headers

    # Order lookup rate limit (10 attempts, 11th -> 429)
    for _ in range(10):
        r = client.post("/api/orders/lookup", json={"order_code": "2H-2027-ZZZZZZZZ", "contact": "a@b.com"})
        assert r.status_code == 404
    assert client.post("/api/orders/lookup", json={"order_code": "2H-2027-ZZZZZZZZ", "contact": "a@b.com"}).status_code == 429

    # HTTPS proxy header activates Secure cookie flag on both member and admin cookies
    reset_rate_limits()
    login_https = client.post(
        "/api/auth/admin/login",
        json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD},
        headers={"x-forwarded-proto": "https"},
    )
    assert login_https.status_code == 200
    set_cookie = login_https.headers.get("set-cookie", "")
    assert "the2h_admin_session=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "Secure" in set_cookie


def test_strict_role_login_portal_isolation(client: TestClient):
    """Admin cannot sign in via member portal (/api/auth/login), customer cannot sign in via admin portal, cookies stay isolated."""
    # Admin blocked from member login portal
    admin_on_member = client.post(
        "/api/auth/login",
        json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD},
    )
    assert admin_on_member.status_code == 403
    assert client.get("/api/auth/me").json()["user"] is None

    # Customer blocked from admin login portal
    cust_on_admin = client.post(
        "/api/auth/admin/login",
        json={"email": "gardener@the2h.shop", "password": "plant2027"},
    )
    assert cust_on_admin.status_code == 403
    assert client.get("/api/auth/admin/me").json()["user"] is None
    assert client.get("/api/admin/overview").status_code == 403

    # Admin logs into admin portal -> admin cookie active, storefront member session stays None & cannot place customer orders!
    admin_ok = client.post(
        "/api/auth/admin/login",
        json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD},
    )
    assert admin_ok.status_code == 200
    assert client.get("/api/auth/admin/me").json()["user"]["role"] == "admin"
    assert client.get("/api/auth/me").json()["user"] is None
    assert client.get("/api/admin/overview").status_code == 200
    assert client.post("/api/cart/items", json={"product_id": 0, "size_label": "M", "quantity": 1}).status_code == 200
    assert client.post(
        "/api/orders",
        json={
            "full_name": "Admin Try", "email": TEST_ADMIN_EMAIL, "phone": "+84 900 111 222",
            "address": "2H Studio", "city": "Hanoi", "postal_code": "100000",
            "country": "Vietnam", "payment_method": "cod",
        },
    ).status_code == 401

    # Customer logs into member portal in a separate client -> member session works, admin endpoints 403
    with TestClient(app) as member_c:
        mem_ok = member_c.post(
            "/api/auth/login",
            json={"email": "gardener@the2h.shop", "password": "plant2027"},
        )
        assert mem_ok.status_code == 200
        assert member_c.get("/api/auth/me").json()["user"]["role"] == "customer"
        assert member_c.get("/api/auth/admin/me").json()["user"] is None
        assert member_c.get("/api/admin/overview").status_code == 403


def test_production_mode_no_demo_seed_and_stale_cart_cleanup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Audits #14 & #15: Default production DB seeds ZERO demo accounts/orders; stale carts & expired sessions are purged."""
    db_file = tmp_path / "prod_mode.db"
    monkeypatch.setenv("THE2H_DB_PATH", str(db_file))
    monkeypatch.setenv("THE2H_ADMIN_EMAIL", TEST_ADMIN_EMAIL)
    monkeypatch.setenv("THE2H_ADMIN_PASSWORD", TEST_ADMIN_PASSWORD)
    monkeypatch.setenv("THE2H_SEED_DEMO", "0")
    init_db()

    with db_session() as conn:
        users = conn.execute("SELECT email, role FROM users").fetchall()
        assert len(users) == 1
        assert users[0]["email"] == TEST_ADMIN_EMAIL and users[0]["role"] == "admin"
        assert conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM reviews").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM subscribers").fetchone()[0] == 0

        # Insert 1 stale cart (45 days old), 1 fresh cart, and 1 expired auth session
        old_ts = (datetime.now(timezone.utc) - timedelta(days=45)).isoformat(timespec="seconds")
        now_ts = datetime.now(timezone.utc).isoformat(timespec="seconds")
        admin_id = conn.execute("SELECT id FROM users WHERE role = 'admin'").fetchone()["id"]

        conn.execute("INSERT INTO cart_sessions (cart_token, updated_at) VALUES (?, ?)", ("stale-tok", old_ts))
        conn.execute(
            "INSERT INTO cart_items (cart_token, product_id, size_label, quantity) VALUES (?, 0, 'M', 1)",
            ("stale-tok",),
        )
        conn.execute("INSERT INTO cart_sessions (cart_token, updated_at) VALUES (?, ?)", ("fresh-tok", now_ts))
        conn.execute(
            "INSERT INTO cart_items (cart_token, product_id, size_label, quantity) VALUES (?, 0, 'M', 1)",
            ("fresh-tok",),
        )
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            ("expired-sess", admin_id, old_ts, old_ts),
        )

    removed = cleanup_stale_sessions(cart_ttl_days=30)
    assert removed["stale_carts"] == 1
    assert removed["expired_sessions"] == 1

    with db_session() as conn:
        assert conn.execute("SELECT 1 FROM cart_sessions WHERE cart_token = 'stale-tok'").fetchone() is None
        assert conn.execute("SELECT 1 FROM cart_items WHERE cart_token = 'stale-tok'").fetchone() is None
        assert conn.execute("SELECT 1 FROM cart_sessions WHERE cart_token = 'fresh-tok'").fetchone() is not None
        assert conn.execute("SELECT 1 FROM sessions WHERE token = 'expired-sess'").fetchone() is None


def test_frontend_xss_escaping_present(client: TestClient):
    """Audit #6: Verify storefront JS escapes product names and HTML descriptions before inserting into DOM."""
    store_js = client.get("/js/store.js").text
    assert "const escWithBr =" in store_js
    assert "$('#pMat').innerHTML = escWithBr(g.m);" in store_js
    assert "$('#pCopy').innerHTML = escWithBr(g.t);" in store_js
    assert "${esc(gLoc.n)}" in store_js
    assert "${esc(gLoc.s)}" in store_js


def test_admin_profile_update_and_password_change(client: TestClient):
    """Admin can edit name, login email, contact info, change password, and revoke other sessions securely."""
    # Unauthenticated blocked (403)
    assert client.patch("/api/auth/admin/me", json={"full_name": "Hack", "email": "h@x.com"}).status_code == 403
    assert client.post(
        "/api/auth/admin/password",
        json={"current_password": "a", "new_password": "NewPassword!99", "confirm_password": "NewPassword!99"},
    ).status_code == 403

    # Sign in as admin in two separate browsers/sessions
    assert client.post("/api/auth/admin/login", json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}).status_code == 200
    with TestClient(app) as second_browser:
        assert second_browser.post("/api/auth/admin/login", json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}).status_code == 200
        assert client.get("/api/auth/admin/me").json()["user"]["active_sessions"] == 2

        # Duplicate email owned by customer -> 409
        dup = client.patch(
            "/api/auth/admin/me",
            json={"full_name": "Huy Admin", "email": "gardener@the2h.shop"},
        )
        assert dup.status_code == 409

        # Update name, email, phone, city -> succeeds & persists
        upd = client.patch(
            "/api/auth/admin/me",
            json={
                "full_name": "Huy Studio Admin",
                "email": "huy.admin@the2h.shop",
                "phone": "+84 905 123 456",
                "address": "84 Nguyen Phong Sac",
                "city": "Da Nang",
                "postal_code": "550000",
                "country": "Vietnam",
            },
        )
        assert upd.status_code == 200
        u = upd.json()["user"]
        assert u["full_name"] == "Huy Studio Admin"
        assert u["email"] == "huy.admin@the2h.shop"
        assert u["city"] == "Da Nang"

        # Mismatched confirmation -> 422; wrong current password -> 400
        assert client.post(
            "/api/auth/admin/password",
            json={"current_password": TEST_ADMIN_PASSWORD, "new_password": "NewStrong!2028", "confirm_password": "Different!2028"},
        ).status_code == 422
        assert client.post(
            "/api/auth/admin/password",
            json={"current_password": "wrong-current", "new_password": "NewStrong!2028", "confirm_password": "NewStrong!2028"},
        ).status_code == 400

        # Valid password change succeeds & revokes the second browser's admin session
        chg = client.post(
            "/api/auth/admin/password",
            json={"current_password": TEST_ADMIN_PASSWORD, "new_password": "NewStrong!2028", "confirm_password": "NewStrong!2028"},
        )
        assert chg.status_code == 200
        assert chg.json()["revoked_other_sessions"] == 1
        assert second_browser.get("/api/auth/admin/me").json()["user"] is None
        assert client.get("/api/auth/admin/me").json()["user"]["active_sessions"] == 1

        # Old password rejected, new email + new password logs in cleanly
        assert second_browser.post(
            "/api/auth/admin/login",
            json={"email": "huy.admin@the2h.shop", "password": TEST_ADMIN_PASSWORD},
        ).status_code == 401
        assert second_browser.post(
            "/api/auth/admin/login",
            json={"email": "huy.admin@the2h.shop", "password": "NewStrong!2028"},
        ).status_code == 200
        # Revoke other sessions works explicitly
        rev = client.post("/api/auth/admin/sessions/revoke-others")
        assert rev.status_code == 200 and rev.json()["revoked"] == 1
        assert second_browser.get("/api/auth/admin/me").json()["user"] is None
