/* Admin Settings: store controls, personal profile, password, alerts, and health. */
(function () {
  "use strict";
  const api = () => window.TrippersAPI;
  const ui = () => window.TrippersUI;
  const config = () => window.TrippersConfig;
  let user = null;
  let previewUrl = "";

  window.TrippersPage.start({
    portal: "admin", page: "settings", title: "Settings",
    init: async ({ user: current }) => {
      user = current;
      renderProfile();
      bind();
      await Promise.all([loadStoreSettings(), loadNotifications(), loadSystemInfo(), loadAudit()]);
    }
  });

  function byId(id) { return document.getElementById(id); }
  function setText(id, value) { const node = byId(id); if (node) node.textContent = value || ""; }
  function roleName(role) { return config().roleLabels[role] || role || "Admin"; }

  async function loadStoreSettings() {
    try {
      const settings = (await api().getSettings()).settings || {};
      byId("setting-store-name").value = settings.storeName || "Trippers Coffee";
      byId("setting-support").value = settings.supportEmail || "hello@tripperscoffee.com";
      byId("setting-phone").value = settings.phone || "";
      byId("setting-address").value = settings.address || "";
      byId("setting-delivery").value = settings.deliveryFee ?? 60;
      byId("setting-tax").value = Math.round((Number(settings.taxRate) || 0) * 10000) / 100;
      byId("setting-maintenance").checked = Boolean(settings.maintenanceMode);
    } catch (error) { ui().toast(error.message || "Could not load store settings.", "error"); }
  }

  function avatarSource(value) {
    const raw = String(value || "").trim();
    if (/^(https?:|data:image\/)/i.test(raw)) return raw;
    if (/^uploads\//i.test(raw)) return config().route("/" + raw.replace(/^\/+/, ""));
    return "";
  }
  function renderAvatar() {
    const box = byId("profile-avatar-preview");
    if (!box) return;
    const src = avatarSource(user?.avatar);
    if (src) { box.innerHTML = ""; const img = document.createElement("img"); img.src = src; img.alt = "Profile picture"; box.append(img); }
    else box.textContent = user?.avatar || window.TrippersAuth.initials(user?.name || "Admin");
  }
  function renderProfile() {
    byId("profile-name").value = user?.name || "";
    byId("profile-email").value = user?.email || "";
    byId("profile-phone").value = user?.phone || "";
    byId("profile-role").value = roleName(user?.role);
    renderAvatar();
  }

  function bind() {
    byId("store-form")?.addEventListener("submit", saveStore);
    byId("profile-form")?.addEventListener("submit", saveProfile);
    byId("profile-picture")?.addEventListener("change", previewFile);
    byId("remove-profile-picture")?.addEventListener("click", removeAvatar);
    byId("password-form")?.addEventListener("submit", changePassword);
    byId("notifications-form")?.addEventListener("submit", saveNotifications);
  }

  async function saveStore(event) {
    event.preventDefault(); setText("store-error", "");
    const payload = {
      storeName: byId("setting-store-name").value.trim(), supportEmail: byId("setting-support").value.trim(),
      phone: byId("setting-phone").value.trim(), address: byId("setting-address").value.trim(),
      deliveryFee: Number(byId("setting-delivery").value), taxRate: Number(byId("setting-tax").value) / 100,
      maintenanceMode: byId("setting-maintenance").checked
    };
    if (!Number.isFinite(payload.deliveryFee) || payload.deliveryFee < 0 || !Number.isFinite(payload.taxRate) || payload.taxRate < 0 || payload.taxRate > 1) {
      setText("store-error", "Enter a valid non-negative delivery fee and tax rate from 0 to 100%."); return;
    }
    try { await api().updateSettings(payload); await window.TrippersData.refresh(); ui().toast("Store settings saved."); await loadSystemInfo(); }
    catch (error) { setText("store-error", error.message || "Could not save store settings."); }
  }

  async function previewFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const file = byId("profile-picture").files?.[0];
    if (!file) { previewUrl = ""; renderAvatar(); return; }
    if (!/^image\/(?:png|jpeg|webp|gif)$/.test(file.type) || file.size > 1048576) {
      byId("profile-picture").value = ""; ui().toast("Choose a PNG, JPG, WEBP, or GIF image under 1 MB.", "error"); return;
    }
    previewUrl = URL.createObjectURL(file);
    const box = byId("profile-avatar-preview"); box.innerHTML = "";
    const img = document.createElement("img"); img.src = previewUrl; img.alt = "Profile picture preview"; box.append(img);
  }
  async function saveProfile(event) {
    event.preventDefault(); setText("profile-error", "");
    const button = event.currentTarget.querySelector('[type="submit"]'); button.disabled = true;
    try {
      const file = byId("profile-picture").files?.[0];
      if (file) {
        const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error("Could not read the selected image.")); reader.readAsDataURL(file); });
        user = (await api().uploadAvatar(data)).user;
      }
      user = (await api().updateProfile({ name: byId("profile-name").value.trim(), email: byId("profile-email").value.trim(), phone: byId("profile-phone").value.trim() })).user;
      window.TrippersAuth.renderUI(user); await window.TrippersData.refresh(); renderProfile(); byId("profile-picture").value = "";
      if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = ""; ui().toast("Profile updated.");
    } catch (error) { setText("profile-error", error.message || "Could not save your profile."); }
    finally { button.disabled = false; }
  }
  async function removeAvatar() {
    try { user = (await api().removeAvatar()).user; renderProfile(); window.TrippersAuth.renderUI(user); ui().toast("Profile picture removed."); }
    catch (error) { setText("profile-error", error.message || "Could not remove profile picture."); }
  }

  async function changePassword(event) {
    event.preventDefault(); const form = event.currentTarget; setText("password-error", "");
    const current = byId("current-password").value, next = byId("new-password").value, confirm = byId("confirm-new-password").value;
    if (next.length < 8) { setText("password-error", "Use at least 8 characters."); return; }
    if (next !== confirm) { setText("password-error", "The new passwords do not match."); return; }
    const button = form.querySelector('[type="submit"]'); button.disabled = true;
    try { await api().changePassword(current, next); form.reset(); ui().toast("Password changed."); }
    catch (error) { setText("password-error", error.message || "Could not change your password."); }
    finally { button.disabled = false; }
  }

  async function loadNotifications() {
    try {
      const settings = (await api().getPreferences()).notifications || {};
      for (const name of ["newOrder", "lowStock", "inventory", "system"]) { const input = document.querySelector(`[name="${name}"]`); if (input) input.checked = settings[name] !== false; }
    } catch (error) { setText("notifications-error", error.message || "Could not load notification preferences."); }
  }
  async function saveNotifications(event) {
    event.preventDefault(); setText("notifications-error", "");
    const notifications = Object.fromEntries(["newOrder", "lowStock", "inventory", "system"].map((name) => [name, Boolean(document.querySelector(`[name="${name}"]`)?.checked)]));
    const button = event.currentTarget.querySelector('[type="submit"]'); button.disabled = true;
    try { await api().updatePreferences({ notifications }); ui().toast("Notification preferences saved."); }
    catch (error) { setText("notifications-error", error.message || "Could not save notification preferences."); }
    finally { button.disabled = false; }
  }

  function infoRow(label, value) { return `<div class="settings-info-item"><span>${config().escape(label)}</span><strong>${config().escape(String(value ?? "—"))}</strong></div>`; }
  async function loadSystemInfo() {
    try {
      const info = await api().getSystemInfo();
      const online = info.status === "healthy";
      const badge = byId("system-status"); badge.textContent = online ? "Healthy" : "Needs attention"; badge.className = `manage-pill ${online ? "good" : "warn"}`;
      byId("system-info").innerHTML = [infoRow("Application", info.applicationName), infoRow("Version", info.applicationVersion), infoRow("PHP", info.phpVersion), infoRow("Database", info.databaseStatus), infoRow("Database version", info.databaseVersion), infoRow("Driver", info.databaseDriver), infoRow("Server time", info.serverTime), infoRow("Timezone", info.timezone), infoRow("Platform", info.platform), infoRow("Memory limit", info.memoryLimit), infoRow("Maintenance", info.maintenanceMode ? "Enabled" : "Off")].join("");
    } catch (error) { const badge = byId("system-status"); badge.textContent = "Unavailable"; badge.className = "manage-pill warn"; byId("system-info").textContent = error.message || "System information is unavailable."; }
  }
  async function loadAudit() {
    try {
      const rows = (await api().getAudit()).logs || [];
      byId("audit-rows").innerHTML = rows.slice(0, 12).map((row) => `<tr><td>${config().escape(String(row.at || ""))}</td><td><strong>${config().escape(row.actor || "")}</strong><br><small>${config().escape(row.role || "")}</small></td><td>${config().escape(row.action || "")}</td><td>${config().escape(row.detail || row.target || "")}</td></tr>`).join("") || '<tr><td colspan="4" class="manage-table-empty">No activity recorded yet.</td></tr>';
    } catch (error) { byId("audit-rows").innerHTML = `<tr><td colspan="4" class="manage-table-empty">${config().escape(error.message || "Could not load activity.")}</td></tr>`; }
  }
})();
