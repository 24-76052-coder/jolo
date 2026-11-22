(() => {
  "use strict";

  const data = () => window.TrippersData;
  const ui = () => window.TrippersUI;

  let user = null;

  window.TrippersPage.start({
    portal: "cashier",
    page: "settings",
    title: "Settings",
    init: async ({ user: currentUser }) => {
      user = currentUser;
      fillForm();
      bindEvents();
    }
  });

  function fillForm() {
    setValue("#profile-name", user?.name || "");
    setValue("#profile-email", user?.email || "");
    setValue("#profile-avatar", user?.avatar || "");
    setValue("#profile-phone", user?.phone || "");
    updatePreview();
  }

  function bindEvents() {
    document.querySelector("#profile-avatar")?.addEventListener("input", updatePreview);
    document.querySelector("#profile-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.target.querySelector("[type=submit]");
      if (button) button.disabled = true;
      try {
        const result = await window.TrippersAPI.updateProfile({
          name: getValue("#profile-name"),
          email: getValue("#profile-email"),
          avatar: getValue("#profile-avatar"),
          phone: getValue("#profile-phone")
        });
        user = result.user || user;
        window.TrippersAuth.renderUI(user);
        try { await data().refresh(); } catch { /* Keep the saved profile visible. */ }
        window.TrippersAuth.renderUI(user);
        updatePreview();
        ui().toast("Profile updated");
      } catch (error) {
        ui().toast(error.message || "Could not update your profile", "error");
      } finally {
        if (button) button.disabled = false;
      }
    });
    document.querySelector("#password-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const currentPassword = getValue("#current-password");
      const password = getValue("#new-password");
      const confirm = getValue("#confirm-password");
      if (password !== confirm) {
        ui().toast("New passwords do not match", "error");
        return;
      }
      if (password.length < 6) {
        ui().toast("New passwords must be at least 6 characters", "error");
        return;
      }
      const button = event.target.querySelector("[type=submit]");
      if (button) button.disabled = true;
      try {
        await window.TrippersAPI.updateProfile({ currentPassword, password });
        setValue("#current-password", "");
        setValue("#new-password", "");
        setValue("#confirm-password", "");
        ui().toast("Password changed");
      } catch (error) {
        ui().toast(error.message || "Could not change your password", "error");
      } finally {
        if (button) button.disabled = false;
      }
    });
  }

  function updatePreview() {
    const preview = document.querySelector("#avatar-preview");
    if (preview) preview.textContent = getValue("#profile-avatar") || window.TrippersAuth.initials(user?.name || "JR");
  }

  function getValue(selector) {
    return String(document.querySelector(selector)?.value || "").trim();
  }

  function setValue(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.value = value;
  }
})();
