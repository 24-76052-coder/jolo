/* Trippers Coffee - Admin dashboard KPIs, charts, and recent activity.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  let currentRange = "month";
  let loadSequence = 0;

  window.TrippersPage.start({
    portal: "admin",
    page: "dashboard",
    title: "Dashboard",
    init: async ({ user }) => {
      updateGreeting(user);
      A().bindOrderModals();

      document.querySelector("#dashboard-period")?.addEventListener("change", (event) => {
        const range = event.currentTarget.value;
        loadDashboard(range).catch((error) => U().toast(error.message || "Could not update dashboard figures.", "error"));
      });

      window.addEventListener("trippers:search", (event) => {
        const term = String(event.detail || "").toLowerCase();
        ["#recent-orders .admin-recent-order"].forEach((selector) => {
          document.querySelectorAll(selector).forEach((row) => { row.hidden = term !== "" && !row.textContent.toLowerCase().includes(term); });
        });
      });

      try {
        await loadDashboard("month");
      } catch (error) {
        U().toast(error.message || "Could not load dashboard figures.", "error");
      }
      window.setInterval(() => {
        if (document.visibilityState === "hidden") return;
        loadDashboard(currentRange).catch(() => {});
      }, 60000);
    }
  });

  async function loadDashboard(range) {
    currentRange = range;
    const requestSequence = ++loadSequence;
    const result = await window.TrippersAPI.getDashboard({ range });
    if (requestSequence !== loadSequence) return;
    renderStats(result.stats || {}, result.analytics || {}, range);
    renderCircularAnalytics(result.analytics || {});
    renderRecentOrders(result.recentOrders || []);
  }

  function renderCircularAnalytics(data) {
    const inventoryCategories = data.inventoryCategories || [];
    const categoryColors = ["#1b9b5a", "#15804c", "#26b96f", "#3bc982", "#0d6c40", "#64d79a", "#247b55", "#42ad73", "#0b5a37", "#79dfa9", "#319265", "#51c78a", "#176540", "#8be2b3", "#2d8057", "#61bd87"];
    const segments = inventoryCategories.map((row, index) => ({
      label: row.category,
      value: Math.max(0, Number(row.quantity) || 0),
      color: categoryColors[index] || `hsl(${137 + (index * 23 % 44)} ${42 + (index * 7 % 24)}% ${34 + (index * 11 % 25)}%)`
    }));
    const total = segments.reduce((sum, item) => sum + item.value, 0);
    A().html("#dashboard-rings", inventoryCategoryCard(segments, total));
  }

  function inventoryCategoryCard(segments, total) {
    if (!total) {
      return `<article class="dashboard-ring-card dashboard-category-ring-card"><div class="dashboard-ring-card-head"><span>Inventory by category</span><i class="bi bi-box-seam" aria-hidden="true"></i></div><div class="dashboard-inventory-empty"><span class="bi bi-inboxes" aria-hidden="true"></span><strong>No stock on hand yet</strong><small>Inventory quantities will appear here after products are stocked.</small></div></article>`;
    }
    return donutCard("Inventory by category", total.toLocaleString("en-PH"), "stock units", segments);
  }

  function donutCard(title, center, sublabel, segments) {
    const total = segments.reduce((sum, item) => sum + item.value, 0);
    const circumference = 2 * Math.PI * 39;
    let offset = 0;
    const arcs = segments.map((item) => {
      const length = item.value / total * circumference;
      const percent = Math.round(item.value / total * 100);
      const tip = `${item.label}: ${item.value.toLocaleString("en-PH")} units (${percent}%)`;
      const dash = `${Math.max(0, length - 2).toFixed(2)} ${(circumference - Math.max(0, length - 2)).toFixed(2)}`;
      const arc = `<circle cx="50" cy="50" r="39" fill="none" stroke="${item.color}" stroke-width="16" style="--arc-dash:${dash};stroke-dasharray:0 ${circumference.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"><title>${C().escape(tip)}</title></circle>`;
      offset += length;
      return arc;
    }).join("");
    const legend = segments.map((item) => {
      const percent = Math.round(item.value / total * 100);
      const displayValue = item.value.toLocaleString("en-PH");
      const tip = `${item.label}: ${displayValue} units (${percent}%)`;
      return `<div class="dashboard-ring-legend-row" title="${C().escape(tip)}"><i style="--legend-color:${item.color}"></i><span>${C().escape(item.label)}</span><strong>${C().escape(displayValue)}</strong><small>${percent}%</small></div>`;
    }).join("");
    const label = `${title}: ${segments.map((item) => `${item.label} ${item.value} units`).join(", ")}`;
    return `<article class="dashboard-ring-card dashboard-category-ring-card"><div class="dashboard-ring-card-head"><span>${C().escape(title)}</span><i class="bi bi-pie-chart" aria-hidden="true"></i></div><div class="dashboard-donut" role="img" aria-label="${C().escape(label)}"><svg viewBox="0 0 100 100" aria-hidden="true">${arcs}</svg><div><strong>${C().escape(center)}</strong><small>${C().escape(sublabel)}</small></div></div><div class="dashboard-ring-legend">${legend}</div></article>`;
  }

  function renderStats(stats, analytics, range) {
    const periodLabels = { today: "Today", week: "This week", month: "This month", year: "This year" };
    A().text("#dashboard-period-heading", periodLabels[range] || "This month");
    const cards = [
      { label: "Completed Orders", value: String(stats.periodOrders ?? 0), hint: "Paid completed sales", icon: "receipt", tone: "cream" },
      { label: "Revenue", value: C().money(stats.periodRevenue ?? 0), hint: "From completed sales", icon: "currency-exchange", tone: "gold" },
      { label: "Expenses", value: C().money(analytics.expenses ?? 0), hint: "Recorded in this period", icon: "wallet2", tone: "orange" },
      { label: "Net Profit", value: C().money(analytics.netProfit ?? 0), hint: "Revenue less expenses", icon: "graph-up-arrow", tone: Number(analytics.netProfit) < 0 ? "alert" : "cream" }
    ];
    A().html("#dashboard-stats", cards.map((card) => `
      <article class="admin-stat-card ${card.tone === "alert" ? "low-stock" : ""}">
        <div class="admin-stat-top"><span class="admin-stat-icon ${card.tone}"><i class="bi bi-${card.icon}" aria-hidden="true"></i></span></div>
        <span class="admin-stat-label">${C().escape(card.label)}</span>
        <strong>${C().escape(card.value)}</strong>
        <small>${C().escape(card.hint)}</small>
      </article>`).join(""));
  }
  function renderRecentOrders(orders) {
    A().html("#recent-orders", orders.length ? orders.map((order) => `
      <div class="admin-recent-order">
        <span class="admin-order-icon">${order.channel === "pos" ? "▣" : "◷"}</span>
        <div class="admin-order-copy"><strong>${C().escape(order.id)}</strong><span>${C().escape(order.customer || "Guest")} · ${C().dateTime(order.createdAt)}</span></div>
        <div class="admin-order-price">${C().money(order.total)}<small>${U().statusBadge(order.status)}</small></div>
        <button class="admin-text-button" type="button" data-order-view="${C().escape(order.id)}">View details</button>
      </div>`).join("") : U().emptyState("◷", "No orders yet", "New online and in-store orders will show up here."));
    A().bindOrderModals();
  }

  function renderActivities(logs) {
    A().html("#recent-activities", logs.length ? logs.map((log) => `
      <div class="dashboard-activity-item">
        <span class="admin-order-icon"><i class="bi bi-${activityIcon(log.action)}" aria-hidden="true"></i></span>
        <div class="admin-order-copy"><strong>${C().escape(String(log.action || "activity").replace(/\./g, " "))}</strong><span>${C().escape(log.actor || log.role || "System")} · ${C().escape(log.detail || log.target || "")}</span></div>
        <small>${C().dateTime(log.at)}</small>
      </div>`).join("") : U().emptyState("◷", "No activity recorded yet", "Store actions will be logged here."));
  }

  function activityIcon(action) {
    const text = String(action || "");
    if (text.startsWith("order")) return "receipt";
    if (text.startsWith("inventory") || text.startsWith("stock")) return "boxes";
    if (text.startsWith("product") || text.startsWith("category")) return "cup-hot";
    if (text.startsWith("auth")) return "person-badge";
    return "clock-history";
  }

  function renderBestSellers(products) {
    const max = Math.max(...products.map((product) => Number(product.quantity) || 0), 1);
    A().html("#best-sellers", products.length ? products.map((product) => `
      <div class="manage-bar-row">
        <span class="best-seller-product">
          ${product.image ? `<img src="${C().escape(product.image)}" alt="" class="admin-product-thumb-img">` : `<span class="stock-watch-icon">☕</span>`}
          ${C().escape(product.name)}
        </span>
        <div class="manage-bar-track"><div class="manage-bar-fill" style="width:${Math.round((Number(product.quantity) / max) * 100)}%"></div></div>
        <span>${Number(product.quantity)} sold · ${C().money(product.revenue)}</span>
      </div>`).join("") : U().emptyState("★", "No best sellers yet", "Product sales will be ranked here after the first orders."));
  }

  function renderLowStock(products) {
    A().html("#stock-watch", products.length ? products.map((product) => `
      <div class="stock-watch-item">
        <span class="stock-watch-icon">☕</span>
        <div class="stock-watch-copy"><strong>${C().escape(product.name)}</strong><small>${product.stock} left · threshold ${product.threshold}</small></div>
        <span class="manage-pill bad">${C().escape(product.status)}</span>
        <a class="admin-text-button" href="admin/inventory/">Restock</a>
      </div>`).join("") : U().emptyState("✓", "Stock looks healthy", "Every active product is above its low-stock threshold."));
  }

  function renderPaymentBreakdown(rows) {
    if (!rows.length) {
      A().html("#payment-breakdown", U().emptyState("P", "No payments yet", "Completed orders will be grouped here by payment method."));
      return;
    }
    const max = Math.max(...rows.map((row) => Number(row.revenue) || 0), 1);
    A().html("#payment-breakdown", rows.map((row) => {
      const amount = Number(row.revenue) || 0;
      return `<div class="admin-payment-row"><div><strong>${C().escape(row.method)}</strong><span>${C().money(amount)} · ${row.orders} order${row.orders === 1 ? "" : "s"}</span></div><div class="admin-payment-track"><i style="width:${Math.round(amount / max * 100)}%"></i></div></div>`;
    }).join(""));
  }

  function renderCategoryMix(rows) {
    if (!rows.length) {
      A().html("#category-donut", U().emptyState("◔", "No category data", "Category mix appears after your first sales."));
      return;
    }
    const total = rows.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0) || 1;
    const legend = rows.slice(0, 5).map((row, index) => `<div><i style="background:${["#DFA52E", "#C96B2C", "#B8895B", "#7FAE86", "#94765C"][index]}"></i><span>${C().escape(row.category)}</span><strong style="margin-left:auto">${Math.round((Number(row.quantity) / total) * 100)}%</strong></div>`).join("");
    A().html("#category-donut", `<div class="manage-donut-ring" aria-label="Sales by category"></div><div class="manage-donut-legend">${legend}</div>`);
  }

  function updateGreeting(user) {
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const nameParts = String(user?.name || "Admin").trim().split(/\s+/).filter(Boolean);
    const firstName = nameParts[0]?.toLowerCase() === "trippers" && nameParts.length > 1
      ? nameParts.slice(1).join(" ")
      : nameParts[0] || "Admin";
    const target = document.querySelector("#dashboard-greeting");
    if (target) target.textContent = `${greeting}, ${firstName}.`;
    const date = document.querySelector("#dashboard-date");
    if (date) date.textContent = new Intl.DateTimeFormat("en-PH", { weekday: "long", month: "long", day: "numeric" }).format(new Date()).toUpperCase();
    const zone = document.querySelector("#dashboard-timezone");
    if (zone) {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Local";
      zone.textContent = `LIVE · ${timeZone.replace(/_/g, " ")}`;
    }
    const tick = () => {
      const clock = document.querySelector("#dashboard-clock");
      if (clock) clock.textContent = new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit", second: "2-digit" }).format(new Date());
    };
    tick();
    window.setInterval(tick, 1000);
  }
})();
