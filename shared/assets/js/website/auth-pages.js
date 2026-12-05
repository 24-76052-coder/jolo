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

  function redirect(user) {
    if (user?.role === "admin") {
      window.location.assign(window.TrippersConfig.route("/admin/dashboard/"));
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
    Promise.resolve(window.TrippersAPI?.me?.()).then((result) => {
      if (result?.user?.role === "admin") {
        redirect(result.user);
        return;
      }
      return customer.ready?.();
    }).then(() => {
      if (customer.current()) {
        const note = document.querySelector("[data-already-signed-in]");
        if (note) note.hidden = false;
      }
    }).catch(() => { /* Guest sign-in stays available. */ });
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      setError(form, "");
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
        redirect(user);
      } catch (error) {
        setError(form, error.message || "We couldn't log you in. Please try again.");
        submitButton(form, false);
      }
    });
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
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      setError(form, "");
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
      } catch (error) {
        setError(form, error.message || "Please enter a valid email address.");
      }
    });
  }
})();
