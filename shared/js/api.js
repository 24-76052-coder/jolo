(function () {
  "use strict";

  function readCookie(name) {
    const prefix = `${name}=`;
    const entry = (document.cookie || "").split(";").map((item) => item.trim()).find((item) => item.startsWith(prefix));
    return entry ? decodeURIComponent(entry.slice(prefix.length)) : "";
  }

  function portalForPath(pathname) {
    return String(pathname || "").startsWith("/cashier") ? "cashier" : "admin";
  }

  function redirectToLogin() {
    const path = window.location.pathname;
    if (path === "/admin/login.html" || path === "/cashier/login.html") return;
    const portal = portalForPath(path);
    const login = window.TrippersConfig?.portals?.[portal]?.login || "/admin/login.html";
    const next = encodeURIComponent(path + window.location.search + window.location.hash);
    window.location.assign(`${login}?next=${next}`);
  }

  async function request(path, options = {}) {
    const headers = { Accept: "application/json", ...(options.headers || {}) };
    const csrf = readCookie("trippers_csrf");
    if (csrf) headers["X-CSRF-Token"] = csrf;
    let body = options.body;
    if (body !== undefined && typeof body !== "string") {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    const response = await fetch(`/api${path}`, {
      method: options.method || "GET",
      credentials: "same-origin",
      ...options,
      headers,
      body
    });
    let data = {};
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) {
      if (response.status === 401 && !options.skipAuthRedirect &&
          !path.startsWith("/auth/login") && !path.startsWith("/auth/me")) {
        redirectToLogin();
      }
      const error = new Error(data.error || "Something went wrong. Please try again.");
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  window.TrippersAPI = {
    request,
    redirectToLogin,
    me: () => request("/auth/me", { skipAuthRedirect: true }),
    login: (identifier, password, portal, remember = false) =>
      request("/auth/login", { method: "POST", body: { identifier, email: identifier, password, portal, remember }, skipAuthRedirect: true }),
    logout: () => request("/auth/logout", { method: "POST", skipAuthRedirect: true }),
    forgotPassword: (identifier, portal) =>
      request("/auth/forgot", { method: "POST", body: { identifier, portal }, skipAuthRedirect: true }),
    catalog: () => request("/catalog", { skipAuthRedirect: true }),
    getState: () => request("/state"),
    putState: (key, value, version) => request(`/state/${encodeURIComponent(key)}`, { method: "PUT", body: { value, version } }),
    createOrder: (order) => request("/orders", { method: "POST", body: order }),
    updateOrderStatus: (id, status) => request(`/orders/${encodeURIComponent(id)}`, { method: "PATCH", body: { status } }),
    getUsers: () => request("/users"),
    createUser: (payload) => request("/users", { method: "POST", body: payload }),
    updateUser: (id, payload) => request(`/users/${encodeURIComponent(id)}`, { method: "PATCH", body: payload }),
    deleteUser: (id) => request(`/users/${encodeURIComponent(id)}`, { method: "DELETE" }),
    updateProfile: (payload) => request("/profile", { method: "PATCH", body: payload }),
    getAttendance: () => request("/attendance"),
    attendanceAction: (action) => request("/attendance", { method: "POST", body: { action } }),
    getAudit: () => request("/audit"),
    getOverview: () => request("/system/overview"),
    getSettings: () => request("/settings"),
    updateSettings: (payload) => request("/settings", { method: "PATCH", body: payload })
  };
})();
