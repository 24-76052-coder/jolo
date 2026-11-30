/* Trippers Coffee - Staff sign-in form. Rejects customer accounts and redirects by role.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const form = document.getElementById("login-form");
  if (!form) return;

  const identifier = document.getElementById("identifier");
  const password = document.getElementById("password");
  const error = document.getElementById("login-error");
  const submit = form.querySelector('[type="submit"]');
  const toggle = document.getElementById("toggle-password");
  const passwordIcon = toggle?.querySelector("i");
  const submitMarkup = submit?.innerHTML || "";
  const params = new URLSearchParams(window.location.search);
  const staffRoles = ["admin", "cashier"];

  function nextTarget(role) {
    const raw = params.get("next") || "";
    if (!raw) return "";
    let url;
    try { url = new URL(raw, window.location.href); } catch { return ""; }
    if (url.origin !== window.location.origin) return "";
    let path = decodeURIComponent(url.pathname);
    const base = decodeURIComponent(String(window.TrippersConfig.route("/"))).replace(/\/+$/, "");
    if (base && path.startsWith(base)) path = path.slice(base.length);
    path = path.replace(/^\/+/, "");
    if (!path || /^auth\//.test(path) || /(?:^|\/)(?:login|register|forgot-password)\.(?:html|php)$/i.test(path)) return "";
    const allowed = role === "admin"
      ? /^admin\//.test(path)
      : role === "cashier"
        ? /^staff\//.test(path)
        : /^website\//.test(path);
    return allowed ? window.TrippersConfig.route(`/${path}`) + url.search + url.hash : "";
  }

  function goHome(role) {
    const portal = window.TrippersConfig.portals[role];
    if (!portal) throw new Error("This account does not have a workspace.");
    window.location.assign(nextTarget(role) || window.TrippersConfig.route(portal.home));
  }

  toggle?.addEventListener("click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    toggle.setAttribute("aria-pressed", String(show));
    if (passwordIcon) passwordIcon.className = show ? "bi bi-eye" : "bi bi-eye-slash";
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    if (!identifier.value.trim() || !password.value) {
      error.textContent = "Enter your username and password.";
      return;
    }
    submit.disabled = true;
    submit.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Signing in…';
    try {
      const result = await window.TrippersAPI.login(identifier.value.trim(), password.value, "staff");
      const role = result?.user?.role;
      if (!staffRoles.includes(role)) throw new Error("Use the customer sign-in page for this account.");
      goHome(role);
    } catch (requestError) {
      error.textContent = requestError.message || "Incorrect username or password.";
      password.value = "";
    } finally {
      submit.disabled = false;
      submit.innerHTML = submitMarkup;
    }
  });

  if (params.get("error") === "forbidden") {
    error.textContent = "That page belongs to a different workspace. Sign in with an account for this workspace.";
  }

  if (params.get("force") !== "1" && params.get("loggedout") !== "1" && params.get("error") !== "forbidden") {
    window.TrippersAPI.me().then((result) => {
      if (result.user && staffRoles.includes(result.user.role)) goHome(result.user.role);
    }).catch(() => { /* Sign-in stays available when there is no session. */ });
  }
})();
