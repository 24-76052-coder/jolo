/* Trippers Coffee - Staff completed-transaction history.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const config = () => window.TrippersConfig;
  const data = () => window.TrippersData;
  const ui = () => window.TrippersUI;
  const escape = (value) => config().escape(value);
  const money = (value) => config().moneyDecimal(value);
  function optionText(options) {
    if (!options) return "";
    if (Array.isArray(options)) return options.map((item) => typeof item === "object" ? (item.label || "") : String(item)).filter(Boolean).join(", ");
    if (typeof options === "object") return Object.values(options).map((item) => typeof item === "object" ? (item.label || "") : String(item)).filter(Boolean).join(", ");
    return String(options);
  }

  let user = null;
  let orders = [];
  let selectedId = null;

  window.TrippersPage.start({
    portal: "cashier",
    page: "history",
    title: "Transaction history",
    init: async ({ user: currentUser }) => {
      user = currentUser;
      bindEvents();
      await load();
    }
  });

  function bindEvents() {
    document.querySelector("#history-search")?.addEventListener("input", render);
    document.querySelector("#history-date")?.addEventListener("change", render);
    document.querySelector("#history-status")?.addEventListener("change", render);
    document.querySelector("#history-clear")?.addEventListener("click", () => {
      const search = document.querySelector("#history-search");
      const date = document.querySelector("#history-date");
      const status = document.querySelector("#history-status");
      if (search) search.value = "";
      if (date) date.value = "";
      if (status) status.value = "";
      render();
    });
    document.querySelector("#export-history")?.addEventListener("click", exportCsv);
    document.querySelector("#history-table-wrap")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-receipt-view]");
      if (button) openReceipt(button.dataset.receiptView);
    });
    document.querySelector("#history-print")?.addEventListener("click", () => {
      const order = orders.find((item) => item.id === selectedId);
      if (order) printReceipt(order);
    });
    document.querySelectorAll("[data-modal-close]").forEach((button) => {
      button.addEventListener("click", () => ui().closeModal(button.closest(".manage-modal")?.id || "history-modal"));
    });
    document.querySelector("#history-modal")?.addEventListener("click", (event) => {
      if (event.target.id === "history-modal") ui().closeModal("history-modal");
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") ui().closeModal("history-modal");
    });
    window.addEventListener("trippers:search", (event) => {
      const input = document.querySelector("#history-search");
      if (input) input.value = String(event.detail || "");
      render();
    });
  }

  async function load() {
    try {
      await data().refresh();
    } catch { /* Show the last known history while offline. */ }
    orders = (data().orders() || [])
      .filter(isMine)
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    render();
  }

  function isMine(order) {
    if (!order) return false;
    if (order.cashierId) return order.cashierId === user?.id;
    return Boolean(user?.name && order.placedBy === user.name);
  }

  function filteredOrders() {
    const term = String(document.querySelector("#history-search")?.value || "").trim().toLowerCase();
    const date = document.querySelector("#history-date")?.value || "";
    const status = document.querySelector("#history-status")?.value || "";
    return orders.filter((order) => {
      const haystack = `${order.id || ""} ${order.customer || ""} ${order.placedBy || ""}`.toLowerCase();
      return (!term || haystack.includes(term)) && (!date || dateKey(order.createdAt) === date) && (!status || order.status === status);
    });
  }

  function render() {
    const completed = orders.filter((order) => order.status === "Delivered" || order.status === "Completed");
    const sales = orders.filter((order) => order.status !== "Cancelled").reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const today = dateKey(new Date());
    const stats = [
      { label: "My transactions", value: String(orders.length), hint: "All tickets recorded by you", icon: "▤" },
      { label: "My sales", value: money(sales), hint: "Excludes cancelled orders", icon: "₱" },
      { label: "Average ticket", value: money(orders.length ? sales / orders.length : 0), hint: "Across my recorded orders", icon: "◒" },
      { label: "Today", value: String(orders.filter((order) => dateKey(order.createdAt) === today).length), hint: "Orders on today’s register", icon: "✦" },
      { label: "Completed", value: String(completed.length), hint: "Delivered or completed", icon: "✓" }
    ];
    const statsHost = document.querySelector("#history-stats");
    if (statsHost) statsHost.innerHTML = stats.map((stat) => `<article class="manage-stat"><div><span>${escape(stat.label)}</span><strong>${escape(stat.value)}</strong><small>${escape(stat.hint)}</small></div><b>${stat.icon}</b></article>`).join("");

    const list = filteredOrders();
    const count = document.querySelector("#history-count");
    if (count) count.textContent = `${list.length} record${list.length === 1 ? "" : "s"}`;
    const wrap = document.querySelector("#history-table-wrap");
    const empty = document.querySelector("#history-empty");
    if (wrap) {
      wrap.hidden = list.length === 0;
      wrap.innerHTML = list.length ? `<table class="table table-hover align-middle manage-table"><thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Items</th><th>Payment</th><th>Status</th><th>Total</th><th>Action</th></tr></thead><tbody id="history-body">${list.map(row).join("")}</tbody></table>` : "";
    }
    if (empty) {
      empty.hidden = list.length > 0;
      empty.innerHTML = list.length ? "" : ui().emptyState("▤", "No transactions found", "Try another search, date, or status filter.");
    }
  }

  function row(order) {
    const count = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    return `<tr>
      <td><strong>${escape(order.id)}</strong></td>
      <td>${escape(config().dateTime(order.createdAt))}</td>
      <td>${escape(order.customer || "Walk-in guest")}</td>
      <td>${count} item${count === 1 ? "" : "s"}</td>
      <td>${escape(order.payment || "—")}</td>
      <td>${ui().statusBadge(order.status)}</td>
      <td><strong>${money(order.total)}</strong></td>
      <td><button class="manage-button secondary small" type="button" data-receipt-view="${escape(order.id)}">Receipt</button></td>
    </tr>`;
  }

  function openReceipt(id) {
    const order = orders.find((item) => item.id === id);
    if (!order) return;
    selectedId = id;
    const items = (order.items || []).map((item) => {
      const details = [optionText(item.options), item.notes].filter(Boolean).join(" · ");
      return `<tr><td>${escape(item.name)}${details ? `<br><small>${escape(details)}</small>` : ""}</td><td>${Number(item.quantity) || 1}</td><td>${money(item.price)}</td><td>${money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</td></tr>`;
    }).join("");
    const body = document.querySelector("#history-modal-body");
    if (body) {
      body.innerHTML = `<div class="manage-grid two" style="margin-bottom:16px">
        <div><p class="manage-hint">Order</p><strong>${escape(order.id)}</strong></div>
        <div><p class="manage-hint">Placed</p><strong>${escape(config().dateTime(order.createdAt))}</strong></div>
        <div><p class="manage-hint">Customer</p><strong>${escape(order.customer || "Walk-in guest")}</strong></div>
        <div><p class="manage-hint">Staff</p><strong>${escape(order.placedBy || user?.name || "—")}</strong></div>
        <div><p class="manage-hint">Payment</p><strong>${escape(order.payment || "—")}</strong></div>
        <div><p class="manage-hint">Status</p>${ui().statusBadge(order.status)}</div>
      </div>
      <div class="table-responsive manage-table-wrap"><table class="table table-hover align-middle manage-table"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th class="cell-right">Line total</th></tr></thead><tbody>${items || `<tr><td colspan="4" class="manage-table-empty">No items recorded.</td></tr>`}</tbody></table></div>
      <div style="margin-top:14px;text-align:right"><p class="manage-hint">Subtotal ${money(order.subtotal)} · Tax ${money(order.tax)} · Delivery ${money(order.deliveryFee)}</p><strong style="font-size:20px;color:var(--gold)">${money(order.total)}</strong></div>`;
    }
    ui().openModal("history-modal");
  }

  function exportCsv() {
    const list = filteredOrders();
    if (!list.length) {
      ui().toast("No transactions to export", "info");
      return;
    }
    const rows = [["Order", "Date", "Customer", "Items", "Payment", "Status", "Subtotal", "Tax", "Total"]];
    list.forEach((order) => {
      const items = (order.items || []).map((item) => `${Number(item.quantity) || 1}× ${item.name}`).join("; ");
      rows.push([order.id, config().dateTime(order.createdAt), order.customer || "Walk-in guest", items, order.payment || "", order.status, money(order.subtotal), money(order.tax), money(order.total)]);
    });
    ui().downloadCsv(`trippers-history-${dateKey(new Date())}.csv`, rows);
    ui().toast(`Exported ${list.length} transaction${list.length === 1 ? "" : "s"}`);
  }

  function printReceipt(order) {
    const rows = (order.items || []).map((item) => {
      const details = [optionText(item.options), item.notes].filter(Boolean).join(" · ");
      return `<tr><td>${escape(item.name)}${details ? `<br><small>${escape(details)}</small>` : ""}</td><td>${Number(item.quantity) || 1}</td><td>${money(item.price)}</td><td>${money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</td></tr>`;
    }).join("");
    ui().print(`Receipt ${order.id}`, `<div class="print-brand"><div><h1>TRIPPERS COFFEE</h1><p>Good coffee. Good trips. Good memories.</p></div><div><strong>${escape(order.id)}</strong><p class="print-muted">${escape(config().dateTime(order.createdAt))}</p></div></div>
      <h2>Order summary</h2><p>Customer: ${escape(order.customer || "Walk-in guest")} · ${escape(order.payment || "Counter")} · Staff: ${escape(order.placedBy || user?.name || "")}</p>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <p>Subtotal ${money(order.subtotal)} · Tax ${money(order.tax)}</p><p class="print-total">Total: ${money(order.total)}</p>`);
  }

  function dateKey(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  }
})();
