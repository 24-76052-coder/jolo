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
    return {
      all,
      todayOrders,
      salesToday: sum(validOrders(todayOrders)),
      ordersToday: todayOrders.length,
      revenue: sum(revenueOrders),
      products: data().products().length,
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

  function orderRow(order, actions = "") {
    const count = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    const pendingReview = order.channel === "online" && order.status === "New";
    return `<tr>
      <td><strong>${escape(order.id)}</strong><br><small>${config().dateTime(order.createdAt)}</small></td>
      <td>${escape(order.customer || "Guest")}<br><small>${escape(order.channel === "pos" ? "In-store" : "Online")}</small></td>
      <td>${count} item${count === 1 ? "" : "s"}</td>
      <td><strong>${config().money(order.total)}</strong><br><small class="order-payment-mini ${String(order.paymentStatus || "pending").toLowerCase() === "paid" ? "is-paid" : "is-pending"}">${escape(order.paymentStatus || "Pending")}</small></td>
      <td>${ui().statusBadge(pendingReview ? "Pending" : order.status)}</td>
      <td><div class="cell-actions">${actions}<button class="manage-button ${pendingReview ? "primary" : "secondary"} small" type="button" data-order-view="${escape(order.id)}">${pendingReview ? "Review order" : "View"}</button></div></td>
    </tr>`;
  }

  function bindOrderModals() {
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-order-view]");
      if (!button) return;
      const order = orders().find((item) => item.id === button.dataset.orderView);
      if (!order) return;
      const items = (order.items || []).map((item) => {
        const optionValues = Array.isArray(item.options) ? item.options : Object.values(item.options || {});
        const options = optionValues.map((option) => typeof option === "object" ? option?.label : option).filter(Boolean).join(", ");
        const details = [options, item.notes].filter(Boolean).join(" · ");
        return `<tr><td>${escape(item.name)}${details ? `<br><small>${escape(details)}</small>` : ""}</td><td>${Number(item.quantity) || 1}</td><td>${config().money(item.price)}</td><td>${config().money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</td></tr>`;
      }).join("");
      const pendingReview = order.channel === "online" && order.status === "New";
      text("#order-detail-title", pendingReview ? `Review order ${order.id}` : "Order details");
      const itemCount = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
      html("#order-detail-body", `
        <div class="order-review-overview">
          <div><span>Order number</span><strong>${escape(order.id)}</strong></div>
          <div><span>Placed</span><strong>${config().dateTime(order.createdAt)}</strong></div>
          <div><span>Status</span>${ui().statusBadge(pendingReview ? "Pending review" : order.status)}</div>
        </div>
        <section class="order-review-section">
          <div class="order-review-section-head"><span>1</span><div><h3>Customer details</h3><p>Contact information provided with this order.</p></div></div>
          <div class="order-review-grid">
            <div><span>Customer</span><strong>${escape(order.customer || "Guest")}</strong></div>
            <div><span>Email</span><strong>${escape(order.customerEmail || "Not provided")}</strong></div>
            <div><span>Phone</span><strong>${escape(order.customerPhone || "Not provided")}</strong></div>
            <div><span>Channel</span><strong>${order.channel === "pos" ? "In-store" : "Website order"}</strong></div>
          </div>
        </section>
        <section class="order-review-section">
          <div class="order-review-section-head"><span>2</span><div><h3>Items <small>${itemCount} total</small></h3><p>Check quantities, options, and special instructions.</p></div></div>
          <div class="table-responsive"><table class="table align-middle order-review-items"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th class="text-end">Total</th></tr></thead><tbody>${items || `<tr><td colspan="4" class="manage-table-empty">No items recorded.</td></tr>`}</tbody></table></div>
        </section>
        <section class="order-review-section">
          <div class="order-review-section-head"><span>3</span><div><h3>Pickup or delivery</h3><p>Confirm how the customer will receive the order.</p></div></div>
          <div class="order-review-grid">
            <div><span>Fulfillment</span><strong>${escape(order.fulfillment || "Pickup")}</strong></div>
            ${order.fulfillment === "Delivery" ? `<div class="order-review-wide"><span>Delivery address</span><strong>${escape(order.address || "Not provided")}</strong></div>` : `<div><span>Pickup location</span><strong>Trippers Coffee</strong></div>`}
          </div>
          ${order.note ? `<div class="order-review-customer-note"><span>Customer note</span><p>${escape(order.note)}</p></div>` : ""}
        </section>
        <section class="order-review-section">
          <div class="order-review-section-head"><span>4</span><div><h3>Payment</h3><p>Check the method and whether payment has been received.</p></div></div>
          <div class="order-review-grid">
            <div><span>Method</span><strong>${escape(order.payment || "Not selected")}</strong></div>
            <div><span>Payment status</span><strong class="order-review-payment ${String(order.paymentStatus || "pending").toLowerCase() === "paid" ? "is-paid" : "is-pending"}">${escape(order.paymentStatus || "Pending")}</strong></div>
          </div>
          <div class="d-flex flex-wrap gap-2 mt-3">
            <a class="btn manage-button secondary small" href="admin/payments/?order=${encodeURIComponent(order.id)}"><i class="bi bi-credit-card" aria-hidden="true"></i> Manage payment</a>
            <span class="manage-hint align-self-center">Record a manual payment, verify an online payment, or issue a refund.</span>
          </div>
        </section>
        <section class="order-review-section">
          <div class="order-review-section-head"><span>5</span><div><h3>Status history</h3><p>Every status change recorded for this order.</p></div></div>
          <div id="order-history-body" class="manage-hint">Loading status history…</div>
        </section>
        ${pendingReview ? `<div class="order-review-note"><strong>Before you accept</strong><span>Check the customer contact details, items, and pickup or delivery information. If a paid order is rejected, record the refund in Payments.</span></div>` : ""}
        <section class="order-review-totals" aria-label="Order total breakdown">
          <div><span>Subtotal</span><strong>${config().money(order.subtotal)}</strong></div>
          <div><span>Tax</span><strong>${config().money(order.tax)}</strong></div>
          <div><span>Delivery</span><strong>${config().money(order.deliveryFee)}</strong></div>
          <div class="order-review-grand-total"><span>Order total</span><strong>${config().money(order.total)}</strong></div>
        </section>`);
      ui().openModal("order-detail-modal");
      loadOrderHistory(order.id);
    });
    document.querySelectorAll("[data-modal-close]").forEach((button) => {
      button.addEventListener("click", () => ui().closeModal(button.closest(".manage-modal")?.id || "order-detail-modal"));
    });
  }

  async function loadOrderHistory(orderId) {
    const host = document.querySelector("#order-history-body");
    if (!host) return;
    try {
      const result = await window.TrippersAPI.getOrderHistory(orderId);
      const history = result.history || [];
      host.className = "";
      host.innerHTML = history.length ? `
        <div class="table-responsive manage-table-wrap"><table class="table table-hover align-middle manage-table"><thead><tr><th>When</th><th>New status</th><th>Previous</th><th>Note</th><th>Changed by</th></tr></thead><tbody>
          ${history.map((entry) => `<tr><td>${config().dateTime(entry.at)}</td><td>${ui().statusBadge(entry.newStatus)}</td><td>${escape(entry.oldStatus || "—")}</td><td>${escape(entry.note || "—")}</td><td>${escape(entry.changedBy || "System")}</td></tr>`).join("")}
        </tbody></table></div>` : `<p class="manage-hint mb-0">No status changes recorded yet.</p>`;
    } catch (error) {
      host.className = "manage-hint";
      host.textContent = error.message || "Could not load status history.";
    }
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
    return `${ui().receiptHeader(order.id, config().dateTime(order.createdAt))}
      <h2>Order summary</h2><p>Customer: ${escape(order.customer || "Guest")} · ${order.channel === "pos" ? "In-store" : "Online"} · ${escape(order.status)}</p>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="print-total">Total: ${config().money(order.total)}</p>`;
  }

  window.TrippersAdmin = {
    html, text, on, orders, validOrders, sum, inRange, lowStock, stats,
    salesByPeriod, chartMarkup, productTotals, orderRow,
    bindOrderModals, orderDetailModal, printableOrder, escape
  };
})();
