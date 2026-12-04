/* Trippers Coffee - Admin point of sale, backed by the shared order/payment APIs. */
(function () {
  "use strict";

  const C = () => window.TrippersConfig;
  const D = () => window.TrippersData;
  const U = () => window.TrippersUI;
  const esc = (value) => C().escape(value);
  const money = (value) => C().moneyDecimal(value);
  let products = [];
  let productMap = new Map();
  let cart = [];
  let category = "All";
  let search = "";
  let selectedProduct = null;
  let pendingPayment = null;
  let completedOrder = null;
  let saleIdempotencyKey = "";
  let submitting = false;
  let lineSequence = 0;
  let taxRate = 0.08;
  let itemModal;

  window.TrippersPage.start({
    portal: "admin",
    page: "pos",
    title: "Point of sale",
    init: () => {
      taxRate = Math.max(0, Math.min(1, Number(D().settings().taxRate) || 0));
      syncCatalog();
      itemModal = window.bootstrap?.Modal ? window.bootstrap.Modal.getOrCreateInstance(document.querySelector("#pos-item-modal")) : null;
      renderCategories();
      renderProducts();
      renderCart();
      bind();
      updatePaymentFields();
    }
  });

  function syncCatalog() {
    const status = D().get("trippersProductStatus", {}) || {};
    const inventory = D().inventory() || {};
    products = D().products().filter((product) => {
      const stock = Number(inventory[product.id] ?? product.stock) || 0;
      return product && product.id && product.available !== false && status[product.id] !== "Archived" && stock > 0;
    }).map((product) => ({
      ...product,
      stock: Number(inventory[product.id] ?? product.stock) || 0,
      options: Array.isArray(product.options) ? product.options : []
    }));
    productMap = new Map(products.map((product) => [String(product.id), product]));
    renderCategories();
    renderProducts();
  }

  function renderCategories() {
    const names = ["All", ...new Set(products.map((product) => product.category).filter(Boolean))];
    const container = document.querySelector("#pos-category-list");
    if (!container) return;
    container.innerHTML = names.map((name) => `<button class="pos-category ${category === name ? "active" : ""}" type="button" data-pos-category="${esc(name)}" aria-pressed="${category === name}">${esc(name)}</button>`).join("");
  }

  function renderProducts() {
    const filtered = products.filter((product) => {
      const matchesCategory = category === "All" || product.category === category;
      const haystack = `${product.name} ${product.category || ""} ${product.description || ""}`.toLowerCase();
      return matchesCategory && (!search || haystack.includes(search));
    });
    const grid = document.querySelector("#pos-product-grid");
    const empty = document.querySelector("#pos-product-empty");
    if (grid) grid.innerHTML = filtered.map((product) => {
      const image = product.image ? `<img src="${esc(product.image)}" alt="" loading="lazy">` : `<span class="pos-product-fallback"><i class="bi bi-cup-hot" aria-hidden="true"></i></span>`;
      return `<button class="pos-product" type="button" data-pos-product="${esc(product.id)}" ${pendingPayment ? "disabled" : ""}>
        <span class="pos-product-image">${image}</span><span class="pos-product-info"><strong>${esc(product.name)}</strong><small>${esc(product.category || "Menu")} · ${product.stock} in stock</small><span>${money(product.price)}</span></span><span class="pos-product-add" aria-hidden="true"><i class="bi bi-plus-lg"></i></span>
      </button>`;
    }).join("");
    if (empty) empty.hidden = filtered.length > 0;
  }

  function openCustomizer(product) {
    selectedProduct = product;
    const title = document.querySelector("#pos-item-title");
    const categoryLabel = document.querySelector("#pos-item-category");
    const fields = document.querySelector("#pos-option-fields");
    const quantity = document.querySelector("#pos-item-quantity");
    const notes = document.querySelector("#pos-item-notes");
    if (title) title.textContent = product.name;
    if (categoryLabel) categoryLabel.textContent = product.category || "Menu item";
    if (quantity) { quantity.max = String(product.stock); quantity.value = "1"; }
    if (notes) notes.value = "";
    if (fields) fields.innerHTML = product.options.map((group, index) => {
      const key = String(group.key || `option-${index}`);
      const choices = Array.isArray(group.choices) ? group.choices : [];
      const required = Boolean(group.required);
      return `<div class="mb-3"><label class="form-label" for="pos-option-${index}">${esc(group.label || "Options")}${required ? " <span class=\"text-danger\">*</span>" : ""}</label><select class="form-select" id="pos-option-${index}" data-pos-option="${esc(key)}" data-pos-required="${required}"><option value="">${required ? "Choose an option" : "No preference"}</option>${choices.map((choice) => `<option value="${esc(choice.label)}" data-price="${Number(choice.price) || 0}">${esc(choice.label)}${Number(choice.price) ? ` (+${money(choice.price)})` : ""}</option>`).join("")}</select></div>`;
    }).join("");
    if (fields) fields.querySelectorAll("select").forEach((select) => {
      if (select.dataset.posRequired === "true" && select.options.length > 1) select.selectedIndex = 1;
    });
    updateItemPrice();
    itemModal?.show();
  }

  function selectedOptions() {
    const result = {};
    document.querySelectorAll("#pos-option-fields [data-pos-option]").forEach((select) => {
      const option = select.selectedOptions[0];
      if (select.value) result[select.dataset.posOption] = { label: select.value, price: Number(option?.dataset.price) || 0 };
    });
    return result;
  }

  function currentUnitPrice() {
    return (Number(selectedProduct?.price) || 0) + Object.values(selectedOptions()).reduce((sum, option) => sum + (Number(option.price) || 0), 0);
  }

  function updateItemPrice() {
    const price = document.querySelector("#pos-item-price");
    if (price) price.textContent = money(currentUnitPrice());
  }

  function subtotal() {
    return cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  }

  function total() {
    const sub = subtotal();
    return sub + Math.round(sub * taxRate * 100) / 100;
  }

  function renderCart() {
    const container = document.querySelector("#pos-cart");
    if (!container) return;
    container.innerHTML = cart.length ? cart.map((item) => `
      <article class="pos-cart-item">
        <div class="pos-cart-item-main"><strong>${esc(item.name)}</strong><span>${money(item.unitPrice)} each</span>${item.optionLabels ? `<small>${esc(item.optionLabels)}</small>` : ""}${item.notes ? `<small>Note: ${esc(item.notes)}</small>` : ""}</div>
        <div class="pos-line-controls"><button type="button" data-pos-line="${item.lineId}" data-pos-action="dec" aria-label="Decrease ${esc(item.name)} quantity" ${pendingPayment ? "disabled" : ""}><i class="bi bi-dash"></i></button><span>${item.quantity}</span><button type="button" data-pos-line="${item.lineId}" data-pos-action="inc" aria-label="Increase ${esc(item.name)} quantity" ${pendingPayment || item.quantity >= item.stock ? "disabled" : ""}><i class="bi bi-plus"></i></button><button class="pos-remove-line" type="button" data-pos-line="${item.lineId}" data-pos-action="remove" aria-label="Remove ${esc(item.name)}" ${pendingPayment ? "disabled" : ""}><i class="bi bi-trash3"></i></button></div>
      </article>`).join("") : `<div class="pos-cart-empty"><i class="bi bi-bag" aria-hidden="true"></i><strong>Your order is empty</strong><span>Select a menu item to get started.</span></div>`;
    const count = cart.reduce((sum, item) => sum + item.quantity, 0);
    const sub = subtotal();
    const tax = Math.round(sub * taxRate * 100) / 100;
    document.querySelector("#pos-item-count").textContent = `${count} item${count === 1 ? "" : "s"}`;
    document.querySelector("#pos-subtotal").textContent = money(sub);
    document.querySelector("#pos-tax").textContent = money(tax);
    document.querySelector("#pos-total").textContent = money(sub + tax);
    const cash = document.querySelector("#pos-cash-received");
    if (cash && Number(cash.value) < sub + tax) cash.value = sub + tax ? (sub + tax).toFixed(2) : "";
    renderCashChange();
    const locked = Boolean(pendingPayment);
    document.querySelectorAll("#pos-customer, #pos-order-note, #pos-payment-method, #pos-cash-received, #pos-clear").forEach((node) => { node.disabled = locked || submitting; });
    document.querySelector("#pos-payment-reference").disabled = submitting;
    document.querySelector("#pos-complete").disabled = submitting;
    document.querySelector("#pos-complete").innerHTML = pendingPayment ? `<i class="bi bi-arrow-repeat me-2" aria-hidden="true"></i>Retry payment recording` : `<i class="bi bi-check2-circle me-2" aria-hidden="true"></i>Complete sale`;
    renderProducts();
  }

  function renderCashChange() {
    const cash = Number(document.querySelector("#pos-cash-received")?.value) || 0;
    const due = total();
    const change = Math.max(0, cash - due);
    const label = document.querySelector("#pos-change");
    if (label) label.textContent = `Change: ${money(change)}`;
  }

  function updatePaymentFields() {
    const isCash = document.querySelector("#pos-payment-method")?.value === "Cash";
    document.querySelector("#pos-cash-fields").hidden = !isCash;
    document.querySelector("#pos-reference-fields").hidden = isCash;
    renderCashChange();
  }

  function clearResult() {
    const result = document.querySelector("#pos-result");
    if (result) { result.hidden = true; result.innerHTML = ""; }
    completedOrder = null;
  }

  function bind() {
    document.querySelector("#pos-category-list")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-pos-category]");
      if (!button) return;
      category = button.dataset.posCategory;
      renderCategories();
      renderProducts();
    });
    document.querySelector("#pos-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); renderProducts(); });
    document.querySelector("#pos-product-grid")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-pos-product]");
      const product = button && productMap.get(button.dataset.posProduct);
      if (product && !pendingPayment) openCustomizer(product);
    });
    document.querySelector("#pos-option-fields")?.addEventListener("change", updateItemPrice);
    document.querySelector("#pos-item-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!selectedProduct || pendingPayment) return;
      const options = selectedOptions();
      const missing = selectedProduct.options.find((group, index) => group.required && !options[String(group.key || `option-${index}`)]);
      if (missing) { U().toast(`Choose ${missing.label || "an option"} before adding this item.`, "error"); return; }
      const quantityInput = document.querySelector("#pos-item-quantity");
      const quantity = Math.max(1, Math.min(selectedProduct.stock, Number.parseInt(quantityInput.value, 10) || 1));
      const notes = document.querySelector("#pos-item-notes").value.trim();
      const optionLabels = Object.values(options).map((value) => value.label).join(", ");
      cart.push({ lineId: ++lineSequence, id: String(selectedProduct.id), name: selectedProduct.name, quantity, stock: selectedProduct.stock, unitPrice: currentUnitPrice(), options, optionLabels, notes });
      saleIdempotencyKey = "";
      clearResult();
      renderCart();
      itemModal?.hide();
    });
    document.querySelector("#pos-cart")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-pos-action]");
      if (!button || pendingPayment) return;
      const item = cart.find((line) => line.lineId === Number(button.dataset.posLine));
      if (!item) return;
      if (button.dataset.posAction === "inc" && item.quantity < item.stock) item.quantity += 1;
      if (button.dataset.posAction === "dec") item.quantity -= 1;
      if (button.dataset.posAction === "remove" || item.quantity < 1) cart = cart.filter((line) => line !== item);
      saleIdempotencyKey = "";
      clearResult();
      renderCart();
    });
    document.querySelector("#pos-payment-method")?.addEventListener("change", updatePaymentFields);
    document.querySelector("#pos-cash-received")?.addEventListener("input", renderCashChange);
    document.querySelector("#pos-clear")?.addEventListener("click", () => {
      if (pendingPayment) return;
      cart = [];
      resetSaleFields();
      clearResult();
      renderCart();
    });
    document.querySelector("#pos-complete")?.addEventListener("click", completeSale);
    document.querySelector("#pos-result")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-pos-print]");
      if (button && completedOrder) printReceipt(completedOrder);
    });
  }

  async function completeSale() {
    if (submitting || (!pendingPayment && cart.length === 0)) return;
    const method = document.querySelector("#pos-payment-method").value;
    const reference = document.querySelector("#pos-payment-reference").value.trim();
    const amountPaid = method === "Cash" ? Number(document.querySelector("#pos-cash-received").value) || 0 : total();
    if (!pendingPayment && method === "Cash" && amountPaid < total()) {
      U().toast("Cash received must cover the order total.", "error");
      return;
    }
    if (!pendingPayment && method !== "Cash" && !reference) {
      U().toast("Enter the approval or transaction reference for the successful payment.", "error");
      return;
    }
    submitting = true;
    renderCart();
    try {
      if (pendingPayment) {
        await window.TrippersAPI.recordPayment({ orderNumber: pendingPayment.orderNumber, method: pendingPayment.method, amountPaid: pendingPayment.amountPaid, reference: document.querySelector("#pos-payment-reference").value.trim(), note: "Recorded from Admin point of sale" });
        const preparing = await markPreparing(pendingPayment.orderNumber);
        completedOrder = { ...pendingPayment.order, status: preparing ? "Preparing" : pendingPayment.order.status, paymentStatus: "paid", payment: pendingPayment.method, amountPaid: pendingPayment.amountPaid };
        pendingPayment = null;
        await refreshAfterSale();
        cart = [];
        resetSaleFields();
        showSuccess(completedOrder);
        renderCart();
        return;
      }

      const orderInput = {
        idempotencyKey: saleIdempotencyKey || (saleIdempotencyKey = window.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`),
        channel: "pos",
        fulfillment: "Pickup",
        customer: document.querySelector("#pos-customer").value.trim() || "Walk-in Customer",
        customerEmail: "",
        phone: "",
        payment: method,
        amountPaid: method === "Cash" ? amountPaid : 0,
        note: document.querySelector("#pos-order-note").value.trim(),
        items: cart.map((item) => ({ id: item.id, quantity: item.quantity, options: item.options, notes: item.notes }))
      };
      const created = await window.TrippersAPI.createOrder(orderInput);
      if (method !== "Cash") {
        pendingPayment = { orderNumber: created.order.id, method, amountPaid, order: created.order };
        await window.TrippersAPI.recordPayment({ orderNumber: created.order.id, method, amountPaid, reference, note: "Recorded from Admin point of sale" });
        const preparing = await markPreparing(created.order.id);
        completedOrder = { ...created.order, status: preparing ? "Preparing" : created.order.status, paymentStatus: "paid", payment: method, amountPaid };
        pendingPayment = null;
      } else {
        completedOrder = created.order;
      }
      await refreshAfterSale();
      cart = [];
      resetSaleFields();
      showSuccess(completedOrder);
      renderCart();
    } catch (error) {
      if (pendingPayment) showPendingPaymentError(error);
      else {
        U().toast(error.message || "Could not complete the sale.", "error");
        const result = document.querySelector("#pos-result");
        if (result) { result.hidden = true; result.innerHTML = ""; }
      }
    } finally {
      submitting = false;
      renderCart();
    }
  }

  async function markPreparing(orderNumber) {
    try {
      await window.TrippersAPI.updateOrderStatus(orderNumber, "Preparing", "In-store payment completed");
      return true;
    } catch (error) {
      U().toast(`Payment recorded; update order ${orderNumber} to Preparing from Orders. ${error.message || ""}`, "info");
      return false;
    }
  }

  async function refreshAfterSale() {
    try {
      await D().refresh();
      syncCatalog();
    } catch { /* The sale is saved; navigation can refresh live data later. */ }
  }

  function resetSaleFields() {
    saleIdempotencyKey = "";
    document.querySelector("#pos-customer").value = "";
    document.querySelector("#pos-order-note").value = "";
    document.querySelector("#pos-cash-received").value = "";
    document.querySelector("#pos-payment-reference").value = "";
    document.querySelector("#pos-payment-method").value = "Cash";
    updatePaymentFields();
  }

  function showPendingPaymentError(error) {
    const result = document.querySelector("#pos-result");
    if (!result) return;
    result.hidden = false;
    result.className = "pos-result is-warning";
    result.innerHTML = `<strong>Order ${esc(pendingPayment.orderNumber)} is saved; its payment is still pending.</strong><span>${esc(error.message || "Payment could not be recorded.")} Retry recording it, or open the payment record to finish later.</span><a href="admin/payments/?order=${encodeURIComponent(pendingPayment.orderNumber)}">Open this payment</a>`;
    U().toast("Order saved, but payment still needs to be recorded.", "error");
  }

  function showSuccess(order) {
    const result = document.querySelector("#pos-result");
    if (!result || !order) return;
    result.hidden = false;
    result.className = "pos-result is-success";
    result.innerHTML = `<strong>Sale complete · ${esc(order.id)}</strong><span>${esc(order.customer || "Walk-in Customer")} · ${money(order.total)} · ${esc(order.payment || "Cash")}</span><div><button class="btn btn-sm btn-outline-light" type="button" data-pos-print><i class="bi bi-printer me-1" aria-hidden="true"></i>Print receipt</button><a href="admin/orders/">View orders</a></div>`;
  }

  function printReceipt(order) {
    const rows = (order.items || []).map((item) => `<tr><td>${esc(item.name)} × ${Number(item.quantity) || 1}${item.options && Object.keys(item.options).length ? `<br><small>${esc(Object.values(item.options).map((option) => typeof option === "string" ? option : option.label).join(", "))}</small>` : ""}</td><td>${money(item.subtotal ?? (Number(item.price) * Number(item.quantity)))}</td></tr>`).join("");
    const html = `${U().receiptHeader(order.id, C().dateTime(order.createdAt))}<p>Customer: ${esc(order.customer || "Walk-in Customer")} · In-store</p><table><thead><tr><th>Item</th><th>Amount</th></tr></thead><tbody>${rows}<tr><th>Subtotal</th><td>${money(order.subtotal)}</td></tr><tr><th>Tax</th><td>${money(order.tax)}</td></tr><tr><th>Payment</th><td>${esc(order.payment || "Cash")} · ${esc(order.paymentStatus || "paid")}</td></tr><tr><th>Amount received</th><td>${money(order.amountPaid)}</td></tr><tr><th>Change</th><td>${money(order.changeAmount)}</td></tr></tbody></table><p class="print-total">Total: ${money(order.total)}</p>`;
    U().print(`Receipt ${order.id}`, html);
  }
})();
