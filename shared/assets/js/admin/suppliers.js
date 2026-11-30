/* Trippers Coffee - Admin suppliers and stock-in records.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const D = () => window.TrippersData;
  const API = () => window.TrippersAPI;

  let suppliers = [];
  let records = [];
  let productChoices = [];
  let supplierSearch = "";
  let stockSearch = "";
  let stockSupplierFilter = "all";
  let editingSupplierId = null;

  window.TrippersPage.start({
    portal: "admin",
    page: "suppliers",
    title: "Suppliers & Stock In",
    init: async () => {
      bind();
      await refreshAll();
    }
  });

  function statusBadge(status) {
    const value = String(status || "").toLowerCase();
    const className = value === "active" ? "done" : value === "suspended" ? "cancelled" : "new";
    return `<span class="badge status-badge ${className}">${C().escape(status || "—")}</span>`;
  }

  function today() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function visibleSuppliers() {
    return suppliers.filter((supplier) => {
      const haystack = `${supplier.name || ""} ${supplier.contactPerson || ""} ${supplier.phone || ""} ${supplier.email || ""} ${supplier.address || ""} ${supplier.status || ""}`.toLowerCase();
      return !supplierSearch || haystack.includes(supplierSearch);
    });
  }

  function visibleRecords() {
    return records.filter((record) => {
      const supplierKey = String(record.supplierId || record.supplier || "unspecified");
      if (stockSupplierFilter !== "all" && supplierKey !== stockSupplierFilter) return false;
      const haystack = `${record.reference || ""} ${record.supplier || ""} ${record.product || ""} ${record.productCode || ""} ${record.receivedBy || ""} ${record.notes || ""}`.toLowerCase();
      return !stockSearch || haystack.includes(stockSearch);
    });
  }

  function renderSuppliers() {
    const list = visibleSuppliers();
    A().html("#supplier-rows", list.length ? list.map((supplier) => {
      const id = C().escape(supplier.id);
      const active = String(supplier.status || "").toLowerCase() === "active";
      return `<tr>
        <td><strong>${C().escape(supplier.name)}</strong><br><small>Added ${C().escape(C().date(supplier.createdAt))}</small></td>
        <td>${C().escape(supplier.contactPerson || "—")}</td>
        <td>${C().escape(supplier.phone || "—")}</td>
        <td>${C().escape(supplier.email || "—")}</td>
        <td>${C().escape(supplier.address || "—")}</td>
        <td>${statusBadge(supplier.status)}</td>
        <td><div class="cell-actions">
          <button class="manage-button secondary small" type="button" data-supplier-edit="${id}">Edit</button>
          ${active ? `<button class="manage-button danger small" type="button" data-supplier-deactivate="${id}">Deactivate</button>` : ""}
        </div></td>
      </tr>`;
    }).join("") : `<tr><td colspan="7" class="manage-table-empty">No suppliers match this search.</td></tr>`);
    A().text("#supplier-count", `${list.length} of ${suppliers.length} suppliers`);
  }

  function renderStockIn() {
    const list = visibleRecords();
    const total = list.reduce((sum, record) => sum + (Number(record.lineTotal) || 0), 0);
    A().html("#stock-in-rows", list.length ? list.map((record) => `<tr>
      <td><strong>${C().escape(record.reference)}</strong></td>
      <td>${C().escape(C().date(record.receivedAt))}</td>
      <td>${C().escape(record.supplier || "Unspecified")}</td>
      <td><strong>${C().escape(record.product || record.productCode)}</strong><br><small>${C().escape(record.productCode || record.productId || "")}</small></td>
      <td>${C().escape(Number(record.quantity) || 0)}</td>
      <td>${C().escape(C().moneyDecimal(record.costPerUnit))}</td>
      <td><strong>${C().escape(C().moneyDecimal(record.lineTotal))}</strong></td>
      <td>${C().escape(record.receivedBy || "—")}</td>
      <td>${C().escape(record.notes || "—")}</td>
    </tr>`).join("") : `<tr><td colspan="9" class="manage-table-empty">No stock receipts match these filters.</td></tr>`);
    A().text("#stock-in-count", `${list.length} line(s) · ${C().moneyDecimal(total)} total`);
  }

  function renderSupplierFilter() {
    const select = document.querySelector("#stock-in-supplier-filter");
    if (!select) return;
    const current = select.value || stockSupplierFilter || "all";
    const options = [{ value: "all", label: "All suppliers" }];
    suppliers.forEach((supplier) => options.push({ value: String(supplier.id), label: supplier.name || String(supplier.id) }));
    records.forEach((record) => {
      const value = String(record.supplierId || record.supplier || "unspecified");
      if (!options.some((option) => option.value === value)) options.push({ value, label: record.supplier || "Unspecified" });
    });
    select.innerHTML = options.map((option) => `<option value="${C().escape(option.value)}">${C().escape(option.label)}</option>`).join("");
    stockSupplierFilter = options.some((option) => option.value === current) ? current : "all";
    select.value = stockSupplierFilter;
  }

  function bind() {
    document.querySelector("#add-supplier")?.addEventListener("click", () => openSupplierForm(null));
    document.querySelectorAll("[data-add-supplier]").forEach((button) => button.addEventListener("click", () => openSupplierForm(null)));
    document.querySelector("#supplier-search")?.addEventListener("input", (event) => { supplierSearch = event.target.value.trim().toLowerCase(); renderSuppliers(); });
    document.querySelector("#stock-in-search")?.addEventListener("input", (event) => { stockSearch = event.target.value.trim().toLowerCase(); renderStockIn(); });
    document.querySelector("#stock-in-supplier-filter")?.addEventListener("change", (event) => { stockSupplierFilter = event.target.value; renderStockIn(); });

    document.querySelectorAll("[data-supplier-tab]").forEach((button) => button.addEventListener("click", () => {
      document.querySelectorAll("[data-supplier-tab]").forEach((item) => {
        const active = item === button;
        item.classList.toggle("active", active);
        item.setAttribute("aria-selected", String(active));
      });
      document.querySelectorAll("[data-supplier-panel]").forEach((panel) => {
        panel.hidden = panel.id !== `${button.dataset.supplierTab}-panel`;
      });
    }));

    document.querySelector("#supplier-rows")?.addEventListener("click", (event) => {
      const edit = event.target.closest("[data-supplier-edit]");
      const deactivate = event.target.closest("[data-supplier-deactivate]");
      if (edit) openSupplierForm(suppliers.find((supplier) => String(supplier.id) === edit.dataset.supplierEdit));
      if (deactivate) deactivateSupplier(deactivate.dataset.supplierDeactivate);
    });

    document.querySelector("#supplier-form")?.addEventListener("submit", saveSupplier);
    document.querySelectorAll("[data-supplier-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("supplier-modal")));
    wireBackdrop("supplier-modal");

    document.querySelector("#receive-stock")?.addEventListener("click", openStockInForm);
    document.querySelector("#stock-in-form")?.addEventListener("submit", receiveStock);
    document.querySelectorAll("[data-stock-in-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("stock-in-modal")));
    wireBackdrop("stock-in-modal");
    document.querySelector("#add-stock-line")?.addEventListener("click", () => addStockLine());
    document.querySelector("#stock-lines")?.addEventListener("click", (event) => {
      const remove = event.target.closest("[data-remove-line]");
      if (!remove) return;
      remove.closest("[data-stock-line]")?.remove();
      renumberLines();
    });

    document.querySelector("#export-suppliers")?.addEventListener("click", exportSuppliersCsv);
    document.querySelector("#export-stock-in")?.addEventListener("click", exportStockInCsv);

    window.addEventListener("trippers:search", (event) => {
      const value = String(event.detail || "");
      supplierSearch = value.trim().toLowerCase();
      stockSearch = value.trim().toLowerCase();
      const supplierInput = document.querySelector("#supplier-search");
      const stockInput = document.querySelector("#stock-in-search");
      if (supplierInput) supplierInput.value = value;
      if (stockInput) stockInput.value = value;
      renderSuppliers();
      renderStockIn();
    });
  }

  function wireBackdrop(id) {
    const modal = document.getElementById(id);
    modal?.addEventListener("click", (event) => {
      if (event.target === modal) U().closeModal(id);
    });
  }

  async function refreshAll() {
    productChoices = (D().products() || []).slice();
    await Promise.all([loadSuppliers(), loadStockIn()]);
  }

  async function loadSuppliers() {
    try {
      const result = await API().getSuppliers();
      suppliers = Array.isArray(result?.suppliers) ? result.suppliers : [];
    } catch (error) {
      suppliers = [];
      U().toast(error.message || "Could not load suppliers.", "error");
    }
    renderSuppliers();
    renderSupplierFilter();
  }

  async function loadStockIn() {
    try {
      const result = await API().getStockIn();
      records = Array.isArray(result?.records) ? result.records : [];
    } catch (error) {
      records = [];
      U().toast(error.message || "Could not load stock receipts.", "error");
    }
    renderStockIn();
    renderSupplierFilter();
  }

  function openSupplierForm(supplier) {
    editingSupplierId = supplier ? String(supplier.id) : null;
    A().text("#supplier-modal-title", supplier ? `Edit ${supplier.name}` : "Add supplier");
    document.querySelector("#supplier-name").value = supplier?.name || "";
    document.querySelector("#supplier-contact").value = supplier?.contactPerson || "";
    document.querySelector("#supplier-phone").value = supplier?.phone || "";
    document.querySelector("#supplier-email").value = supplier?.email || "";
    document.querySelector("#supplier-address").value = supplier?.address || "";
    document.querySelector("#supplier-status").value = supplier && String(supplier.status).toLowerCase() === "active" ? "active" : "inactive";
    A().text("#supplier-error", "");
    U().openModal("supplier-modal");
  }

  async function saveSupplier(event) {
    event.preventDefault();
    const name = document.querySelector("#supplier-name").value.trim();
    const email = document.querySelector("#supplier-email").value.trim();
    if (name.length < 2 || name.length > 150) {
      A().text("#supplier-error", "Enter a supplier name between 2 and 150 characters.");
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      A().text("#supplier-error", "Enter a valid email address or leave it blank.");
      return;
    }
    const status = document.querySelector("#supplier-status").value === "active" ? "active" : "inactive";
    const payload = {
      name,
      contactPerson: document.querySelector("#supplier-contact").value.trim(),
      phone: document.querySelector("#supplier-phone").value.trim(),
      email,
      address: document.querySelector("#supplier-address").value.trim(),
      status,
      active: status === "active"
    };
    try {
      if (editingSupplierId) await API().updateSupplier(editingSupplierId, payload);
      else await API().createSupplier(payload);
      U().closeModal("supplier-modal");
      U().toast(editingSupplierId ? "Supplier updated" : "Supplier added");
      await refreshAll();
    } catch (error) {
      U().toast(error.message || "Could not save the supplier.", "error");
    }
  }

  async function deactivateSupplier(id) {
    const supplier = suppliers.find((item) => String(item.id) === id);
    if (!supplier) return;
    const confirmed = await U().confirmAction(`Deactivate supplier "${supplier.name}"? It will no longer be available for new stock receipts.`);
    if (!confirmed) return;
    try {
      await API().deactivateSupplier(id);
      U().toast("Supplier deactivated");
      await refreshAll();
    } catch (error) {
      U().toast(error.message || "Could not deactivate the supplier.", "error");
    }
  }

  function productOptions() {
    if (!productChoices.length) return `<option value="" disabled>No products available</option>`;
    return [`<option value="">Choose a product</option>`].concat(productChoices.map((product, index) => {
      const label = `${product.name || product.id || "Product"} · ${product.id || ""} · ${Number(product.stock) || 0} in stock`;
      return `<option value="${C().escape(index)}">${C().escape(label)}</option>`;
    })).join("");
  }

  function addStockLine() {
    const container = document.querySelector("#stock-lines");
    if (!container) return;
    container.insertAdjacentHTML("beforeend", `<div data-stock-line style="margin-bottom:14px">
      <p class="manage-hint" data-line-label style="margin:0 0 8px"></p>
      <div class="manage-form-row">
        <div class="manage-field"><label>Product</label><select class="manage-select stock-line-product">${productOptions()}</select></div>
        <div class="manage-field"><label>Quantity</label><input class="manage-input stock-line-quantity" type="number" min="1" step="1" placeholder="0"></div>
        <div class="manage-field"><label>Cost per unit (₱)</label><input class="manage-input stock-line-cost" type="number" min="0" step="0.01" placeholder="0.00"></div>
        <div class="manage-field"><label>Remove</label><button class="manage-button danger small" type="button" data-remove-line>Remove line</button></div>
      </div>
    </div>`);
    renumberLines();
  }

  function renumberLines() {
    document.querySelectorAll("#stock-lines [data-stock-line]").forEach((line, index) => {
      const label = line.querySelector("[data-line-label]");
      if (label) label.textContent = `Line ${index + 1}`;
    });
  }

  function openStockInForm() {
    const active = suppliers.filter((supplier) => String(supplier.status || "").toLowerCase() === "active");
    A().html("#stock-supplier", [`<option value="">Choose an active supplier</option>`].concat(active.map((supplier) =>
      `<option value="${C().escape(supplier.id)}">${C().escape(supplier.name)}</option>`
    )).join(""));
    document.querySelector("#stock-received-at").value = today();
    document.querySelector("#stock-notes").value = "";
    A().html("#stock-lines", "");
    A().text("#stock-in-error", "");
    addStockLine();
    U().openModal("stock-in-modal");
  }

  async function receiveStock(event) {
    event.preventDefault();
    A().text("#stock-in-error", "");
    try {
      const supplierId = document.querySelector("#stock-supplier").value;
      if (!supplierId) throw new Error("Choose an active supplier for this delivery.");
      const receivedAt = document.querySelector("#stock-received-at").value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(receivedAt)) throw new Error("Enter a valid received date.");
      const lines = Array.from(document.querySelectorAll("#stock-lines [data-stock-line]"));
      if (!lines.length) throw new Error("Add at least one product line.");

      const items = [];
      for (const line of lines) {
        const selectedProduct = line.querySelector(".stock-line-product").value;
        if (selectedProduct === "") throw new Error("Choose a product for every line.");
        const product = productChoices[Number(selectedProduct)];
        const quantity = Number(line.querySelector(".stock-line-quantity").value);
        const costPerUnit = Number(line.querySelector(".stock-line-cost").value);
        if (!product) throw new Error("Choose a product for every line.");
        if (!Number.isInteger(quantity) || quantity < 1) throw new Error("Each line needs a quantity of at least 1.");
        if (!Number.isFinite(costPerUnit) || costPerUnit < 0) throw new Error("Enter a valid cost per unit for every line.");
        items.push({ productId: product.id, quantity: Math.round(quantity), costPerUnit: Math.round(costPerUnit * 100) / 100 });
      }

      const result = await API().createStockIn({ supplierId: Number(supplierId), items, receivedAt, notes: document.querySelector("#stock-notes").value.trim() });
      try { await D().refresh(); } catch (error) { U().toast(error.message || "Could not refresh the shared catalog.", "error"); }
      U().closeModal("stock-in-modal");
      U().toast(`Stock received · ${result?.reference || "Saved"}`);
      await refreshAll();
    } catch (error) {
      A().text("#stock-in-error", error.message || "Could not receive stock.");
      U().toast(error.message || "Could not receive stock.", "error");
    }
  }

  function exportSuppliersCsv() {
    const rows = [["Name", "Contact person", "Phone", "Email", "Address", "Status", "Added"]];
    visibleSuppliers().forEach((supplier) => rows.push([
      supplier.name, supplier.contactPerson, supplier.phone, supplier.email, supplier.address, supplier.status, supplier.createdAt
    ]));
    U().downloadCsv("trippers-suppliers.csv", rows);
  }

  function exportStockInCsv() {
    const rows = [["Reference", "Received", "Supplier", "Product", "Code", "Quantity", "Cost per unit", "Line total", "Received by", "Notes"]];
    visibleRecords().forEach((record) => rows.push([
      record.reference, record.receivedAt, record.supplier, record.product, record.productCode,
      Number(record.quantity) || 0, record.costPerUnit, record.lineTotal, record.receivedBy, record.notes
    ]));
    U().downloadCsv("trippers-stock-in.csv", rows);
  }
})();
