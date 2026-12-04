/* Administrator sign-in and required first-login password setup. */
(function () {
  "use strict";

  const form = document.getElementById("login-form");
  if (!form) return;

  const params = new URLSearchParams(window.location.search);
  const initialSubmitMarkup = form.querySelector('[type="submit"]')?.innerHTML || "";
  const passwordToggle = document.getElementById("toggle-password");
  let passwordSetup = false;
  let currentPassword = "";

  function showError(message) {
    const node = document.getElementById("login-error");
    if (node) node.textContent = message;
  }

  function submitButton() {
    return form.querySelector('[type="submit"]');
  }

  function nextTarget() {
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
    return /^admin\//.test(path) ? window.TrippersConfig.route(`/${path}`) + url.search + url.hash : "";
  }

  function goHome() {
    window.location.assign(nextTarget() || window.TrippersConfig.route("/admin/dashboard/"));
  }

  passwordToggle?.addEventListener("click", () => {
    const password = document.getElementById("password");
    if (!password) return;
    const visible = password.type === "password";
    password.type = visible ? "text" : "password";
    passwordToggle.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    passwordToggle.setAttribute("aria-pressed", String(visible));
    const icon = passwordToggle.querySelector("i");
    if (icon) icon.className = visible ? "bi bi-eye" : "bi bi-eye-slash";
  });

  function showPasswordSetup() {
    passwordSetup = true;
    document.getElementById("login-heading").textContent = "Create your password";
    document.querySelector(".sub").textContent = "This is your first administrator sign-in. Choose a new password to continue.";
    form.innerHTML = `
      ${currentPassword ? "" : '<div class="field"><label for="setup-current">Temporary or current password</label><input class="form-control login-input" id="setup-current" type="password" autocomplete="current-password" required></div>'}
      <div class="field"><label for="setup-password">New password</label><input class="form-control login-input" id="setup-password" type="password" autocomplete="new-password" minlength="8" required></div>
      <div class="field"><label for="setup-password-confirm">Confirm new password</label><input class="form-control login-input" id="setup-password-confirm" type="password" autocomplete="new-password" minlength="8" required></div>
      <p class="password-help">Use at least 8 characters, including a letter and a number.</p>
      <p class="error" id="login-error" role="alert" aria-live="polite"></p>
      <button class="btn submit" type="submit"><span>Save password</span> <i class="bi bi-arrow-right" aria-hidden="true"></i></button>`;
    document.getElementById("setup-password").focus();
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError("");

    if (passwordSetup) {
      const password = document.getElementById("setup-password").value;
      const confirmation = document.getElementById("setup-password-confirm").value;
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        showError("Use at least 8 characters, including a letter and a number.");
        return;
      }
      if (password !== confirmation) {
        showError("The passwords do not match.");
        return;
      }
      const current = currentPassword || document.getElementById("setup-current")?.value || "";
      if (!current) {
        showError("Enter your temporary or current password.");
        return;
      }
      const button = submitButton();
      button.disabled = true;
      button.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Saving...';
      try {
        await window.TrippersAPI.changePassword(current, password);
        goHome();
      } catch (error) {
        showError(error.message || "Could not save your password. Please try again.");
        button.disabled = false;
        button.innerHTML = '<span>Save password</span> <i class="bi bi-arrow-right" aria-hidden="true"></i>';
      }
      return;
    }

    const identifier = document.getElementById("identifier");
    const password = document.getElementById("password");
    if (!identifier.value.trim() || !password.value) {
      showError("Enter your username and password.");
      return;
    }

    const button = submitButton();
    button.disabled = true;
    button.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Signing in...';
    try {
      const result = await window.TrippersAPI.login(identifier.value.trim(), password.value, "admin");
      if (result?.user?.role !== "admin") throw new Error("Use the customer sign-in page for this account.");
      if (result.user.mustChangePassword) {
        currentPassword = password.value;
        showPasswordSetup();
        return;
      }
      goHome();
    } catch (error) {
      showError(error.message || "Incorrect username or password.");
      password.value = "";
    } finally {
      const currentButton = submitButton();
      if (currentButton && !passwordSetup) {
        currentButton.disabled = false;
        currentButton.innerHTML = initialSubmitMarkup;
      }
    }
  });

  if (params.get("error") === "forbidden") {
    showError("Administrator access is required for that page.");
  }

  if (params.get("setup") === "1") {
    window.TrippersAPI.me().then((result) => {
      if (result.user?.role === "admin") {
        if (result.user.mustChangePassword) showPasswordSetup();
        else goHome();
      }
    }).catch(() => { /* The sign-in form stays available. */ });
  } else if (params.get("force") !== "1" && params.get("loggedout") !== "1" && params.get("error") !== "forbidden") {
    window.TrippersAPI.me().then((result) => {
      if (result.user?.role === "admin") {
        if (result.user.mustChangePassword) showPasswordSetup();
        else goHome();
      }
    }).catch(() => { /* Sign-in stays available when there is no session. */ });
  }
})();
