"""Pydantic request and response models for The 2H API."""
from __future__ import annotations

from typing import List, Optional
from pydantic import BaseModel, Field, model_validator


class AddCartItemRequest(BaseModel):
    product_id: int
    size_label: str = Field(..., min_length=1, max_length=16)
    quantity: int = Field(default=1, ge=1, le=20)


class AddKitRequest(BaseModel):
    items: List[AddCartItemRequest] = Field(..., min_length=1, max_length=10)


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(..., ge=0, le=50)


class ApplyPromoRequest(BaseModel):
    code: Optional[str] = Field(default=None, max_length=32)


class CheckoutRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    full_name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., min_length=4, max_length=40)
    address: str = Field(..., min_length=3, max_length=240)
    city: str = Field(..., min_length=2, max_length=80)
    postal_code: str = Field(..., min_length=2, max_length=24)
    country: str = Field(default="United Kingdom", min_length=2, max_length=80)
    payment_method: str = Field(default="card", pattern="^(card|bank|cod)$")
    notes: str = Field(default="", max_length=500)


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=6, max_length=100)
    full_name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(default="", max_length=40)
    address: str = Field(default="", max_length=240)
    city: str = Field(default="", max_length=80)
    postal_code: str = Field(default="", max_length=24)
    country: str = Field(default="United Kingdom", max_length=80)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=1, max_length=100)


class UpdateProfileRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(default="", max_length=40)
    address: str = Field(default="", max_length=240)
    city: str = Field(default="", max_length=80)
    postal_code: str = Field(default="", max_length=24)
    country: str = Field(default="United Kingdom", max_length=80)


class AdminProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=3, max_length=120)
    phone: str = Field(default="", max_length=40)
    address: str = Field(default="", max_length=240)
    city: str = Field(default="", max_length=80)
    postal_code: str = Field(default="", max_length=24)
    country: str = Field(default="United Kingdom", max_length=80)


class AdminPasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=100)
    new_password: str = Field(..., min_length=8, max_length=100)
    confirm_password: str = Field(..., min_length=8, max_length=100)

    @model_validator(mode="after")
    def validate_passwords(self) -> "AdminPasswordChangeRequest":
        if self.new_password != self.confirm_password:
            raise ValueError("New password and confirmation do not match.")
        if self.new_password == self.current_password:
            raise ValueError("New password must be different from your current password.")
        return self


class AdminVariantInput(BaseModel):
    size_label: str = Field(..., min_length=1, max_length=16)
    stock: int = Field(default=10, ge=0, le=9999)


class AdminProductCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: str = Field(..., min_length=1, max_length=60)
    price_eur: int = Field(..., ge=1, le=10000)
    short_desc: str = Field(..., min_length=1, max_length=240)
    material_html: str = Field(default="", max_length=400)
    long_desc_html: str = Field(default="", max_length=600)
    composition: str = Field(default="100% cotton", min_length=1, max_length=120)
    rail_height: Optional[int] = Field(default=None, ge=180, le=430)
    is_tall: Optional[bool] = None
    active: bool = True
    front_image_url: Optional[str] = Field(default=None, max_length=1000)
    back_image_url: Optional[str] = Field(default=None, max_length=1000)
    hanger_style: str = Field(default="auto", pattern="^(auto|wood|clip|hook|brass|none)$")
    variants: List[AdminVariantInput] = Field(..., min_length=1, max_length=12)


class AdminProductUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    category: Optional[str] = Field(default=None, min_length=1, max_length=60)
    price_eur: Optional[int] = Field(default=None, ge=1, le=10000)
    short_desc: Optional[str] = Field(default=None, min_length=1, max_length=240)
    material_html: Optional[str] = Field(default=None, max_length=400)
    long_desc_html: Optional[str] = Field(default=None, max_length=600)
    composition: Optional[str] = Field(default=None, min_length=1, max_length=120)
    rail_height: Optional[int] = Field(default=None, ge=180, le=430)
    is_tall: Optional[bool] = None
    hanger_style: Optional[str] = Field(default=None, pattern="^(auto|wood|clip|hook|brass|none)$")
    active: Optional[bool] = None


class AdminProductImageUrlRequest(BaseModel):
    side: str = Field(default="front", pattern="^(front|back)$")
    image_url: Optional[str] = Field(default=None, max_length=1000)


class AdminStockUpdateRequest(BaseModel):
    stock: int = Field(..., ge=0, le=9999)


class AdminOrderStatusRequest(BaseModel):
    status: str = Field(..., pattern="^(pending|confirmed|packed|shipped|delivered|cancelled)$")


class OrderLookupRequest(BaseModel):
    order_code: str = Field(..., min_length=4, max_length=40)
    contact: str = Field(..., min_length=3, max_length=120)


class AdminPromoCreateRequest(BaseModel):
    code: str = Field(..., min_length=3, max_length=24)
    description: str = Field(..., min_length=2, max_length=160)
    discount_type: str = Field(..., pattern="^(percent|fixed)$")
    discount_value: int = Field(..., ge=1, le=10000)
    min_subtotal: int = Field(default=0, ge=0, le=10000)
    active: bool = True

    @model_validator(mode="after")
    def validate_discount_bounds(self) -> "AdminPromoCreateRequest":
        if self.discount_type == "percent" and self.discount_value > 100:
            raise ValueError("Percentage discount cannot exceed 100%.")
        return self


class CreateReviewRequest(BaseModel):
    product_id: int
    author_name: str = Field(..., min_length=2, max_length=80)
    author_location: str = Field(default="", max_length=80)
    rating: int = Field(..., ge=1, le=5)
    title: str = Field(..., min_length=2, max_length=120)
    body: str = Field(..., min_length=8, max_length=1000)


class NewsletterRequest(BaseModel):
    email: str = Field(..., min_length=4, max_length=140)
    lang: str = Field(default="en", pattern="^(en|vi)$")

