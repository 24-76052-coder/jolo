/* Trippers Coffee - Storefront auth slot, login prompts, and cart-count badge.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  /* Customer identity is maintained by the PHP session and MySQL users table. */
  const CART_KEY = "trippersCart";

  const config = window.TrippersConfig || {};
  const esc = (value) => config.escape ? config.escape(value) : String(value ?? "");
  const route = (path) => config.route ? config.route(path) : String(path);
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function safeUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      contact: user.contact || "",
      role: user.role || "customer",
      mustChangePassword: Boolean(user.mustChangePassword),
      createdAt: user.createdAt || "",
      avatar: user.avatar || initials(user.name)
    };
  }

  let activeUser = null;

  function initials(name) {
    return String(name || "Customer").trim().split(/\s+/).filter(Boolean)
      .slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "TC";
  }

  const current = () => safeUser(activeUser);

  function requireText(value, label, minimum = 1) {
    const text = String(value || "").trim();
    if (text.length < minimum) throw new Error(`${label} is required.`);
    return text;
  }

  function requireEmail(value) {
    const email = requireText(value, "Email address").toLowerCase();
    if (!emailPattern.test(email)) throw new Error("Enter a valid email address.");
    return email;
  }

  function requireLoginIdentifier(value) {
    return requireText(value, "Email address or username");
  }

  function requirePassword(value, label = "Password") {
    const password = String(value || "");
    if (password.length < 8) throw new Error(`${label} must be at least 8 characters.`);
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) throw new Error(`${label} must include a letter and a number.`);
    return password;
  }

  async function register(payload = {}) {
    const data = payload || {};
    const name = requireText(data.name, "Full name", 2);
    if (name.length > 120) throw new Error("Full name must be 120 characters or fewer.");
    const email = requireEmail(data.email);
    const password = requirePassword(data.password);
    const result = await window.TrippersAPI.customerRegister({ name, email, password });
    activeUser = result.user;
    mount();
    return current();
  }

  async function login(payload = {}) {
    const data = payload || {};
    const identifier = requireLoginIdentifier(data.identifier || data.email);
    const password = String(data.password || "");
    if (!password) throw new Error("Enter your password.");
    const remember = Boolean(data.remember);
    const result = await window.TrippersAPI.login(identifier, password, "shared");
    // Customer sign-ins are recorded server-side; admins use the same session.
    try {
      if (remember) localStorage.setItem("trippersRememberedEmail", identifier);
      else localStorage.removeItem("trippersRememberedEmail");
    } catch { /* Storage may be unavailable. */ }
    activeUser = result.user;
    mount();
    return current();
  }

  async function logout() {
    await window.TrippersAPI.customerLogout();
    activeUser = null;
    mount();
    return { ok: true };
  }

  async function updateProfile(payload = {}) {
    if (!activeUser) throw new Error("Please log in to update your profile.");
    const data = payload || {};
    const name = requireText(data.name, "Full name", 2);
    const email = requireEmail(data.email);
    const contact = requireText(data.contact, "Contact number", 6);
    const address = String(data.address || "").trim();
    if (address.length > 500) throw new Error("Address must be 500 characters or fewer.");
    const result = await window.TrippersAPI.updateCustomerProfile({ name, email, contact, address });
    activeUser = result.user;
    mount();
    return current();
  }

  async function changePassword(payload = {}) {
    if (!activeUser) throw new Error("Please log in to change your password.");
    const data = payload || {};
    const currentPassword = String(data.currentPassword || "");
    const nextPassword = requirePassword(data.newPassword, "New password");
    if (nextPassword !== String(data.confirm || "")) throw new Error("New passwords do not match.");
    return window.TrippersAPI.updateCustomerPassword({ currentPassword, password: nextPassword });
  }

  async function forgotPassword(payload = {}) {
    const email = requireEmail(payload.email);
    return window.TrippersAPI.forgotPassword(email);
  }

  function safeNext() {
    const value = new URLSearchParams(window.location.search).get("next");
    if (!value) return "";
    if (/^[a-z0-9-]+\.html(?:\?[a-z0-9=&%+-]*)?(?:#[a-z0-9-]+)?$/i.test(value)) return value;
    if (/^\/?(?:website|auth)\/[a-z0-9./#?=&%+-]+\.html$/i.test(value)) return value.replace(/^\//, "");
    return "";
  }

  function nextPage() {
    const explicit = safeNext();
    if (explicit) return explicit;
    const page = window.location.pathname.split("/").pop() || "index.html";
    if (["customer-login.html", "customer-register.html", "forgot-password.html"].includes(page)) return "";
    return `${page}${window.location.search}`;
  }

  function ensurePromptModal() {
    if (document.querySelector("#login-prompt-modal")) return document.querySelector("#login-prompt-modal");
    const modal = document.createElement("div");
    modal.className = "modal fade login-prompt-modal";
    modal.id = "login-prompt-modal";
    modal.tabIndex = -1;
    modal.setAttribute("aria-labelledby", "login-prompt-title");
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML = `<div class="modal-dialog modal-dialog-centered">
      <div class="modal-content login-prompt-card">
        <div class="login-prompt-icon"><i class="bi bi-cup-hot" aria-hidden="true"></i></div>
        <p class="section-kicker">Customer account</p>
        <h2 id="login-prompt-title">Welcome to Trippers Coffee!</h2>
        <p>Please sign in to your customer account to start your order. Browsing the menu is always free.</p>
        <div class="login-prompt-actions">
          <a class="button button-gold full-width" data-prompt-login href="${route("/auth/customer-login.html")}"><i class="bi bi-box-arrow-in-right" aria-hidden="true"></i>Sign in</a>
          <button class="login-prompt-continue" type="button" data-bs-dismiss="modal">Continue Browsing</button>
        </div>
        <p class="login-prompt-note">Create an account to save your details and track your orders.</p>
      </div>
    </div>`;
    document.body.appendChild(modal);
    return modal;
  }

  function promptLogin(next = "") {
    const modal = ensurePromptModal();
    const suffix = next ? `?next=${encodeURIComponent(next)}` : "";
    const login = modal.querySelector("[data-prompt-login]");
    if (login) login.href = route(`/auth/customer-login.html${suffix}`);
    if (window.bootstrap?.Modal) {
      const instance = window.bootstrap.Modal.getOrCreateInstance(modal);
      instance.show();
    } else {
      modal.classList.add("show");
      modal.style.display = "block";
      modal.setAttribute("aria-hidden", "false");
      const dismiss = modal.querySelector("[data-bs-dismiss]");
      dismiss?.addEventListener("click", () => {
        modal.classList.remove("show");
        modal.style.display = "";
        modal.setAttribute("aria-hidden", "true");
      }, { once: true });
    }
  }

  function requireAuth(next = "") {
    if (current()) return true;
    promptLogin(next);
    return false;
  }

  function authMarkup(user) {
    if (user) {
      return `<div class="dropdown customer-auth customer-auth-logged">
        <button class="customer-profile-toggle" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Open customer account menu">
          <span class="customer-avatar">${esc(user.avatar || initials(user.name))}</span>
          <span class="customer-name">${esc(user.name)}</span>
          <i class="bi bi-chevron-down" aria-hidden="true"></i>
        </button>
        <ul class="dropdown-menu dropdown-menu-end customer-dropdown">
          <li><a class="dropdown-item" href="${route("/website/account.html#profile")}"><i class="bi bi-person-circle" aria-hidden="true"></i>My Profile</a></li>
          <li><a class="dropdown-item" href="${route("/website/account.html#orders")}"><i class="bi bi-bag-check" aria-hidden="true"></i>My Orders</a></li>
          <li><a class="dropdown-item" href="${route("/website/cart.html")}"><i class="bi bi-cart3" aria-hidden="true"></i>Shopping Cart</a></li>
          <li><a class="dropdown-item" href="${route("/website/account.html#history")}"><i class="bi bi-clock-history" aria-hidden="true"></i>Order History</a></li>
          <li><a class="dropdown-item" href="${route("/website/account.html#settings")}"><i class="bi bi-gear" aria-hidden="true"></i>Account Settings</a></li>
          <li><hr class="dropdown-divider"></li>
          <li><button class="dropdown-item text-danger" type="button" data-customer-logout><i class="bi bi-box-arrow-right" aria-hidden="true"></i>Logout</button></li>
        </ul>
      </div>`;
    }
    const next = nextPage();
    const suffix = next ? `?next=${encodeURIComponent(next)}` : "";
    return `<div class="customer-auth customer-auth-guest">
      <a class="auth-link auth-login" data-auth-login-link aria-label="Login" title="Login" href="${route(`/auth/customer-login.html${suffix}`)}"><i class="bi bi-box-arrow-in-right" aria-hidden="true"></i><span>Login</span></a>
      <a class="auth-link auth-signup" aria-label="Sign Up" title="Sign Up" href="${route(`/auth/customer-register.html${suffix}`)}"><i class="bi bi-person-plus" aria-hidden="true"></i><span>Sign Up</span></a>
    </div>`;
  }

  function updateCartCount() {
    const lines = window.TrippersData?.get?.(CART_KEY, []) ?? [];
    const count = Array.isArray(lines) ? lines.reduce((total, line) => total + Math.max(0, Number(line?.quantity) || 0), 0) : 0;
    document.querySelectorAll("#cart-count, [data-cart-count]").forEach((element) => { element.textContent = String(count); });
  }

  function mount() {
    const user = current();
    document.body?.classList.toggle("customer-authenticated", Boolean(user));
    document.querySelectorAll("[data-customer-auth-slot]").forEach((slot) => {
      slot.innerHTML = authMarkup(user);
    });
    updateCartCount();
  }

  async function restoreSession() {
    try {
      const result = await window.TrippersAPI.customerMe();
      activeUser = result.user || null;
    } catch {
      activeUser = null;
    }
    mount();
    return current();
  }

  window.TrippersCustomer = {
    STORAGE: { cart: CART_KEY },
    current,
    ready: restoreSession,
    register,
    login,
    logout,
    updateProfile,
    changePassword,
    forgotPassword,
    initials,
    safeNext,
    requireAuth,
    promptLogin,
    mount,
    updateCartCount
  };

  document.addEventListener("click", async (event) => {
    if (!event.target.closest("[data-customer-logout]")) return;
    event.preventDefault();
    await logout();
    window.location.href = route("/website/index.html");
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", restoreSession);
  else restoreSession();
})();
