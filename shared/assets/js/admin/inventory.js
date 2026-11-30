/* Trippers Coffee - Admin stock levels, low-stock view, and stock adjustments.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const D = () => window.TrippersData;

  let filter = "all";
  let search = "";
  let adjusting = null;

  window.TrippersPage.start({
    portal: "admin",
    page: "inventory",
    title: "Inventory",
    init: () => { render(); bind(); }
  });

  function stock() { return D().inventory() || {}; }
  function history() { return D().inventoryHistory() || []; }
  function stockOf(product) { return Number(stock()[product.id] ?? product.stock) || 0; }
  function defaultThreshold() {
    const raw = D().settings().lowStockThreshold;
    if (raw === null || raw === undefined || raw === "") return 8;
    const threshold = Number(raw);
    return Number.isFinite(threshold) && threshold >= 0 ? threshold : 8;
  }
  function thresholdOf(product, fallback) {
    const raw = product.lowStockThreshold;
    if (raw === null || raw === undefined || raw === "") return fallback;
    const threshold = Number(raw);
    return Number.isFinite(threshold) && threshold >= 0 ? threshold : fallback;
  }
  function statusOf(product, fallback) {
    const quantity = stockOf(product);
    const threshold = thresholdOf(product, fallback);
    if (quantity === 0) return { label: "Out of stock", tone: "bad" };
    if (quantity <= threshold) return { label: "Low", tone: "warn" };
    return { label: "High", tone: "good" };
  }

  function render() {
    const products = D().products() || [];
    const fallback = defaultThreshold();
    const low = products.filter((product) => statusOf(product, fallback).label === "Low");
    const out = products.filter((product) => stockOf(product) === 0);
    const units = products.reduce((sum, product) => sum + stockOf(product), 0);

    A().html("#inventory-summary", `
      <div class="manage-stat"><span>Total products</span><strong>${products.length}</strong><small>In the shared catalog</small></div>
      <div class="manage-stat"><span>Units on hand</span><strong>${units}</strong><small>Across all products</small></div>
      <div class="manage-stat ${low.length ? "alert" : ""}"><span>Low stock</span><strong>${low.length}</strong><small>At or below threshold</small></div>
      <div class="manage-stat ${out.length ? "alert" : ""}"><span>Out of stock</span><strong>${out.length}</strong><small>Needs attention now</small></div>`);

    const rows = products.filter((product) => {
      const value = stockOf(product);
      if (filter === "low" && statusOf(product, fallback).label !== "Low") return false;
      if (filter === "out" && value !== 0) return false;
      return !search || `${product.name} ${product.category}`.toLowerCase().includes(search);
    }).sort((a, b) => stockOf(a) - stockOf(b));

    A().html("#stock-rows", rows.length ? rows.map((product) => {
      const value = stockOf(product);
      const threshold = thresholdOf(product, fallback);
      const status = statusOf(product, fallback);
      return `<tr>
        <td><strong>${C().escape(product.name)}</strong><br><small>${product.emoji || "☕"} · ${C().money(product.price)}</small></td>
        <td>${C().escape(product.category)}</td>
        <td><strong style="color:var(--gold)">${value}</strong></td>
        <td>${threshold}</td>
        <td><span class="manage-pill ${status.tone}">${status.label}</span></td>
        <td><div class="cell-actions"><button class="manage-button secondary small" type="button" data-adjust="${C().escape(product.id)}">Adjust</button></div></td>
      </tr>`;
    }).join("") : `<tr><td colspan="6" class="manage-table-empty">No products match this filter.</td></tr>`);

    const productNames = Object.fromEntries((D().products() || []).map((product) => [product.id, product.name]));
    A().html("#history-rows", history().length ? history().slice(0, 60).map((entry) => {
      const when = entry.at || entry.createdAt;
      const productName = entry.productName || productNames[entry.productId] || entry.productId || "Product";
      const type = entry.type || "adjustment";
      const quantity = Number(entry.quantity) || 0;
      return `<tr><td>${C().dateTime(when)}</td><td><strong>${C().escape(productName)}</strong></td>
      <td><span class="manage-pill ${quantity < 0 ? "bad" : "good"}">${type === "sale" ? "Sale" : C().escape(type)}</span></td>
      <td>${quantity > 0 ? "+" : ""}${quantity}</td><td>${C().escape(entry.reason || entry.note || "—")}</td><td>${C().escape(entry.employeeName || entry.userName || "System")}</td></tr>`;
    }).join("") : `<tr><td colspan="6" class="manage-table-empty">No stock movements recorded yet.</td></tr>`);
  }

  function bind() {
    document.querySelector("#stock-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#stock-filter")?.addEventListener("change", (event) => { filter = event.target.value; render(); });
    document.querySelector("#stock-rows")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-adjust]");
      if (!button) return;
      adjusting = D().products().find((product) => product.id === button.dataset.adjust);
      if (!adjusting) return;
      A().text("#adjust-product", `${adjusting.name} · current stock ${stockOf(adjusting)}`);
      U().openModal("adjust-modal");
    });
    document.querySelectorAll("[data-adjust-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("adjust-modal")));
    document.querySelector("#adjust-form")?.addEventListener("submit", applyAdjustment);
    document.querySelector("#export-stock")?.addEventListener("click", () => {
      const rows = [["Product", "Category", "Price", "Stock", "Threshold", "Status"]];
      const fallback = defaultThreshold();
      (D().products() || []).forEach((product) => rows.push([product.name, product.category, product.price, stockOf(product), thresholdOf(product, fallback), statusOf(product, fallback).label]));
      U().downloadCsv("trippers-stock.csv", rows);
    });
    document.querySelector("#export-history")?.addEventListener("click", () => {
      const rows = [["When", "Product", "Type", "Quantity", "Reason", "Employee"]];
      history().forEach((entry) => rows.push([entry.at || entry.createdAt, entry.productName || entry.productId, entry.type || "adjustment", entry.quantity, entry.reason || entry.note, entry.employeeName || entry.userName || "System"]));
      U().downloadCsv("trippers-inventory-history.csv", rows);
    });
    window.addEventListener("trippers:search", (event) => {
      search = event.detail.toLowerCase();
      const input = document.querySelector("#stock-search");
      if (input) input.value = event.detail;
      render();
    });
  }

  async function applyAdjustment(event) {
    event.preventDefault();
    if (!adjusting) return;
    const type = document.querySelector("#adjust-type").value;
    const amount = Math.max(1, Math.round(Number(document.querySelector("#adjust-quantity").value) || 1));
    const reason = document.querySelector("#adjust-reason").value.trim();
    if (!reason) { U().toast("Enter a reason for this stock adjustment.", "error"); return; }
    const current = stockOf(adjusting);
    const next = type === "set" ? amount : type === "in" ? current + amount : Math.max(0, current - amount);
    if (next === current) { U().toast("Quantity is unchanged. No adjustment was made.", "error"); return; }
    if (next < current && !await U().confirmAction(`Remove ${current - next} unit(s) of ${adjusting.name} from stock?`)) return;
    try {
      await window.TrippersAPI.adjustInventory({
        productId: adjusting.id, quantity: next,
        type: type === "in" ? "restock" : "adjustment", reason
      });
      await D().refresh();
      U().closeModal("adjust-modal");
      render();
      U().toast(`Stock updated for ${adjusting.name} · ${reason}`);
    } catch (error) {
      U().toast(error.message || "Could not save the adjustment.", "error");
    }
  }
})();
