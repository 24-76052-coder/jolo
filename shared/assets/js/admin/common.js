/* Trippers Coffee - Shared admin helpers for tables, filters, forms, and confirmation dialogs.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const config = () => window.TrippersConfig;
  const ui = () => window.TrippersUI;
  const data = () => window.TrippersData;
  const escape = (value) => config().escape(value);

  function html(selector, markup) {
    const element = document.querySelector(selector);
    if (element) element.innerHTML = markup;
    return element;
  }

  function text(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.textContent = value;
  }

  function on(selector, event, handler) {
    document.querySelector(selector)?.addEventListener(event, handler);
  }

  function orders() {
    return (data().orders() || []).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  function validOrders(list) {
    return (list || []).filter((order) => order.status !== "Cancelled");
  }

  function sum(list, field = "total") {
    return list.reduce((total, order) => total + (Number(order[field]) || 0), 0);
  }

  function inRange(order, days) {
    if (!days) return true;
    const date = new Date(order.createdAt);
    return (Date.now() - date.getTime()) <= days * 24 * 60 * 60 * 1000;
  }

  function lowStock(limit) {
    const products = data().products();
    const inventory = data().inventory();
    const fallback = Number(data().settings().lowStockThreshold) || 8;
    return products.filter((product) => {
      const stock = Number(inventory[product.id] ?? product.stock) || 0;
      const threshold = Number(product.lowStockThreshold) || fallback;
      return stock <= threshold;
    }).map((product) => ({
      ...product,
      currentStock: Number(inventory[product.id] ?? product.stock) || 0
    })).sort((a, b) => a.currentStock - b.currentStock);
  }

  function stats() {
    const all = orders();
    const today = new Date().toISOString().slice(0, 10);
    const todayOrders = all.filter((order) => String(order.createdAt || "").slice(0, 10) === today);
    const revenueOrders = validOrders(all);
    const cashierCount = document.querySelector("[data-cashier-count]")?.dataset.cashierCount;
    return {
      all,
      todayOrders,
      salesToday: sum(validOrders(todayOrders)),
      ordersToday: todayOrders.length,
      revenue: sum(revenueOrders),
      products: data().products().length,
      cashiers: cashierCount === "unavailable" ? null : Number(cashierCount) || 0,
      lowStock: lowStock(),
      active: all.filter((order) => config().isActive(order.status)).length
    };
  }

  function salesByPeriod(list, mode) {
    const buckets = new Map();
    const format = (date) => {
      if (mode === "week") {
        const start = new Date(date);
        start.setDate(start.getDate() - start.getDay());
        return start.toISOString().slice(0, 10);
      }
      if (mode === "month") return date.toISOString().slice(0, 7);
      if (mode === "year") return String(date.getFullYear());
      return date.toISOString().slice(0, 10);
    };
    validOrders(list).forEach((order) => {
      const date = new Date(order.createdAt);
      if (Number.isNaN(date.getTime())) return;
      const key = format(date);
      buckets.set(key, (buckets.get(key) || 0) + (Number(order.total) || 0));
    });
    return [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
  }

  function chartMarkup(points, height = 220) {
    if (!points.length) return ui().emptyState("◷", "No sales yet", "Completed transactions will appear here as they come in.");
    const max = Math.max(...points.map((point) => point[1]), 1);
    const bars = points.map((point, index) => {
      const percent = Math.max(4, Math.round((point[1] / max) * 100));
      return `<div class="chart-column" style="--bar-height:${percent}%;--bar-index:${index}"><span style="height:${percent}%" data-value="${config().money(point[1])}"></span><small>${escape(shortLabel(point[0]))}</small></div>`;
    }).join("");
    return `<div class="admin-sales-chart"><div class="chart-y-labels"><span>${config().money(max)}</span><span>${config().money(max / 2)}</span><span>₱0</span></div><div class="chart-columns">${bars}</div></div>`;
  }

  function shortLabel(label) {
    if (label.length === 10) return new Date(label).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
    if (label.length === 7) return new Date(`${label}-01`).toLocaleDateString("en-PH", { month: "short" });
    return label;
  }

  function productTotals(list) {
    const map = new Map();
    validOrders(list).forEach((order) => {
      (order.items || []).forEach((item) => {
        const key = item.id || item.name;
        const entry = map.get(key) || { name: item.name || key, quantity: 0, revenue: 0 };
        entry.quantity += Number(item.quantity) || 0;
        entry.revenue += (Number(item.price) || 0) * (Number(item.quantity) || 0);
        map.set(key, entry);
      });
    });
    return [...map.values()].sort((a, b) => b.quantity - a.quantity);
  }

  function cashierTotals(list) {
    const map = new Map();
    validOrders(list).forEach((order) => {
      const key = order.cashierId || order.placedBy || "Online";
      const entry = map.get(key) || { name: order.placedBy || "Online", orders: 0, revenue: 0 };
      entry.orders += 1;
      entry.revenue += Number(order.total) || 0;
      map.set(key, entry);
    });
    return [...map.values()].sort((a, b) => b.revenue - a.revenue);
  }

  function orderRow(order, actions = "") {
    const count = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    return `<tr>
      <td><strong>${escape(order.id)}</strong><br><small>${config().dateTime(order.createdAt)}</small></td>
      <td>${escape(order.customer || "Guest")}<br><small>${escape(order.channel === "pos" ? "In-store" : "Online")}</small></td>
      <td>${count} item${count === 1 ? "" : "s"}</td>
      <td><strong>${config().money(order.total)}</strong></td>
      <td>${ui().statusBadge(order.status)}</td>
      <td><div class="cell-actions">${actions}<button class="manage-button secondary small" type="button" data-order-view="${escape(order.id)}">View</button></div></td>
    </tr>`;
  }

  function bindOrderModals() {
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-order-view]");
      if (!button) return;
      const order = orders().find((item) => item.id === button.dataset.orderView);
      if (!order) return;
      const items = (order.items || []).map((item) => `<tr><td>${escape(item.name)}</td><td>${Number(item.quantity) || 1}</td><td>${config().money(item.price)}</td><td>${config().money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</td></tr>`).join("");
      html("#order-detail-body", `
        <div class="manage-grid two" style="margin-bottom:16px">
          <div><p class="manage-hint">Order number</p><strong>${escape(order.id)}</strong></div>
          <div><p class="manage-hint">Placed</p><strong>${config().dateTime(order.createdAt)}</strong></div>
          <div><p class="manage-hint">Customer</p><strong>${escape(order.customer || "Guest")}</strong></div>
          <div><p class="manage-hint">Status</p>${ui().statusBadge(order.status)}</div>
          <div><p class="manage-hint">Channel</p><strong>${order.channel === "pos" ? "In-store" : "Online"}</strong></div>
          <div><p class="manage-hint">Payment</p><strong>${escape(order.payment || "—")}</strong></div>
        </div>
        <div class="table-responsive manage-table-wrap"><table class="table table-hover align-middle manage-table"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th class="cell-right">Line total</th></tr></thead><tbody>${items || `<tr><td colspan="4" class="manage-table-empty">No items recorded.</td></tr>`}</tbody></table></div>
        <div style="margin-top:14px;text-align:right"><p class="manage-hint">Subtotal ${config().money(order.subtotal)} · Tax ${config().money(order.tax)} · Delivery ${config().money(order.deliveryFee)}</p><strong style="font-size:20px;color:var(--gold)">${config().money(order.total)}</strong></div>`);
      ui().openModal("order-detail-modal");
    });
    document.querySelectorAll("[data-modal-close]").forEach((button) => {
      button.addEventListener("click", () => ui().closeModal(button.closest(".manage-modal")?.id || "order-detail-modal"));
    });
  }

  function orderDetailModal() {
    return `<div class="manage-modal" id="order-detail-modal" role="dialog" aria-modal="true" aria-labelledby="order-detail-title" aria-hidden="true">
      <div class="manage-modal-card">
        <div class="manage-modal-head"><h2 id="order-detail-title">Order details</h2><button class="manage-modal-close" type="button" data-modal-close aria-label="Close">×</button></div>
        <div class="manage-modal-body" id="order-detail-body"></div>
        <div class="manage-modal-foot"><button class="manage-button secondary" type="button" data-modal-close>Close</button></div>
      </div>
    </div>`;
  }

  function printableOrder(order) {
    const rows = (order.items || []).map((item) => `<tr><td>${escape(item.name)}</td><td>${item.quantity}</td><td>${config().money(item.price)}</td><td>${config().money(item.price * item.quantity)}</td></tr>`).join("");
    return `<div class="print-brand"><div><h1>TRIPPERS COFFEE</h1><p>Good coffee. Good trips. Good memories.</p></div><div><strong>${escape(order.id)}</strong><p class="print-muted">${config().dateTime(order.createdAt)}</p></div></div>
      <h2>Order summary</h2><p>Customer: ${escape(order.customer || "Guest")} · ${order.channel === "pos" ? "In-store" : "Online"} · ${escape(order.status)}</p>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="print-total">Total: ${config().money(order.total)}</p>`;
  }

  window.TrippersAdmin = {
    html, text, on, orders, validOrders, sum, inRange, lowStock, stats,
    salesByPeriod, chartMarkup, productTotals, cashierTotals, orderRow,
    bindOrderModals, orderDetailModal, printableOrder, escape
  };
})();
