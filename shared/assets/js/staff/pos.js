/* Trippers Coffee - Staff point-of-sale order builder and payment capture.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const STORAGE = { cart: "trippersPosCart", held: "trippersPosHeld" };
  const config = () => window.TrippersConfig;
  const data = () => window.TrippersData;
  const ui = () => window.TrippersUI;
  const escape = (value) => config().escape(value);
  const money = (value) => config().moneyDecimal(value);

  let user = null;
  let products = [];
  let inventory = {};
  let productStatus = {};
  let productMap = new Map();
  let cart = [];
  let activeCategory = "All";
  let searchTerm = "";
  let popularOnly = false;
  let selectedItem = null;
  let selectedOptions = {};
  let customizerQuantity = 1;
  let paymentMethod = "";
  let paymentConfig = { methods: {} };
  let paymentSubmitting = false;
  let paymentOrderNumber = "";
  let paymentRequestKey = "";
  let paymentAmountReceived = 0;
  let taxRate = 0.08;
  let orderSequence = 1042;
  let lastReceipt = null;
  let toastTimer;
  let clockTimer;
  let backdropTimer;

  document.addEventListener("DOMContentLoaded", () => {
    window.TrippersPage.start({
      portal: "cashier",
      page: "pos",
      title: "POS",
      init: async ({ user: currentUser }) => {
        user = currentUser;
        await loadPaymentConfig();
        loadCatalog();
        cart = normalizeCart(readLocal(STORAGE.cart, []));
        orderSequence = nextOrderSequence(data().orders());
        bindEvents();
        setDateAndTime();
        window.clearInterval(clockTimer);
        clockTimer = window.setInterval(setDateAndTime, 30000);
        renderCategoryTabs();
        renderMenu();
        renderOrder();
        renderRecentOrders();
        updateMetrics();
        updateHoldLink();
        setText("#order-number", `#${orderSequence}`);
        if (window.TrippersQueue?.mount) {
          window.TrippersQueue.mount({ user, onChange: () => { renderRecentOrders(); updateMetrics(); } });
        }
        await handlePaymentReturn();
      }
    });
  });

  function bindEvents() {
    document.querySelector("#category-tabs")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-category]");
      if (!button) return;
      activeCategory = button.dataset.category;
      document.querySelectorAll("#category-tabs [data-category]").forEach((tab) => {
        const selected = tab === button;
        tab.classList.toggle("active", selected);
        tab.setAttribute("aria-selected", String(selected));
      });
      renderMenu();
    });

    document.querySelector("#menu-grid")?.addEventListener("click", (event) => {
      const item = event.target.closest("[data-product-id]");
      if (item) openCustomizer(item.dataset.productId);
    });

    document.querySelector("#menu-search")?.addEventListener("input", (event) => {
      searchTerm = event.target.value.trim().toLowerCase();
      renderMenu();
    });

    document.querySelector("#popular-filter")?.addEventListener("click", () => {
      popularOnly = !popularOnly;
      updatePopularButton();
      renderMenu();
    });
    document.querySelector("#clear-filters")?.addEventListener("click", clearFilters);

    document.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => {
      document.querySelectorAll("[data-mode]").forEach((item) => item.classList.toggle("active", item === button));
      showToast(`${button.dataset.mode === "drive" ? "Drive-thru" : "Counter"} mode selected`);
    }));
    document.querySelectorAll("[data-quick-action]").forEach((button) => button.addEventListener("click", () => handleQuickAction(button.dataset.quickAction)));

    document.querySelector("#order-items")?.addEventListener("click", handleOrderItemClick);
    document.querySelector("#clear-order")?.addEventListener("click", clearOrder);
    document.querySelector("#charge-button")?.addEventListener("click", openPayment);
    document.querySelector("#hold-order")?.addEventListener("click", holdOrder);
    document.querySelector("#hold-link")?.addEventListener("click", () => {
      if (readLocal(STORAGE.held, null)) resumeHeldOrder();
      else holdOrder();
    });

    document.querySelector("#customizer-close")?.addEventListener("click", closeCustomizer);
    document.querySelector("#customizer-options")?.addEventListener("click", (event) => {
      const button = event.target.closest(".option-button");
      if (!button) return;
      const group = button.closest("[data-option-group]");
      if (!group || !selectedItem) return;
      const optionGroup = (selectedItem.options || []).find((entry) => entry.key === group.dataset.optionGroup);
      const choice = optionGroup?.choices.find((entry) => entry.label === button.dataset.choice);
      if (!choice) return;
      selectedOptions[group.dataset.optionGroup] = { label: choice.label, price: Number(choice.price) || 0 };
      group.querySelectorAll(".option-button").forEach((item) => item.classList.toggle("selected", item === button));
      updateCustomizerPrice();
    });
    document.querySelectorAll("[data-custom-quantity]").forEach((button) => button.addEventListener("click", () => {
      const max = Math.max(1, selectedItem?.stock ?? 99);
      customizerQuantity = Math.max(1, Math.min(max, customizerQuantity + (button.dataset.customQuantity === "increase" ? 1 : -1)));
      updateCustomizerQuantity();
      updateCustomizerPrice();
    }));
    document.querySelector("#add-custom-item")?.addEventListener("click", addCustomItemToOrder);

    document.querySelector("#payment-close")?.addEventListener("click", closePayment);
    document.querySelectorAll("[data-payment-method]").forEach((button) => button.addEventListener("click", () => {
      if (button.disabled || paymentSubmitting) return;
      paymentMethod = button.dataset.paymentMethod;
      paymentAmountReceived = 0;
      renderPayment();
    }));
    document.querySelector("#payment-detail")?.addEventListener("input", (event) => {
      if (!event.target.matches("#cash-received")) return;
      paymentAmountReceived = Math.max(0, Number.parseFloat(event.target.value) || 0);
      updateCashChange();
    });
    document.querySelector("#confirm-payment")?.addEventListener("click", completePayment);
    document.querySelector("#retry-payment")?.addEventListener("click", retryPendingPayment);
    document.querySelector("#check-payment")?.addEventListener("click", checkPendingPayment);
    document.querySelector("#start-new-order")?.addEventListener("click", startNewOrder);
    document.querySelector("#print-receipt")?.addEventListener("click", printReceipt);

    document.querySelector("#modal-backdrop")?.addEventListener("click", () => {
      if (document.querySelector("#customizer-modal.is-open")) closeCustomizer();
      else closePayment();
    });
    document.addEventListener("keydown", handleGlobalKeydown);
  }

  async function reloadShared() {
    try {
      await data().refresh();
    } catch { /* Keep the counter usable while offline. */ }
    loadCatalog();
    cart = normalizeCart(cart);
    saveCart();
    orderSequence = Math.max(orderSequence, nextOrderSequence(data().orders()));
    renderMenu();
    renderOrder();
    renderRecentOrders();
    updateMetrics();
  }

  function loadCatalog() {
    const settings = data().settings() || {};
    taxRate = Number.isFinite(Number(settings.taxRate)) && Number(settings.taxRate) >= 0 ? Number(settings.taxRate) : 0.08;
    inventory = data().inventory() || {};
    productStatus = data().get("trippersProductStatus", {}) || {};
    products = (data().products() || []).filter((item) => item && item.id).map((item) => {
      const stock = Number(Object.prototype.hasOwnProperty.call(inventory, item.id) ? inventory[item.id] : item.stock);
      const safeStock = Number.isFinite(stock) ? Math.max(0, stock) : 0;
      const status = productStatus[item.id] || "Active";
      return {
        ...item,
        stock: safeStock,
        status,
        available: item.available !== false && status !== "Archived" && safeStock > 0
      };
    });
    productMap = new Map(products.map((item) => [item.id, item]));
    setText("#tax-rate-label", `${Math.round(taxRate * 1000) / 10}%`);
  }

  function renderCategoryTabs() {
    const container = document.querySelector("#category-tabs");
    if (!container) return;
    const names = [...new Set(products.map((item) => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (activeCategory !== "All" && !names.includes(activeCategory)) activeCategory = "All";
    container.innerHTML = [
      `<button class="category-tab ${activeCategory === "All" ? "active" : ""}" type="button" data-category="All" role="tab" aria-selected="${activeCategory === "All"}"><span>✦</span> All items</button>`,
      ...names.map((name) => `<button class="category-tab ${activeCategory === name ? "active" : ""}" type="button" data-category="${escape(name)}" role="tab" aria-selected="${activeCategory === name}">${escape(name)}</button>`)
    ].join("");
  }

  function renderMenu() {
    const grid = document.querySelector("#menu-grid");
    if (!grid) return;
    const filtered = products.filter((item) => {
      if (!item.available) return false;
      const categoryMatch = activeCategory === "All" || item.category === activeCategory;
      const haystack = `${item.name} ${item.category} ${item.description || ""} ${item.badge || ""}`.toLowerCase();
      const searchMatch = !searchTerm || haystack.includes(searchTerm);
      return categoryMatch && searchMatch && (!popularOnly || isPopular(item));
    });
    grid.innerHTML = filtered.map(menuItemTemplate).join("");
    const empty = document.querySelector("#menu-empty");
    if (empty) empty.hidden = filtered.length > 0;
  }

  function isPopular(item) {
    return Boolean(item.bestSeller || item.featured || /popular|best seller|house favorite/i.test(item.badge || ""));
  }

  function menuItemTemplate(item) {
    const badge = item.badge ? `<span class="item-badge">${escape(item.badge)}</span>` : "";
    const image = item.image ? `<img src="${escape(item.image)}" alt="${escape(item.name)}" loading="lazy" onerror="this.style.display='none'">` : "";
    return `<button class="menu-item" type="button" data-product-id="${escape(item.id)}">
      <span class="item-art"><span class="item-art-fallback" aria-hidden="true">${escape(item.emoji || "☕")}</span>${image}${badge}</span>
      <span class="item-body"><strong>${escape(item.name)}</strong><small>${escape(item.description || "Made fresh to order")}</small><span class="item-footer"><span class="item-price">${money(item.price)}</span><span class="item-add" aria-hidden="true">+</span></span></span>
    </button>`;
  }

  function openCustomizer(productId) {
    const item = productMap.get(productId);
    if (!item) return;
    if (!item.available) {
      showToast(`${item.name} is unavailable right now`);
      return;
    }
    selectedItem = item;
    customizerQuantity = 1;
    selectedOptions = {};
    (item.options || []).forEach((group) => {
      if (group.required && group.choices?.length) {
        selectedOptions[group.key] = { label: group.choices[0].label, price: Number(group.choices[0].price) || 0 };
      }
    });
    setText("#customizer-category", item.category || "Menu");
    setText("#customizer-title", item.name);
    setText("#customizer-description", item.description || "");
    const art = document.querySelector("#customizer-art");
    if (art) {
      art.innerHTML = `<span class="customizer-art-fallback" aria-hidden="true">${escape(item.emoji || "☕")}</span>${item.image ? `<img src="${escape(item.image)}" alt="${escape(item.name)}" onerror="this.style.display='none'">` : ""}`;
    }
    const options = document.querySelector("#customizer-options");
    if (options) {
      options.innerHTML = (item.options || []).length
        ? item.options.map(optionGroupTemplate).join("")
        : `<div class="non-drink-note"><span>✦</span><p>Made fresh to order. Add a note below if you’d like the barista to customize it.</p></div>`;
    }
    const notes = document.querySelector("#item-notes");
    if (notes) notes.value = "";
    updateCustomizerQuantity();
    updateCustomizerPrice();
    openModal(document.querySelector("#customizer-modal"));
  }

  function optionGroupTemplate(group) {
    const selected = selectedOptions[group.key]?.label || group.choices?.[0]?.label;
    const choices = Array.isArray(group.choices) ? group.choices : [];
    return `<div class="option-group" data-option-group="${escape(group.key)}">
      <div class="option-group-heading"><span>${escape(group.label)}${group.required ? " *" : ""}</span><small>${group.required ? "Required" : "Optional"}</small></div>
      <div class="option-grid">${choices.map((choice) => `<button class="option-button ${choice.label === selected ? "selected" : ""}" type="button" data-choice="${escape(choice.label)}">${escape(choice.label)}${Number(choice.price) ? ` +${money(choice.price)}` : ""}</button>`).join("")}</div>
    </div>`;
  }

  function updateCustomizerQuantity() {
    setText("#customizer-quantity", String(customizerQuantity));
  }

  function updateCustomizerPrice() {
    setText("#customizer-price", money(customizerUnitPrice() * customizerQuantity));
  }

  function customizerUnitPrice() {
    if (!selectedItem) return 0;
    return Number(selectedItem.price || 0) + Object.values(selectedOptions).reduce((sum, option) => sum + (Number(option.price) || 0), 0);
  }

  function addCustomItemToOrder() {
    if (!selectedItem) return;
    if (!selectedItem.available || selectedItem.stock < 1) {
      showToast(`${selectedItem.name} is out of stock`);
      closeCustomizer();
      return;
    }
    const itemName = selectedItem.name;
    const notes = String(document.querySelector("#item-notes")?.value || "").trim().slice(0, 200);
    const options = { ...selectedOptions };
    const key = makeCartKey(selectedItem.id, options, notes);
    const existing = cart.find((item) => item.key === key);
    const max = selectedItem.stock;
    if (existing) {
      const next = existing.quantity + customizerQuantity;
      if (next > max) {
        showToast(`Only ${max} available for ${selectedItem.name}`);
        return;
      }
      existing.quantity = next;
    } else {
      cart.push({ key, id: selectedItem.id, options, notes, quantity: Math.min(customizerQuantity, max) });
    }
    saveCart();
    renderOrder();
    closeCustomizer();
    showToast(`${itemName} added to the ticket`);
  }

  function renderOrder() {
    const container = document.querySelector("#order-items");
    if (!container) return;
    const hasItems = cart.length > 0;
    const empty = document.querySelector("#order-empty");
    if (empty) empty.hidden = hasItems;
    container.hidden = !hasItems;
    container.innerHTML = hasItems ? cart.map(orderItemTemplate).join("") : "";
    updateTotals();
  }

  function orderItemTemplate(item) {
    const product = productMap.get(item.id);
    if (!product) return "";
    const modifiers = Object.values(item.options || {}).map((option) => option.label).join(" · ");
    const detail = [modifiers, item.notes ? `Note: ${item.notes}` : ""].filter(Boolean).join(" · ");
    return `<article class="order-item" data-line-key="${escape(item.key)}">
      <div class="order-item-art"><span aria-hidden="true">${escape(product.emoji || "☕")}</span>${product.image ? `<img src="${escape(product.image)}" alt="" onerror="this.style.display='none'">` : ""}</div>
      <div class="order-item-copy"><strong>${escape(product.name)}</strong><small title="${escape(detail)}">${escape(detail || "Standard build")}</small><div class="order-item-bottom"><div class="order-item-quantity"><button type="button" data-quantity-action="decrease" aria-label="Decrease ${escape(product.name)}">−</button><span>${item.quantity}</span><button type="button" data-quantity-action="increase" aria-label="Increase ${escape(product.name)}">+</button></div><button class="order-item-remove" type="button" data-quantity-action="remove">Remove</button></div></div>
      <strong class="order-item-price">${money(lineUnitPrice(item) * item.quantity)}</strong>
    </article>`;
  }

  function handleOrderItemClick(event) {
    const button = event.target.closest("[data-quantity-action]");
    const row = event.target.closest("[data-line-key]");
    if (!button || !row) return;
    const line = cart.find((item) => item.key === row.dataset.lineKey);
    if (!line) return;
    const action = button.dataset.quantityAction;
    const product = productMap.get(line.id);
    if (action === "increase") {
      const max = product?.stock ?? 0;
      if (line.quantity >= max) {
        showToast(`Only ${max} available for ${product?.name || "this item"}`);
        return;
      }
      line.quantity = Math.min(99, line.quantity + 1);
    }
    if (action === "decrease") line.quantity -= 1;
    if (line.quantity <= 0 || action === "remove") cart = cart.filter((item) => item.key !== line.key);
    saveCart();
    renderOrder();
  }

  function updateTotals() {
    const subtotal = cartSubtotal();
    const tax = round2(subtotal * taxRate);
    const total = round2(subtotal + tax);
    setText("#order-subtotal", money(subtotal));
    setText("#order-tax", money(tax));
    setText("#order-total", money(total));
    setText("#charge-amount", money(total));
    const chargeButton = document.querySelector("#charge-button");
    if (chargeButton) chargeButton.disabled = cart.length === 0;
  }

  function cartSubtotal() {
    return round2(cart.reduce((sum, line) => sum + lineUnitPrice(line) * line.quantity, 0));
  }

  function lineUnitPrice(line) {
    const product = productMap.get(line.id);
    if (!product) return 0;
    return Number(product.price || 0) + optionTotal(line.options);
  }

  function validateCart() {
    for (const line of cart) {
      const product = productMap.get(line.id);
      if (!product || !product.available) return `${product?.name || "An item"} is no longer available`;
      if (line.quantity > product.stock) return `Only ${product.stock} available for ${product.name}`;
    }
    return null;
  }

  async function loadPaymentConfig() {
    try {
      const response = await window.TrippersAPI.paymentConfig();
      paymentConfig = response?.payment || { methods: {} };
    } catch {
      paymentConfig = { methods: {}, message: "Payment settings could not be loaded. Cash remains available." };
    }
  }

  function createPaymentRequestKey() {
    return window.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  }

  function paymentName(method = paymentMethod) {
    return ({ cash: "Cash", gcash: "GCash", maya: "Maya", card: "Card" })[method] || "";
  }

  function setPaymentFeedback(message, isError = false) {
    const feedback = document.querySelector("#payment-feedback");
    if (!feedback) return;
    feedback.textContent = message;
    feedback.hidden = !message;
    feedback.classList.toggle("error", Boolean(isError));
  }

  function openPayment() {
    if (!cart.length) { showToast("Add a menu item before charging"); return; }
    const problem = validateCart();
    if (problem) { showToast(problem); return; }
    paymentMethod = "";
    paymentAmountReceived = 0;
    paymentSubmitting = false;
    paymentOrderNumber = "";
    paymentRequestKey = createPaymentRequestKey();
    setPaymentFeedback("", false);
    document.querySelector("#payment-status-actions")?.setAttribute("hidden", "");
    renderPayment();
    const view = document.querySelector("#payment-view");
    const success = document.querySelector("#payment-success");
    if (view) view.hidden = false;
    if (success) success.hidden = true;
    openModal(document.querySelector("#payment-modal"));
  }

  function renderPayment() {
    const subtotal = cartSubtotal();
    const total = round2(subtotal + round2(subtotal * taxRate));
    const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
    setText("#payment-total", money(total));
    setText("#payment-order-number", paymentOrderNumber || "Assigned at payment");
    setText("#payment-item-count", `${itemCount} ${itemCount === 1 ? "item" : "items"}`);
    setText("#confirm-payment-amount", money(total));
    document.querySelectorAll("[data-payment-method]").forEach((button) => {
      const method = button.dataset.paymentMethod;
      const available = method === "cash" || Boolean(paymentConfig.methods?.[paymentName(method)]);
      button.disabled = !available || paymentSubmitting || Boolean(paymentOrderNumber);
      button.classList.toggle("active", method === paymentMethod);
      button.setAttribute("aria-pressed", String(method === paymentMethod));
      const small = button.querySelector("small");
      if (small && method !== "cash" && !available) small.textContent = "Unavailable until payment is configured";
    });
    const confirm = document.querySelector("#confirm-payment");
    const note = document.querySelector("#payment-note");
    const onlineAvailable = Boolean(paymentConfig.methods?.[paymentName()]);
    if (confirm) confirm.disabled = !paymentMethod || paymentSubmitting || !cart.length || (paymentMethod !== "cash" && !onlineAvailable);
    if (note) note.textContent = paymentMethod === "cash"
      ? "Pay at Pickup. Cash is collected when the customer receives the order."
      : paymentMethod
        ? "Online payment opens a secure PayMongo checkout. The sale remains pending until PayMongo confirms payment."
        : (paymentConfig.message || "Select one payment method to continue. Online payment details are handled by PayMongo.");
    const detail = document.querySelector("#payment-detail");
    if (!detail) return;
    if (!paymentMethod) {
      detail.innerHTML = `<p>Select Cash, GCash, Maya, or Card to see the payment instructions.</p>`;
    } else if (paymentMethod === "cash") {
      detail.innerHTML = `<p>Pay at Pickup</p><div class="payment-detail-row"><span>Cash collected</span><strong id="cash-change">${money(0)} change</strong></div><label class="sr-only" for="cash-received">Cash received</label><input id="cash-received" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Cash received" value="" aria-label="Cash received">`;
      window.setTimeout(() => document.querySelector("#cash-received")?.focus(), 40);
    } else if (paymentMethod === "gcash") {
      detail.innerHTML = `<p>GCash payment</p><div class="payment-detail-row"><span>Next step</span><strong>${onlineAvailable ? "Continue to secure GCash checkout" : "Not configured"}</strong></div><div class="payment-detail-row"><span>Confirmation</span><strong>Pending until PayMongo verifies payment</strong></div>`;
    } else if (paymentMethod === "maya") {
      detail.innerHTML = `<p>Maya payment</p><div class="payment-detail-row"><span>Next step</span><strong>${onlineAvailable ? "Continue to secure Maya checkout" : "Not configured"}</strong></div><div class="payment-detail-row"><span>Confirmation</span><strong>Pending until PayMongo verifies payment</strong></div>`;
    } else {
      detail.innerHTML = `<p>Debit or credit card</p><div class="payment-detail-row"><span>Next step</span><strong>${onlineAvailable ? "Continue to secure card checkout" : "Not configured"}</strong></div><div class="payment-detail-row"><span>Card data</span><strong>Entered only on PayMongo</strong></div>`;
    }
  }
  function updateCashChange() {
    const change = document.querySelector("#cash-change");
    if (!change) return;
    const subtotal = cartSubtotal();
    const total = round2(subtotal + round2(subtotal * taxRate));
    change.textContent = money(Math.max(0, paymentAmountReceived - total));
  }

  async function completePayment() {
    if (!cart.length || paymentSubmitting || !paymentMethod) return;
    const problem = validateCart();
    if (problem) { showToast(problem); return; }
    if (paymentMethod !== "cash" && !paymentConfig.methods?.[paymentName()]) {
      setPaymentFeedback("This payment method is not configured. Choose Cash or ask the administrator to configure PayMongo.", true);
      return;
    }
    const subtotal = cartSubtotal();
    const tax = round2(subtotal * taxRate);
    const total = round2(subtotal + tax);
    if (paymentMethod === "cash" && paymentAmountReceived < total) {
      showToast("Enter the cash received before continuing");
      document.querySelector("#cash-received")?.focus();
      return;
    }
    paymentSubmitting = true;
    const confirmButton = document.querySelector("#confirm-payment");
    if (confirmButton) {
      confirmButton.disabled = true;
      confirmButton.innerHTML = `<span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>${paymentMethod === "cash" ? "Recording cash" : "Preparing secure payment"}...</span>`;
    }
    setPaymentFeedback("Saving the order securely…", false);
    const customer = String(document.querySelector("#customer-name")?.value || "").trim() || "Walk-in guest";
    const mode = document.querySelector("[data-mode].active")?.dataset.mode || "counter";
    const method = paymentName();
    const order = {
      idempotencyKey: paymentRequestKey || createPaymentRequestKey(),
      channel: "pos",
      customer,
      customerEmail: "",
      items: cart.map((line) => {
        const product = productMap.get(line.id);
        return { id: line.id, name: product?.name || "Menu item", quantity: line.quantity, price: round2(lineUnitPrice(line)), options: line.options || {}, notes: line.notes || "" };
      }),
      subtotal, tax, deliveryFee: 0, total,
      amountPaid: paymentMethod === "cash" ? paymentAmountReceived : 0,
      status: paymentMethod === "cash" ? "Preparing" : "New",
      payment: method,
      fulfillment: "Pickup",
      mode,
      note: mode === "drive" ? "Drive-thru order" : "",
      placedBy: user?.name || customer,
      cashierId: user?.id || null
    };
    try {
      const result = await window.TrippersAPI.createOrder(order);
      const confirmed = result?.order || order;
      paymentOrderNumber = String(confirmed.id || "");
      setText("#payment-order-number", paymentOrderNumber);
      lastReceipt = confirmed;
      cart = [];
      saveCart();
      renderOrder();
      paymentRequestKey = "";
      await reloadShared();
      orderSequence = nextOrderSequence(data().orders());
      setText("#order-number", `#${orderSequence}`);
      if (paymentMethod === "cash") {
        showPaymentSuccess(confirmed, paymentOrderNumber, Number(confirmed.total ?? total), "Cash");
        showToast(`Cash recorded · ${paymentOrderNumber} is in the queue`);
        return;
      }
      setPaymentFeedback(`Order ${paymentOrderNumber} is saved as unpaid. Opening secure PayMongo checkout…`, false);
      const payment = await window.TrippersAPI.startPayment(paymentOrderNumber, method);
      if (payment?.status === "paid" || payment?.alreadyPaid) {
        await checkPendingPayment();
        return;
      }
      redirectToPayMongo(payment?.checkoutUrl);
    } catch (error) {
      const savedPending = Boolean(paymentOrderNumber && paymentMethod !== "cash");
      if (savedPending) {
        setPaymentFeedback(`Order ${paymentOrderNumber} remains unpaid. ${error.message || "Payment could not be started."} Retry or check the payment status.`, true);
        const actions = document.querySelector("#payment-status-actions");
        actions?.removeAttribute("hidden");
        const check = document.querySelector("#check-payment");
        if (check) check.hidden = false;
        const retry = document.querySelector("#retry-payment");
        if (retry) retry.hidden = false;
      } else {
        showToast(error.message || "We could not save this order.", "error");
        setPaymentFeedback(error.message || "We could not save this order. Your cart is still available.", true);
      }
    } finally {
      paymentSubmitting = false;
      if (confirmButton) {
        confirmButton.innerHTML = `<span>Continue to Payment</span><strong id="confirm-payment-amount">${money(cartSubtotal() + round2(cartSubtotal() * taxRate))}</strong><span>→</span>`;
      }
      renderPayment();
    }
  }

  function showPaymentSuccess(order, orderNumber, amount, method) {
    const view = document.querySelector("#payment-view");
    const success = document.querySelector("#payment-success");
    if (view) view.hidden = true;
    if (success) success.hidden = false;
    setText("#receipt-number", orderNumber);
    setText("#payment-order-number", orderNumber);
    setText("#receipt-total", money(amount));
    setText("#payment-success-message", `${method} payment confirmed. The order is sent to the bar.`);
    setText("#order-number", `#${orderSequence}`);
    if (order && !order.id) order.id = orderNumber;
    if (order) { order.total = amount; order.payment = method; }
    lastReceipt = order || { id: orderNumber, total: amount, payment: method, items: [] };
    document.querySelector("#payment-status-actions")?.setAttribute("hidden", "");
    setPaymentFeedback("", false);
  }

  function redirectToPayMongo(checkoutUrl) {
    let url;
    try { url = new URL(String(checkoutUrl || "")); } catch { throw new Error("PayMongo did not return a valid checkout link."); }
    if (url.protocol !== "https:" || url.hostname !== "checkout.paymongo.com") {
      throw new Error("PayMongo did not return a secure hosted checkout link.");
    }
    window.location.assign(url.href);
  }

  async function retryPendingPayment() {
    if (!paymentOrderNumber || paymentSubmitting) return;
    paymentSubmitting = true;
    const retry = document.querySelector("#retry-payment");
    if (retry) retry.disabled = true;
    setPaymentFeedback("Checking the saved order and starting secure checkout…", false);
    try {
      const result = await window.TrippersAPI.startPayment(paymentOrderNumber, paymentName());
      if (result?.status === "paid" || result?.alreadyPaid) { await checkPendingPayment(); return; }
      redirectToPayMongo(result?.checkoutUrl);
    } catch (error) {
      setPaymentFeedback(`The order is still unpaid. ${error.message || "We could not start payment."}`, true);
    } finally {
      paymentSubmitting = false;
      if (retry) retry.disabled = false;
    }
  }

  async function checkPendingPayment() {
    if (!paymentOrderNumber) return;
    const check = document.querySelector("#check-payment");
    if (check) check.disabled = true;
    setPaymentFeedback("Checking payment confirmation with PayMongo…", false);
    try {
      const status = await window.TrippersAPI.paymentStatus(paymentOrderNumber);
      renderPaymentStatus(status, "");
    } catch (error) {
      setPaymentFeedback(`We could not confirm payment yet. ${error.message || "The order remains unpaid."}`, true);
    } finally {
      if (check) check.disabled = false;
    }
  }

  async function handlePaymentReturn() {
    const query = new URLSearchParams(window.location.search);
    const outcome = query.get("payment");
    const orderNumber = query.get("order") || "";
    if (!["return", "cancel"].includes(outcome) || !/^#[A-Za-z0-9-]{6,40}$/.test(orderNumber)) return;
    paymentOrderNumber = orderNumber;
    const view = document.querySelector("#payment-view");
    const success = document.querySelector("#payment-success");
    if (view) view.hidden = false;
    if (success) success.hidden = true;
    openModal(document.querySelector("#payment-modal"));
    if (outcome === "cancel") setPaymentFeedback("Checkout was canceled. The order remains unpaid; you can retry or choose another payment later.", true);
    else setPaymentFeedback("Verifying payment with PayMongo…", false);
    try {
      const status = await window.TrippersAPI.paymentStatus(orderNumber);
      renderPaymentStatus(status, outcome);
    } catch (error) {
      setPaymentFeedback(`Payment is not confirmed yet. ${error.message || "The order remains unpaid."}`, true);
      document.querySelector("#payment-status-actions")?.removeAttribute("hidden");
    }
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  function renderPaymentStatus(status, outcome) {
    paymentOrderNumber = String(status?.orderNumber || paymentOrderNumber);
    const amount = Number(status?.amount) || 0;
    const count = Number(status?.itemCount) || 0;
    const method = String(status?.method || paymentName());
    const methodKey = ({ Cash: "cash", GCash: "gcash", Maya: "maya", Card: "card" })[method] || "";
    if (methodKey) paymentMethod = methodKey;
    setText("#payment-order-number", paymentOrderNumber);
    setText("#payment-total", money(amount));
    setText("#payment-item-count", `${count} ${count === 1 ? "item" : "items"}`);
    const actions = document.querySelector("#payment-status-actions");
    if (actions) actions.hidden = status?.status !== "pending";
    const retry = document.querySelector("#retry-payment");
    if (retry) retry.hidden = status?.status !== "pending";
    const check = document.querySelector("#check-payment");
    if (check) check.hidden = status?.status !== "pending";
    if (status?.status === "paid") {
      showPaymentSuccess({ id: paymentOrderNumber, total: amount, payment: method, items: [] }, paymentOrderNumber, amount, method);
    } else {
      const view = document.querySelector("#payment-view");
      const success = document.querySelector("#payment-success");
      if (view) view.hidden = false;
      if (success) success.hidden = true;
      setPaymentFeedback(status?.status === "failed"
        ? `PayMongo reports that ${method} payment failed. The order is still unpaid.`
        : outcome === "cancel"
          ? `Order ${paymentOrderNumber} is still unpaid. Retry the ${method} checkout when ready.`
          : `Payment for ${paymentOrderNumber} is still pending. It will be marked paid only after PayMongo confirms it.`, status?.status === "failed");
      if (status?.status === "pending") actions?.removeAttribute("hidden");
    }
    document.querySelectorAll("[data-payment-method]").forEach((button) => {
      button.disabled = true;
      button.classList.toggle("active", button.dataset.paymentMethod === paymentMethod);
      button.setAttribute("aria-pressed", String(button.dataset.paymentMethod === paymentMethod));
    });
    const confirm = document.querySelector("#confirm-payment");
    if (confirm) confirm.disabled = true;
  }
  function startNewOrder() {
    closePayment();
    cart = [];
    saveCart();
    renderOrder();
    setText("#order-number", `#${orderSequence}`);
    const customer = document.querySelector("#customer-name");
    if (customer) customer.value = "";
    window.setTimeout(() => customer?.focus(), 120);
  }

  function renderRecentOrders() {
    const container = document.querySelector("#recent-orders");
    if (!container) return;
    const orders = data().orders().slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 4);
    container.innerHTML = orders.length ? orders.map((order) => {
      const count = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
      const firstItem = order.items?.[0]?.name || "Coffee order";
      const extra = count > 1 ? ` + ${count - 1} more` : "";
      const statusClass = order.status === "Ready for Pickup" ? "ready" : ["Preparing", "Confirmed", "New"].includes(order.status) ? "progress" : "";
      return `<article class="recent-order"><span class="recent-order-number">${escape(String(order.id || "").replace("#", ""))}</span><span class="recent-order-copy"><strong>${escape(firstItem)}${escape(extra)}</strong><small>${escape(order.customer || "Walk-in guest")} · ${escape(config().time(order.createdAt))}</small></span><span class="recent-order-total">${money(order.total)}</span><span class="recent-order-status ${statusClass}">${escape(order.status || "New")}</span></article>`;
    }).join("") : `<div class="empty-row">No orders yet today.</div>`;
  }

  function updateMetrics() {
    const orders = data().orders();
    const today = new Date().toDateString();
    const todayOrders = orders.filter((order) => new Date(order.createdAt).toDateString() === today);
    const posSales = todayOrders.filter((order) => order.channel === "pos" && order.status !== "Cancelled");
    const sales = posSales.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const active = orders.filter((order) => config().isActive(order.status));
    setText("#metric-open-tickets", String(active.length));
    setText("#metric-sales", money(sales));
    setText("#metric-average", money(posSales.length ? sales / posSales.length : 0));
    setText("#metric-ready", String(active.filter((order) => order.status === "Ready for Pickup").length));
    setText("#metric-open-copy", `${active.length} across the counter and online`);
    setText("#metric-sales-copy", `${posSales.length} POS order${posSales.length === 1 ? "" : "s"} today`);
    setText("#metric-average-copy", `Across ${posSales.length} POS order${posSales.length === 1 ? "" : "s"}`);
  }

  function handleQuickAction(action) {
    if (action === "new") {
      startNewDraft();
      showToast("Started a new order");
      return;
    }
    if (action === "drawer") {
      const today = new Date().toDateString();
      const paid = data().orders().filter((order) => order.channel === "pos" && order.status !== "Cancelled" && new Date(order.createdAt).toDateString() === today);
      const total = paid.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
      showToast(`Drawer · ${money(total)} across ${paid.length} POS order${paid.length === 1 ? "" : "s"}`);
      return;
    }
    if (action === "handoff") {
      window.location.assign(window.TrippersConfig.route("/staff/orders/"));
      return;
    }
    if (action === "pause") showToast("Register paused — take a breather");
  }

  function startNewDraft() {
    cart = [];
    saveCart();
    renderOrder();
    setText("#order-number", `#${orderSequence}`);
    const customer = document.querySelector("#customer-name");
    if (customer) customer.value = "";
  }

  function clearOrder() {
    if (!cart.length) {
      showToast("This ticket is already empty");
      return;
    }
    startNewDraft();
    showToast("Ticket cleared");
  }

  function holdOrder() {
    if (!cart.length) {
      showToast("Add an item before holding an order");
      return;
    }
    writeLocal(STORAGE.held, cart);
    startNewDraft();
    updateHoldLink();
    showToast("Order saved to the hold queue");
  }

  function resumeHeldOrder() {
    const held = normalizeCart(readLocal(STORAGE.held, []));
    if (!held.length) {
      showToast("No held order to resume");
      return;
    }
    cart = held;
    saveCart();
    window.localStorage.removeItem(STORAGE.held);
    renderOrder();
    updateHoldLink();
    showToast("Held order restored");
  }

  function updateHoldLink() {
    const link = document.querySelector("#hold-link");
    if (!link) return;
    link.innerHTML = readLocal(STORAGE.held, null)
      ? `<span>↺</span> Resume held order`
      : `<span>Ⅱ</span> Save as held order`;
  }

  function clearFilters() {
    activeCategory = "All";
    searchTerm = "";
    popularOnly = false;
    const search = document.querySelector("#menu-search");
    if (search) search.value = "";
    renderCategoryTabs();
    updatePopularButton();
    renderMenu();
  }

  function updatePopularButton() {
    document.querySelector("#popular-filter")?.classList.toggle("active", popularOnly);
  }

  function openModal(modal) {
    if (!modal) return;
    window.clearTimeout(backdropTimer);
    const backdrop = document.querySelector("#modal-backdrop");
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    if (backdrop) {
      backdrop.removeAttribute("hidden");
      window.requestAnimationFrame(() => backdrop.classList.add("is-visible"));
    }
    document.body.classList.add("no-scroll");
  }

  function closeActiveModal() {
    const customizer = document.querySelector("#customizer-modal");
    const payment = document.querySelector("#payment-modal");
    const backdrop = document.querySelector("#modal-backdrop");
    customizer?.classList.remove("is-open");
    payment?.classList.remove("is-open");
    customizer?.setAttribute("aria-hidden", "true");
    payment?.setAttribute("aria-hidden", "true");
    backdrop?.classList.remove("is-visible");
    window.clearTimeout(backdropTimer);
    backdropTimer = window.setTimeout(() => {
      if (!document.querySelector(".customizer-modal.is-open, .payment-modal.is-open")) backdrop?.setAttribute("hidden", "");
    }, 260);
    document.body.classList.remove("no-scroll");
  }

  function closeCustomizer() {
    closeActiveModal();
    selectedItem = null;
  }

  function closePayment() {
    closeActiveModal();
    const view = document.querySelector("#payment-view");
    const success = document.querySelector("#payment-success");
    if (view) view.hidden = false;
    if (success) success.hidden = true;
  }

  function handleGlobalKeydown(event) {
    const target = event.target;
    const isTyping = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
    if (event.key === "Escape") {
      if (document.querySelector("#customizer-modal.is-open")) closeCustomizer();
      else if (document.querySelector("#payment-modal.is-open")) closePayment();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      document.querySelector("#menu-search")?.focus();
      return;
    }
    if (isTyping) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
      event.preventDefault();
      startNewDraft();
      showToast("Started a new order");
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "d") {
      event.preventDefault();
      handleQuickAction("drawer");
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p") {
      event.preventDefault();
      handleQuickAction("pause");
    }
  }

  function setDateAndTime() {
    const now = new Date();
    const date = new Intl.DateTimeFormat("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(now);
    setText("#today-label", date.toUpperCase());
  }

  function printReceipt() {
    if (!lastReceipt) return;
    const order = lastReceipt;
    const rows = (order.items || []).map((item) => `<tr><td>${escape(item.name)}</td><td>${Number(item.quantity) || 1}</td><td>${money(item.price)}</td><td>${money((Number(item.price) || 0) * (Number(item.quantity) || 1))}</td></tr>`).join("");
    ui().print(`Receipt ${order.id}`, `<div class="print-brand"><div><h1>TRIPPERS COFFEE</h1><p>Good coffee. Good trips. Good memories.</p></div><div><strong>${escape(order.id)}</strong><p class="print-muted">${escape(config().dateTime(order.createdAt))}</p></div></div>
      <h2>Order summary</h2><p>Customer: ${escape(order.customer || "Walk-in guest")} · ${escape(order.payment || "Counter")} · Staff: ${escape(order.placedBy || user?.name || "")}</p>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <p>Subtotal ${money(order.subtotal)} · Tax ${money(order.tax)}</p><p class="print-total">Total: ${money(order.total)}</p>`);
  }

  function setText(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.textContent = value;
  }

  function makeCartKey(id, options, notes) {
    return `${id}::${Object.entries(options || {}).sort(([a], [b]) => a.localeCompare(b)).map(([key, option]) => `${key}=${option.label}`).join("|")}::${notes || ""}`;
  }

  function optionTotal(options) {
    return Object.values(options || {}).reduce((sum, option) => sum + (Number(option.price) || 0), 0);
  }

  function round2(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  function parseOrderNumber(id) {
    const number = Number.parseInt(String(id || "").replace(/\D/g, ""), 10);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  function nextOrderSequence(orders) {
    return (orders || []).reduce((highest, order) => Math.max(highest, parseOrderNumber(order.id) || 0), 1041) + 1;
  }

  function normalizeCart(value) {
    if (!Array.isArray(value)) return [];
    return value.filter((item) => item && productMap.has(item.id)).map((item) => {
      const product = productMap.get(item.id);
      const options = item.options && typeof item.options === "object" ? item.options : {};
      const notes = String(item.notes || "").slice(0, 200);
      return {
        key: String(item.key || makeCartKey(item.id, options, notes)),
        id: item.id,
        options,
        notes,
        quantity: Math.max(1, Math.min(99, product?.available ? Math.min(Number(item.quantity) || 1, product.stock) : Number(item.quantity) || 1))
      };
    }).filter((item) => productMap.get(item.id)?.available);
  }

  function readLocal(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  }

  function writeLocal(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  }

  function saveCart() {
    writeLocal(STORAGE.cart, cart);
  }

  function showToast(message, tone = "success") {
    ui().toast(message, tone);
  }
})();
