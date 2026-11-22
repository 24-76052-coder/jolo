(function () {
  "use strict";

  const form = document.querySelector("#login-form");
  if (!form) return;

  const portal = document.body.dataset.portal === "cashier" ? "cashier" : "admin";
  const config = window.TrippersConfig.portals[portal];
  const identifier = document.querySelector("#login-identifier");
  const password = document.querySelector("#login-password");
  const errorEl = document.querySelector("#login-error");
  const submit = form.querySelector("button[type=\"submit\"]");
  const params = new URLSearchParams(window.location.search);

  function setError(message) {
    if (errorEl) errorEl.textContent = message || "";
  }

  function safeNext(value) {
    const candidate = String(value || "");
    if (candidate.startsWith(`${portal === "admin" ? "/admin/" : "/cashier/"}`) && !candidate.endsWith("login.html")) return candidate;
    return config.home;
  }

  async function init() {
    try {
      const me = await window.TrippersAPI.me();
      if (me.user) {
        if (me.user.role === portal && !params.get("error")) {
          window.location.replace(safeNext(params.get("next")));
          return;
        }
        if (me.user.role !== portal) {
          setError(`You are signed in as ${me.user.role}. Sign out first to use the ${portal} portal.`);
        }
      }
    } catch { /* Stay on the sign-in page. */ }

    if (params.get("error") === "forbidden") setError("That workspace is not available for your role.");
    if (params.get("error") === "expired") setError("Your session expired. Please sign in again.");
  }

  document.querySelector("#toggle-password")?.addEventListener("click", (event) => {
    const button = event.currentTarget;
    const hidden = password.type === "password";
    password.type = hidden ? "text" : "password";
    button.textContent = hidden ? "HIDE" : "SHOW";
    button.setAttribute("aria-label", hidden ? "Hide password" : "Show password");
  });

  document.querySelectorAll("[data-demo-login]").forEach((button) => {
    button.addEventListener("click", () => {
      identifier.value = button.dataset.identifier || "";
      password.value = button.dataset.password || "";
      setError("");
      password.focus();
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setError("");
    if (!identifier.value.trim() || !password.value) {
      setError("Enter your username or email and password.");
      return;
    }
    if (submit) submit.disabled = true;
    try {
      await window.TrippersAPI.login(identifier.value.trim(), password.value, portal, Boolean(document.querySelector("#remember")?.checked));
      window.location.replace(safeNext(params.get("next")));
    } catch (error) {
      setError(error.message || "We could not sign you in.");
      if (submit) submit.disabled = false;
    }
  });

  document.querySelector("#forgot-link")?.addEventListener("click", (event) => {
    event.preventDefault();
    const modal = document.querySelector("#forgot-modal");
    if (modal) {
      modal.classList.add("is-open");
      const field = document.querySelector("#forgot-identifier");
      if (field) {
        field.value = identifier.value.trim();
        field.focus();
      }
    } else {
      const value = window.prompt("Enter your username or email:");
      if (value) submitForgot(value);
    }
  });

  document.querySelectorAll("[data-modal-close]").forEach((button) => {
    button.addEventListener("click", () => document.querySelector("#forgot-modal")?.classList.remove("is-open"));
  });

  document.querySelector("#forgot-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = document.querySelector("#forgot-identifier")?.value.trim();
    if (!value) return;
    await submitForgot(value);
    document.querySelector("#forgot-modal")?.classList.remove("is-open");
  });

  async function submitForgot(value) {
    try {
      const result = await window.TrippersAPI.forgotPassword(value, portal);
      window.TrippersUI.toast(result.message || "Recovery details are on their way.", "info");
    } catch (error) {
      setError(error.message || "We could not prepare recovery details.");
    }
  }

  init();
})();
