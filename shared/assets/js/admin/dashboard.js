/* Trippers Coffee - Admin dashboard KPIs, charts, and recent activity.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;

  window.TrippersPage.start({
    portal: "admin",
    page: "dashboard",
    title: "Dashboard",
    init: async ({ user }) => {
      updateGreeting(user);
      A().bindOrderModals();

      document.querySelectorAll("#sales-period [data-period]").forEach((button) => {
        button.addEventListener("click", () => {
          document.querySelectorAll("#sales-period [data-period]").forEach((item) => item.classList.toggle("active", item === button));
          const period = button.dataset.period;
          const custom = document.querySelector("#custom-range");
          if (custom) custom.hidden = period !== "custom";
          if (period !== "custom") loadDashboard(period);
        });
      });
      document.querySelector("#apply-range")?.addEventListener("click", () => {
        const from = document.querySelector("#sales-from")?.value || "";
        const to = document.querySelector("#sales-to")?.value || "";
        if (!from || !to) { U().toast("Choose both a start and an end date.", "error"); return; }
        loadDashboard("custom", from, to);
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
    }
  });

  async function loadDashboard(range, from = "", to = "") {
    const result = await window.TrippersAPI.getDashboard({ range, from, to });
    renderStats(result.stats || {});
    renderSales(result, range);
    renderRecentOrders(result.recentOrders || []);
  }

  function changeText(value) {
    const percent = Number(value);
    if (!Number.isFinite(percent)) return "No prior data";
    const sign = percent > 0 ? "+" : "";
    return `${sign}${percent.toFixed(1)}% vs previous period`;
  }

  function comparison(current, previous) {
    const now = Number(current) || 0;
    const before = Number(previous) || 0;
    return before > 0 ? changeText(((now - before) / before) * 100) : "No prior-period data";
  }

  function renderStats(stats) {
    const cards = [
      { label: "Total Sales", value: String(stats.orders ?? 0), hint: "Paid and completed orders", icon: "receipt", tone: "cream" },
      { label: "Total Income", value: C().money(stats.revenue), hint: "Recognized completed sales", icon: "currency-exchange", tone: "gold" },
      { label: "Total Expenses", value: C().money(stats.expenses), hint: "Recorded business expenses", icon: "wallet2", tone: "orange" },
      { label: "Net Profit", value: C().money(stats.netProfit), hint: "Income less recorded expenses", icon: "graph-up-arrow", tone: Number(stats.netProfit) < 0 ? "alert" : "cream" }
    ];
    A().html("#dashboard-stats", cards.map((card) => `
      <article class="admin-stat-card ${card.tone === "alert" ? "low-stock" : ""}">
        <div class="admin-stat-top"><span class="admin-stat-icon ${card.tone}"><i class="bi bi-${card.icon}" aria-hidden="true"></i></span></div>
        <span class="admin-stat-label">${C().escape(card.label)}</span>
        <strong>${C().escape(card.value)}</strong>
        <small>${C().escape(card.hint)}</small>
      </article>`).join(""));
    const summary = document.querySelector("#dashboard-summary");
    if (summary) {
      summary.textContent = `${C().money(stats.revenue ?? 0)} recognized income from ${stats.orders ?? 0} completed sales, with ${C().money(stats.expenses ?? 0)} recorded expenses.`;
    }
  }

  function renderSales(result, range) {
    const series = result.series || [];
    const labels = { today: "Today", week: "This week", month: "This month", year: "This year", all: "All time", custom: "Custom range" };
    A().text("#sales-heading", labels[range] || "Sales overview");
    A().text("#sales-subtitle", result.from && result.to ? `${C().date(result.from)} - ${C().date(result.to)} | paid completed orders` : "Revenue and order trends from actual paid orders");
    A().html("#sales-chart", salesChartMarkup(series, range, result.bucket || "day"));

    const stats = result.stats || {};
    const growth = stats.growthPercent !== null && stats.growthPercent !== undefined && Number.isFinite(Number(stats.growthPercent))
      ? `${Number(stats.growthPercent) > 0 ? "+" : ""}${Number(stats.growthPercent).toFixed(1)}% vs previous period`
      : "No prior-period sales to compare";
    A().html("#sales-totals", [
      salesMetric("Revenue", C().money(stats.periodRevenue || 0), growth),
      salesMetric("Completed orders", String(stats.periodOrders || 0), "Paid and fulfilled"),
      salesMetric("Average order value", C().money(stats.averageOrderValue || 0), "Revenue divided by completed orders"),
      salesMetric("Sales growth", stats.growthPercent !== null && stats.growthPercent !== undefined && Number.isFinite(Number(stats.growthPercent)) ? `${Number(stats.growthPercent) > 0 ? "+" : ""}${Number(stats.growthPercent).toFixed(1)}%` : "--", "Compared with the previous period")
    ].join(""));
    renderSalesInsights(result.insights || {});
  }

  function salesMetric(label, value, hint) {
    return `<article class="sales-metric"><span>${C().escape(label)}</span><strong>${C().escape(value)}</strong><small>${C().escape(hint)}</small></article>`;
  }

  function salesChartMarkup(series, range, bucket) {
    if (!series.length || !series.some((point) => Number(point.revenue) > 0)) {
      return U().emptyState("-", "No recognized sales in this range", "Paid delivered or completed orders will appear here.");
    }
    const width = 960, height = 250, left = 72, right = 18, top = 18, bottom = 38;
    const plotWidth = width - left - right, plotHeight = height - top - bottom;
    const max = Math.max(...series.map((point) => Number(point.revenue) || 0), 1);
    const coords = series.map((point, index) => ({
      ...point,
      x: left + (series.length === 1 ? plotWidth / 2 : (index / (series.length - 1)) * plotWidth),
      y: top + plotHeight - ((Number(point.revenue) || 0) / max) * plotHeight
    }));
    const path = coords.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
    const area = `${path} L${coords[coords.length - 1].x.toFixed(1)},${(top + plotHeight).toFixed(1)} L${coords[0].x.toFixed(1)},${(top + plotHeight).toFixed(1)} Z`;
    const tickEvery = series.length <= 8 ? 1 : Math.ceil(series.length / 7);
    const grid = [0, .5, 1].map((fraction) => {
      const y = top + plotHeight * fraction;
      return `<g class="sales-chart-grid"><line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}"/><text x="${left - 10}" y="${y + 4}" text-anchor="end">${C().escape(C().money(max * (1 - fraction)))}</text></g>`;
    }).join("");
    const labels = coords.map((point, index) => {
      if (index % tickEvery !== 0 && index !== coords.length - 1) return "";
      return `<text class="sales-chart-label" x="${point.x}" y="${height - 10}" text-anchor="middle">${C().escape(shortSalesLabel(String(point.label), bucket, range))}</text>`;
    }).join("");
    const dots = coords.map((point) => {
      const title = `${String(point.label)} | ${C().money(point.revenue)} | ${Number(point.orders) || 0} completed orders`;
      return `<circle class="sales-chart-point" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="4" tabindex="0" aria-label="${C().escape(title)}"><title>${C().escape(title)}</title></circle>`;
    }).join("");
    return `<div class="sales-chart-wrap"><svg class="sales-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${C().escape(`${range} recognized sales chart`)}" preserveAspectRatio="xMidYMid meet"><title>${C().escape(`${range} sales revenue`)}</title>${grid}<path class="sales-chart-area" d="${area}"/><path class="sales-chart-line" d="${path}"/>${dots}${labels}</svg></div>`;
  }

  function shortSalesLabel(label, bucket, range) {
    if (bucket === "hour") {
      const hour = Number(label.match(/ (\d{2}):/)?.[1]);
      if (!Number.isFinite(hour)) return label;
      return `${hour % 12 || 12}${hour < 12 ? "a" : "p"}`;
    }
    const parts = label.split("-").map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString("en-PH", { month: "short", ...(range === "month" ? {} : { day: "numeric" }) });
    }
    if (parts.length === 2 && parts.every(Number.isFinite)) return new Date(parts[0], parts[1] - 1, 1).toLocaleDateString("en-PH", { month: "short" });
    return label;
  }

  function renderSalesInsights(insights) {
    const best = insights.bestSeller, peakDay = insights.peakDay, peakHour = insights.peakHour;
    const forecast = insights.forecast || {};
    const item = (title, value, note) => `<article class="sales-insight-card"><span>${C().escape(title)}</span><strong>${C().escape(value)}</strong><small>${C().escape(note)}</small></article>`;
    A().html("#sales-insights", [
      item("Best-selling product", best ? best.name : "Not enough sales yet", best ? `${best.quantity} sold | ${C().money(best.revenue)} sales` : "Paid completed product sales will be ranked here."),
      item("Highest sales day", peakDay ? C().date(peakDay.label) : "No sales in range", peakDay ? `${C().money(peakDay.revenue)} | ${peakDay.orders} orders` : "No paid completed orders in this period."),
      item("Peak business hour", peakHour ? peakHour.label : "No sales in range", peakHour ? `${C().money(peakHour.revenue)} | ${peakHour.orders} orders` : "Hourly patterns will appear after paid sales."),
      item("7-day sales forecast", forecast.nextSevenDaysRevenue == null ? "Not available yet" : C().money(forecast.nextSevenDaysRevenue), forecast.averageDailyRevenue == null ? forecast.message : `${C().money(forecast.averageDailyRevenue)} average per day | ${forecast.message}`),
      item("Sales trend", insights.trend || "Not enough historical data", "Current period compared across its first and second half")
    ].join(""));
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
