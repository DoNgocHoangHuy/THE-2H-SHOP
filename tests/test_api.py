"""Comprehensive end-to-end API test suite for LOAMY Garden Workwear."""
from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.database import init_db
from backend.main import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_loamy.db"
    monkeypatch.setenv("LOAMY_DB_PATH", str(db_file))
    init_db()
    with TestClient(app) as c:
        yield c


def test_health_and_security_headers(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["x-frame-options"] == "SAMEORIGIN"

    # Storefront & Admin HTML + local youthful model & garment assets
    assert client.get("/").status_code == 200
    assert client.get("/admin").status_code == 200
    for path in [
        "/assets/archivo-vi.woff2",
        "/assets/garments/gc.png", "/assets/garments/bc.png",
        "/assets/garments/gd.png", "/assets/garments/bd.png",
        "/assets/garments/ge.png", "/assets/garments/be.png",
        "/assets/garments/gf.png",
        "/assets/models/fa.png", "/assets/models/fb.png",
        "/assets/models/fc.png", "/assets/models/fd.png",
        "/assets/models/fe.png", "/assets/models/ff.png",
        "/assets/models/ka.png", "/assets/models/kb.png",
    ]:
        r = client.get(path)
        assert r.status_code == 200, f"Missing static asset: {path}"
        assert "max-age=" in r.headers.get("cache-control", "")


def test_catalog_products_looks_and_ratings(client: TestClient):
    res = client.get("/api/catalog")
    assert res.status_code == 200
    data = res.json()
    assert len(data["products"]) == 32
    cat_counts: dict[str, int] = {}
    for p in data["products"]:
        cat_counts[p["category"]] = cat_counts.get(p["category"], 0) + 1
    assert len(cat_counts) == 8
    assert all(cnt == 4 for cnt in cat_counts.values()), f"Expected 4 per category, got {cat_counts}"
    # Verify interleaved rail order: no two adjacent products share the same category!
    cats_in_order = [p["category"] for p in data["products"]]
    assert all(cats_in_order[i] != cats_in_order[i + 1] for i in range(len(cats_in_order) - 1))
    assert len(data["looks"]) == 18
    assert all(2 <= len(lk["garment_ids"]) <= 3 for lk in data["looks"])
    assert data["sheets"]["fa"][0].startswith("/assets/models/fa.png")
    assert data["sheets"]["fe"][0].startswith("/assets/models/fe.png")
    assert data["sheets"]["ff"][0].startswith("/assets/models/ff.png")
    assert data["sheets"]["gc"][0].startswith("/assets/garments/gc.png")
    assert data["sheets"]["gf"][0].startswith("/assets/garments/gf.png")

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
    # Starts empty
    cart0 = client.get("/api/cart").json()
    assert cart0["item_count"] == 0
    assert cart0["total_eur"] == 0

    # Add Look 1 whole kit: Clay Overshirt (€165, id=1) + Bench Apron (€95, id=3) = €260
    # LOAMY kit formula: round(260 * 0.93 / 5) * 5 = 240 -> €20 kit saving!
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
    # After kit = €240 (< €250 free shipping) -> €12 shipping -> total €252
    assert cart["shipping_eur"] == 12
    assert cart["total_eur"] == 252

    # Invalid promo -> 404
    assert client.post("/api/cart/promo", json={"code": "NOPE"}).status_code == 404

    # Min subtotal fail for LOAMY20 (€300 min vs €240 after kit) -> 400
    assert client.post("/api/cart/promo", json={"code": "LOAMY20"}).status_code == 400

    # Valid promo PLANT2027 (10% of €240 = €24) -> after discounts = €216 + €12 shipping = €228
    promo_res = client.post("/api/cart/promo", json={"code": "PLANT2027"})
    assert promo_res.status_code == 200
    pc = promo_res.json()
    assert pc["promo_discount_eur"] == 24
    assert pc["total_eur"] == 228

    # Exceeding stock returns 409
    over = client.post("/api/cart/items", json={"product_id": 6, "size_label": "XS", "quantity": 5})
    assert over.status_code == 409

    # Update quantity & remove
    first_item_id = pc["items"][0]["id"]
    upd = client.patch(f"/api/cart/items/{first_item_id}", json={"quantity": 2})
    assert upd.status_code == 200
    assert upd.json()["item_count"] == 3
    assert upd.json()["shipping_eur"] == 0  # Over €250 unlocked free shipping!

    cleared = client.delete("/api/cart")
    assert cleared.status_code == 200
    assert cleared.json()["item_count"] == 0


def test_checkout_atomic_stock_and_order_lookup(client: TestClient):
    # Empty tote checkout fails
    bad = client.post(
        "/api/orders",
        json={
            "full_name": "Test Buyer", "email": "buyer@example.com", "phone": "+44 7700 900123",
            "address": "1 Garden Way", "city": "Thornby", "postal_code": "NN6 8SW",
            "country": "United Kingdom", "payment_method": "card",
        },
    )
    assert bad.status_code == 400

    # Add 2 × Quilted Vest XS (initial stock = 2)
    add = client.post("/api/cart/items", json={"product_id": 6, "size_label": "XS", "quantity": 2})
    assert add.status_code == 200

    order_res = client.post(
        "/api/orders",
        json={
            "full_name": "Mai Pham", "email": "mai.pham@example.com", "phone": "+84 909 123456",
            "address": "12 Tran Phu", "city": "Da Lat", "postal_code": "670000",
            "country": "Vietnam", "payment_method": "cod", "notes": "Call on arrival",
        },
    )
    assert order_res.status_code == 200
    order = order_res.json()["order"]
    assert order["order_code"].startswith("LMY-2027-")
    assert order["total_eur"] == 350  # 2 * 175, free shipping
    assert order["status"] == "confirmed"

    # Cart cleared & stock is now 0
    assert client.get("/api/cart").json()["item_count"] == 0
    vest = client.get("/api/catalog/products/6").json()
    assert vest["stock_by_size"]["XS"] == 0

    # Cannot add sold-out size anymore
    sold_out = client.post("/api/cart/items", json={"product_id": 6, "size_label": "XS", "quantity": 1})
    assert sold_out.status_code == 409

    # Public lookup masks email & phone
    lk = client.get(f"/api/orders/lookup/{order['order_code']}")
    assert lk.status_code == 200
    looked = lk.json()["order"]
    assert "***" in looked["email"]
    assert looked["phone"].startswith("***")


def test_auth_profile_orders_and_verified_reviews(client: TestClient):
    # Register new customer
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

    # Place an order for Chore Coat (id=0)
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

    # Posting a review on product 0 gets verified_purchase = 1!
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


def test_admin_crud_stock_restore_customers_and_csv(client: TestClient):
    # Unauthenticated -> 403
    assert client.get("/api/admin/overview").status_code == 403

    # Admin login
    login = client.post("/api/auth/login", json={"email": "admin@loamy.garden", "password": "loamy2027"})
    assert login.status_code == 200
    assert login.json()["user"]["role"] == "admin"

    # Overview
    ov = client.get("/api/admin/overview").json()
    assert ov["total_orders"] == 2
    assert ov["subscribers"] == 2

    # Update product price & active flag
    up = client.patch("/api/admin/products/0", json={"price_eur": 305})
    assert up.status_code == 200
    assert up.json()["product"]["price_eur"] == 305

    # Update variant stock
    var_id = up.json()["product"]["variants"][2]["id"]  # size M
    vs = client.patch(f"/api/admin/variants/{var_id}", json={"stock": 20})
    assert vs.status_code == 200 and vs.json()["variant"]["stock"] == 20

    # Cancelling seeded order #1 (contains Chore Coat M x1) restores stock 20 -> 21
    orders = client.get("/api/admin/orders").json()["orders"]
    o1 = [o for o in orders if o["order_code"] == "LMY-2027-1001"][0]
    cancel = client.patch(f"/api/admin/orders/{o1['id']}/status", json={"status": "cancelled"})
    assert cancel.status_code == 200
    assert client.get("/api/catalog/products/0").json()["stock_by_size"]["M"] == 21

    # Re-opening cancelled order deducts stock 21 -> 20
    reopen = client.patch(f"/api/admin/orders/{o1['id']}/status", json={"status": "shipped"})
    assert reopen.status_code == 200
    assert client.get("/api/catalog/products/0").json()["stock_by_size"]["M"] == 20

    # Create & toggle promo
    pr = client.post(
        "/api/admin/promos",
        json={"code": "AUTUMN12", "description": "12% off autumn", "discount_type": "percent", "discount_value": 12, "min_subtotal": 100},
    )
    assert pr.status_code == 200
    tog = client.patch("/api/admin/promos/AUTUMN12/toggle")
    assert tog.status_code == 200 and tog.json()["promo"]["active"] == 0

    # Customers directory
    custs = client.get("/api/admin/customers")
    assert custs.status_code == 200
    assert len(custs.json()["customers"]) >= 2

    # Orders CSV export
    csv_res = client.get("/api/admin/orders/export.csv")
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    text = csv_res.content.decode("utf-8-sig")
    assert "LMY-2027-1001" in text
    assert "Chore Coat" in text

    # Delete a review & subscriber
    revs = client.get("/api/admin/reviews").json()["reviews"]
    assert client.delete(f"/api/admin/reviews/{revs[0]['id']}").status_code == 200
    subs = client.get("/api/admin/subscribers").json()["subscribers"]
    assert client.delete(f"/api/admin/subscribers/{subs[0]['id']}").status_code == 200

    # Upload custom front product image (valid minimal 1x1 PNG), verify catalog reflects it, then reset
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
    up_data = up_img.json()
    uploaded_url = up_data["product"]["custom_front_url"]
    assert uploaded_url and uploaded_url.startswith("/assets/uploads/prod_0_front_")
    assert up_data["product"]["front_box"] == ["cf_0", 0, 0, 2, 3]
    assert client.get(uploaded_url).status_code == 200

    # Storefront catalog reflects custom uploaded sheet & box
    cat = client.get("/api/catalog").json()
    assert cat["sheets"]["cf_0"] == [uploaded_url, 2, 3]
    assert cat["products"][0]["front_box"] == ["cf_0", 0, 0, 2, 3]

    # Set back image via URL & reject unsafe URL
    assert client.patch(
        "/api/admin/products/0/image-url",
        json={"side": "back", "image_url": "javascript:alert(1)"},
    ).status_code == 400
    url_res = client.patch(
        "/api/admin/products/0/image-url",
        json={"side": "back", "image_url": "/assets/garments/bc.png"},
    )
    assert url_res.status_code == 200
    assert url_res.json()["product"]["custom_back_url"] == "/assets/garments/bc.png"

    # Reject non-image upload
    bad_img = client.post(
        "/api/admin/products/0/image",
        data={"side": "front"},
        files={"file": ("evil.txt", b"not an image at all", "text/plain")},
    )
    assert bad_img.status_code == 400

    # Reset both custom images back to original studio cutouts (and clean up uploaded file)
    rst = client.delete("/api/admin/products/0/image?side=all")
    assert rst.status_code == 200
    assert rst.json()["product"]["custom_front_url"] is None
    assert rst.json()["product"]["custom_back_url"] is None
    assert rst.json()["product"]["front_box"][0] == "ga"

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
    new_prod = cr.json()["product"]
    new_pid = new_prod["id"]
    assert new_prod["slug"] == "greenhouse-smock"
    assert len(client.get("/api/catalog").json()["products"]) == 33

    # Full edit (name, category, price, composition, long_desc)
    ed = client.patch(
        f"/api/admin/products/{new_pid}",
        json={
            "name": "Greenhouse Linen Smock",
            "category": "Coats",
            "price_eur": 170,
            "short_desc": "Updated linen smock.",
            "composition": "100% organic linen",
            "material_html": "Heavy linen, two deep pockets",
            "long_desc_html": "Built for warm mornings in the glasshouse.",
        },
    )
    assert ed.status_code == 200
    assert ed.json()["product"]["name"] == "Greenhouse Linen Smock"
    assert ed.json()["product"]["category"] == "Coats"
    assert ed.json()["product"]["price_eur"] == 170

    # Add & delete size variant
    av = client.post(f"/api/admin/products/{new_pid}/variants", json={"size_label": "XL", "stock": 4})
    assert av.status_code == 200
    xl_vid = av.json()["variant"]["id"]
    assert client.delete(f"/api/admin/variants/{xl_vid}").status_code == 200

    # Delete newly created product -> back to 32 products
    dl = client.delete(f"/api/admin/products/{new_pid}")
    assert dl.status_code == 200 and dl.json()["deleted"] is True
    assert client.get(f"/api/catalog/products/{new_pid}").status_code == 404
    assert len(client.get("/api/catalog").json()["products"]) == 32
