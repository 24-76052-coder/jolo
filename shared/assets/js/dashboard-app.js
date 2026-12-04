/* Trippers Coffee - administrator dashboard application.
   Renders KPIs, charts, payment mix, product analytics, inventory alerts,
   a searchable/paginated transaction table, and the reports preview.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const A = () => window.TrippersAPI;
  const D = () => window.TrippersData;

  const PORTAL = "admin";
  const INVENTORY_HREF = "admin/inventory/";
  const ORDERS_HREF = "admin/orders/";
  const PRODUCTS_HREF = "admin/products/";

  const PAYMENT_COLORS = {
    Cash: "#E5A526",
    GCash: "#A9796B",
    Maya: "#E8CFA3",
    Card: "#F2E4C9"
  };
  const PAYMENT_ICONS = {
    Cash: "cash-stack",
    GCash: "phone",
    Maya: "wallet2",
    Card: "credit-card"
  };
  const CATEGORY_COLORS = ["#E5A526", "#C98B50", "#8FA97E", "#C98474", "#A98BB5", "#7FA7B8", "#D6B26A", "#9C7A63"];

  const state = {
    range: "year",
    from: "",
    to: "",
    search: "",
    page: 1,
    perPage: 8,
    data: null,
    loading: false,
    sequence: 0
  };

  const q = (selector, root = document) => root.querySelector(selector);
  const qa = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const html = (selector, markup) => { const el = q(selector); if (el) el.innerHTML = markup; return el; };
  const text = (selector, value) => { const el = q(selector); if (el) el.textContent = value; return el; };
  const escape = (value) => C().escape(value);

  window.TrippersPage.start({
    portal: PORTAL,
    page: "dashboard",
    title: "Dashboard",
    init: async ({ user }) => {
      applyGreeting(user);
      bindEvents();
      try {
        await loadDashboard();
      } catch (error) {
        U().toast(error.message || "Could not load dashboard figures.", "error");
      }
      window.setInterval(() => {
        if (document.visibilityState === "hidden") return;
        loadDashboard({ silent: true }).catch(() => {});
      }, 60000);
    }
  });

  // ---------------------------------------------------------------- loading
  async function loadDashboard(options = {}) {
    const request = ++state.sequence;
    state.loading = true;
    setBusy(true);
    const params = { range: state.range, page: state.page, per_page: state.perPage, search: state.search };
    if (state.range === "custom") { params.from = state.from; params.to = state.to; }
    try {
      const data = await A().getDashboard(params);
      if (request !== state.sequence) return;
      state.data = data;
      if (data.pagination) state.page = Number(data.pagination.page) || state.page;
      if (options.tableOnly) renderTable(data);
      else renderAll(data);
      if (!options.silent && !options.tableOnly) {
        // Keep the first paint quiet; manual refreshes announce themselves.
      }
    } finally {
      if (request === state.sequence) { state.loading = false; setBusy(false); }
    }
  }

  function setBusy(busy) {
    const main = q(".dashboard-main, .main-content");
    if (main) main.setAttribute("aria-busy", String(busy));
    document.body.classList.toggle("dashboard-busy", busy);
    const refresh = q("#dashboard-refresh");
    if (refresh) {
      refresh.disabled = busy;
      const icon = refresh.querySelector("i");
      if (icon) icon.className = busy ? "bi bi-arrow-repeat spin" : "bi bi-arrow-clockwise";
    }
  }

  function renderAll(data) {
    updateRangeButtons();
    updatePeriodHeading(data);
    renderStats(data);
    renderChart(data);
    renderSalesFoot(data);
    renderPaymentBreakdown(data);
    renderBestSellers(data);
    renderCategorySales(data);
    renderInventory(data);
    renderLowStock(data);
    renderPopular(data);
    renderTable(data);
    renderPreview(data);
  }

  // ---------------------------------------------------------------- events
  function bindEvents() {
    qa("[data-dash-range]").forEach((button) => {
      button.addEventListener("click", () => {
        const range = button.dataset.dashRange;
        if (range === "custom") {
          const panel = q("#dashboard-custom-range");
          if (panel) { panel.hidden = false; q("#dashboard-from")?.focus(); }
          return;
        }
        state.range = range;
        state.page = 1;
        q("#dashboard-custom-range") && (q("#dashboard-custom-range").hidden = true);
        updateRangeButtons();
        loadDashboard().catch((error) => U().toast(error.message || "Could not update the report.", "error"));
      });
    });

    q("#dashboard-apply-range")?.addEventListener("click", () => {
      const from = q("#dashboard-from")?.value || "";
      const to = q("#dashboard-to")?.value || "";
      if (!from || !to) { U().toast("Choose both a start and end date.", "error"); return; }
      if (from > to) { U().toast("The start date must come before the end date.", "error"); return; }
      state.range = "custom";
      state.from = from;
      state.to = to;
      state.page = 1;
      q("#dashboard-custom-range").hidden = true;
      updateRangeButtons();
      loadDashboard().catch((error) => U().toast(error.message || "Could not load that date range.", "error"));
    });

    q("#dashboard-cancel-range")?.addEventListener("click", () => {
      q("#dashboard-custom-range").hidden = true;
      updateRangeButtons();
    });

    q("#dashboard-refresh")?.addEventListener("click", () => {
      loadDashboard({ silent: true })
        .then(() => U().toast("Dashboard refreshed.", "success"))
        .catch((error) => U().toast(error.message || "Could not refresh the dashboard.", "error"));
    });

    const search = q("#dashboard-search");
    const runSearch = C().debounce(() => {
      state.search = (q("#dashboard-search")?.value || "").trim();
      state.page = 1;
      loadDashboard({ tableOnly: true }).catch((error) => U().toast(error.message || "Could not search transactions.", "error"));
    }, 280);
    if (search) {
      search.addEventListener("input", runSearch);
      search.addEventListener("keydown", (event) => {
        if (event.key === "Enter") { event.preventDefault(); runSearch(); }
      });
    }

    q("#dashboard-pagination")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-dash-page]");
      if (!button || button.disabled) return;
      const page = Number(button.dataset.dashPage);
      if (!page || page === state.page) return;
      state.page = page;
      loadDashboard({ tableOnly: true }).catch((error) => U().toast(error.message || "Could not load that page.", "error"));
    });

    q("#recent-orders")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-order-view]");
      if (button) openOrderDetails(button.dataset.orderView);
    });

    q("#dashboard-export")?.addEventListener("click", exportTransactions);

    document.addEventListener("click", (event) => {
      const close = event.target.closest("[data-modal-close]");
      if (close) U().closeModal(close.closest(".manage-modal")?.id || "order-detail-modal");
    });

    window.addEventListener("trippers:search", (event) => {
      const term = String(event.detail || "");
      const input = q("#dashboard-search");
      if (input && input.value !== term) input.value = term;
      runSearch();
    });
  }

  function updateRangeButtons() {
    qa("[data-dash-range]").forEach((button) => {
      const active = button.dataset.dashRange === state.range;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function updatePeriodHeading(data) {
    const labels = { today: "Today", week: "This week", month: "This month", year: "This year", all: "All time", custom: "Custom range" };
    text("#dashboard-period-heading", labels[data.range] || "This month");
    const from = data.from ? C().date(data.from) : "";
    const to = data.to ? C().date(data.to) : "";
    text("#dashboard-sales-range", from && to ? `${from} – ${to}` : "Paid completed orders");
  }

  // ---------------------------------------------------------------- KPIs
  function renderStats(data) {
    const s = data.stats || {};
    const cards = adminCards(s, data);
    html("#dashboard-stats", cards.map((card, index) => kpiCard(card, index)).join(""));
  }

  function adminCards(s, data) {
    const series = Array.isArray(data.series) ? data.series : [];
    const revenueSpark = series.map((point) => Number(point.revenue) || 0);
    const orderSpark = series.map((point) => Number(point.orders) || 0);
    const growth = s.growthPercent === null || s.growthPercent === undefined ? null : Number(s.growthPercent);
    const margin = Number(s.totalIncome) > 0 ? (Number(s.netProfit) / Number(s.totalIncome)) * 100 : null;
    const growthTone = growth === null ? "neutral" : growth >= 0 ? "up" : "down";
    const marginTone = margin === null ? "neutral" : margin >= 0 ? "up" : "down";
    return [
      { label: "Order Value", value: C().money(s.totalSales || 0), hint: "All-time value of orders not cancelled", icon: "receipt-cutoff", tone: "gold", spark: revenueSpark, sparkTone: "gold", delta: growth === null ? "" : `${growth >= 0 ? "+" : ""}${formatNumber(growth)}%`, deltaLabel: "period trend", deltaTone: growthTone },
      { label: "Paid Income", value: C().money(s.totalIncome || 0), hint: "All-time paid, completed sales", icon: "cash-stack", tone: "gold", spark: revenueSpark, sparkTone: "gold" },
      { label: "Expenses", value: C().money(s.totalExpenses || 0), hint: "All-time recorded business expenses", icon: "wallet2", tone: "caramel" },
      { label: "Net Profit", value: C().money(s.netProfit || 0), hint: "Paid income minus expenses", icon: "graph-up-arrow", tone: Number(s.netProfit) < 0 ? "alert" : "green", spark: revenueSpark, sparkTone: Number(s.netProfit) < 0 ? "red" : "gold", delta: margin === null ? "" : `${formatNumber(margin)}%`, deltaLabel: "profit margin", deltaTone: marginTone },
      { label: "Active Products", value: formatNumber(s.totalProducts), hint: "Items currently on the menu", icon: "cup-hot", tone: "cream" },
      { label: "Stock Value", value: C().money(s.inventoryValue || 0), hint: "Cost of active stock on hand", icon: "boxes", tone: "caramel" },
      { label: "Orders", value: formatNumber(s.totalOrders), hint: "All-time order records", icon: "bag-check", tone: "cream", spark: orderSpark, sparkTone: "gold", delta: `${formatNumber(s.periodOrders)}`, deltaLabel: "paid this period", deltaTone: "neutral" },
      { label: "Customers", value: formatNumber(s.totalCustomers), hint: "Registered customer accounts", icon: "people", tone: "cream" }
    ];
  }

  function kpiCard(card, index) {
    const spark = card.spark && card.spark.length > 1
      ? `<span class="ref-kpi-spark" aria-hidden="true">${sparkline(card.spark, card.sparkTone, index)}</span>`
      : `<span class="ref-kpi-watermark" aria-hidden="true"><i class="bi bi-${card.icon}"></i></span>`;
    const delta = card.delta
      ? `<p class="ref-kpi-delta ${escape(card.deltaTone || "up")}"><i class="bi bi-arrow-${card.deltaTone === "down" ? "down-right" : card.deltaTone === "neutral" ? "right" : "up-right"}" aria-hidden="true"></i><b>${escape(card.delta)}</b><span>${escape(card.deltaLabel || "")}</span></p>`
      : `<p class="dash-kpi-hint">${escape(card.hint)}</p>`;
    return `<article class="dash-kpi ref-kpi dash-kpi-${card.tone}">
      <span class="dash-kpi-icon ref-kpi-icon"><i class="bi bi-${card.icon}" aria-hidden="true"></i></span>
      <div class="ref-kpi-copy">
        <span class="dash-kpi-label">${escape(card.label)}</span>
        <strong class="dash-kpi-value">${escape(card.value)}</strong>
        ${delta}
      </div>
      ${spark}
    </article>`;
  }

  function sparkline(values, tone, index) {
    const data = (values || []).map((value) => Number(value) || 0);
    if (data.length < 2) return "";
    const width = 180;
    const height = 58;
    const pad = 4;
    const min = Math.min(...data);
    const max = Math.max(...data);
    const span = max - min || 1;
    const step = (width - pad * 2) / (data.length - 1);
    const point = (value, i) => [pad + i * step, pad + (height - pad * 2) * (1 - (value - min) / span)];
    const line = data.map((value, i) => `${i === 0 ? "M" : "L"}${point(value, i)[0].toFixed(1)},${point(value, i)[1].toFixed(1)}`).join(" ");
    const last = point(data[data.length - 1], data.length - 1);
    const area = `${line} L${(width - pad).toFixed(1)},${height} L${pad},${height} Z`;
    const color = tone === "red" ? "#D97C6B" : "#E5A526";
    return `<svg class="ref-spark-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" focusable="false">
      <defs><linearGradient id="refSpark${index}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".32"></stop><stop offset="100%" stop-color="${color}" stop-opacity="0"></stop></linearGradient></defs>
      <path d="${area}" fill="url(#refSpark${index})"></path>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path>
      <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.7" fill="${color}"></circle>
    </svg>`;
  }

  // ---------------------------------------------------------------- chart
  function renderChart(data) {
    const host = q("#dashboard-chart");
    if (!host) return;
    const series = Array.isArray(data.series) ? data.series : [];
    const bucket = data.bucket || "day";
    const points = series.map((point) => ({ label: String(point.label || ""), revenue: Number(point.revenue) || 0, orders: Number(point.orders) || 0 }));
    const total = points.reduce((sum, point) => sum + point.revenue, 0);
    text("#dashboard-chart-total", C().money(total));

    if (!points.length) {
      host.innerHTML = emptyState("graph-up", "No sales series yet", "Paid completed orders will draw the chart.");
      return;
    }

    const width = 960;
    const height = 300;
    const pad = { top: 24, right: 18, bottom: 40, left: 56 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const max = Math.max(...points.map((point) => point.revenue), 1);
    const ceiling = niceCeiling(max);
    const x = (index) => points.length > 1 ? pad.left + (index / (points.length - 1)) * innerW : pad.left + innerW / 2;
    const y = (value) => pad.top + innerH - (value / ceiling) * innerH;

    const line = points.map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point.revenue).toFixed(1)}`).join(" ");
    const area = `${line} L${x(points.length - 1).toFixed(1)},${(pad.top + innerH).toFixed(1)} L${x(0).toFixed(1)},${(pad.top + innerH).toFixed(1)} Z`;

    const grid = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const value = ceiling * ratio;
      const yy = y(value);
      return `<line x1="${pad.left}" y1="${yy.toFixed(1)}" x2="${width - pad.right}" y2="${yy.toFixed(1)}"></line>
        <text x="${pad.left - 12}" y="${(yy + 4).toFixed(1)}" text-anchor="end">${compactMoney(value)}</text>`;
    }).join("");

    const labelIndexes = chartLabelIndexes(points.length);
    const labels = labelIndexes.map((index) => `<text x="${x(index).toFixed(1)}" y="${height - 13}" text-anchor="middle">${escape(chartLabel(points[index].label, bucket))}</text>`).join("");

    const dots = points.map((point, index) => {
      const tip = `${chartLabel(point.label, bucket)} · ${C().moneyDecimal(point.revenue)} · ${point.orders} order${point.orders === 1 ? "" : "s"}`;
      return `<circle class="dash-chart-dot" cx="${x(index).toFixed(1)}" cy="${y(point.revenue).toFixed(1)}" r="3.6" tabindex="0"><title>${escape(tip)}</title></circle>`;
    }).join("");

    const empty = total <= 0 ? `<div class="dash-chart-empty"><i class="bi bi-graph-up" aria-hidden="true"></i><strong>No paid sales in this period</strong><span>Completed, paid orders will appear on this chart.</span></div>` : "";

    host.innerHTML = `<div class="dash-chart-frame">
      <svg class="dash-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Revenue from ${escape(C().date(data.from))} to ${escape(C().date(data.to))}">
        <defs>
          <linearGradient id="dashArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#E5A526" stop-opacity=".34"></stop>
            <stop offset="100%" stop-color="#E5A526" stop-opacity="0"></stop>
          </linearGradient>
        </defs>
        <g class="dash-chart-grid">${grid}</g>
        <path class="dash-chart-area" d="${area}"></path>
        <path class="dash-chart-line" d="${line}"></path>
        <g class="dash-chart-dots">${dots}</g>
        <g class="dash-chart-labels">${labels}</g>
      </svg>
      ${empty}
    </div>`;
  }

  function renderSalesFoot(data) {
    const s = data.stats || {};
    const growth = s.growthPercent;
    const growthText = growth === null || growth === undefined
      ? "No prior-period comparison"
      : `${growth >= 0 ? "+" : ""}${formatNumber(growth)}% vs previous period`;
    const growthTone = growth === null || growth === undefined ? "neutral" : growth >= 0 ? "up" : "down";
    html("#dashboard-sales-foot", `
      <div class="dash-sales-stat"><span>Orders</span><strong>${formatNumber(s.periodOrders)}</strong><small>Paid, completed</small></div>
      <div class="dash-sales-stat"><span>Average order</span><strong>${C().money(s.averageOrderValue || 0)}</strong><small>Per paid order</small></div>
      <div class="dash-sales-stat"><span>In-store</span><strong>${C().money(s.periodPosRevenue || 0)}</strong><small>Counter sales</small></div>
      <div class="dash-sales-stat"><span>Online</span><strong>${C().money(s.periodOnlineRevenue || 0)}</strong><small>Website sales</small></div>
      <div class="dash-sales-stat dash-sales-growth ${growthTone}"><span>Growth</span><strong>${escape(growthText)}</strong><small>Selected period</small></div>
    `);
  }

  // ---------------------------------------------------------------- payments
  function renderPaymentBreakdown(data) {
    const host = q("#payment-breakdown");
    if (!host) return;
    const rows = Array.isArray(data.paymentBreakdown) ? data.paymentBreakdown : [];
    const methods = ["Cash", "GCash", "Maya", "Card"];
    const items = methods.map((method) => {
      const found = rows.find((row) => row.method === method) || { method, amount: 0, percent: 0, sales: 0 };
      return { ...found, method, color: PAYMENT_COLORS[method] };
    });
    const total = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    if (total <= 0) {
      host.innerHTML = emptyState("credit-card", "No payments in this period", "Paid orders will be grouped by Cash, GCash, Maya, and Card.");
      return;
    }

    const radius = 42;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    const arcs = items.filter((item) => item.amount > 0).map((item) => {
      const length = (item.amount / total) * circumference;
      const dash = `${Math.max(0, length - 2).toFixed(2)} ${(circumference - Math.max(0, length - 2)).toFixed(2)}`;
      const arc = `<circle cx="60" cy="60" r="${radius}" fill="none" stroke="${item.color}" stroke-width="15" stroke-linecap="round" style="stroke-dasharray:${dash};stroke-dashoffset:${(-offset).toFixed(2)}"><title>${escape(item.method)} · ${C().moneyDecimal(item.amount)} · ${formatNumber(item.percent)}%</title></circle>`;
      offset += length;
      return arc;
    }).join("");

    const legend = items.map((item) => `
      <div class="dash-pay-row">
        <span class="dash-pay-dot" style="--pay-color:${item.color}"></span>
        <span class="dash-pay-name"><i class="bi bi-${PAYMENT_ICONS[item.method]}" aria-hidden="true"></i>${escape(item.method)}</span>
        <span class="dash-pay-amount">${C().moneyDecimal(item.amount)}</span>
        <span class="dash-pay-percent">${formatNumber(item.percent)}%</span>
      </div>`).join("");

    host.innerHTML = `<div class="dash-donut-wrap">
      <div class="dash-donut" role="img" aria-label="Payment breakdown: ${escape(items.map((item) => `${item.method} ${formatNumber(item.percent)} percent`).join(", "))}">
        <svg viewBox="0 0 120 120" aria-hidden="true">${arcs}</svg>
        <div class="dash-donut-center"><strong>${C().money(total)}</strong><span>Total sales</span></div>
      </div>
      <div class="dash-pay-legend">${legend}</div>
    </div>`;
  }

  // ---------------------------------------------------------------- products
  function renderBestSellers(data) {
    const host = q("#best-sellers");
    if (!host) return;
    const products = Array.isArray(data.bestSellers) ? data.bestSellers : [];
    if (!products.length) {
      host.innerHTML = emptyState("star", "No best sellers yet", "Product sales will rank here after the first paid orders.");
      return;
    }
    const max = Math.max(...products.map((product) => Number(product.quantity) || 0), 1);
    host.innerHTML = products.map((product, index) => {
      const percent = Math.max(4, Math.round(((Number(product.quantity) || 0) / max) * 100));
      return `<div class="dash-product-row">
        <span class="dash-rank">${index + 1}</span>
        <span class="dash-product-thumb">${productImage(product)}</span>
        <div class="dash-product-copy">
          <strong>${escape(product.name)}</strong>
          <small>${formatNumber(product.quantity)} sold · ${C().money(product.revenue)}</small>
          <span class="dash-bar"><i style="width:${percent}%"></i></span>
        </div>
        <span class="dash-product-revenue">${C().money(product.revenue)}</span>
      </div>`;
    }).join("");
  }

  function renderCategorySales(data) {
    const host = q("#category-breakdown");
    if (!host) return;
    const rows = Array.isArray(data.categorySales) ? data.categorySales : [];
    if (!rows.length) {
      host.innerHTML = emptyState("pie-chart", "No category sales yet", "Category mix appears after paid orders are recorded.");
      return;
    }
    const max = Math.max(...rows.map((row) => Number(row.revenue) || 0), 1);
    host.innerHTML = rows.map((row, index) => {
      const color = CATEGORY_COLORS[index % CATEGORY_COLORS.length];
      const width = Math.max(4, Math.round(((Number(row.revenue) || 0) / max) * 100));
      return `<div class="dash-category-row">
        <span class="dash-category-dot" style="--cat-color:${color}"></span>
        <div class="dash-category-copy">
          <div><strong>${escape(row.category)}</strong><small>${formatNumber(row.percent)}% · ${formatNumber(row.quantity)} items</small></div>
          <span class="dash-bar" style="--bar-color:${color}"><i style="width:${width}%"></i></span>
        </div>
        <span class="dash-category-revenue">${C().money(row.revenue)}</span>
      </div>`;
    }).join("");
  }

  function renderInventory(data) {
    const host = q("#inventory-status");
    if (!host) return;
    const inv = data.inventory || {};
    const totalProducts = Number(inv.total) || 0;
    if (!totalProducts) {
      host.innerHTML = emptyState("boxes", "No active products", "Add products to see inventory health.");
      return;
    }
    const low = Number(inv.lowStock) || 0;
    const out = Number(inv.outOfStock) || 0;
    const healthy = Math.max(0, totalProducts - low - out);
    const pct = (value) => Math.round((value / totalProducts) * 100);
    host.innerHTML = `<div class="dash-inventory-tiles">
      <div class="dash-inventory-tile ok"><span>Healthy</span><strong>${formatNumber(healthy)}</strong><small>${pct(healthy)}% of products</small></div>
      <div class="dash-inventory-tile warn"><span>Low stock</span><strong>${formatNumber(low)}</strong><small>${pct(low)}% of products</small></div>
      <div class="dash-inventory-tile bad"><span>Out of stock</span><strong>${formatNumber(out)}</strong><small>${pct(out)}% of products</small></div>
    </div>
    <div class="dash-inventory-bar" aria-label="Inventory health">
      <span class="ok" style="width:${pct(healthy)}%"></span>
      <span class="warn" style="width:${pct(low)}%"></span>
      <span class="bad" style="width:${pct(out)}%"></span>
    </div>
    <div class="dash-inventory-tiles dash-inventory-tiles-secondary">
      <div class="dash-inventory-tile"><span>Active products</span><strong>${formatNumber(totalProducts)}</strong><small>All active menu items</small></div>
      <div class="dash-inventory-tile"><span>Units on hand</span><strong>${formatNumber(inv.totalUnits)}</strong><small>Across all products</small></div>
      <div class="dash-inventory-tile money"><span>Stock value</span><strong>${C().money(inv.value)}</strong><small>At cost</small></div>
    </div>
    <div class="dash-inventory-availability">
      <div><span>Available for sale</span><strong>${formatNumber(inv.available)} of ${formatNumber(totalProducts)}</strong></div>
      <span class="dash-bar" style="--bar-color:var(--dash-green)"><i style="width:${pct(Number(inv.available) || 0)}%"></i></span>
    </div>
    <div class="dash-inventory-note">
      <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>
      <span>${formatNumber(inv.atOrBelow)} product${Number(inv.atOrBelow) === 1 ? "" : "s"} at or below the low-stock threshold.</span>
      <a href="${INVENTORY_HREF}">Review</a>
    </div>`;
  }

  function renderLowStock(data) {
    const host = q("#low-stock-list");
    if (!host) return;
    const products = Array.isArray(data.lowStockProducts) ? data.lowStockProducts : [];
    if (!products.length) {
      host.innerHTML = emptyState("check2-circle", "Stock looks healthy", "Every active product is above its low-stock threshold.");
      return;
    }
    const visible = products.slice(0, 6);
    const totalAlerts = Number(data.stats?.lowStockItems ?? products.length);
    host.innerHTML = visible.map((product) => `
      <div class="dash-stock-row">
        <span class="dash-stock-thumb">${productImage(product)}</span>
        <div class="dash-stock-copy"><strong>${escape(product.name)}</strong><small>${formatNumber(product.stock)} left · threshold ${formatNumber(product.threshold)}</small></div>
        <span class="dash-pill ${product.stock === 0 ? "bad" : "warn"}">${escape(product.status)}</span>
        <a class="dash-mini-link" href="${INVENTORY_HREF}">Restock</a>
      </div>`).join("") + `<a class="dash-list-footer" href="${INVENTORY_HREF}">View all ${formatNumber(totalAlerts)} alerts <i class="bi bi-arrow-right" aria-hidden="true"></i></a>`;
  }

  function renderPopular(data) {
    const host = q("#popular-products");
    if (!host) return;
    const products = Array.isArray(data.popularProducts) ? data.popularProducts : [];
    if (!products.length) {
      host.innerHTML = emptyState("fire", "No popular products yet", "Your most-ordered drinks will appear here.");
      return;
    }
    host.innerHTML = products.slice(0, 8).map((product, index) => `
      <div class="dash-popular-row">
        <span class="dash-rank">${index + 1}</span>
        <span class="dash-popular-thumb">${productImage(product)}</span>
        <div class="dash-popular-copy"><strong>${escape(product.name)}</strong><small>${formatNumber(product.quantity)} sold</small></div>
        <strong class="dash-popular-revenue">${C().money(product.revenue)}</strong>
      </div>`).join("");
  }

  // ---------------------------------------------------------------- table
  function renderTable(data) {
    const body = q("#recent-orders");
    if (!body) return;
    const orders = Array.isArray(data.recentOrders) ? data.recentOrders : [];
    if (!orders.length) {
      body.innerHTML = `<tr class="dash-table-empty-row"><td colspan="7">${emptyState("receipt", state.search ? "No matching transactions" : "No transactions yet", state.search ? "Try a different order number, customer, status, or payment method." : "New orders will appear here as they are recorded.")}</td></tr>`;
    } else {
      body.innerHTML = orders.map((order) => {
        const pay = String(order.method || "—");
        const payClass = pay.toLowerCase().replace(/[^a-z]/g, "") || "other";
        return `<tr>
          <td><strong class="dash-order-id">${escape(order.id)}</strong><small class="dash-cell-sub">${order.channel === "pos" ? "In-store" : "Online"}</small></td>
          <td><span class="dash-customer">${escape(order.customer || "Guest")}</span></td>
          <td><span class="dash-date">${C().dateTime(order.createdAt)}</span></td>
          <td><span class="dash-pay-badge ${payClass}"><i class="bi bi-${PAYMENT_ICONS[pay] || "wallet2"}" aria-hidden="true"></i>${escape(pay)}</span></td>
          <td class="dash-amount">${C().moneyDecimal(order.total)}</td>
          <td>${U().statusBadge(order.status)}</td>
          <td class="cell-right"><button class="dash-btn dash-btn-ghost dash-btn-sm" type="button" data-order-view="${escape(order.id)}"><i class="bi bi-eye" aria-hidden="true"></i> View</button></td>
        </tr>`;
      }).join("");
    }
    renderPagination(data);
  }

  function renderPagination(data) {
    const pagination = data.pagination || {};
    const page = Number(pagination.page) || 1;
    const pages = Number(pagination.pages) || 1;
    const total = Number(pagination.total) || 0;
    const perPage = Number(pagination.perPage) || state.perPage;
    const from = total ? (page - 1) * perPage + 1 : 0;
    const to = Math.min(page * perPage, total);
    text("#dashboard-table-meta", total ? `Showing ${formatNumber(from)}–${formatNumber(to)} of ${formatNumber(total)} transactions` : "No transactions to show");

    const host = q("#dashboard-pagination");
    if (!host) return;
    if (pages <= 1) {
      host.innerHTML = `<button class="dash-page-btn" type="button" disabled><i class="bi bi-chevron-left"></i></button><button class="dash-page-btn is-active" type="button" disabled>1</button><button class="dash-page-btn" type="button" disabled><i class="bi bi-chevron-right"></i></button>`;
      return;
    }
    const numbers = pageWindow(page, pages);
    host.innerHTML = `
      <button class="dash-page-btn" type="button" data-dash-page="${page - 1}" ${page <= 1 ? "disabled" : ""} aria-label="Previous page"><i class="bi bi-chevron-left"></i></button>
      ${numbers.map((number) => `<button class="dash-page-btn ${number === page ? "is-active" : ""}" type="button" data-dash-page="${number}" ${number === page ? 'aria-current="page"' : ""}>${number}</button>`).join("")}
      <button class="dash-page-btn" type="button" data-dash-page="${page + 1}" ${page >= pages ? "disabled" : ""} aria-label="Next page"><i class="bi bi-chevron-right"></i></button>`;
  }

  function pageWindow(page, pages) {
    const size = 5;
    let start = Math.max(1, page - Math.floor(size / 2));
    let end = Math.min(pages, start + size - 1);
    start = Math.max(1, end - size + 1);
    const list = [];
    for (let number = start; number <= end; number += 1) list.push(number);
    return list;
  }

  function exportTransactions() {
    const orders = Array.isArray(D().orders()) ? D().orders() : [];
    const term = state.search.toLowerCase();
    const rows = orders
      .filter((order) => !term || [order.id, order.customer, order.status, order.payment].some((value) => String(value || "").toLowerCase().includes(term)))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((order) => [order.id, order.customer || "Guest", order.createdAt, order.payment || "—", Number(order.total) || 0, order.status, order.channel === "pos" ? "In-store" : "Online"]);
    if (!rows.length) { U().toast("There are no transactions to export.", "info"); return; }
    U().downloadCsv(`trippers-transactions-${new Date().toISOString().slice(0, 10)}.csv`, [["Order ID", "Customer", "Date", "Payment", "Amount", "Status", "Channel"], ...rows]);
    U().toast("Transactions exported.", "success");
  }

  // ---------------------------------------------------------------- preview
  function renderPreview(data) {
    const host = q("#dashboard-reports-preview");
    if (!host) return;
    host.innerHTML = adminPreview(data);
  }

  function adminPreview(data) {
    const s = data.stats || {};
    const expenses = data.expenses || {};
    const insights = data.insights || {};
    const categories = Array.isArray(expenses.categories) ? expenses.categories : [];
    const records = Array.isArray(expenses.records) ? expenses.records : [];
    const categoryList = categories.length
      ? categories.slice(0, 5).map((row) => `<li><span>${escape(row.label)}<small>${formatNumber(row.entries)} record${row.entries === 1 ? "" : "s"}</small></span><strong>${C().money(row.amount)}</strong></li>`).join("")
      : `<li class="dash-preview-empty">No expenses recorded in this period.</li>`;
    const recordList = records.length
      ? records.slice(0, 4).map((row) => `<li><span>${escape(row.description || row.label || row.category)}<small>${C().date(row.expenseDate)}</small></span><strong>${C().money(row.amount)}</strong></li>`).join("")
      : `<li class="dash-preview-empty">Expense records will appear here.</li>`;
    const best = insights.bestSeller;
    const peakDay = insights.peakDay;
    const forecast = insights.forecast || {};
    return `<div class="dash-preview-head">
      <div><p class="dash-kicker">REPORTS & ANALYTICS</p><h2>Business at a glance</h2><p>Expenses, profit, and operating insights pulled from your real records.</p></div>
      <a class="dash-btn dash-btn-primary" href="admin/reports/">Open full reports <i class="bi bi-arrow-right" aria-hidden="true"></i></a>
    </div>
    <div class="dash-preview-grid">
      <article class="dash-preview-card">
        <div class="dash-preview-card-head"><h3>Expenses</h3><span>${C().money(expenses.total || 0)}</span></div>
        <ul class="dash-preview-list">${categoryList}</ul>
        <p class="dash-preview-label">Recent records</p>
        <ul class="dash-preview-list dash-preview-records">${recordList}</ul>
      </article>
      <article class="dash-preview-card">
        <div class="dash-preview-card-head"><h3>Profit</h3><span>${C().money(s.periodNetProfit || 0)}</span></div>
        <div class="dash-profit-rows">
          <div><span>Period income</span><strong>${C().money(s.periodRevenue || 0)}</strong></div>
          <div><span>Period expenses</span><strong>${C().money(s.periodExpenses || 0)}</strong></div>
          <div><span>Period net profit</span><strong class="${Number(s.periodNetProfit) < 0 ? "is-negative" : ""}">${C().money(s.periodNetProfit || 0)}</strong></div>
          <div><span>All-time net profit</span><strong class="${Number(s.netProfit) < 0 ? "is-negative" : ""}">${C().money(s.netProfit || 0)}</strong></div>
        </div>
      </article>
      <article class="dash-preview-card">
        <div class="dash-preview-card-head"><h3>Insights</h3><span>Selected period</span></div>
        <ul class="dash-preview-list">
          <li><span>Trend<small>Compared with the first half of the period</small></span><strong>${escape(insights.trend || "Live")}</strong></li>
          ${best ? `<li><span>Best seller<small>${formatNumber(best.quantity)} sold</small></span><strong>${escape(best.name)}</strong></li>` : `<li class="dash-preview-empty">No best seller yet.</li>`}
          ${peakDay ? `<li><span>Peak day<small>${formatNumber(peakDay.orders)} orders</small></span><strong>${C().date(peakDay.label)}</strong></li>` : ""}
          ${insights.peakHour ? `<li><span>Peak hour<small>${formatNumber(insights.peakHour.orders)} orders</small></span><strong>${escape(insights.peakHour.label)}</strong></li>` : ""}
          <li><span>7-day forecast<small>${escape(forecast.message || "")}</small></span><strong>${forecast.nextSevenDaysRevenue === null || forecast.nextSevenDaysRevenue === undefined ? "—" : C().money(forecast.nextSevenDaysRevenue)}</strong></li>
        </ul>
      </article>
    </div>`;
  }

  // ---------------------------------------------------------------- modal
  function openOrderDetails(orderId) {
    const order = (D().orders() || []).find((item) => item.id === orderId);
    if (!order) { U().toast("That order is not available in this session. Open Orders to view it.", "info"); return; }
    const items = (order.items || []).map((item) => `<tr><td>${escape(item.name)}</td><td>${formatNumber(item.quantity)}</td><td>${C().money(item.price)}</td><td>${C().money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</td></tr>`).join("");
    html("#order-detail-body", `
      <div class="dash-order-detail">
        <div><p class="manage-hint">Order number</p><strong>${escape(order.id)}</strong></div>
        <div><p class="manage-hint">Placed</p><strong>${C().dateTime(order.createdAt)}</strong></div>
        <div><p class="manage-hint">Customer</p><strong>${escape(order.customer || "Guest")}</strong></div>
        <div><p class="manage-hint">Status</p>${U().statusBadge(order.status)}</div>
        <div><p class="manage-hint">Channel</p><strong>${order.channel === "pos" ? "In-store" : "Online"}</strong></div>
        <div><p class="manage-hint">Payment</p><strong>${escape(order.payment || "—")}</strong></div>
      </div>
      <div class="table-responsive manage-table-wrap"><table class="table table-hover align-middle manage-table"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th class="cell-right">Line total</th></tr></thead><tbody>${items || `<tr><td colspan="4" class="manage-table-empty">No items recorded.</td></tr>`}</tbody></table></div>
      <div class="dash-order-total"><p class="manage-hint">Subtotal ${C().money(order.subtotal)} · Tax ${C().money(order.tax)} · Delivery ${C().money(order.deliveryFee)}</p><strong>${C().money(order.total)}</strong></div>`);
    U().openModal("order-detail-modal");
  }

  // ---------------------------------------------------------------- helpers
  function applyGreeting(user) {
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const parts = String(user?.name || "there").trim().split(/\s+/).filter(Boolean);
    const rawName = parts[0]?.toLowerCase() === "trippers" && parts.length > 1 ? parts.slice(1).join(" ") : parts[0] || "there";
    const firstName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    text("#dashboard-greeting", `${greeting}, ${firstName}.`);
    text("#dashboard-date", new Intl.DateTimeFormat("en-PH", { weekday: "long", month: "long", day: "numeric" }).format(new Date()).toUpperCase());
    text("#dashboard-summary", "Here is how Trippers Coffee is performing right now.");
    const zone = q("#dashboard-timezone");
    if (zone) {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Local";
      zone.textContent = `LIVE · ${timeZone.replace(/_/g, " ")}`;
    }
    const tick = () => {
      const clock = q("#dashboard-clock");
      if (clock) clock.textContent = new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit", second: "2-digit" }).format(new Date());
    };
    tick();
    window.setInterval(tick, 1000);
  }

  function productImage(product) {
    const image = String(product?.image || "").trim();
    if (/^(?:https?:|data:image\/|uploads\/)/i.test(image)) return `<img src="${escape(image)}" alt="" loading="lazy">`;
    const emoji = String(product?.emoji || "").trim();
    if (emoji) return `<span aria-hidden="true">${escape(emoji)}</span>`;
    return `<i class="bi bi-cup-hot" aria-hidden="true"></i>`;
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString("en-PH", { maximumFractionDigits: 1 });
  }

  function compactMoney(value) {
    const amount = Number(value) || 0;
    if (amount >= 1000000) return `₱${(amount / 1000000).toFixed(amount >= 10000000 ? 0 : 1)}M`;
    if (amount >= 1000) return `₱${(amount / 1000).toFixed(amount >= 10000 ? 0 : 1)}k`;
    return `₱${Math.round(amount)}`;
  }

  function niceCeiling(value) {
    if (!Number.isFinite(value) || value <= 0) return 1;
    const power = Math.pow(10, Math.floor(Math.log10(value)));
    const scaled = value / power;
    const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
    return nice * power;
  }

  function chartLabelIndexes(length) {
    if (length <= 8) return Array.from({ length }, (_, index) => index);
    const count = 7;
    const indexes = new Set();
    for (let index = 0; index < count; index += 1) indexes.add(Math.round((index / (count - 1)) * (length - 1)));
    return [...indexes].sort((a, b) => a - b);
  }

  function chartLabel(label, bucket) {
    const raw = String(label || "");
    if (bucket === "hour") {
      const date = new Date(raw.replace(" ", "T"));
      return Number.isNaN(date.getTime()) ? raw : new Intl.DateTimeFormat("en-PH", { hour: "numeric" }).format(date);
    }
    if (bucket === "month") {
      const date = new Date(`${raw}-01T00:00:00`);
      return Number.isNaN(date.getTime()) ? raw : new Intl.DateTimeFormat("en-PH", { month: "short", year: "2-digit" }).format(date);
    }
    const date = new Date(`${raw}T00:00:00`);
    return Number.isNaN(date.getTime()) ? raw : new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric" }).format(date);
  }

  function emptyState(icon, title, copy) {
    return `<div class="dash-empty"><i class="bi bi-${icon}" aria-hidden="true"></i><strong>${escape(title)}</strong><span>${escape(copy)}</span></div>`;
  }
})();
