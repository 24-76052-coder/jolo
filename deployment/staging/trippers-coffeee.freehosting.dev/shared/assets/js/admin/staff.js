/* Trippers Coffee - Admin staff records list and record actions.
   Staff sign-in is retired; these records keep attendance and sales history.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;

  let users = [];
  let editingId = null;
  let search = "";
  let staffView = "current";

  window.TrippersPage.start({
    portal: "admin",
    page: "staff",
    title: "Staff records",
    init: async () => {
      await load();
      render();
      bind();
    }
  });

  async function load() {
    try {
      const result = await window.TrippersAPI.getUsers();
      users = result.users || [];
    } catch (error) {
      U().toast(error.message || "Could not load staff records.", "error");
      users = [];
    }
  }

  function staffRecords() { return users.filter((user) => user.role === "cashier"); }

  function render() {
    const team = staffRecords();
    const current = team.filter((user) => user.status !== "Inactive");
    const archived = team.filter((user) => user.status === "Inactive");
    const active = team.filter((user) => user.status === "Active").length;
    const orders = A().orders();
    const revenue = A().sum(A().validOrders(orders.filter((order) => team.some((user) => user.id === order.cashierId))));

    A().html("#team-summary", `
      <div class="manage-stat"><span>Staff records</span><strong>${team.length}</strong><small>Kept for attendance and sales history</small></div>
      <div class="manage-stat"><span>Active records</span><strong>${active}</strong><small>Available for shift assignment</small></div>
      <div class="manage-stat"><span>Archived</span><strong>${archived.length}</strong><small>Hidden from daily lists</small></div>
      <div class="manage-stat"><span>Team sales</span><strong>${C().money(revenue)}</strong><small>Historical counter transactions</small></div>`);

    A().text("#current-staff-count", current.length);
    A().text("#archived-staff-count", archived.length);
    document.querySelectorAll("[data-staff-view]").forEach((tab) => {
      const selected = tab.dataset.staffView === staffView;
      tab.classList.toggle("is-active", selected);
      tab.setAttribute("aria-selected", selected ? "true" : "false");
    });
    const source = staffView === "archived" ? archived : current;
    const list = source.filter((user) => !search || `${user.name} ${user.email} ${user.username}`.toLowerCase().includes(search));
    A().html("#team-rows", list.length ? list.map((user) => `
      <tr>
        <td><div class="staff-member-cell"><span class="staff-avatar">${C().escape(user.avatar || window.TrippersAuth.initials(user.name))}</span><span class="staff-member-copy"><strong>${C().escape(user.name)}</strong><small>${C().escape(user.email)}</small></span></div></td>
        <td><strong>${C().escape(user.username)}</strong></td>
        <td><span class="manage-pill">Staff</span></td>
        <td><span class="manage-pill ${user.status === "Active" ? "good" : user.status === "Inactive" ? "bad" : ""}">${user.status === "Inactive" ? "Archived" : C().escape(user.status)}</span></td>
        <td>${user.lastLogin ? C().dateTime(user.lastLogin) : "Retired"}</td>
        <td><div class="cell-actions">
          ${user.status === "Inactive" ? `
            <button class="manage-button secondary small" type="button" data-restore-user="${C().escape(user.id)}">Restore</button>
            <button class="manage-button danger small" type="button" data-permanent-delete-user="${C().escape(user.id)}">Permanent delete</button>` : `
            <button class="manage-button secondary small" type="button" data-edit-user="${C().escape(user.id)}">Edit</button>
            <button class="manage-button ghost small" type="button" data-toggle-user="${C().escape(user.id)}">${user.status === "Active" ? "Suspend" : "Activate"}</button>
            <button class="manage-button danger small" type="button" data-archive-user="${C().escape(user.id)}">Archive</button>`}
        </div></td>
      </tr>`).join("") : `<tr><td colspan="6" class="manage-table-empty">No staff records match your search.</td></tr>`);

    const ids = new Set(team.map((user) => user.id));
    const recent = orders.filter((order) => ids.has(order.cashierId)).slice(0, 8);
    A().html("#activity-rows", recent.length ? recent.map((order) => {
      const staff = team.find((user) => user.id === order.cashierId);
      return `<tr><td><strong>${C().escape(order.id)}</strong></td><td>${C().escape(staff?.name || "Staff")}</td><td>${C().escape(order.channel === "pos" ? "In-store" : "Online")}</td><td>${C().money(order.total)}</td><td>${U().statusBadge(order.status)}</td><td>${C().dateTime(order.createdAt)}</td></tr>`;
    }).join("") : `<tr><td colspan="6" class="manage-table-empty">No staff transactions recorded yet.</td></tr>`);
  }

  function bind() {
    document.querySelector("#team-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelectorAll("[data-staff-view]").forEach((tab) => tab.addEventListener("click", () => { staffView = tab.dataset.staffView; render(); }));
    document.querySelector("#add-staff")?.addEventListener("click", () => openForm(null));
    document.querySelectorAll("[data-staff-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("staff-modal")));
    document.querySelector("#staff-form")?.addEventListener("submit", save);
    document.querySelector("#team-rows")?.addEventListener("click", async (event) => {
      const edit = event.target.closest("[data-edit-user]");
      const toggle = event.target.closest("[data-toggle-user]");
      const archive = event.target.closest("[data-archive-user]");
      const restore = event.target.closest("[data-restore-user]");
      const permanentDelete = event.target.closest("[data-permanent-delete-user]");
      if (edit) openForm(users.find((user) => user.id === edit.dataset.editUser));
      if (toggle) await setStatus(toggle.dataset.toggleUser);
      if (archive) await archiveUser(archive.dataset.archiveUser);
      if (restore) await restoreUser(restore.dataset.restoreUser);
      if (permanentDelete) await permanentlyDeleteUser(permanentDelete.dataset.permanentDeleteUser);
    });
  }

  function openForm(user) {
    editingId = user?.id || null;
    A().text("#staff-modal-title", user ? `Edit ${user.name}` : "Add staff record");
    document.querySelector("#staff-name").value = user?.name || "";
    document.querySelector("#staff-username").value = user?.username || "";
    document.querySelector("#staff-email").value = user?.email || "";
    document.querySelector("#staff-avatar").value = user?.avatar || "";
    const statusField = document.querySelector("#staff-status-field");
    const statusSelect = document.querySelector("#staff-status");
    if (statusField) statusField.hidden = !user;
    if (statusSelect) statusSelect.value = user?.status || "Active";
    A().text("#staff-submit", user ? "Save changes" : "Add staff record");
    A().text("#staff-error", "");
    U().openModal("staff-modal");
  }

  async function save(event) {
    event.preventDefault();
    A().text("#staff-error", "");
    try {
      if (editingId) {
        const payload = {
          name: document.querySelector("#staff-name").value.trim(),
          username: document.querySelector("#staff-username").value.trim(),
          email: document.querySelector("#staff-email").value.trim(),
          avatar: document.querySelector("#staff-avatar").value.trim(),
          status: document.querySelector("#staff-status")?.value || "Active"
        };
        await window.TrippersAPI.updateUser(editingId, payload);
        U().toast("Staff record updated");
      } else {
        await window.TrippersAPI.createUser({
          name: document.querySelector("#staff-name").value.trim(),
          username: document.querySelector("#staff-username").value.trim(),
          email: document.querySelector("#staff-email").value.trim(),
          avatar: document.querySelector("#staff-avatar").value.trim(),
          role: "cashier"
        });
        U().toast("Staff record added");
      }
      await load();
      render();
      U().closeModal("staff-modal");
    } catch (error) {
      A().text("#staff-error", error.message || "Could not save the staff record.");
    }
  }

  async function setStatus(id) {
    const user = users.find((item) => item.id === id);
    if (!user) return;
    try {
      await window.TrippersAPI.updateUser(id, { status: user.status === "Active" ? "Suspended" : "Active" });
      await load();
      render();
      U().toast(`${user.name} is now ${user.status === "Active" ? "suspended" : "active"}`);
    } catch (error) {
      U().toast(error.message || "Could not change the record status.", "error");
    }
  }

  async function archiveUser(id) {
    const user = users.find((item) => item.id === id);
    if (!user || !await U().confirmAction(`Archive ${user.name}'s staff record? Attendance and sales history stay intact. You can restore it later.`)) return;
    try {
      await window.TrippersAPI.deleteUser(id);
      await load();
      render();
      U().toast("Staff record archived");
    } catch (error) {
      U().toast(error.message || "Could not archive the record.", "error");
    }
  }

  async function restoreUser(id) {
    try {
      await window.TrippersAPI.updateUser(id, { status: "Active" });
      await load();
      render();
      U().toast("Staff record restored");
    } catch (error) {
      U().toast(error.message || "Could not restore the record.", "error");
    }
  }

  async function permanentlyDeleteUser(id) {
    const user = users.find((item) => item.id === id);
    if (!user || !await U().confirmAction(`Permanently delete ${user.name}'s staff record? This cannot be undone and is only allowed when no attendance or sales history depends on it.`)) return;
    try {
      await window.TrippersAPI.permanentlyDeleteUser(id);
      await load();
      render();
      U().toast("Staff record permanently deleted");
    } catch (error) {
      U().toast(error.message || "Could not delete the record.", "error");
    }
  }
})();
