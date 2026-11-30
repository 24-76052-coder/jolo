/* Trippers Coffee - Admin transaction history across orders and payments.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const esc = (value) => C().escape(value);

  let transactions = [];
  let orders = [];
  let search = "";
  let group = "all";
  let status = "all";
  let method = "all";
  let cashier = "all";
  let fromDate = "";
  let toDate = "";
  let selected = null;

  window.TrippersPage.start({
    portal: "admin",
    page: "transactions",
    title: "Transactions",
    init: async () => {
      await load();
      renderFilters();
      render();
      bind();
    }
  });

  async function load() {
    try {
      const result = await window.TrippersAPI.getTransactions();
      transactions = (result.transactions || []).slice().sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt));
    } catch (error) {
      transactions = [];
      U().toast(error.message || "Could not load transactions.", "error");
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

  function statusName(value) {
    return String(value || "");
  }

  function groupOf(transaction) {
    const current = statusName(transaction.status).toLowerCase();
    if (current === "completed" || current === "delivered") return "completed";
    if (current === "cancelled") return "cancelled";
    return "active";
  }

  function linkedOrder(transaction) {
    if (!transaction) return null;
    return orders.find((order) => order.id === transaction.orderNumber || order.id === transaction.id) || null;
  }

  function haystack(transaction) {
    const order = linkedOrder(transaction);
    return `${transaction.id || ""} ${transaction.orderNumber || ""} ${transaction.customer || ""} ${transaction.customerEmail || ""} ${transaction.cashier || ""} ${transaction.channel || ""} ${transaction.method || ""} ${transaction.status || ""} ${order?.status || ""}`.toLowerCase();
  }

  function renderFilters() {
    const statuses = [...new Set(transactions.map((transaction) => statusName(transaction.status)).filter(Boolean))].sort();
    const methods = [...new Set(transactions.map((transaction) => transaction.method).filter(Boolean))].sort();
    const cashiers = [...new Set(transactions.map((transaction) => transaction.cashier).filter(Boolean))].sort();
    const statusSelect = document.querySelector("#transaction-status");
    if (statusSelect) statusSelect.innerHTML = `<option value="all">All statuses</option>${statuses.map((value) => `<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
    const methodSelect = document.querySelector("#transaction-method");
    if (methodSelect) methodSelect.innerHTML = `<option value="all">All methods</option>${methods.map((value) => `<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
    const cashierSelect = document.querySelector("#transaction-cashier");
    if (cashierSelect) cashierSelect.innerHTML = `<option value="all">All staff</option>${cashiers.map((value) => `<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
  }

  function visible() {
    return transactions.filter((transaction) => {
      if (group !== "all" && groupOf(transaction) !== group) return false;
      if (status !== "all" && statusName(transaction.status).toLowerCase() !== status.toLowerCase()) return false;
      if (method !== "all" && transaction.method !== method) return false;
      if (cashier !== "all" && transaction.cashier !== cashier) return false;
      const key = dayKey(transaction.createdAt);
      if (fromDate && (!key || key < fromDate)) return false;
      if (toDate && (!key || key > toDate)) return false;
      if (search && !haystack(transaction).includes(search)) return false;
      return true;
    });
  }

  function render() {
    const completed = transactions.filter((transaction) => groupOf(transaction) === "completed");
    const cancelled = transactions.filter((transaction) => groupOf(transaction) === "cancelled");
    const collected = transactions.reduce((total, transaction) => total + (Number(transaction.amountPaid) || 0), 0);
    A().html("#transaction-summary", `
      <div class="manage-stat"><span>All records</span><strong>${esc(String(transactions.length))}</strong><small>From the transaction ledger</small></div>
      <div class="manage-stat"><span>Completed</span><strong>${esc(String(completed.length))}</strong><small>Finished orders</small></div>
      <div class="manage-stat ${cancelled.length ? "alert" : ""}"><span>Cancelled</span><strong>${esc(String(cancelled.length))}</strong><small>Voided orders</small></div>
      <div class="manage-stat"><span>Amount collected</span><strong>${esc(C().moneyDecimal(collected))}</strong><small>Across recorded payments</small></div>`);

    const list = visible();
    A().html("#transaction-rows", list.length ? list.map((transaction) => `
      <tr>
        <td><strong>${esc(transaction.orderNumber || transaction.id)}</strong>${transaction.refunded ? `<br><span class="manage-pill bad">Refunded</span>` : ""}</td>
        <td>${esc(transaction.customer || "Guest")}<br><small>${esc(transaction.customerEmail || "")}</small></td>
        <td>${esc(transaction.cashier || "Online")}</td>
        <td><span class="manage-pill">${esc(transaction.channel === "pos" ? "In-store" : "Online")}</span></td>
        <td>${esc(transaction.method || "—")}</td>
        <td>${U().statusBadge(transaction.status)}</td>
        <td><strong>${esc(C().money(transaction.total))}</strong></td>
        <td>${esc(C().dateTime(transaction.createdAt))}</td>
        <td><div class="cell-actions"><button class="manage-button secondary small" type="button" data-transaction-view="${esc(transaction.id)}">View</button></div></td>
      </tr>`).join("") : `<tr><td colspan="9" class="manage-table-empty">No transactions match these filters.</td></tr>`);
    A().text("#transaction-count", `${list.length} of ${transactions.length} transactions`);
  }

  function historyMarkup(history) {
    if (!Array.isArray(history) || !history.length) return "";
    const rows = history.map((entry) => `
      <tr>
        <td>${esc(C().dateTime(entry.at))}</td>
        <td>${U().statusBadge(entry.newStatus)}</td>
        <td>${esc(entry.oldStatus || "—")}</td>
        <td>${esc(entry.note || "—")}</td>
        <td>${esc(entry.changedBy || "—")}</td>
      </tr>`).join("");
    return `<p class="admin-kicker" style="margin-top:18px">STATUS HISTORY</p>
      <div class="table-responsive manage-table-wrap"><table class="table table-hover align-middle manage-table"><thead><tr><th>When</th><th>New status</th><th>Previous</th><th>Note</th><th>Changed by</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function renderDetails(transaction, history) {
    const order = linkedOrder(transaction);
    const orderMarkup = order ? `
      <div class="manage-grid two" style="margin-top:16px">
        <div><p class="manage-hint">Order total</p><strong>${esc(C().money(order.total))}</strong></div>
        <div><p class="manage-hint">Order status</p>${U().statusBadge(order.status)}</div>
        <div><p class="manage-hint">Subtotal / tax</p><strong>${esc(C().money(order.subtotal))} / ${esc(C().money(order.tax))}</strong></div>
        <div><p class="manage-hint">Delivery fee</p><strong>${esc(C().money(order.deliveryFee))}</strong></div>
        <div><p class="manage-hint">Items</p><strong>${esc(String((order.items || []).length))}</strong></div>
        <div><p class="manage-hint">Channel</p><strong>${esc(order.channel === "pos" ? "In-store" : "Online")}</strong></div>
      </div>` : `<p class="manage-hint" style="margin-top:16px">No linked order items are available in the current order snapshot.</p>`;
    const body = document.querySelector("#transaction-detail-body");
    if (body) {
      body.innerHTML = `
        <p class="admin-kicker">TRANSACTION RECORD</p>
        <div class="manage-grid two">
          <div><p class="manage-hint">Order</p><strong>${esc(transaction.orderNumber || transaction.id)}</strong></div>
          <div><p class="manage-hint">Date</p><strong>${esc(C().dateTime(transaction.createdAt))}</strong></div>
          <div><p class="manage-hint">Customer</p><strong>${esc(transaction.customer || "Guest")}</strong></div>
          <div><p class="manage-hint">Email</p><strong>${esc(transaction.customerEmail || "—")}</strong></div>
          <div><p class="manage-hint">Staff</p><strong>${esc(transaction.cashier || "Online")}</strong></div>
          <div><p class="manage-hint">Channel</p><strong>${esc(transaction.channel === "pos" ? "In-store" : "Online")}</strong></div>
          <div><p class="manage-hint">Payment method</p><strong>${esc(transaction.method || "—")}</strong></div>
          <div><p class="manage-hint">Payment status</p><span class="manage-pill ${transaction.refunded ? "bad" : "good"}">${esc(transaction.paymentStatus || "pending")}</span></div>
          <div><p class="manage-hint">Total</p><strong>${esc(C().money(transaction.total))}</strong></div>
          <div><p class="manage-hint">Amount paid</p><strong>${esc(C().money(transaction.amountPaid))}</strong></div>
          <div><p class="manage-hint">Change</p><strong>${esc(C().money(transaction.change))}</strong></div>
          <div><p class="manage-hint">Order status</p>${U().statusBadge(transaction.status)}</div>
        </div>
        <p class="admin-kicker" style="margin-top:18px">LINKED ORDER</p>${orderMarkup}${historyMarkup(history)}`;
    }
  }

  async function openDetails(id) {
    const transaction = transactions.find((item) => item.id === id);
    if (!transaction) return;
    selected = transaction;
    renderDetails(transaction, []);
    U().openModal("transaction-detail-modal");
    try {
      const result = await window.TrippersAPI.getOrderHistory(transaction.orderNumber || transaction.id);
      if (selected !== transaction) return;
      renderDetails(transaction, result.history || []);
    } catch (error) {
      U().toast(error.message || "Could not load the order status history.", "error");
    }
  }

  function printReceipt() {
    if (!selected) {
      U().toast("Open a transaction first to print its receipt.", "info");
      return;
    }
    const order = linkedOrder(selected);
    const header = order ? A().printableOrder(order) : `<div class="print-brand"><div><h1>TRIPPERS COFFEE</h1><p>Good coffee. Good trips. Good memories.</p></div><div><strong>${esc(selected.orderNumber || selected.id)}</strong><p class="print-muted">${esc(C().dateTime(selected.createdAt))}</p></div></div>
      <h2>Order summary</h2><p>Customer: ${esc(selected.customer || "Guest")} · ${esc(selected.channel === "pos" ? "In-store" : "Online")} · ${esc(selected.status)}</p>
      <table><thead><tr><th>Description</th><th>Amount</th></tr></thead><tbody><tr><td>Order total</td><td>${esc(C().money(selected.total))}</td></tr></tbody></table>`;
    U().print(`Receipt ${esc(selected.orderNumber || selected.id)}`, `${header}
      <h2>Payment</h2>
      <table><tbody>
        <tr><th>Method</th><td>${esc(selected.method || "—")}</td><th>Payment status</th><td>${esc(selected.paymentStatus || "pending")}</td></tr>
        <tr><th>Total</th><td>${esc(C().money(selected.total))}</td><th>Amount paid</th><td>${esc(C().money(selected.amountPaid))}</td></tr>
        <tr><th>Change</th><td>${esc(C().money(selected.change))}</td><th>Staff</th><td>${esc(selected.cashier || "Online")}</td></tr>
      </tbody></table>
      <p class="print-total">Total: ${esc(C().money(selected.total))}</p>`);
  }

  function clearFilters() {
    search = "";
    group = "all";
    status = "all";
    method = "all";
    cashier = "all";
    fromDate = "";
    toDate = "";
    const searchInput = document.querySelector("#transaction-search");
    if (searchInput) searchInput.value = "";
    [["#transaction-status", "all"], ["#transaction-method", "all"], ["#transaction-cashier", "all"]].forEach(([selector, value]) => {
      const input = document.querySelector(selector);
      if (input) input.value = value;
    });
    ["#transaction-from", "#transaction-to"].forEach((selector) => {
      const input = document.querySelector(selector);
      if (input) input.value = "";
    });
    document.querySelectorAll("#transaction-status-tabs [data-group]").forEach((button) => {
      const active = button.dataset.group === "all";
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    render();
  }

  function bind() {
    document.querySelectorAll("#transaction-status-tabs [data-group]").forEach((button) => button.addEventListener("click", () => {
      group = button.dataset.group;
      document.querySelectorAll("#transaction-status-tabs [data-group]").forEach((item) => {
        const active = item === button;
        item.classList.toggle("active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      render();
    }));
    document.querySelector("#transaction-status")?.addEventListener("change", (event) => { status = event.target.value; render(); });
    document.querySelector("#transaction-method")?.addEventListener("change", (event) => { method = event.target.value; render(); });
    document.querySelector("#transaction-cashier")?.addEventListener("change", (event) => { cashier = event.target.value; render(); });
    document.querySelector("#transaction-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#transaction-from")?.addEventListener("change", (event) => { fromDate = event.target.value; render(); });
    document.querySelector("#transaction-to")?.addEventListener("change", (event) => { toDate = event.target.value; render(); });
    document.querySelector("#transaction-clear")?.addEventListener("click", clearFilters);
    document.querySelector("#transaction-rows")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-transaction-view]");
      if (button) openDetails(button.dataset.transactionView);
    });
    document.querySelector("#print-receipt")?.addEventListener("click", printReceipt);
    document.querySelectorAll("#transaction-detail-modal [data-modal-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("transaction-detail-modal")));
    document.querySelector("#transaction-detail-modal")?.addEventListener("click", (event) => {
      if (event.target.id === "transaction-detail-modal") U().closeModal("transaction-detail-modal");
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") U().closeModal("transaction-detail-modal");
    });
    document.querySelector("#export-transactions")?.addEventListener("click", () => {
      const rows = [["Order", "Customer", "Email", "Staff", "Channel", "Method", "Order Status", "Payment Status", "Total", "Amount Paid", "Change", "Created At", "Refunded"]];
      visible().forEach((transaction) => rows.push([transaction.orderNumber, transaction.customer, transaction.customerEmail, transaction.cashier, transaction.channel, transaction.method, transaction.status, transaction.paymentStatus, transaction.total, transaction.amountPaid, transaction.change, transaction.createdAt, transaction.refunded ? "Yes" : "No"]));
      U().downloadCsv("trippers-transactions.csv", rows);
      U().toast(`Exported ${rows.length - 1} transaction${rows.length === 2 ? "" : "s"}`);
    });
    window.addEventListener("trippers:search", (event) => {
      search = String(event.detail || "").trim().toLowerCase();
      const input = document.querySelector("#transaction-search");
      if (input) input.value = String(event.detail || "");
      render();
    });
  }
})();
