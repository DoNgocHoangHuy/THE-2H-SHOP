/** Clean REST client for The 2H full-stack backend. */

async function request(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const msg = (data && (data.detail || data.message)) || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  // Catalog
  getCatalog: () => request('/api/catalog'),

  // Cart (Tote)
  getCart: () => request('/api/cart'),
  addCartItem: (product_id, size_label, quantity = 1) =>
    request('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ product_id, size_label, quantity }),
    }),
  addCartKit: (items) =>
    request('/api/cart/kit', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  updateCartItem: (itemId, quantity) =>
    request(`/api/cart/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),
  deleteCartItem: (itemId) =>
    request(`/api/cart/items/${itemId}`, { method: 'DELETE' }),
  clearCart: () => request('/api/cart', { method: 'DELETE' }),
  applyPromo: (code) =>
    request('/api/cart/promo', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  // Orders
  placeOrder: (payload) =>
    request('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getMyOrders: () => request('/api/orders'),
  lookupOrder: (order_code, contact) =>
    request('/api/orders/lookup', {
      method: 'POST',
      body: JSON.stringify({ order_code, contact }),
    }),

  // Auth (Member portal — the2h_session)
  me: () => request('/api/auth/me'),
  login: (email, password) =>
    request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (payload) =>
    request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  updateProfile: (payload) =>
    request('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Auth (Dedicated Admin portal — the2h_admin_session)
  adminMe: () => request('/api/auth/admin/me'),
  adminLogin: (email, password) =>
    request('/api/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  adminLogout: () => request('/api/auth/admin/logout', { method: 'POST' }),
  adminUpdateProfile: (payload) =>
    request('/api/auth/admin/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminChangePassword: (payload) =>
    request('/api/auth/admin/password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminRevokeOtherSessions: () =>
    request('/api/auth/admin/sessions/revoke-others', { method: 'POST' }),

  // Reviews & Newsletter
  getReviews: (productId = null) =>
    request(productId !== null && productId !== '' ? `/api/reviews?product_id=${encodeURIComponent(productId)}` : '/api/reviews'),
  createReview: (payload) =>
    request('/api/reviews', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  subscribeNewsletter: (email, lang = 'en') =>
    request('/api/newsletter', {
      method: 'POST',
      body: JSON.stringify({ email, lang }),
    }),

  // Admin
  adminOverview: () => request('/api/admin/overview'),
  adminProducts: () => request('/api/admin/products'),
  adminCreateProduct: (payload) =>
    request('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminUpdateProduct: (id, payload) =>
    request(`/api/admin/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminDeleteProduct: (id) =>
    request(`/api/admin/products/${id}`, { method: 'DELETE' }),
  adminAddVariant: (productId, size_label, stock) =>
    request(`/api/admin/products/${productId}/variants`, {
      method: 'POST',
      body: JSON.stringify({ size_label, stock }),
    }),
  adminDeleteVariant: (variantId) =>
    request(`/api/admin/variants/${variantId}`, { method: 'DELETE' }),
  adminUploadProductImage: async (id, side, file) => {
    const fd = new FormData();
    fd.append('side', side);
    fd.append('file', file);
    const res = await fetch(`/api/admin/products/${id}/image`, {
      method: 'POST',
      credentials: 'same-origin',
      body: fd,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      throw new Error((data && (data.detail || data.message)) || `Upload failed (${res.status})`);
    }
    return data;
  },
  adminSetProductImageUrl: (id, side, image_url) =>
    request(`/api/admin/products/${id}/image-url`, {
      method: 'PATCH',
      body: JSON.stringify({ side, image_url }),
    }),
  adminResetProductImage: (id, side = 'all') =>
    request(`/api/admin/products/${id}/image?side=${encodeURIComponent(side)}`, {
      method: 'DELETE',
    }),
  adminUpdateStock: (variantId, stock) =>
    request(`/api/admin/variants/${variantId}`, {
      method: 'PATCH',
      body: JSON.stringify({ stock }),
    }),
  adminOrders: () => request('/api/admin/orders'),
  adminUpdateOrderStatus: (orderId, status) =>
    request(`/api/admin/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  adminPromos: () => request('/api/admin/promos'),
  adminCreatePromo: (payload) =>
    request('/api/admin/promos', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminTogglePromo: (code) =>
    request(`/api/admin/promos/${encodeURIComponent(code)}/toggle`, {
      method: 'PATCH',
    }),
  adminReviews: () => request('/api/admin/reviews'),
  adminDeleteReview: (id) =>
    request(`/api/admin/reviews/${id}`, { method: 'DELETE' }),
  adminSubscribers: () => request('/api/admin/subscribers'),
  adminDeleteSubscriber: (id) =>
    request(`/api/admin/subscribers/${id}`, { method: 'DELETE' }),
  adminCustomers: () => request('/api/admin/customers'),
};
