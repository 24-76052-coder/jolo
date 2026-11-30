/* Trippers Coffee - Admin staff-account list and create/update/deactivate actions.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;

  let users = [];
  let editingId = null;
  let search = "";

  window.TrippersPage.start({
    portal: "admin",
    page: "cashiers",
    title: "Staff",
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
      U().toast(error.message || "Could not load the team.", "error");
      users = [];
    }
  }

  function cashiers() { return users.filter((user) => user.role === "cashier"); }

  function render() {
    const team = cashiers();
    const active = team.filter((user) => user.status === "Active").length;
    const orders = A().orders();
    const revenue = A().sum(A().validOrders(orders.filter((order) => team.some((user) => user.id === order.cashierId))));

    A().html("#team-summary", `
      <div class="manage-stat"><span>Staff accounts</span><strong>${team.length}</strong><small>Managed by admin only</small></div>
      <div class="manage-stat"><span>Active</span><strong>${active}</strong><small>Ready for shifts</small></div>
      <div class="manage-stat"><span>Suspended</span><strong>${team.length - active}</strong><small>Access disabled</small></div>
      <div class="manage-stat"><span>Team sales</span><strong>${C().money(revenue)}</strong><small>Counter transactions</small></div>`);

    const list = team.filter((user) => !search || `${user.name} ${user.email} ${user.username}`.toLowerCase().includes(search));
    A().html("#team-rows", list.length ? list.map((user) => `
      <tr>
        <td><div class="loyalty-customer"><span class="loyalty-customer-avatar">${C().escape(user.avatar || window.TrippersAuth.initials(user.name))}</span><span><strong>${C().escape(user.name)}</strong><small>${C().escape(user.email)}</small></span></div></td>
        <td><strong>${C().escape(user.username)}</strong></td>
        <td><span class="manage-pill">Staff</span></td>
        <td><span class="manage-pill ${user.status === "Active" ? "good" : "bad"}">${C().escape(user.status)}</span></td>
        <td>${user.lastLogin ? C().dateTime(user.lastLogin) : "Never"}</td>
        <td><div class="cell-actions">
          <button class="manage-button secondary small" type="button" data-edit-user="${C().escape(user.id)}">Edit</button>
          <button class="manage-button secondary small" type="button" data-reset-user="${C().escape(user.id)}">Reset password</button>
          <button class="manage-button ghost small" type="button" data-toggle-user="${C().escape(user.id)}">${user.status === "Active" ? "Suspend" : "Activate"}</button>
          <button class="manage-button danger small" type="button" data-delete-user="${C().escape(user.id)}">Delete</button>
        </div></td>
      </tr>`).join("") : `<tr><td colspan="6" class="manage-table-empty">No staff accounts match your search.</td></tr>`);

    const ids = new Set(team.map((user) => user.id));
    const recent = orders.filter((order) => ids.has(order.cashierId)).slice(0, 8);
    A().html("#activity-rows", recent.length ? recent.map((order) => {
      const cashier = team.find((user) => user.id === order.cashierId);
      return `<tr><td><strong>${C().escape(order.id)}</strong></td><td>${C().escape(cashier?.name || "Staff")}</td><td>${C().escape(order.channel === "pos" ? "In-store" : "Online")}</td><td>${C().money(order.total)}</td><td>${U().statusBadge(order.status)}</td><td>${C().dateTime(order.createdAt)}</td></tr>`;
    }).join("") : `<tr><td colspan="6" class="manage-table-empty">No staff transactions recorded yet.</td></tr>`);
  }

  function bind() {
    document.querySelector("#team-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#add-cashier")?.addEventListener("click", () => openForm(null));
    document.querySelectorAll("[data-cashier-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("cashier-modal")));
    document.querySelector("#cashier-form")?.addEventListener("submit", save);
    document.querySelector("#team-rows")?.addEventListener("click", async (event) => {
      const edit = event.target.closest("[data-edit-user]");
      const reset = event.target.closest("[data-reset-user]");
      const toggle = event.target.closest("[data-toggle-user]");
      const remove = event.target.closest("[data-delete-user]");
      if (edit) openForm(users.find((user) => user.id === edit.dataset.editUser));
      if (reset) openForm(users.find((user) => user.id === reset.dataset.resetUser), true);
      if (toggle) await setStatus(toggle.dataset.toggleUser);
      if (remove) await removeUser(remove.dataset.deleteUser);
    });
  }

  function openForm(user, resetOnly = false) {
    editingId = resetOnly ? null : user?.id || null;
    A().text("#cashier-modal-title", resetOnly ? `Reset password · ${user?.name || "Staff"}` : user ? `Edit ${user.name}` : "Create staff");
    document.querySelector("#cashier-name").value = resetOnly ? "" : user?.name || "";
    document.querySelector("#cashier-username").value = resetOnly ? "" : user?.username || "";
    document.querySelector("#cashier-email").value = resetOnly ? "" : user?.email || "";
    document.querySelector("#cashier-avatar").value = resetOnly ? "" : user?.avatar || "";
    document.querySelector("#cashier-password").value = "";
    document.querySelector("#cashier-password").required = !user;
    document.querySelector("#cashier-name").disabled = resetOnly;
    document.querySelector("#cashier-username").disabled = resetOnly;
    document.querySelector("#cashier-email").disabled = resetOnly;
    if (resetOnly) {
      document.querySelector("#cashier-form").dataset.resetId = user?.id || "";
    } else {
      delete document.querySelector("#cashier-form").dataset.resetId;
    }
    A().text("#cashier-error", "");
    U().openModal("cashier-modal");
  }

  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const resetId = form.dataset.resetId;
    const password = document.querySelector("#cashier-password").value;
    A().text("#cashier-error", "");
    if (password && password.length < 8) {
      A().text("#cashier-error", "Use a password with at least 8 characters.");
      return;
    }
    try {
      if (resetId) {
        if (password.length < 8) { A().text("#cashier-error", "Enter a password of at least 8 characters."); return; }
        await window.TrippersAPI.updateUser(resetId, { password });
      } else if (editingId) {
        const payload = {
          name: document.querySelector("#cashier-name").value.trim(),
          username: document.querySelector("#cashier-username").value.trim(),
          email: document.querySelector("#cashier-email").value.trim(),
          avatar: document.querySelector("#cashier-avatar").value.trim(),
          role: "cashier"
        };
        if (password) payload.password = password;
        await window.TrippersAPI.updateUser(editingId, payload);
      } else {
        await window.TrippersAPI.createUser({
          name: document.querySelector("#cashier-name").value.trim(),
          username: document.querySelector("#cashier-username").value.trim(),
          email: document.querySelector("#cashier-email").value.trim(),
          avatar: document.querySelector("#cashier-avatar").value.trim(),
          password,
          role: "cashier"
        });
      }
      await load();
      render();
      U().closeModal("cashier-modal");
      U().toast(resetId ? "Password reset" : editingId ? "Staff updated" : "Staff account created");
    } catch (error) {
      A().text("#cashier-error", error.message || "Could not save the account.");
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
      U().toast(error.message || "Could not change the account status.", "error");
    }
  }

  async function removeUser(id) {
    const user = users.find((item) => item.id === id);
    if (!user || !await U().confirmAction(`Delete ${user.name}'s staff account? Their sign-in will stop working immediately.`)) return;
    try {
      await window.TrippersAPI.deleteUser(id);
      await load();
      render();
      U().toast("Staff account deleted");
    } catch (error) {
      U().toast(error.message || "Could not delete the account.", "error");
    }
  }
})();
