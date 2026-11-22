(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;

  window.TrippersPage.start({
    portal: "admin",
    page: "dashboard",
    title: "Dashboard",
    init: async () => {
      let cashiers = 0;
      try {
        const result = await window.TrippersAPI.getUsers();
        cashiers = result.users.filter((user) => user.role === "cashier").length;
      } catch { /* Keep the dashboard usable if the request fails. */ }
      const holder = document.createElement("span");
      holder.dataset.cashierCount = String(cashiers);
      holder.hidden = true;
      document.body.appendChild(holder);

      render();
      renderSales("week");

      document.querySelectorAll("#sales-period [data-period]").forEach((button) => {
        button.addEventListener("click", () => {
          document.querySelectorAll("#sales-period [data-period]").forEach((item) => item.classList.toggle("active", item === button));
          renderSales(button.dataset.period);
        });
      });
      A().bindOrderModals();

      window.addEventListener("trippers:search", (event) => {
        const term = event.detail.toLowerCase();
        document.querySelectorAll("#recent-orders .admin-recent-order").forEach((row) => {
          row.hidden = !row.textContent.toLowerCase().includes(term);
        });
      });
    }
  });

  function render() {
    const stats = A().stats();
    A().html("#dashboard-stats", `
      <article class="admin-stat-card"><div><span>TOTAL SALES TODAY</span><strong>${C().money(stats.salesToday)}</strong><small>Completed transactions</small></div><b>₱</b></article>
      <article class="admin-stat-card"><div><span>TOTAL ORDERS TODAY</span><strong>${stats.ordersToday}</strong><small>${stats.active} active right now</small></div><b>◷</b></article>
      <article class="admin-stat-card"><div><span>TOTAL REVENUE</span><strong>${C().money(stats.revenue)}</strong><small>All-time recorded sales</small></div><b>↗</b></article>
      <article class="admin-stat-card"><div><span>PRODUCTS</span><strong>${stats.products}</strong><small>Live shared catalog</small></div><b>▣</b></article>
      <article class="admin-stat-card"><div><span>CASHIERS</span><strong>${stats.cashiers}</strong><small>Registered team members</small></div><b>◎</b></article>
      <article class="admin-stat-card ${stats.lowStock.length ? "low-stock" : ""}"><div><span>LOW STOCK ALERTS</span><strong>${stats.lowStock.length}</strong><small>${stats.lowStock.length ? "Needs restocking" : "All items healthy"}</small></div><b>!</b></article>`);

    A().html("#recent-orders", stats.all.length ? stats.all.slice(0, 6).map((order) => `
      <div class="admin-recent-order">
        <span class="admin-order-icon">${order.channel === "pos" ? "▣" : "◷"}</span>
        <div class="admin-order-copy"><strong>${C().escape(order.id)}</strong><span>${C().escape(order.customer || "Guest")} · ${C().dateTime(order.createdAt)}</span></div>
        <div class="admin-order-price">${C().money(order.total)}<small>${U().statusBadge(order.status)}</small></div>
        <button class="admin-text-button" type="button" data-order-view="${C().escape(order.id)}">View</button>
      </div>`).join("") : U().emptyState("◷", "No orders yet", "New online and in-store orders will show up here."));

    A().html("#stock-watch", stats.lowStock.length ? stats.lowStock.slice(0, 6).map((product) => `
      <div class="stock-watch-item">
        <span class="stock-watch-icon">${product.emoji || "☕"}</span>
        <div class="stock-watch-copy"><strong>${C().escape(product.name)}</strong><small>${product.currentStock} left · threshold ${product.lowStockThreshold || 8}</small></div>
        <span class="manage-pill bad">${product.currentStock === 0 ? "Out" : "Low"}</span>
      </div>`).join("") : U().emptyState("✓", "Stock looks healthy", "Every product is above its low-stock threshold."));

    const products = A().productTotals(stats.all).slice(0, 6);
    const max = Math.max(...products.map((product) => product.quantity), 1);
    A().html("#best-sellers", products.length ? products.map((product) => `
      <div class="manage-bar-row"><span>${C().escape(product.name)}</span><div class="manage-bar-track"><div class="manage-bar-fill" style="width:${Math.round((product.quantity / max) * 100)}%"></div></div><span>${product.quantity}</span></div>`).join("") : U().emptyState("★", "No best sellers yet", "Product sales will be ranked here after the first orders."));

    const byCategory = new Map();
    A().validOrders(stats.all).forEach((order) => {
      (order.items || []).forEach((item) => {
        const product = window.TrippersData.products().find((entry) => entry.id === item.id);
        const category = product?.category || "Other";
        byCategory.set(category, (byCategory.get(category) || 0) + (Number(item.quantity) || 0));
      });
    });
    const total = [...byCategory.values()].reduce((sum, value) => sum + value, 0) || 1;
    const legend = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([name, value], index) => `<div><i style="background:${["#e1a52e", "#c46f45", "#8b6fc0", "#6b9f84", "#7c6a56"][index]}"></i><span>${C().escape(name)}</span><strong style="margin-left:auto">${Math.round((value / total) * 100)}%</strong></div>`).join("");
    A().html("#category-donut", byCategory.size ? `<div class="manage-donut-ring" aria-label="Sales by category"></div><div class="manage-donut-legend">${legend}</div>` : U().emptyState("◔", "No category data", "Category mix appears after your first sales."));
  }

  function renderSales(period) {
    const points = A().salesByPeriod(A().orders(), period === "day" ? "day" : period === "month" ? "month" : "week");
    const visible = period === "day" ? points.slice(-7) : points;
    A().text("#sales-heading", period === "day" ? "Last 7 days" : period === "month" ? "Monthly performance" : "Weekly performance");
    A().html("#sales-chart", A().chartMarkup(visible));
  }
})();
