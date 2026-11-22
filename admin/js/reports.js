(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;

  let days = 30;
  let scoped = [];

  window.TrippersPage.start({
    portal: "admin",
    page: "reports",
    title: "Reports",
    init: () => {
      render();
      document.querySelectorAll("#report-range [data-range]").forEach((button) => {
        button.addEventListener("click", () => {
          days = Number(button.dataset.range) || 0;
          document.querySelectorAll("#report-range [data-range]").forEach((item) => item.classList.toggle("active", item === button));
          render();
        });
      });
      document.querySelector("#export-report")?.addEventListener("click", exportSummary);
      document.querySelector("#print-report")?.addEventListener("click", printReport);
      window.addEventListener("trippers:search", (event) => {
        const term = event.detail.toLowerCase();
        document.querySelectorAll("#cashier-performance tr").forEach((row) => { row.hidden = !row.textContent.toLowerCase().includes(term); });
      });
    }
  });

  function render() {
    scoped = A().orders().filter((order) => A().inRange(order, days));
    const revenueOrders = A().validOrders(scoped);
    const revenue = A().sum(revenueOrders);
    const cancelled = scoped.filter((order) => order.status === "Cancelled");
    const online = revenueOrders.filter((order) => order.channel === "online");
    const pos = revenueOrders.filter((order) => order.channel === "pos");
    const average = revenueOrders.length ? revenue / revenueOrders.length : 0;

    A().html("#report-summary", `
      <div class="manage-stat"><span>Revenue</span><strong>${C().money(revenue)}</strong><small>${revenueOrders.length} valid orders</small></div>
      <div class="manage-stat"><span>Orders</span><strong>${scoped.length}</strong><small>${revenueOrders.length} completed / in progress</small></div>
      <div class="manage-stat"><span>Average order</span><strong>${C().money(average)}</strong><small>Per valid transaction</small></div>
      <div class="manage-stat ${cancelled.length ? "alert" : ""}"><span>Cancelled</span><strong>${cancelled.length}</strong><small>${scoped.length ? Math.round((cancelled.length / scoped.length) * 100) : 0}% of orders</small></div>`);

    const mode = days <= 7 ? "day" : days <= 90 ? "week" : "month";
    const points = A().salesByPeriod(scoped, mode);
    A().text("#trend-title", mode === "day" ? "Daily revenue" : mode === "week" ? "Weekly revenue" : "Monthly revenue");
    A().text("#trend-total", C().money(revenue));
    A().html("#report-chart", A().chartMarkup(points));

    const products = A().productTotals(scoped).slice(0, 7);
    const maxQty = Math.max(...products.map((item) => item.quantity), 1);
    A().html("#top-products", products.length ? products.map((item) => `
      <div class="manage-bar-row"><span>${C().escape(item.name)}</span><div class="manage-bar-track"><div class="manage-bar-fill" style="width:${Math.round((item.quantity / maxQty) * 100)}%"></div></div><span>${item.quantity}</span></div>`).join("") : U().emptyState("★", "No product data", "Sell a few orders to see the top sellers here."));

    const onlineRevenue = A().sum(online);
    const posRevenue = A().sum(pos);
    const total = onlineRevenue + posRevenue || 1;
    const onlinePct = Math.round((onlineRevenue / total) * 100);
    A().html("#channel-donut", revenueOrders.length ? `
      <div class="manage-donut-ring" style="background:conic-gradient(#e1a52e 0deg ${onlinePct * 3.6}deg, #8b6fc0 ${onlinePct * 3.6}deg 360deg)" aria-label="Sales by channel"></div>
      <div class="manage-donut-legend">
        <div><i style="background:#e1a52e"></i><span>Website</span><strong style="margin-left:auto">${onlinePct}%</strong></div>
        <div><i style="background:#8b6fc0"></i><span>In-store</span><strong style="margin-left:auto">${100 - onlinePct}%</strong></div>
      </div>` : U().emptyState("◔", "No channel data", "Channel performance appears after the first sale."));

    const cashiers = A().cashierTotals(scoped);
    A().html("#cashier-performance", cashiers.length ? cashiers.map((item) => `
      <tr><td><strong>${C().escape(item.name)}</strong></td><td>${item.orders}</td><td class="cell-right"><strong style="color:var(--gold)">${C().money(item.revenue)}</strong></td></tr>`).join("") : `<tr><td colspan="3" class="manage-table-empty">No cashier activity in this period.</td></tr>`);

    const byCategory = new Map();
    revenueOrders.forEach((order) => {
      (order.items || []).forEach((item) => {
        const product = window.TrippersData.products().find((entry) => entry.id === item.id);
        const key = product?.category || "Other";
        byCategory.set(key, (byCategory.get(key) || 0) + (Number(item.price) || 0) * (Number(item.quantity) || 0));
      });
    });
    const categoryEntries = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
    const maxCategory = Math.max(...categoryEntries.map((entry) => entry[1]), 1);
    A().html("#category-revenue", categoryEntries.length ? categoryEntries.map(([name, value]) => `
      <div class="manage-bar-row"><span>${C().escape(name)}</span><div class="manage-bar-track"><div class="manage-bar-fill" style="width:${Math.round((value / maxCategory) * 100)}%"></div></div><span>${C().money(value)}</span></div>`).join("") : U().emptyState("◷", "No category data", "Category revenue appears after the first sale."));
  }

  function exportSummary() {
    const rows = [["Metric", "Value"]];
    rows.push(["Period", days ? `Last ${days} days` : "All time"]);
    rows.push(["Orders", scoped.length]);
    rows.push(["Valid orders", A().validOrders(scoped).length]);
    rows.push(["Revenue", A().sum(A().validOrders(scoped))]);
    rows.push(["Cancelled", scoped.filter((order) => order.status === "Cancelled").length]);
    rows.push([], ["Product", "Quantity", "Revenue"]);
    A().productTotals(scoped).forEach((item) => rows.push([item.name, item.quantity, item.revenue]));
    U().downloadCsv("trippers-sales-summary.csv", rows);
  }

  function printReport() {
    const products = A().productTotals(scoped).slice(0, 10);
    const rows = products.map((item) => `<tr><td>${C().escape(item.name)}</td><td>${item.quantity}</td><td>${C().money(item.revenue)}</td></tr>`).join("");
    U().print("Trippers Coffee Sales Report", `
      <div class="print-brand"><div><h1>TRIPPERS COFFEE</h1><p>Sales report · ${days ? `last ${days} days` : "all time"}</p></div><div><strong>${C().date(new Date())}</strong></div></div>
      <div class="print-grid"><p>Orders: <strong>${scoped.length}</strong></p><p>Revenue: <strong>${C().money(A().sum(A().validOrders(scoped)))}</strong></p></div>
      <h2>Top products</h2><table><thead><tr><th>Product</th><th>Qty</th><th>Revenue</th></tr></thead><tbody>${rows || `<tr><td colspan="3">No sales recorded.</td></tr>`}</tbody></table>`);
  }
})();
