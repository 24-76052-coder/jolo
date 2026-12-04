/* Trippers Coffee - Checkout totals, order submission, GCash redirect flow, and success page.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const STORAGE = {
    cart: "trippersCart",
    lastOrder: "trippersLastOrder",
    customerName: "trippersCustomerName",
    customerEmail: "trippersCustomerEmail"
  };
  const page = document.body?.dataset.page || "";
  const money = (value) => window.TrippersConfig.money(value);
  const esc = (value) => window.TrippersConfig.escape(value);

  let catalog = { products: [], defaults: {} };
  let catalogLoaded = false;
  let productMap = new Map();
  let settings = { deliveryFee: 0, taxRate: 0, currency: "PHP" };
  let cart = [];
  let serverSummary = null;
  let summaryFulfillment = "";
  let gcashConfig = { enabled: false };
  let cartBusy = false;
  let orderBusy = false;
  let checkoutAttempt = null;
  let paymentBusy = false;
  let paymentOrderNumber = "";
  let statusTimer = null;
  let statusPolls = 0;
  let toastTimer;

  document.addEventListener("DOMContentLoaded", async () => {
    if (!["checkout", "success"].includes(page)) return;
    await window.TrippersCustomer?.ready?.();
    await window.TrippersData.ready(window.TrippersCustomer?.current() || undefined);
    if (page === "checkout") {
      if (!window.TrippersCustomer?.current()) {
        window.location.replace("auth/customer-login.html?next=checkout.html");
        return;
      }
      await loadCatalog();
      await loadServerCart();
      await initCheckout();
    } else {
      await initSuccess();
    }
  });

  // ---- Cart, catalog, and pricing inputs ----
  async function loadCatalog() {
    try {
      const data = await window.TrippersAPI.catalog();
      catalogLoaded = true;
      catalog = {
        products: Array.isArray(data.products) ? data.products : [],
        defaults: data.defaults && typeof data.defaults === "object" ? data.defaults : {}
      };
    } catch (error) {
      catalog = { products: [], defaults: {} };
      showToast("We couldn't load live prices. Please refresh and try again.", "error");
    }
    const defaults = {};
    settings = { ...defaults, ...catalog.defaults };
    const built = window.TrippersMenu.build(catalog.products);
    catalog.products = built.products;
    productMap = built.map;
  }

  function isPurchasable(product) {
    return window.TrippersMenu.isPurchasable(product, productMap);
  }

  function priceOf(product) {
    return window.TrippersMenu.priceOf(product);
  }

  function cartKey(productId, options) {
    const suffix = Object.keys(options || {}).sort().map((key) => `${key}=${options[key]}`).join("|");
    return `${productId}::${suffix}`;
  }

  function normalizeCart(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value.reduce((items, entry) => {
      const productId = String(entry?.productId || entry?.id || "");
      if (!productId) return items;
      const options = entry.options && typeof entry.options === "object" ? entry.options : {};
      const key = String(entry.key || cartKey(productId, options));
      if (seen.has(key)) return items;
      seen.add(key);
      const line = {
        key,
        productId,
        options,
        quantity: Math.max(1, Math.min(99, Math.round(Number(entry.quantity) || 1)))
      };
      ["name", "size", "description", "image", "price", "subtotal", "available", "stock", "notes"].forEach((field) => {
        if (entry[field] !== undefined) line[field] = entry[field];
      });
      if (Array.isArray(entry.comboItems) && entry.comboItems.length) line.comboItems = entry.comboItems;
      items.push(line);
      return items;
    }, []);
  }

  function newRequestId() {
    return window.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  }

  function checkoutIdempotencyKey(customer) {
    const items = cart.map((line) => ({
      productId: String(line.productId),
      quantity: Number(line.quantity) || 0,
      options: Object.entries(line.options || {}).sort(([a], [b]) => a.localeCompare(b))
    })).sort((a, b) => a.productId.localeCompare(b.productId)
      || JSON.stringify(a.options).localeCompare(JSON.stringify(b.options)));
    const fingerprint = JSON.stringify({ customerId: String(customer?.id || ""), items });
    const storageKey = "trippersCheckoutAttempt";

    if (checkoutAttempt?.fingerprint === fingerprint) return checkoutAttempt.key;
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
      if (saved?.fingerprint === fingerprint && /^[A-Za-z0-9_-]{16,80}$/.test(saved.key || "")) {
        checkoutAttempt = saved;
        return saved.key;
      }
    } catch { /* Continue with an in-memory request key. */ }

    checkoutAttempt = { fingerprint, key: newRequestId() };
    try { sessionStorage.setItem(storageKey, JSON.stringify(checkoutAttempt)); } catch { /* Checkout still works in private browsing. */ }
    return checkoutAttempt.key;
  }

  function clearCheckoutAttempt() {
    checkoutAttempt = null;
    try { sessionStorage.removeItem("trippersCheckoutAttempt"); } catch { /* Storage may be unavailable. */ }
  }

  function linePayload(line) {
    return {
      productId: line.productId,
      options: line.options || {},
      notes: line.notes || "",
      fulfillment: fulfillment()
    };
  }

  async function loadServerCart() {
    await window.TrippersData.refresh();
    cart = normalizeCart(window.TrippersData.get(STORAGE.cart, []));
    const stale = cart.filter((line) => line.available === false
      || (line.available === undefined && !isPurchasable(productMap.get(line.productId))));
    if (!stale.length) return;
    try {
      for (const line of stale) {
        await window.TrippersAPI.cartRemove({ ...linePayload(line), requestId: newRequestId() });
      }
      await window.TrippersData.refresh();
      cart = normalizeCart(window.TrippersData.get(STORAGE.cart, []));
      window.TrippersCustomer?.updateCartCount?.();
      showToast("Out-of-stock items were removed from your cart.", "info");
    } catch { /* Keep the cart visible if cleanup fails. */ }
  }

  async function loadServerSummary(fulfillmentType = fulfillment()) {
    try {
      serverSummary = await window.TrippersAPI.cartSummary(fulfillmentType);
      summaryFulfillment = fulfillmentType;
    } catch { /* The local estimate stays visible if the summary is unavailable. */ }
  }

  async function loadGcashConfig() {
    try {
      const result = await window.TrippersAPI.gcashConfig();
      gcashConfig = result?.payment || gcashConfig;
    } catch { /* Keep GCash disabled when config cannot be loaded. */ }
  }

  // ---- Totals and fulfillment/payment rules ----
  function totals() {
    if (serverSummary && summaryFulfillment === fulfillment()) {
      return {
        subtotal: Number(serverSummary.subtotal) || 0,
        tax: Number(serverSummary.tax) || 0,
        deliveryFee: Number(serverSummary.deliveryFee) || 0,
        discount: Number(serverSummary.discount) || 0,
        total: Number(serverSummary.total) || 0,
        distinct: Number(serverSummary.distinctProducts) || 0,
        quantity: Number(serverSummary.totalQuantity) || 0
      };
    }
    const amount = subtotal();
    const tax = taxAmount();
    const fee = deliveryFee();
    return {
      subtotal: amount, tax, deliveryFee: fee, discount: 0,
      total: Math.round((amount + tax + fee) * 100) / 100,
      distinct: cart.length,
      quantity: cart.reduce((sum, line) => sum + line.quantity, 0)
    };
  }

  function optionsFor(product) {
    return Array.isArray(product?.options) ? product.options : [];
  }

  function unitPrice(line) {
    const product = productMap.get(line.productId);
    if (line.price !== undefined) return Math.max(0, Number(line.price) || 0);
    if (!product) return 0;
    let total = priceOf(product);
    optionsFor(product).forEach((option) => {
      const choice = (option.choices || []).find((entry) => entry.label === line.options?.[option.key]);
      if (choice) total += Math.max(0, Number(choice.price) || 0);
    });
    return total;
  }

  function subtotal() {
    return cart.reduce((sum, line) => sum + (line.subtotal !== undefined
      ? Math.max(0, Number(line.subtotal) || 0)
      : unitPrice(line) * line.quantity), 0);
  }

  function fulfillment() {
    return document.querySelector('input[name="fulfillment"]:checked')?.value || "Pickup";
  }

  function taxAmount() {
    const rate = Math.max(0, Number(settings.taxRate) || 0);
    return Math.round(subtotal() * rate * 100) / 100;
  }

  function deliveryFee() {
    return fulfillment() === "Delivery" ? Math.max(0, Number(settings.deliveryFee) || 0) : 0;
  }

  function syncPaymentMethods() {
    const isDelivery = fulfillment() === "Delivery";
    const option = document.querySelector("#gcash-option");
    const available = isDelivery && Boolean(gcashConfig.enabled);
    const input = option?.querySelector('input[value="GCash"]');
    if (option) option.hidden = !available;
    if (input && !available && input.checked) {
      input.checked = false;
      const fallback = document.querySelector('input[name="payment"]:not([disabled])');
      if (fallback) fallback.checked = true;
    }
    setText("#cash-payment-label", isDelivery ? "Pay on Delivery" : "Pay at Pickup");
    setText("#cash-payment-note", isDelivery
      ? "Cash or card when your order arrives"
      : "Cash or card at the Trippers counter");
    const note = document.querySelector("#payment-note");
    if (note) {
      note.textContent = available
        ? "GCash is available for delivery orders. Payment is confirmed by PayMongo before your order is marked paid."
        : (isDelivery
          ? (gcashConfig.message || "GCash is unavailable for delivery right now. Pay on delivery instead.")
          : "GCash is available for delivery orders only. Pickup orders are paid at the counter.");
    }
  }

  function syncFulfillment() {
    const isDelivery = fulfillment() === "Delivery";
    const fields = document.querySelector("#delivery-fields");
    if (fields) fields.hidden = !isDelivery;
    document.querySelectorAll("#address, #city, #zip").forEach((input) => {
      input.required = isDelivery;
      if (!isDelivery) input.value = "";
    });
    syncPaymentMethods();
    void loadServerSummary(fulfillment()).then(renderSummary);
  }

  // ---- Checkout page ----
  async function initCheckout() {
    await Promise.all([loadServerSummary(fulfillment()), loadGcashConfig()]);
    document.querySelector("#checkout-summary")?.addEventListener("click", handleCartAction);
    document.querySelector("#checkout-form")?.addEventListener("submit", placeOrder);
    document.querySelector("#gcash-retry")?.addEventListener("click", () => {
      if (paymentOrderNumber) void startGcashPayment(paymentOrderNumber);
    });
    document.querySelectorAll('input[name="fulfillment"]').forEach((input) => {
      input.addEventListener("change", syncFulfillment);
    });

    const query = new URLSearchParams(window.location.search);
    if (query.get("gcash") === "cancel") {
      const orderNumber = query.get("order") || "";
      if (/^#[A-Za-z0-9-]{6,40}$/.test(orderNumber)) {
        paymentOrderNumber = orderNumber;
        const notice = document.querySelector("#gcash-cancel-notice");
        if (notice) notice.hidden = false;
      }
    }

    const savedName = window.TrippersData.get(STORAGE.customerName, "");
    const savedEmail = window.TrippersData.get(STORAGE.customerEmail, "");
    const customer = window.TrippersCustomer?.current();
    if (customer) {
      setText("#first-name", customer.name);
      setText("#email", customer.email);
      if (customer.contact) setText("#phone", customer.contact);
    } else {
      if (savedName) setText("#first-name", savedName);
      if (savedEmail) setText("#email", savedEmail);
    }

    const storeSettings = window.TrippersData.settings() || {};
    const location = document.querySelector("[data-store-location]");
    if (location && storeSettings.address) location.value = storeSettings.address;
    document.querySelectorAll("[data-delivery-fee]").forEach((element) => {
      element.textContent = money(settings.deliveryFee);
    });
    syncPaymentMethods();
    renderSummary();
  }

  function renderSummary() {
    const container = document.querySelector("#checkout-summary");
    if (container) {
      container.innerHTML = cart.map((line) => {
        const product = productMap.get(line.productId);
        const name = String(line.name || product?.name || line.productId);
        const size = String(line.size || product?.size || "");
        const description = String(line.description || product?.description || "");
        const image = String(line.image || product?.image || "");
        const comboDetails = Array.isArray(line.comboItems) && line.comboItems.length
          ? `Combo: ${line.comboItems.map((item) => `${item.quantity} × ${item.name}`).join(" + ")}`
          : "";
        const optionText = optionsFor(product || { options: [] }).map((option) => {
          const value = line.options?.[option.key];
          return value ? `${option.label || option.key}: ${value}` : "";
        }).filter(Boolean).join(" · ");
        const details = [size, description || product?.category || "Made fresh", comboDetails, optionText]
          .filter(Boolean).join(" · ");
        const imageMarkup = image
          ? `<img src="${esc(image)}" alt="${esc(name)}" loading="lazy" onerror="this.style.display='none'">`
          : `<span aria-hidden="true">${esc(product?.emoji || "☕")}</span>`;
        return `<article class="summary-item" data-line-key="${esc(line.key)}">
          <div class="summary-item-image">${imageMarkup}</div>
          <div class="summary-item-copy"><h3>${esc(name)}</h3><p title="${esc(details)}">${esc(details)}</p>
            <small>${esc(money(unitPrice(line)))} each</small>
            <div class="summary-item-actions"><div class="summary-quantity">
              <button type="button" data-cart-action="decrease" aria-label="Decrease quantity of ${esc(name)}">−</button>
              <span>${line.quantity}</span>
              <button type="button" data-cart-action="increase" aria-label="Increase quantity of ${esc(name)}">+</button>
            </div><button class="summary-remove" type="button" data-cart-action="remove">Remove</button></div>
          </div><strong>${esc(money(line.subtotal !== undefined ? Number(line.subtotal) || 0 : unitPrice(line) * line.quantity))}</strong>
        </article>`;
      }).join("");
    }
    const values = totals();
    setText("#summary-count", `(${values.distinct})`);
    setText("#summary-distinct", String(values.distinct));
    setText("#summary-quantity", String(values.quantity));
    setText("#summary-subtotal", money(values.subtotal));
    setText("#summary-tax", money(values.tax));
    setText("#summary-discount", money(values.discount));
    setText("#summary-delivery", values.deliveryFee > 0 ? money(values.deliveryFee) : "Not applicable");
    setText("#summary-total", money(values.total));
    const empty = document.querySelector("#summary-empty");
    if (empty) empty.hidden = cart.length > 0;
    const submit = document.querySelector("#place-order");
    if (submit) submit.disabled = cart.length === 0 || cartBusy;
  }

  async function applyCartResult(result) {
    if (Array.isArray(result?.cart)) window.TrippersData.replace(STORAGE.cart, result.cart);
    await window.TrippersData.refresh();
    cart = normalizeCart(window.TrippersData.get(STORAGE.cart, []));
    await loadServerSummary(fulfillment());
    renderSummary();
    window.TrippersCustomer?.updateCartCount?.();
  }

  async function handleCartAction(event) {
    const button = event.target.closest("[data-cart-action]");
    const row = event.target.closest("[data-line-key]");
    if (!button || !row || cartBusy || orderBusy) return;
    const line = cart.find((item) => item.key === row.dataset.lineKey);
    if (!line) return;
    const action = button.dataset.cartAction;
    let nextQuantity = line.quantity;
    if (action === "increase") {
      if (line.available === false || (line.available === undefined && !isPurchasable(productMap.get(line.productId)))) {
        showToast("This item is out of stock.", "error");
        return;
      }
      nextQuantity = Math.min(99, line.quantity + 1);
    } else if (action === "decrease") {
      nextQuantity = line.quantity - 1;
    }
    if (action !== "remove" && (nextQuantity < 0 || nextQuantity > 99)) return;

    cartBusy = true;
    button.disabled = true;
    try {
      const payload = { ...linePayload(line), requestId: newRequestId() };
      const result = action === "remove" || nextQuantity === 0
        ? await window.TrippersAPI.cartRemove(payload)
        : await window.TrippersAPI.cartUpdate({ ...payload, quantity: nextQuantity });
      await applyCartResult(result);
    } catch (error) {
      showToast(error.message || "We couldn't update your cart. Please try again.", "error");
    } finally {
      cartBusy = false;
      button.disabled = false;
      renderSummary();
    }
  }

  async function placeOrder(event) {
    event.preventDefault();
    if (orderBusy) return;
    const form = event.currentTarget;
    const errorBox = form.querySelector("[data-form-error]");
    const fail = (message) => {
      if (errorBox) {
        errorBox.textContent = message;
        errorBox.hidden = false;
      }
      showToast(message, "error");
    };
    if (errorBox) errorBox.hidden = true;

    if (!form.checkValidity()) {
      form.classList.add("was-validated");
      form.reportValidity();
      fail("Please complete the required customer information.");
      return;
    }
    if (!cart.length) {
      fail("Your cart is empty.");
      return;
    }
    if (cartBusy) {
      fail("Please wait for your cart update to finish before placing the order.");
      return;
    }
    if (!catalogLoaded || cart.some((line) => !productMap.has(line.productId))) {
      fail("Menu prices are unavailable. Please refresh and try again.");
      return;
    }
    if (cart.some((line) => line.available === false
      || (line.available === undefined && !isPurchasable(productMap.get(line.productId))))) {
      fail("One or more items are out of stock. Please update your cart.");
      return;
    }

    const data = new FormData(form);
    const method = fulfillment();
    const paymentMethod = String(data.get("payment") || "Pay at Pickup");
    if (paymentMethod === "GCash" && method !== "Delivery") {
      fail("GCash is available for delivery orders only. Switch to Delivery or choose cash payment.");
      return;
    }
    if (paymentMethod === "GCash" && !gcashConfig.enabled) {
      fail(gcashConfig.message || "GCash is not configured yet.");
      return;
    }

    const submit = form.querySelector('button[type="submit"]');
    orderBusy = true;
    if (submit) submit.disabled = true;

    const customer = window.TrippersCustomer?.current() || null;
    const name = String(data.get("firstName") || "Trippers guest").trim();
    const email = String(data.get("email") || "").trim();
    const note = String(data.get("note") || "").trim();
    const values = totals();
    const address = String(data.get("address") || "").trim();
    const city = String(data.get("city") || "").trim();
    const zip = String(data.get("zip") || "").trim();
    const addressText = [address, city, zip].filter(Boolean).join(", ");
    const order = {
      idempotencyKey: checkoutIdempotencyKey(customer),
      channel: "online",
      status: "New",
      customer: name,
      customerId: customer?.id || null,
      customerEmail: email,
      phone: String(data.get("phone") || "").trim(),
      fulfillment: method,
      location: String(data.get("location") || "").trim(),
      address: addressText,
      city,
      zip,
      payment: paymentMethod,
      note,
      items: cart.flatMap((line) => {
        const product = productMap.get(line.productId);
        if (!product) return [];
        if (Array.isArray(line.comboItems) && line.comboItems.length) {
          const parts = window.TrippersMenu.comboItemsFor(product, productMap);
          if (!parts.length) return [];
          return parts.map((item) => ({
            id: item.id,
            name: item.name,
            quantity: item.quantity * line.quantity,
            price: item.price,
            options: {},
            notes: `Combo: ${product.name}${note ? ` · ${note}` : ""}`
          }));
        }
        return [{
          id: String(line.productId),
          name: product?.name || line.name || String(line.productId),
          quantity: line.quantity,
          options: line.options || {},
          notes: note
        }];
      }),
      subtotal: values.subtotal,
      tax: values.tax,
      deliveryFee: values.deliveryFee,
      total: values.total
    };

    try {
      const result = await window.TrippersAPI.createOrder(order);
      await window.TrippersData.refresh();
      const confirmed = result?.order || order;
      window.TrippersData.set(STORAGE.lastOrder, confirmed);
      window.TrippersData.set(STORAGE.customerName, name);
      if (email) window.TrippersData.set(STORAGE.customerEmail, email);
      window.TrippersData.set(STORAGE.cart, []);
      await window.TrippersData.flush();
      cart = [];
      serverSummary = null;
      summaryFulfillment = "";
      clearCheckoutAttempt();
      renderSummary();
      window.TrippersCustomer?.updateCartCount();
      paymentOrderNumber = String(confirmed.id || order.id || "");
      if (paymentMethod === "GCash") {
        await startGcashPayment(paymentOrderNumber);
        orderBusy = false;
        return;
      }
      window.location.href = "website/order-success.html";
    } catch (error) {
      orderBusy = false;
      if (submit) submit.disabled = cart.length === 0;
      renderSummary();
      fail(location.protocol === "file:"
        ? "Preview mode: run the local server to place real orders."
        : (error.message || "We couldn't place your order. Please try again."));
    }
  }

  // ---- GCash redirect and return handling ----
  function showGcashNotice(message) {
    const notice = document.querySelector("#gcash-cancel-notice");
    if (!notice) return;
    const label = notice.querySelector("span");
    if (label) label.textContent = message || "Your GCash payment is pending. Use the button below to retry.";
    notice.hidden = false;
  }

  async function startGcashPayment(orderNumber) {
    if (!orderNumber || paymentBusy) return;
    paymentBusy = true;
    const retry = document.querySelector("#gcash-retry");
    if (retry) retry.disabled = true;
    try {
      const result = await window.TrippersAPI.startGcash(orderNumber);
      if (result?.status === "paid" || result?.alreadyPaid) {
        window.location.href = `website/order-success.html?gcash=return&order=${encodeURIComponent(orderNumber)}`;
        return;
      }
      const checkoutUrl = String(result?.checkoutUrl || "");
      if (!/^https:\/\//.test(checkoutUrl)) throw new Error("The payment provider did not return a secure checkout link.");
      window.location.assign(checkoutUrl);
    } catch (error) {
      showGcashNotice(`Order ${orderNumber} is saved as pending. ${error.message || "We couldn't start GCash right now."}`);
      if (retry) retry.disabled = false;
      showToast(error.message || "We couldn't start GCash right now.", "error");
    } finally {
      paymentBusy = false;
    }
  }

  // ---- Order-success page ----
  async function initSuccess() {
    document.querySelector("#copy-order")?.addEventListener("click", async () => {
      const text = document.querySelector("#success-order-number")?.textContent?.trim() || "";
      try {
        await navigator.clipboard.writeText(text);
        showToast("Order number copied.");
      } catch {
        showToast(`Order number: ${text}`, "info");
      }
    });

    const order = readLastOrder();
    if (!order) {
      setText("#success-order-number", "TRP-000000");
      setText("#success-email", "Your order has been placed with the Trippers team.");
      setHTML("#success-details", '<div class="success-summary"><span>Order</span><strong>Order details are unavailable on this device.</strong></div>');
      return;
    }

    setText("#success-order-number", order.id || "TRP-000000");
    setText("#success-email", `Thanks, ${order.customer || "guest"}! Your order has been placed with the Trippers team.`);

    const items = Array.isArray(order.items) ? order.items : [];
    const itemCount = items.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0), 0);
    const itemRows = items.map((item) => {
      const options = item.options && typeof item.options === "object" ? item.options : {};
      const details = Object.keys(options).sort().map((key) => `${key}: ${options[key]}`).join(" · ");
      return `<li><span>${Math.max(1, Number(item.quantity) || 1)} × ${esc(item.name || "Menu item")}${details ? `<small>${esc(details)}</small>` : ""}</span><strong>${esc(money((Number(item.price) || 0) * (Number(item.quantity) || 1)))}</strong></li>`;
    }).join("");

    setHTML("#success-details", `
      <div><span>Order type</span><strong>${esc(order.fulfillment || "Pickup")}</strong></div>
      <div><span>Items</span><strong>${itemCount}</strong></div>
      <div><span>Total</span><strong>${esc(money(order.total))}</strong></div>
      <div><span>Email on order</span><strong>${esc(order.customerEmail || "Not provided")}</strong></div>
      <div class="success-summary"><span>Order</span><div class="success-order-items"><ul class="success-items">${itemRows}</ul></div></div>
    `);

    const accountLink = document.querySelector("[data-success-account-link]");
    if (accountLink) accountLink.hidden = !window.TrippersCustomer?.current();

    const query = new URLSearchParams(window.location.search);
    if (query.get("gcash") === "return") {
      const requested = query.get("order") || order.id || "";
      if (/^#[A-Za-z0-9-]{6,40}$/.test(requested)) await verifyGcashReturn(requested);
    }
  }

  function paymentStatusElements() {
    return {
      box: document.querySelector("#payment-status"),
      text: document.querySelector("#payment-status-text"),
      check: document.querySelector("#payment-check"),
      retry: document.querySelector("#payment-retry")
    };
  }

  function applyGcashStatus(result, text, check, retry) {
    const status = String(result?.status || "pending");
    if (text) {
      if (status === "paid") {
        text.textContent = "GCash payment confirmed by PayMongo. Thank you!";
      } else if (status === "failed") {
        text.textContent = "This GCash payment was not completed. Your order is saved as pending; retry when you are ready.";
      } else {
        text.textContent = "Your GCash payment is still pending. We will confirm it with PayMongo — please check again shortly.";
      }
    }
    if (check) check.hidden = status !== "pending";
    if (retry) retry.hidden = status === "paid";
  }

  async function verifyGcashReturn(orderNumber) {
    const { box, text, check, retry } = paymentStatusElements();
    if (!box || !text) return;
    box.hidden = false;
    text.textContent = "Confirming your GCash payment with PayMongo…";
    if (check) {
      check.hidden = true;
      check.onclick = () => {
        statusPolls = 0;
        void verifyGcashReturn(orderNumber);
      };
    }
    if (retry) {
      retry.hidden = true;
      retry.onclick = () => { void retryGcashFromSuccess(orderNumber, text, check, retry); };
    }
    window.clearTimeout(statusTimer);
    try {
      const result = await window.TrippersAPI.gcashStatus(orderNumber);
      applyGcashStatus(result, text, check, retry);
      if (String(result?.status || "") === "pending" && statusPolls < 2) {
        statusPolls += 1;
        statusTimer = window.setTimeout(() => void verifyGcashReturn(orderNumber), 2500);
      }
    } catch (error) {
      text.textContent = `We couldn't confirm the GCash payment yet. ${error.message || "Your order is saved as pending."}`;
      if (check) check.hidden = false;
      if (retry) retry.hidden = false;
    }
  }

  async function retryGcashFromSuccess(orderNumber, text, check, retry) {
    if (!orderNumber || retry?.disabled) return;
    if (retry) retry.disabled = true;
    if (text) text.textContent = "Starting another secure GCash checkout…";
    try {
      const result = await window.TrippersAPI.startGcash(orderNumber);
      if (result?.status === "paid" || result?.alreadyPaid) {
        applyGcashStatus({ status: "paid" }, text, check, retry);
        return;
      }
      const checkoutUrl = String(result?.checkoutUrl || "");
      if (!/^https:\/\//.test(checkoutUrl)) throw new Error("The payment provider did not return a secure checkout link.");
      window.location.assign(checkoutUrl);
    } catch (error) {
      if (text) text.textContent = `We couldn't restart GCash. ${error.message || "Your order is saved as pending."}`;
      if (check) check.hidden = false;
    } finally {
      if (retry) retry.disabled = false;
    }
  }

  // ---- Small UI utilities ----
  function readLastOrder() {
    return window.TrippersData.get(STORAGE.lastOrder, null) || window.TrippersData.orders()?.[0] || null;
  }

  function showToast(message, tone = "success") {
    const toast = document.querySelector("#toast");
    const text = document.querySelector("#toast-message");
    if (!toast || !text) return;
    const icon = toast.querySelector("span:first-child");
    if (icon) icon.textContent = tone === "error" ? "!" : tone === "info" ? "i" : "✓";
    text.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 3200);
  }

  function setText(selector, value) {
    const element = document.querySelector(selector);
    if (!element) return;
    if (element.matches("input, textarea, select")) element.value = value;
    else element.textContent = value;
  }

  function setHTML(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.innerHTML = value;
  }
})();
