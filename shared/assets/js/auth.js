/* Trippers Coffee - Session checks, role guards, and portal redirects for admin and staff pages.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  let currentUser = null;
  function initials(name) {
    return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "?";
  }

  // ---- Portal and redirect helpers ----
  function portalFor(pathname) {
    return String(pathname || "").includes("/staff/") ? "cashier" : "admin";
  }

  function redirectToLogin(next, error, portal) {
    const targetPortal = portal || portalFor(window.location.pathname);
    const login = window.TrippersConfig?.portals?.[targetPortal]?.login || "/auth/login.php";
    const target = window.TrippersConfig?.route ? window.TrippersConfig.route(login) : login;
    const params = new URLSearchParams();
    if (next) params.set("next", next);
    if (error) params.set("error", error);
    window.location.replace(`${target}${params.toString() ? `?${params}` : ""}`);
  }

  // ---- Session guards ----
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
    const portal = currentUser?.role || portalFor(window.location.pathname);
    if (!window.confirm("Are you sure you want to log out?")) return;
    try { await window.TrippersAPI.logout(); } catch { /* Clear the page anyway. */ }
    document.cookie = "trippers_demo_role=; path=/; max-age=0; SameSite=Lax";
    currentUser = null;
    const login = window.TrippersConfig.portals[portal]?.login || "/auth/login.php";
    window.location.assign(`${window.TrippersConfig.route(login)}?loggedout=1`);
  }

  // ---- Shared user display ----
  function avatarUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    if (/^(?:https?:|data:image\/)/i.test(raw)) return raw;
    if (/^uploads\//i.test(raw)) return window.TrippersConfig.route("/" + raw.replace(/^\/+/, ""));
    return "";
  }

  function renderUI(user = currentUser) {
    currentUser = user || currentUser;
    document.querySelectorAll("[data-auth-name]").forEach((element) => { element.textContent = currentUser?.name || "Guest"; });
    document.querySelectorAll("[data-auth-email]").forEach((element) => { element.textContent = currentUser?.email || ""; });
    document.querySelectorAll("[data-auth-role]").forEach((element) => {
      element.textContent = window.TrippersConfig.roleLabels[currentUser?.role] || "Guest";
    });
    document.querySelectorAll("[data-auth-avatar]").forEach((element) => {
      const image = avatarUrl(currentUser?.avatar);
      if (image) {
        element.textContent = "";
        element.style.backgroundImage = `url("${image}")`;
        element.classList.add("has-avatar-image");
      } else {
        element.textContent = currentUser?.avatar || initials(currentUser?.name);
        element.style.backgroundImage = "";
        element.classList.remove("has-avatar-image");
      }
    });
  }

  document.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-logout]") : null;
    if (!button) return;
    event.preventDefault();
    logout();
  });

  window.TrippersAuth = {
    require,
    renderUI,
    logout,
    redirectToLogin,
    initials,
    current: () => currentUser
  };
})();
