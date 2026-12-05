/* Trippers Coffee - JSON API client. Adds CSRF, idempotency, and consistent error handling to every request.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  let csrfToken = "";
  const base = window.TrippersConfig?.route || ((path) => path);
  const idempotencyKey = () => (window.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`);

  // ---- Transport: CSRF bootstrap, JSON encoding, and error shaping ----
  async function request(path, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && !csrfToken) {
      const bootstrap = await fetch(base("/api/auth/me"), { credentials: "same-origin", headers: { Accept: "application/json" } });
      try { csrfToken = (await bootstrap.json()).csrfToken || ""; } catch { csrfToken = ""; }
      if (!csrfToken) throw Object.assign(new Error("Could not start a secure server session. Please refresh and try again."), { status: bootstrap.status });
    }
    const headers = new Headers(options.headers || {});
    headers.set("Accept", "application/json");
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) headers.set("X-CSRF-Token", csrfToken);
    const response = await fetch(base(path), {
      ...options, method, headers, credentials: "same-origin",
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
    let data;
    try { data = await response.json(); } catch { data = {}; }
    if (data.csrfToken) csrfToken = data.csrfToken;
    if (!response.ok) {
      const error = Object.assign(new Error(data.error || `Request failed (${response.status}).`), { status: response.status, data });
      if (response.status === 419) csrfToken = "";
      throw error;
    }
    return data;
  }

  const get = (path) => request(path);
  const post = (path, body) => request(path, { method: "POST", body });
  const patch = (path, body) => request(path, { method: "PATCH", body });
  const withQuery = (path, params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== "" && value !== undefined && value !== null));
    const text = query.toString();
    return text ? `${path}?${text}` : path;
  };

  // ---- Public API surface used by every page ----
  window.TrippersAPI = {
    request,
    redirectToLogin() { window.location.assign(base("/auth/customer-login.html")); },
    me: () => get("/api/auth/me"),
    login: async (identifier, password, portal) => {
      const result = await post("/api/auth/login", { identifier, password, portal });
      return result;
    },
    logout: () => post("/api/auth/logout", {}),
    forgotPassword: (email) => post("/api/auth/forgot", { email }),
    resetPassword: (token, password) => post("/api/auth/reset", { token, password }),
    customerMe: () => get("/api/customer/me"),
    customerRegister: (payload) => post("/api/customer/register", payload),
    customerLogin: (email, password, remember = false) => post("/api/customer/login", { email, password, remember }),
    customerLogout: () => post("/api/customer/logout", {}),
    updateCustomerProfile: (payload) => patch("/api/customer/profile", payload),
    updateCustomerPassword: (payload) => patch("/api/customer/password", payload),
    catalog: () => get("/api/catalog"),
    getState: () => get("/api/state"),
    putState: (key, value) => request(`/api/state/${encodeURIComponent(key)}`, { method: "PUT", body: { value } }),
    cartBuy: (payload) => post("/api/cart/buy", payload),
    cartAdd: (payload) => post("/api/cart/add", payload),
    cartUpdate: (payload) => post("/api/cart/update", payload),
    cartRemove: (payload) => post("/api/cart/remove", payload),
    cartSummary: (fulfillment = "Pickup") => get(withQuery("/api/cart/summary", { fulfillment })),
    gcashConfig: () => get("/api/payments/gcash/config"),
    startGcash: (orderNumber) => post("/api/payments/gcash/start", { orderNumber }),
    gcashStatus: (orderNumber) => get(withQuery("/api/payments/gcash/status", { order: orderNumber })),
    paymentConfig: () => get("/api/payments/config"),
    startPayment: (orderNumber, method) => post("/api/payments/start", { orderNumber, method }),
    paymentStatus: (orderNumber) => get(withQuery("/api/payments/status", { order: orderNumber })),
    recordPayment: (payload) => post("/api/payments/record", payload),
    verifyPayment: (orderNumber) => post("/api/payments/verify", { orderNumber }),
    refundPayment: (payload) => post("/api/payments/refund", payload),
    createOrder: (order) => post("/api/orders", { ...order, idempotencyKey: order?.idempotencyKey || idempotencyKey() }),
    updateOrderStatus: (id, status, note = "", options = {}) => patch(`/api/orders/${encodeURIComponent(id)}`, { status, note, reviewed: Boolean(options.reviewed) }),
    getOrderHistory: (id) => get(`/api/orders/${encodeURIComponent(id)}/history`),
    getUsers: () => get("/api/users"),
    createUser: (payload) => post("/api/users", payload),
    updateUser: (id, payload) => patch(`/api/users/${encodeURIComponent(id)}`, payload),
    deleteUser: (id) => request(`/api/users/${encodeURIComponent(id)}`, { method: "DELETE" }),
    permanentlyDeleteUser: (id) => request(`/api/users/${encodeURIComponent(id)}/permanent`, { method: "DELETE" }),
    changePassword: (currentPassword, password) => patch("/api/auth/password", { currentPassword, password }),
    updateProfile: (payload) => patch("/api/profile", payload),
    uploadAvatar: (image) => post("/api/profile/avatar", { image }),
    removeAvatar: () => request("/api/profile/avatar", { method: "DELETE" }),
    getAttendance: () => get("/api/attendance"),
    attendanceAction: (action) => post("/api/attendance", { action }),
    recordAttendance: (payload) => post("/api/attendance/record", payload),
    getAudit: (filters = {}) => get(withQuery("/api/audit", filters)),
    getOverview: () => get("/api/system/overview"),
    getSystemInfo: () => get("/api/system/info"),
    getDashboard: (params = {}) => get(withQuery("/api/dashboard", params)),
    getReports: (params = {}, options = {}) => request(withQuery("/api/reports", params), options),
    getForecast: (params = {}, options = {}) => request(withQuery("/api/reports/forecast", params), options),
    getFinanceSummary: (params = {}) => get(withQuery("/api/finance/summary", params)),
    getExpenses: (params = {}) => get(withQuery("/api/expenses", params)),
    createExpense: (payload) => post("/api/expenses", payload),
    updateExpense: (id, payload) => patch(`/api/expenses/${encodeURIComponent(id)}`, payload),
    deleteExpense: (id) => request(`/api/expenses/${encodeURIComponent(id)}`, { method: "DELETE" }),
    trackEvent: (event) => post("/api/analytics/events", event),
    getCategories: () => get("/api/categories"),
    createCategory: (payload) => post("/api/categories", payload),
    updateCategory: (id, payload) => patch(`/api/categories/${encodeURIComponent(id)}`, payload),
    deleteCategory: (id, reassignTo = "") => request(withQuery(`/api/categories/${encodeURIComponent(id)}`, { reassignTo }), { method: "DELETE" }),
    adjustInventory: (payload) => post("/api/inventory/adjust", payload),
    getSuppliers: () => get("/api/suppliers"),
    createSupplier: (payload) => post("/api/suppliers", payload),
    updateSupplier: (id, payload) => patch(`/api/suppliers/${encodeURIComponent(id)}`, payload),
    deactivateSupplier: (id) => request(`/api/suppliers/${encodeURIComponent(id)}`, { method: "DELETE" }),
    getStockIn: () => get("/api/stock-in"),
    createStockIn: (payload) => post("/api/stock-in", payload),
    getCustomers: () => get("/api/customers"),
    updateCustomerStatus: (id, status) => patch(`/api/customers/${encodeURIComponent(id)}`, { status }),
    getPayments: () => get("/api/payments"),
    getTransactions: () => get("/api/transactions"),
    getSettings: () => get("/api/settings"),
    updateSettings: (payload) => patch("/api/settings", payload),
    getPreferences: () => get("/api/preferences"),
    updatePreferences: (payload) => patch("/api/preferences", payload)
  };
})();
