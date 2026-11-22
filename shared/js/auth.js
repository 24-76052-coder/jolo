(function () {
  "use strict";

  let currentUser = null;

  function initials(name) {
    return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "?";
  }

  function portalFor(pathname) {
    return String(pathname || "").startsWith("/cashier") ? "cashier" : "admin";
  }

  function redirectToLogin(next, error, portal) {
    const targetPortal = portal || portalFor(window.location.pathname);
    const login = window.TrippersConfig?.portals?.[targetPortal]?.login || "/admin/login.html";
    const params = new URLSearchParams();
    if (next) params.set("next", next);
    if (error) params.set("error", error);
    window.location.replace(`${login}${params.toString() ? `?${params}` : ""}`);
  }

  async function require(roles, portal) {
    let me;
    try {
      me = await window.TrippersAPI.me();
    } catch {
      redirectToLogin(window.location.pathname + window.location.search + window.location.hash, "", portal);
      return null;
    }
    if (!me.user) {
      redirectToLogin(window.location.pathname + window.location.search + window.location.hash, "", portal);
      return null;
    }
    currentUser = me.user;
    if (roles && roles.length && !roles.includes(me.user.role)) {
      redirectToLogin("", "forbidden", me.user.role);
      return null;
    }
    if (portal && me.user.role !== portal) {
      redirectToLogin("", "forbidden", me.user.role);
      return null;
    }
    return me.user;
  }

  async function logout() {
    try { await window.TrippersAPI.logout(); } catch { /* Clear the page anyway. */ }
    currentUser = null;
    window.location.assign("/website/index.html");
  }

  function renderUI(user = currentUser) {
    currentUser = user || currentUser;
    document.querySelectorAll("[data-auth-name]").forEach((element) => { element.textContent = currentUser?.name || "Guest"; });
    document.querySelectorAll("[data-auth-email]").forEach((element) => { element.textContent = currentUser?.email || ""; });
    document.querySelectorAll("[data-auth-role]").forEach((element) => {
      element.textContent = window.TrippersConfig.roleLabels[currentUser?.role] || "Guest";
    });
    document.querySelectorAll("[data-auth-avatar]").forEach((element) => {
      element.textContent = currentUser?.avatar || initials(currentUser?.name);
    });
    document.querySelectorAll("[data-logout]").forEach((button) => {
      if (button.dataset.bound === "true") return;
      button.dataset.bound = "true";
      button.addEventListener("click", logout);
    });
  }

  window.TrippersAuth = {
    require,
    renderUI,
    logout,
    redirectToLogin,
    initials,
    current: () => currentUser
  };
})();
