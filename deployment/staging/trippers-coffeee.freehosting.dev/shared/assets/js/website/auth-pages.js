/* Trippers Coffee - Customer login, registration, and forgot-password forms.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const page = document.body?.dataset.page || "";
  if (!["login", "register", "forgot"].includes(page)) return;

  const customer = window.TrippersCustomer;
  document.querySelectorAll("[data-password-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.querySelector(button.dataset.passwordToggle);
      if (!input) return;
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
      button.innerHTML = `<i class="bi ${reveal ? "bi-eye-slash" : "bi-eye"}" aria-hidden="true"></i>`;
    });
  });

  function alertBox(form, selector) {
    return form?.querySelector(selector) || document.querySelector(selector);
  }

  function setError(form, message) {
    const box = alertBox(form, "[data-form-error]");
    if (!box) return;
    box.textContent = message;
    box.hidden = !message;
  }

  function showSuccess(form, message) {
    const box = alertBox(form, "[data-form-success]");
    if (!box) return;
    box.textContent = message;
    box.hidden = false;
  }

  function values(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function submitButton(form, disabled) {
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = disabled;
  }

  function destination(fallback) {
    const next = customer.safeNext();
    if (!next) return `website/${fallback}`;
    return next.startsWith("website/") ? next : `website/${next}`;
  }

  const params = new URLSearchParams(window.location.search);
  function adminDestination() {
    const raw = params.get("next") || "";
    if (!raw) return "";
    let url;
    try { url = new URL(raw, window.location.href); } catch { return ""; }
    if (url.origin !== window.location.origin) return "";
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { return ""; }
    const base = decodeURIComponent(String(window.TrippersConfig.route("/"))).replace(/\/+$/, "");
    if (base && path.startsWith(base)) path = path.slice(base.length);
    path = path.replace(/^\/+/, "");
    if (!/^admin\/[A-Za-z0-9_/-]*$/i.test(path)) return "";
    return window.TrippersConfig.route(`/${path}`) + url.search + url.hash;
  }

  function adminHome() {
    window.location.assign(adminDestination() || window.TrippersConfig.route("/admin/dashboard/"));
  }

  function redirect(user) {
    if (user?.role === "admin") {
      adminHome();
      return;
    }
    window.location.href = destination("index.html");
  }

  const googleNext = customer.safeNext();
  const googleSuffix = googleNext ? `&next=${encodeURIComponent(googleNext)}` : "";
  [["#google-signin", "login"]].forEach(([selector, mode]) => {
    const element = document.querySelector(selector);
    if (element) element.href = `api/customer/google/start?mode=${mode}${googleSuffix}`;
  });
  const registerLink = document.querySelector("#customer-register-link");
  if (registerLink && googleNext) registerLink.href = `auth/customer-register.html?next=${encodeURIComponent(googleNext)}`;
  const googleStatus = new URLSearchParams(window.location.search).get("google");
  const googleBox = document.querySelector("[data-google-status]");
  const googleMessages = {
    unconfigured: "Google sign-in is not configured yet. Contact the store.",
    invalid: "The Google request was invalid. Please try again.",
    denied: "Google sign-in was cancelled. You can try again any time.",
    domain: "Please use your Gmail account to continue.",
    noaccount: "No customer account matches that Google email. Create an account with your name, email, and password first.",
    unavailable: "That email belongs to a staff or inactive account. Contact the store for help.",
    error: "Google sign-in is temporarily unavailable. Please try again shortly."
  };
  if (googleBox && googleMessages[googleStatus]) {
    googleBox.textContent = googleMessages[googleStatus];
    googleBox.hidden = false;
  }

  if (page === "login") {
    const form = document.querySelector("#login-form");
    const heading = document.querySelector("#login-title");
    const intro = document.querySelector(".auth-intro");
    const googleFooter = document.querySelector(".auth-google-footer");
    let passwordSetup = false;
    let temporaryPassword = "";

    function showSignedInNotice(user) {
      const notice = document.querySelector("[data-already-signed-in]");
      if (!notice) return;
      const link = notice.querySelector("[data-session-destination]");
      const admin = user?.role === "admin";
      if (link) {
        link.href = window.TrippersConfig.route(admin ? "/admin/dashboard/" : "/website/index.html");
        link.textContent = admin ? "Open the administrator dashboard" : "Continue to the store";
      }
      notice.hidden = false;
    }

    function beginPasswordSetup(requireCurrentPassword) {
      passwordSetup = true;
      if (heading) heading.textContent = "Set your administrator password";
      if (intro) intro.textContent = "Create a new password to secure your administrator account.";
      if (googleFooter) { googleFooter.hidden = true; googleFooter.style.display = "none"; }
      form.innerHTML = `
        ${requireCurrentPassword ? '<label class="auth-field" for="setup-current"><span>CURRENT PASSWORD</span><input class="form-control auth-control" id="setup-current" type="password" autocomplete="current-password" required></label>' : ""}
        <label class="auth-field" for="setup-password"><span>NEW PASSWORD</span><input class="form-control auth-control" id="setup-password" type="password" autocomplete="new-password" minlength="8" required></label>
        <label class="auth-field" for="setup-confirm"><span>CONFIRM NEW PASSWORD</span><input class="form-control auth-control" id="setup-confirm" type="password" autocomplete="new-password" minlength="8" required></label>
        <p class="auth-intro">Use at least 8 characters, including a letter and a number.</p>
        <button class="btn auth-submit" type="submit">SAVE PASSWORD</button>`;
      form.querySelector("input")?.focus();
    }

    Promise.resolve(window.TrippersAPI?.me?.()).then((result) => {
      if (result?.user?.role === "admin") {
        if (result.user.mustChangePassword || params.get("setup") === "1") beginPasswordSetup(true);
        else showSignedInNotice(result.user);
        return;
      }
      if (params.get("setup") === "1") {
        const errorBox = document.querySelector("[data-form-error]");
        if (errorBox) { errorBox.textContent = "Sign in as an administrator to continue password setup."; errorBox.hidden = false; }
      }
      return customer.ready?.();
    }).then(() => {
      if (customer.current()) {
        showSignedInNotice(customer.current());
      }
    }).catch(() => { /* Guest sign-in stays available. */ });
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      setError(form, "");
      if (passwordSetup) {
        const password = form.querySelector("#setup-password")?.value || "";
        const confirmation = form.querySelector("#setup-confirm")?.value || "";
        if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
          setError(form, "Use at least 8 characters, including a letter and a number.");
          return;
        }
        if (password !== confirmation) { setError(form, "The passwords do not match."); return; }
        const currentPassword = temporaryPassword || form.querySelector("#setup-current")?.value || "";
        const button = form.querySelector('[type="submit"]');
        submitButton(form, true);
        try {
          await window.TrippersAPI.changePassword(currentPassword, password);
          adminHome();
        } catch (error) {
          setError(form, error.message || "Could not save your password. Please try again.");
          if (button) button.disabled = false;
        }
        return;
      }
      if (!form.checkValidity()) {
        form.classList.add("was-validated");
        form.reportValidity();
        setError(form, "Please enter your email or username and password.");
        return;
      }
      const data = values(form);
      submitButton(form, true);
      try {
        const user = await customer.login({ identifier: data.identifier, password: data.password });
        if (user?.role === "admin" && user.mustChangePassword) {
          temporaryPassword = data.password;
          beginPasswordSetup(false);
          return;
        }
        redirect(user);
      } catch (error) {
        setError(form, error.message || "We couldn't log you in. Please try again.");
        submitButton(form, false);
      }
    });
    const errorMessages = { forbidden: "Administrator access is required for that page." };
    if (errorMessages[params.get("error")]) setError(form, errorMessages[params.get("error")]);
  }

  if (page === "register") {
    const form = document.querySelector("#register-form");
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      setError(form, "");
      if (!form.checkValidity()) {
        form.classList.add("was-validated");
        form.reportValidity();
        setError(form, "Enter your full name, a valid email, and a password with at least 8 characters, including a letter and a number.");
        return;
      }
      const data = values(form);
      submitButton(form, true);
      try {
        const user = await customer.register({ name: data.name, email: data.email, password: data.password });
        redirect(user);
      } catch (error) {
        setError(form, error.message || "We couldn't create your account. Please try again.");
        submitButton(form, false);
      }
    });
  }

  if (page === "forgot") {
    const form = document.querySelector("#forgot-form");
    const token = new URLSearchParams(window.location.search).get("token") || "";
    const heading = document.querySelector("#forgot-title");
    const intro = document.querySelector(".auth-intro");
    const submit = form?.querySelector('[type="submit"]');
    if (token) {
      if (heading) heading.textContent = "Reset your password";
      if (intro) intro.textContent = "Choose a new password for your account.";
      form.innerHTML = `
        <label class="auth-field" for="reset-password"><span>NEW PASSWORD</span><input class="form-control auth-control" id="reset-password" type="password" autocomplete="new-password" minlength="8" required></label>
        <label class="auth-field" for="reset-confirm"><span>CONFIRM NEW PASSWORD</span><input class="form-control auth-control" id="reset-confirm" type="password" autocomplete="new-password" minlength="8" required></label>
        <button class="btn auth-submit" type="submit">RESET PASSWORD</button>`;
    } else if (intro) {
      intro.textContent = "Enter the email for your account. If it exists, we will send a secure reset link.";
    }
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      setError(form, "");
      if (token) {
        const password = form.querySelector("#reset-password")?.value || "";
        const confirmation = form.querySelector("#reset-confirm")?.value || "";
        if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
          setError(form, "Use at least 8 characters, including a letter and a number.");
          return;
        }
        if (password !== confirmation) { setError(form, "The passwords do not match."); return; }
        submitButton(form, true);
        try {
          const result = await window.TrippersAPI.resetPassword(token, password);
          showSuccess(form, result.message || "Your password was reset. You can sign in now.");
          form.hidden = true;
          window.history.replaceState({}, "", window.location.pathname);
        } catch (error) {
          setError(form, error.message || "This reset link is invalid or has expired. Request a new one.");
          submitButton(form, false);
        }
        return;
      }
      if (!form.checkValidity()) {
        form.classList.add("was-validated");
        form.reportValidity();
        setError(form, "Enter a valid email address.");
        return;
      }
      try {
        const result = await customer.forgotPassword(values(form));
        showSuccess(form, result.message);
        setError(form, "");
        form.reset();
        if (submit) submit.disabled = false;
      } catch (error) {
        setError(form, error.message || "Please enter a valid email address.");
        submitButton(form, false);
      }
    });
  }
})();
