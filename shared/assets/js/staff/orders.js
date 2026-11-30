/* Trippers Coffee - Staff current-order queue and status updates.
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
  let refreshTimer = null;

  window.TrippersPage.start({
    portal: "cashier",
    page: "orders",
    title: "Current orders",
    init: async ({ user: currentUser }) => {
      user = currentUser;
      bindEvents();
      await load();
      window.clearInterval(refreshTimer);
      refreshTimer = window.setInterval(() => load(true), 20000);
    }
  });

  function bindEvents() {
    document.querySelector("#orders-search")?.addEventListener("input", (event) => {
      const input = document.querySelector("#orders-search");
      if (input) input.value = event.target.value;
      render();
    });
    document.querySelector("#status-filter")?.addEventListener("change", render);
    document.querySelector("#channel-filter")?.addEventListener("change", render);
    document.querySelector("#orders-refresh")?.addEventListener("click", () => load(false, true));
    document.querySelector("#orders-table-wrap")?.addEventListener("click", handleTableAction);

    document.querySelectorAll("[data-modal-close]").forEach((button) => {
      button.addEventListener("click", () => ui().closeModal(button.closest(".manage-modal")?.id || "order-detail-modal"));
    });
    document.querySelector("#order-detail-modal")?.addEventListener("click", (event) => {
      if (event.target.id === "order-detail-modal") ui().closeModal("order-detail-modal");
    });
    document.querySelector("#detail-advance")?.addEventListener("click", () => {
      const id = selectedId;
      const order = orders.find((item) => item.id === id);
      const next = order ? nextStatus(order) : null;
      if (id && next) updateStatus(id, next);
    });
    document.querySelector("#detail-cancel")?.addEventListener("click", () => {
      if (selectedId) updateStatus(selectedId, "Cancelled");
    });
    document.querySelector("#detail-print")?.addEventListener("click", () => {
      const order = orders.find((item) => item.id === selectedId);
      if (order) printReceipt(order);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") ui().closeModal("order-detail-modal");
    });
    window.addEventListener("trippers:search", (event) => {
      const input = document.querySelector("#orders-search");
      if (input) input.value = String(event.detail || "");
      render();
    });
  }

  async function load(silent = false, manual = false) {
    try {
      await data().refresh();
    } catch { /* Keep the last known queue visible. */ }
    orders = (data().orders() || [])
      .filter((order) => config().isActive(order.status))
      .slice()
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    render();
    if (manual) ui().toast("Orders refreshed", "info");
    if (!silent && selectedId && !orders.some((order) => order.id === selectedId)) ui().closeModal("order-detail-modal");
  }

  function filteredOrders() {
    const term = String(document.querySelector("#orders-search")?.value || "").trim().toLowerCase();
    const status = document.querySelector("#status-filter")?.value || "";
    const channel = document.querySelector("#channel-filter")?.value || "";
    return orders.filter((order) => {
      const haystack = `${order.id || ""} ${order.customer || ""} ${order.placedBy || ""}`.toLowerCase();
      return (!term || haystack.includes(term)) && (!status || order.status === status) && (!channel || order.channel === channel);
    }).slice().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  }

  function render() {
    const ready = orders.filter((order) => order.status === "Ready for Pickup").length;
    const stats = [
      { label: "Active orders", value: String(orders.length), hint: "In the kitchen or on the way", icon: "◷" },
      { label: "New", value: String(orders.filter((order) => order.status === "New").length), hint: "Waiting to be confirmed", icon: "✦" },
      { label: "Preparing", value: String(orders.filter((order) => order.status === "Preparing").length), hint: "Being made now", icon: "◒" },
      { label: "Ready for pickup", value: String(ready), hint: "Waiting at the counter", icon: "✓" }
    ];
    const statsHost = document.querySelector("#order-stats");
    if (statsHost) {
      statsHost.innerHTML = stats.map((stat) => `<article class="manage-stat"><div><span>${escape(stat.label)}</span><strong>${escape(stat.value)}</strong><small>${escape(stat.hint)}</small></div><b>${stat.icon}</b></article>`).join("");
    }

    const list = filteredOrders();
    const wrap = document.querySelector("#orders-table-wrap");
    const empty = document.querySelector("#orders-empty");
    if (wrap) {
      wrap.hidden = list.length === 0;
      wrap.innerHTML = list.length ? `<table class="table table-hover align-middle manage-table"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th><th>Placed</th><th>Actions</th></tr></thead><tbody id="orders-body">${list.map(row).join("")}</tbody></table>` : "";
    }
    if (empty) {
      empty.hidden = list.length > 0;
      empty.innerHTML = list.length ? "" : ui().emptyState("◷", "No active orders", "New counter and online orders will appear here as they arrive.");
    }
  }

  function row(order) {
    const count = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    const next = nextStatus(order);
    return `<tr>
      <td><strong>${escape(order.id)}</strong><br><small>${escape(order.channel === "pos" ? "In-store" : "Online")}</small></td>
      <td>${escape(order.customer || "Walk-in guest")}<br><small>${escape(order.placedBy || "—")}</small></td>
      <td>${count} item${count === 1 ? "" : "s"}</td>
      <td><strong>${money(order.total)}</strong></td>
      <td>${ui().statusBadge(order.status)}</td>
      <td>${escape(config().dateTime(order.createdAt))}</td>
      <td><div style="display:flex;flex-wrap:wrap;gap:5px">
        <button class="manage-button secondary small" type="button" data-order-view="${escape(order.id)}">View</button>
        ${next ? `<button class="manage-button primary small" type="button" data-order-advance="${escape(order.id)}">${escape(next)}</button>` : ""}
        <button class="manage-button ghost small" type="button" data-order-print="${escape(order.id)}">Receipt</button>
      </div></td>
    </tr>`;
  }

  function handleTableAction(event) {
    const view = event.target.closest("[data-order-view]");
    if (view) {
      openDetail(view.dataset.orderView);
      return;
    }
    const advance = event.target.closest("[data-order-advance]");
    if (advance) {
      const order = orders.find((item) => item.id === advance.dataset.orderAdvance);
      if (order) updateStatus(order.id, nextStatus(order));
      return;
    }
    const print = event.target.closest("[data-order-print]");
    if (print) {
      const order = orders.find((item) => item.id === print.dataset.orderPrint);
      if (order) printReceipt(order);
    }
  }

  function openDetail(id) {
    const order = orders.find((item) => item.id === id);
    if (!order) return;
    selectedId = id;
    const items = (order.items || []).map((item) => {
      const details = [optionText(item.options), item.notes].filter(Boolean).join(" · ");
      return `<tr><td>${escape(item.name)}<br><small>${escape(details || "Standard")}</small></td><td>${Number(item.quantity) || 1}</td><td>${money(item.price)}</td><td>${money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</td></tr>`;
    }).join("");
    const body = document.querySelector("#order-detail-body");
    if (body) {
      body.innerHTML = `<div class="manage-grid two" style="margin-bottom:16px">
        <div><p class="manage-hint">Order number</p><strong>${escape(order.id)}</strong></div>
        <div><p class="manage-hint">Placed</p><strong>${escape(config().dateTime(order.createdAt))}</strong></div>
        <div><p class="manage-hint">Customer</p><strong>${escape(order.customer || "Walk-in guest")}</strong></div>
        <div><p class="manage-hint">Status</p>${ui().statusBadge(order.status)}</div>
        <div><p class="manage-hint">Channel</p><strong>${order.channel === "pos" ? "In-store" : "Online"}</strong></div>
        <div><p class="manage-hint">Payment</p><strong>${escape(order.payment || "—")}</strong></div>
        <div><p class="manage-hint">Fulfillment</p><strong>${escape(order.fulfillment || "Pickup")}</strong></div>
        <div><p class="manage-hint">Placed by</p><strong>${escape(order.placedBy || user?.name || "—")}</strong></div>
      </div>
      ${order.note ? `<p class="manage-hint">Note</p><p>${escape(order.note)}</p>` : ""}
      <div class="table-responsive manage-table-wrap"><table class="table table-hover align-middle manage-table"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th class="cell-right">Line total</th></tr></thead><tbody>${items || `<tr><td colspan="4" class="manage-table-empty">No items recorded.</td></tr>`}</tbody></table></div>
      <div style="margin-top:14px;text-align:right"><p class="manage-hint">Subtotal ${money(order.subtotal)} · Tax ${money(order.tax)} · Delivery ${money(order.deliveryFee)}</p><strong style="font-size:20px;color:var(--gold)">${money(order.total)}</strong></div>`;
    }
    const next = nextStatus(order);
    const advance = document.querySelector("#detail-advance");
    if (advance) {
      advance.hidden = !next;
      advance.textContent = next ? `Advance to ${next}` : "Advance";
    }
    const cancel = document.querySelector("#detail-cancel");
    if (cancel) cancel.hidden = !canCancel(order.status);
    ui().openModal("order-detail-modal");
  }

  function nextStatus(order) {
    if (!order || !config().isActive(order.status)) return null;
    if (order.status === "Ready for Pickup") {
      return order.fulfillment === "Delivery" ? "Out for Delivery" : "Delivered";
    }
    return config().next(order.status);
  }

  function canCancel(status) {
    return ["New", "Confirmed", "Preparing"].includes(status);
  }

  async function updateStatus(id, status) {
    if (!id || !status) return;
    if (status === "Cancelled" && !(await ui().confirmAction(`Cancel ${id}? This cannot be undone.`))) return;
    try {
      await window.TrippersAPI.updateOrderStatus(id, status);
      ui().closeModal("order-detail-modal");
      selectedId = null;
      await load(true);
      ui().toast(`${id} moved to ${status}`, "success");
    } catch (error) {
      ui().toast(error.message || "Could not update the order", "error");
    }
  }

  function printReceipt(order) {
    const rows = (order.items || []).map((item) => {
      const details = [optionText(item.options), item.notes].filter(Boolean).join(" · ");
      return `<tr><td>${escape(item.name)}${details ? `<br><small>${escape(details)}</small>` : ""}</td><td>${Number(item.quantity) || 1}</td><td>${money(item.price)}</td><td>${money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</td></tr>`;
    }).join("");
    ui().print(`Receipt ${order.id}`, `<div class="print-brand"><div><h1>TRIPPERS COFFEE</h1><p>Good coffee. Good trips. Good memories.</p></div><div><strong>${escape(order.id)}</strong><p class="print-muted">${escape(config().dateTime(order.createdAt))}</p></div></div>
      <h2>Order summary</h2><p>Customer: ${escape(order.customer || "Walk-in guest")} · ${order.channel === "pos" ? "In-store" : "Online"} · ${escape(order.status)}</p>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <p>Subtotal ${money(order.subtotal)} · Tax ${money(order.tax)} · Delivery ${money(order.deliveryFee)}</p><p class="print-total">Total: ${money(order.total)}</p>`);
  }
})();
