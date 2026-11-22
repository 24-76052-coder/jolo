(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;

  let user = null;

  window.TrippersPage.start({
    portal: "admin",
    page: "settings",
    title: "Settings",
    init: async ({ user: current }) => {
      user = current;
      await loadStoreSettings();
      renderProfile();
      bind();
      await Promise.all([loadOverview(), loadAudit()]);
    }
  });

  async function loadStoreSettings() {
    try {
      const result = await window.TrippersAPI.getSettings();
      const settings = result.settings || {};
      document.querySelector("#setting-store-name").value = settings.storeName || "Trippers Coffee";
      document.querySelector("#setting-support").value = settings.supportEmail || "hello@tripperscoffee.com";
      document.querySelector("#setting-delivery").value = settings.deliveryFee ?? 60;
      document.querySelector("#setting-tax").value = Math.round((Number(settings.taxRate) || 0) * 1000) / 10;
      document.querySelector("#setting-maintenance").checked = Boolean(settings.maintenanceMode);
    } catch (error) {
      U().toast(error.message || "Could not load store settings.", "error");
    }
  }

  function renderProfile() {
    document.querySelector("#profile-name").value = user?.name || "";
    document.querySelector("#profile-email").value = user?.email || "";
    document.querySelector("#profile-phone").value = user?.phone || "";
    document.querySelector("#profile-avatar").value = user?.avatar || "";
  }

  function bind() {
    document.querySelector("#store-form")?.addEventListener("submit", saveStore);
    document.querySelector("#profile-form")?.addEventListener("submit", saveProfile);
    document.querySelector("#password-form")?.addEventListener("submit", changePassword);
  }

  async function saveStore(event) {
    event.preventDefault();
    A().text("#store-error", "");
    const payload = {
      storeName: document.querySelector("#setting-store-name").value.trim(),
      supportEmail: document.querySelector("#setting-support").value.trim(),
      deliveryFee: Math.max(0, Number(document.querySelector("#setting-delivery").value) || 0),
      taxRate: Math.min(1, Math.max(0, (Number(document.querySelector("#setting-tax").value) || 0) / 100)),
      maintenanceMode: document.querySelector("#setting-maintenance").checked
    };
    try {
      await window.TrippersAPI.updateSettings(payload);
      await window.TrippersData.refresh();
      U().toast("Store settings saved across all portals");
      await loadOverview();
    } catch (error) {
      A().text("#store-error", error.message || "Could not save store settings.");
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    A().text("#profile-error", "");
    try {
      const result = await window.TrippersAPI.updateProfile({
        name: document.querySelector("#profile-name").value.trim(),
        email: document.querySelector("#profile-email").value.trim(),
        phone: document.querySelector("#profile-phone").value.trim(),
        avatar: document.querySelector("#profile-avatar").value.trim()
      });
      user = result.user;
      window.TrippersAuth.renderUI(user);
      renderProfile();
      U().toast("Profile updated");
    } catch (error) {
      A().text("#profile-error", error.message || "Could not save your profile.");
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    A().text("#password-error", "");
    const next = document.querySelector("#new-password").value;
    if (next.length < 6) { A().text("#password-error", "Use at least 6 characters."); return; }
    try {
      await window.TrippersAPI.updateProfile({
        currentPassword: document.querySelector("#current-password").value,
        password: next
      });
      event.currentTarget.reset();
      U().toast("Password changed");
    } catch (error) {
      A().text("#password-error", error.message || "Could not change your password.");
    }
  }

  async function loadOverview() {
    try {
      const info = await window.TrippersAPI.getOverview();
      const counts = info.counts || {};
      A().html("#system-overview", `
        <div class="manage-grid two" style="gap:10px">
          <div class="manage-stat"><span>Accounts</span><strong>${counts.users ?? 0}</strong><small>${counts.admins ?? 0} admin · ${counts.cashiers ?? 0} cashier</small></div>
          <div class="manage-stat"><span>Orders today</span><strong>${counts.ordersToday ?? 0}</strong><small>${counts.orders ?? 0} all time</small></div>
          <div class="manage-stat"><span>Revenue</span><strong>${C().money(counts.revenue)}</strong><small>Recorded sales</small></div>
          <div class="manage-stat"><span>Uptime</span><strong>${Math.round((info.uptimeSeconds || 0) / 60)}m</strong><small>${C().escape(info.nodeVersion || "")} · ${C().escape(info.platform || "")}</small></div>
        </div>`);
      A().text("#system-status", info.maintenanceMode ? "Maintenance" : "Online");
      const status = document.querySelector("#system-status");
      if (status) status.className = `manage-pill ${info.maintenanceMode ? "warn" : "good"}`;
    } catch (error) {
      A().html("#system-overview", U().emptyState("!", "Overview unavailable", error.message || "Could not load system health."));
    }
  }

  async function loadAudit() {
    try {
      const result = await window.TrippersAPI.getAudit();
      const logs = result.logs || [];
      A().html("#audit-rows", logs.length ? logs.slice(0, 12).map((log) => `
        <tr><td>${C().dateTime(log.at)}</td><td><strong>${C().escape(log.actor)}</strong><br><small>${C().escape(log.role)}</small></td><td>${C().escape(log.action)}</td><td>${C().escape(log.detail || log.target || "")}</td></tr>`).join("") : `<tr><td colspan="4" class="manage-table-empty">No activity recorded yet.</td></tr>`);
    } catch (error) {
      A().html("#audit-rows", `<tr><td colspan="4" class="manage-table-empty">${C().escape(error.message || "Could not load activity.")}</td></tr>`);
    }
  }
})();
