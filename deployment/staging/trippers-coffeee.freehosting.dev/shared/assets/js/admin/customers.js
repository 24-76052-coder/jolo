/* Trippers Coffee - Admin customer list, status changes, and password resets.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const API = () => window.TrippersAPI;

  let customers = [];
  let search = "";
  let statusFilter = "all";
  let sortBy = "name";

  window.TrippersPage.start({
    portal: "admin",
    page: "customers",
    title: "Customers",
    init: async () => {
      bind();
      await load();
    }
  });

  function statusBadge(status) {
    const value = String(status || "").toLowerCase();
    const className = value === "active" ? "done" : value === "suspended" ? "cancelled" : "new";
    return `<span class="badge status-badge ${className}">${C().escape(status || "—")}</span>`;
  }

  function visibleCustomers() {
    const list = customers.filter((customer) => {
      const status = String(customer.status || "").toLowerCase();
      if (statusFilter !== "all" && status !== statusFilter) return false;
      const haystack = `${customer.name || ""} ${customer.email || ""} ${customer.phone || ""}`.toLowerCase();
      return !search || haystack.includes(search);
    });
    const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""));
    if (sortBy === "orders") return list.sort((a, b) => (Number(b.orders) || 0) - (Number(a.orders) || 0) || byName(a, b));
    if (sortBy === "spending") return list.sort((a, b) => (Number(b.spending) || 0) - (Number(a.spending) || 0) || byName(a, b));
    return list.sort(byName);
  }

  function actionButtons(customer) {
    const id = C().escape(customer.id);
    const status = String(customer.status || "").toLowerCase();
    const buttons = [`<button class="manage-button secondary small" type="button" data-customer-view="${id}">View</button>`];
    if (status !== "active") buttons.push(`<button class="manage-button secondary small" type="button" data-customer-activate="${id}">Activate</button>`);
    if (status !== "inactive") buttons.push(`<button class="manage-button danger small" type="button" data-customer-deactivate="${id}">Deactivate</button>`);
    if (status !== "suspended") buttons.push(`<button class="manage-button danger small" type="button" data-customer-suspend="${id}">Suspend</button>`);
    return buttons.join("");
  }

  function render() {
    const list = visibleCustomers();
    A().html("#customer-rows", list.length ? list.map((customer) => `<tr>
      <td><strong>${C().escape(customer.name)}</strong></td>
      <td>${C().escape(customer.email || "—")}</td>
      <td>${C().escape(customer.phone || "—")}</td>
      <td>${C().escape(C().date(customer.createdAt))}</td>
      <td>${statusBadge(customer.status)}</td>
      <td>${C().escape(Number(customer.orders) || 0)}</td>
      <td><strong>${C().escape(C().moneyDecimal(customer.spending))}</strong></td>
      <td><div class="cell-actions">${actionButtons(customer)}</div></td>
    </tr>`).join("") : `<tr><td colspan="8" class="manage-table-empty">No customers match these filters.</td></tr>`);
    A().text("#customer-count", `${list.length} of ${customers.length} customers`);
  }

  function bind() {
    document.querySelector("#customer-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#customer-status-filter")?.addEventListener("change", (event) => { statusFilter = event.target.value; render(); });
    document.querySelector("#customer-sort")?.addEventListener("change", (event) => { sortBy = event.target.value; render(); });
    document.querySelector("#customer-rows")?.addEventListener("click", (event) => {
      const view = event.target.closest("[data-customer-view]");
      const activate = event.target.closest("[data-customer-activate]");
      const deactivate = event.target.closest("[data-customer-deactivate]");
      const suspend = event.target.closest("[data-customer-suspend]");
      if (view) openDetails(view.dataset.customerView);
      if (activate) setStatus(activate.dataset.customerActivate, "active");
      if (deactivate) setStatus(deactivate.dataset.customerDeactivate, "inactive");
      if (suspend) setStatus(suspend.dataset.customerSuspend, "suspended");
    });
    document.querySelectorAll("[data-customer-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("customer-modal")));
    const modal = document.getElementById("customer-modal");
    modal?.addEventListener("click", (event) => {
      if (event.target === modal) U().closeModal("customer-modal");
    });
    document.querySelector("#export-customers")?.addEventListener("click", exportCsv);
    window.addEventListener("trippers:search", (event) => {
      const value = String(event.detail || "");
      search = value.trim().toLowerCase();
      const input = document.querySelector("#customer-search");
      if (input) input.value = value;
      render();
    });
  }

  async function load() {
    try {
      const result = await API().getCustomers();
      customers = Array.isArray(result?.customers) ? result.customers : [];
    } catch (error) {
      customers = [];
      U().toast(error.message || "Could not load customers.", "error");
    }
    render();
  }

  function openDetails(id) {
    const customer = customers.find((item) => String(item.id) === id);
    if (!customer) return;
    A().text("#customer-modal-title", `Customer · ${customer.name || id}`);
    A().html("#customer-detail-body", `
      <div class="manage-grid two">
        <div><p class="manage-hint">Name</p><strong>${C().escape(customer.name || "—")}</strong></div>
        <div><p class="manage-hint">Account status</p>${statusBadge(customer.status)}</div>
        <div><p class="manage-hint">Email</p><strong>${C().escape(customer.email || "—")}</strong></div>
        <div><p class="manage-hint">Phone</p><strong>${C().escape(customer.phone || "—")}</strong></div>
        <div><p class="manage-hint">Registered</p><strong>${C().escape(C().date(customer.createdAt))}</strong></div>
        <div><p class="manage-hint">Last login</p><strong>${C().escape(customer.lastLogin ? C().dateTime(customer.lastLogin) : "—")}</strong></div>
        <div><p class="manage-hint">Total orders</p><strong>${C().escape(Number(customer.orders) || 0)}</strong></div>
        <div><p class="manage-hint">Total spending</p><strong>${C().escape(C().moneyDecimal(customer.spending))}</strong></div>
      </div>`);
    U().openModal("customer-modal");
  }

  async function setStatus(id, status) {
    const customer = customers.find((item) => String(item.id) === id);
    if (!customer) return;
    if (status !== "active") {
      const verb = status === "suspended" ? "suspend" : "deactivate";
      const confirmed = await U().confirmAction(`${verb.charAt(0).toUpperCase() + verb.slice(1)} the account for "${customer.name}"?`);
      if (!confirmed) return;
    }
    try {
      await API().updateCustomerStatus(id, status);
      U().toast(`Customer ${status}`);
      await load();
    } catch (error) {
      U().toast(error.message || "Could not update the customer status.", "error");
    }
  }

  function exportCsv() {
    const rows = [["Name", "Email", "Phone", "Registered", "Status", "Orders", "Spending"]];
    visibleCustomers().forEach((customer) => rows.push([
      customer.name, customer.email, customer.phone, customer.createdAt, customer.status,
      Number(customer.orders) || 0, Number(customer.spending) || 0
    ]));
    U().downloadCsv("trippers-customers.csv", rows);
  }
})();
