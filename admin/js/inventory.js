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

  function render() {
    const products = D().products() || [];
    const fallback = Number(D().settings().lowStockThreshold) || 8;
    const low = products.filter((product) => stockOf(product) <= (Number(product.lowStockThreshold) || fallback));
    const out = products.filter((product) => stockOf(product) === 0);
    const units = products.reduce((sum, product) => sum + stockOf(product), 0);

    A().html("#inventory-summary", `
      <div class="manage-stat"><span>Total products</span><strong>${products.length}</strong><small>In the shared catalog</small></div>
      <div class="manage-stat"><span>Units on hand</span><strong>${units}</strong><small>Across all products</small></div>
      <div class="manage-stat ${low.length ? "alert" : ""}"><span>Low stock</span><strong>${low.length}</strong><small>At or below threshold</small></div>
      <div class="manage-stat ${out.length ? "alert" : ""}"><span>Out of stock</span><strong>${out.length}</strong><small>Needs attention now</small></div>`);

    const rows = products.filter((product) => {
      const value = stockOf(product);
      if (filter === "low" && value > (Number(product.lowStockThreshold) || fallback)) return false;
      if (filter === "out" && value !== 0) return false;
      return !search || `${product.name} ${product.category}`.toLowerCase().includes(search);
    }).sort((a, b) => stockOf(a) - stockOf(b));

    A().html("#stock-rows", rows.length ? rows.map((product) => {
      const value = stockOf(product);
      const threshold = Number(product.lowStockThreshold) || fallback;
      const tone = value === 0 ? "bad" : value <= threshold ? "warn" : "good";
      return `<tr>
        <td><strong>${C().escape(product.name)}</strong><br><small>${product.emoji || "☕"} · ${C().money(product.price)}</small></td>
        <td>${C().escape(product.category)}</td>
        <td><strong style="color:var(--gold)">${value}</strong></td>
        <td>${threshold}</td>
        <td><span class="manage-pill ${tone}">${value === 0 ? "Out of stock" : value <= threshold ? "Low" : "Healthy"}</span></td>
        <td><div class="cell-actions"><button class="manage-button secondary small" type="button" data-adjust="${C().escape(product.id)}">Adjust</button></div></td>
      </tr>`;
    }).join("") : `<tr><td colspan="6" class="manage-table-empty">No products match this filter.</td></tr>`);

    A().html("#history-rows", history().length ? history().slice(0, 60).map((entry) => `
      <tr><td>${C().dateTime(entry.at)}</td><td><strong>${C().escape(entry.productName)}</strong></td>
      <td><span class="manage-pill ${entry.quantity < 0 ? "bad" : "good"}">${entry.type === "sale" ? "Sale" : C().escape(entry.type)}</span></td>
      <td>${entry.quantity > 0 ? "+" : ""}${entry.quantity}</td><td>${C().escape(entry.reason || "—")}</td><td>${C().escape(entry.actor || "system")}</td></tr>`).join("") : `<tr><td colspan="6" class="manage-table-empty">No stock movements recorded yet.</td></tr>`);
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
      (D().products() || []).forEach((product) => rows.push([product.name, product.category, product.price, stockOf(product), product.lowStockThreshold || 8, stockOf(product) === 0 ? "Out" : "Active"]));
      U().downloadCsv("trippers-stock.csv", rows);
    });
    document.querySelector("#export-history")?.addEventListener("click", () => {
      const rows = [["When", "Product", "Type", "Quantity", "Reason", "Actor"]];
      history().forEach((entry) => rows.push([entry.at, entry.productName, entry.type, entry.quantity, entry.reason, entry.actor]));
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
    const reason = document.querySelector("#adjust-reason").value.trim() || "Manual adjustment";
    const current = stockOf(adjusting);
    const next = type === "set" ? amount : type === "in" ? current + amount : Math.max(0, current - amount);
    const inventory = { ...stock(), [adjusting.id]: next };
    const entry = {
      id: `inv_${Date.now().toString(36)}`,
      at: new Date().toISOString(),
      productId: adjusting.id,
      productName: adjusting.name,
      type: type === "in" ? "in" : type === "out" ? "out" : "adjustment",
      quantity: type === "out" ? -amount : type === "in" ? amount : next - current,
      reason,
      actor: window.TrippersAuth.current()?.name || "Admin"
    };
    const nextHistory = [entry, ...history()].slice(0, 500);
    try {
      D().set("trippersAdminInventory", inventory);
      D().set("trippersInventoryHistory", nextHistory);
      await D().flush();
      await D().refresh();
      U().closeModal("adjust-modal");
      render();
      U().toast(`Stock updated for ${adjusting.name}`);
    } catch (error) {
      U().toast(error.message || "Could not save the adjustment.", "error");
    }
  }
})();
