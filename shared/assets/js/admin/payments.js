/* Trippers Coffee - Admin payment records and GCash payment status.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const esc = (value) => C().escape(value);

  let payments = [];
  let orders = [];
  let search = "";
  let status = "all";
  let method = "all";
  let fromDate = "";
  let toDate = "";
  let selected = null;

  window.TrippersPage.start({
    portal: "admin",
    page: "payments",
    title: "Payments",
    init: async () => {
      await load();
      renderFilters();
      render();
      bind();
    }
  });

  async function load() {
    try {
      const result = await window.TrippersAPI.getPayments();
      payments = (result.payments || []).slice().sort((a, b) => timestamp(b.paidAt || b.createdAt) - timestamp(a.paidAt || a.createdAt));
    } catch (error) {
      payments = [];
      U().toast(error.message || "Could not load payments.", "error");
    }
    orders = A().orders();
  }

  function timestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 0 : date.getTime();
  }

  function dayKey(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function statusOf(payment) {
    return String(payment.status || "pending").toLowerCase();
  }

  function label(value) {
    const text = String(value || "pending");
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function badge(value) {
    const state = String(value || "pending").toLowerCase();
    const variant = state === "paid" ? "done" : state === "failed" || state === "refunded" ? "cancelled" : "new";
    return `<span class="badge status-badge ${esc(variant)}">${esc(label(value))}</span>`;
  }

  function linkedOrder(payment) {
    if (!payment) return null;
    return orders.find((order) => order.id === payment.orderNumber || order.id === payment.orderId) || null;
  }

  function haystack(payment) {
    const order = linkedOrder(payment);
    return `${payment.id || ""} ${payment.orderId || ""} ${payment.orderNumber || ""} ${payment.customer || ""} ${payment.cashier || ""} ${payment.method || ""} ${payment.reference || ""} ${order?.status || ""}`.toLowerCase();
  }

  function renderFilters() {
    const methods = [...new Set(payments.map((payment) => payment.method).filter(Boolean))].sort();
    const select = document.querySelector("#payment-method-filter");
    if (select) select.innerHTML = `<option value="all">All methods</option>${methods.map((value) => `<option value="${esc(value)}">${esc(label(value))}</option>`).join("")}`;
  }

  function visible() {
    return payments.filter((payment) => {
      if (status !== "all" && statusOf(payment) !== status) return false;
      if (method !== "all" && payment.method !== method) return false;
      const key = dayKey(payment.paidAt || payment.createdAt);
      if (fromDate && (!key || key < fromDate)) return false;
      if (toDate && (!key || key > toDate)) return false;
      if (search && !haystack(payment).includes(search)) return false;
      return true;
    });
  }

  function render() {
    const paid = payments.filter((payment) => statusOf(payment) === "paid");
    const pending = payments.filter((payment) => statusOf(payment) === "pending");
    const collected = paid.reduce((total, payment) => total + (Number(payment.amount) || 0), 0);
    A().html("#payment-summary", `
      <div class="manage-stat"><span>Total collected</span><strong>${esc(C().moneyDecimal(collected))}</strong><small>Across paid records</small></div>
      <div class="manage-stat"><span>Paid</span><strong>${esc(String(paid.length))}</strong><small>Settled payments</small></div>
      <div class="manage-stat ${pending.length ? "alert" : ""}"><span>Pending</span><strong>${esc(String(pending.length))}</strong><small>Awaiting settlement</small></div>
      <div class="manage-stat"><span>All records</span><strong>${esc(String(payments.length))}</strong><small>Payment ledger</small></div>`);

    const list = visible();
    A().html("#payment-rows", list.length ? list.map((payment) => `
      <tr>
        <td><strong>${esc(payment.id)}</strong><br><small>${esc(payment.reference || "No reference")}</small></td>
        <td><strong>${esc(payment.orderNumber || payment.orderId || "—")}</strong></td>
        <td><span class="manage-pill">${esc(label(payment.method || "—"))}</span></td>
        <td><strong>${esc(C().money(payment.amount))}</strong>${Number(payment.change) ? `<br><small>Change ${esc(C().money(payment.change))}</small>` : ""}</td>
        <td>${badge(payment.status)}</td>
        <td>${esc(C().dateTime(payment.paidAt || payment.createdAt))}</td>
        <td>${esc(payment.customer || "Guest")}<br><small>${esc(payment.cashier || "Online")}</small></td>
        <td><div class="cell-actions"><button class="manage-button secondary small" type="button" data-payment-view="${esc(payment.id)}">View</button></div></td>
      </tr>`).join("") : `<tr><td colspan="8" class="manage-table-empty">No payments match these filters.</td></tr>`);
    A().text("#payment-count", `${list.length} of ${payments.length} payments`);
  }

  function renderDetails(payment) {
    const order = linkedOrder(payment);
    const orderMarkup = order ? `
      <div class="manage-grid two" style="margin-top:16px">
        <div><p class="manage-hint">Order number</p><strong>${esc(order.id)}</strong></div>
        <div><p class="manage-hint">Order status</p>${U().statusBadge(order.status)}</div>
        <div><p class="manage-hint">Order total</p><strong>${esc(C().money(order.total))}</strong></div>
        <div><p class="manage-hint">Channel</p><strong>${esc(order.channel === "pos" ? "In-store" : "Online")}</strong></div>
        <div><p class="manage-hint">Customer</p><strong>${esc(order.customer || payment.customer || "Guest")}</strong></div>
        <div><p class="manage-hint">Placed</p><strong>${esc(C().dateTime(order.createdAt))}</strong></div>
      </div>` : `<p class="manage-hint" style="margin-top:16px">No linked order is available in the current order snapshot.</p>`;
    const body = document.querySelector("#payment-detail-body");
    if (body) {
      body.innerHTML = `
        <p class="admin-kicker">PAYMENT RECORD</p>
        <div class="manage-grid two">
          <div><p class="manage-hint">Payment ID</p><strong>${esc(payment.id)}</strong></div>
          <div><p class="manage-hint">Order ID</p><strong>${esc(payment.orderId || "—")}</strong></div>
          <div><p class="manage-hint">Method</p><strong>${esc(label(payment.method || "—"))}</strong></div>
          <div><p class="manage-hint">Status</p>${badge(payment.status)}</div>
          <div><p class="manage-hint">Amount</p><strong>${esc(C().money(payment.amount))}</strong></div>
          <div><p class="manage-hint">Change</p><strong>${esc(C().money(payment.change))}</strong></div>
          <div><p class="manage-hint">Reference</p><strong>${esc(payment.reference || "—")}</strong></div>
          <div><p class="manage-hint">Paid at</p><strong>${esc(payment.paidAt ? C().dateTime(payment.paidAt) : "—")}</strong></div>
          <div><p class="manage-hint">Customer</p><strong>${esc(payment.customer || "Guest")}</strong></div>
          <div><p class="manage-hint">Staff</p><strong>${esc(payment.cashier || "Online")}</strong></div>
          <div><p class="manage-hint">Created</p><strong>${esc(C().dateTime(payment.createdAt))}</strong></div>
        </div>
        <p class="admin-kicker" style="margin-top:18px">LINKED ORDER</p>${orderMarkup}`;
    }
  }

  function openDetails(id) {
    selected = payments.find((payment) => payment.id === id) || null;
    if (!selected) return;
    renderDetails(selected);
    U().openModal("payment-detail-modal");
  }

  function printPayment() {
    if (!selected) {
      U().toast("Open a payment first to print its details.", "info");
      return;
    }
    const order = linkedOrder(selected);
    const header = order ? A().printableOrder(order) : `<div class="print-brand"><div><h1>TRIPPERS COFFEE</h1><p>Good coffee. Good trips. Good memories.</p></div><div><strong>${esc(selected.id)}</strong><p class="print-muted">${esc(C().dateTime(selected.createdAt))}</p></div></div>`;
    U().print(`Payment ${esc(selected.id)}`, `${header}
      <h2>Payment record</h2>
      <table><tbody>
        <tr><th>Payment ID</th><td>${esc(selected.id)}</td><th>Order</th><td>${esc(selected.orderNumber || selected.orderId || "—")}</td></tr>
        <tr><th>Method</th><td>${esc(label(selected.method || "—"))}</td><th>Status</th><td>${esc(label(selected.status))}</td></tr>
        <tr><th>Reference</th><td>${esc(selected.reference || "—")}</td><th>Staff</th><td>${esc(selected.cashier || "Online")}</td></tr>
        <tr><th>Amount</th><td>${esc(C().money(selected.amount))}</td><th>Change</th><td>${esc(C().money(selected.change))}</td></tr>
        <tr><th>Paid at</th><td>${esc(selected.paidAt ? C().dateTime(selected.paidAt) : "—")}</td><th>Customer</th><td>${esc(selected.customer || "Guest")}</td></tr>
      </tbody></table>`);
  }

  function clearFilters() {
    search = "";
    status = "all";
    method = "all";
    fromDate = "";
    toDate = "";
    const searchInput = document.querySelector("#payment-search");
    if (searchInput) searchInput.value = "";
    const methodSelect = document.querySelector("#payment-method-filter");
    if (methodSelect) methodSelect.value = "all";
    ["#payment-from", "#payment-to"].forEach((selector) => {
      const input = document.querySelector(selector);
      if (input) input.value = "";
    });
    document.querySelectorAll("#payment-status-tabs [data-status-filter]").forEach((button) => {
      const active = button.dataset.statusFilter === "all";
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    render();
  }

  function bind() {
    document.querySelectorAll("#payment-status-tabs [data-status-filter]").forEach((button) => button.addEventListener("click", () => {
      status = button.dataset.statusFilter;
      document.querySelectorAll("#payment-status-tabs [data-status-filter]").forEach((item) => {
        const active = item === button;
        item.classList.toggle("active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      render();
    }));
    document.querySelector("#payment-method-filter")?.addEventListener("change", (event) => { method = event.target.value; render(); });
    document.querySelector("#payment-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#payment-from")?.addEventListener("change", (event) => { fromDate = event.target.value; render(); });
    document.querySelector("#payment-to")?.addEventListener("change", (event) => { toDate = event.target.value; render(); });
    document.querySelector("#payment-clear")?.addEventListener("click", clearFilters);
    document.querySelector("#payment-rows")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-payment-view]");
      if (button) openDetails(button.dataset.paymentView);
    });
    document.querySelector("#print-payment")?.addEventListener("click", printPayment);
    document.querySelectorAll("#payment-detail-modal [data-modal-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("payment-detail-modal")));
    document.querySelector("#payment-detail-modal")?.addEventListener("click", (event) => {
      if (event.target.id === "payment-detail-modal") U().closeModal("payment-detail-modal");
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") U().closeModal("payment-detail-modal");
    });
    document.querySelector("#export-payments")?.addEventListener("click", () => {
      const rows = [["Payment ID", "Order ID", "Order Number", "Customer", "Staff", "Method", "Amount", "Change", "Status", "Reference", "Paid At", "Created At"]];
      visible().forEach((payment) => rows.push([payment.id, payment.orderId, payment.orderNumber, payment.customer, payment.cashier, payment.method, payment.amount, payment.change, payment.status, payment.reference, payment.paidAt, payment.createdAt]));
      U().downloadCsv("trippers-payments.csv", rows);
      U().toast(`Exported ${rows.length - 1} payment${rows.length === 2 ? "" : "s"}`);
    });
    window.addEventListener("trippers:search", (event) => {
      search = String(event.detail || "").trim().toLowerCase();
      const input = document.querySelector("#payment-search");
      if (input) input.value = String(event.detail || "");
      render();
    });
  }
})();
