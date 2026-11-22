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
  let settings = { deliveryFee: 60, taxRate: 0, currency: "PHP" };
  let cart = [];
  let toastTimer;

  document.addEventListener("DOMContentLoaded", async () => {
    if (!["checkout", "success"].includes(page)) return;
    await window.TrippersData.ready(null);
    if (page === "checkout") {
      await loadCatalog();
      cart = normalizeCart(window.TrippersData.get(STORAGE.cart, []));
      if (catalogLoaded) pruneUnavailableCartLines();
      initCheckout();
    } else {
      initSuccess();
    }
  });

  async function loadCatalog() {
    try {
      const data = await window.TrippersAPI.catalog();
      catalogLoaded = true;
      catalog = {
        products: Array.isArray(data.products) ? data.products : [],
        defaults: data.defaults && typeof data.defaults === "object" ? data.defaults : {}
      };
    } catch (error) {
      const seed = window.TrippersCatalog;
      const products = seed?.products?.length ? seed.clone(seed.products) : [];
      catalog = { products, defaults: { ...(seed?.defaults || {}) } };
      catalogLoaded = products.length > 0;
      if (!catalogLoaded) showToast("We couldn't load current prices. Please refresh and try again.", "error");
    }
    const defaults = window.TrippersCatalog?.defaults || {};
    settings = { ...defaults, ...catalog.defaults };
    productMap = new Map(catalog.products.map((product) => [String(product.id), product]));
  }

  function isPurchasable(product) {
    if (!product) return false;
    const stock = Number(product.stock);
    return product.available !== false && (Number.isFinite(stock) ? stock > 0 : true);
  }

  function priceOf(product) {
    return Math.max(0, Number(product?.price) || 0);
  }

  function normalizeCart(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value.reduce((items, entry) => {
      if (!entry || !entry.productId || seen.has(String(entry.productId))) return items;
      seen.add(String(entry.productId));
      items.push({
        key: String(entry.key || entry.productId),
        productId: String(entry.productId),
        options: entry.options && typeof entry.options === "object" ? entry.options : {},
        quantity: Math.max(1, Math.min(99, Math.round(Number(entry.quantity) || 1)))
      });
      return items;
    }, []);
  }

  function pruneUnavailableCartLines() {
    const before = cart.length;
    cart = cart.filter((line) => isPurchasable(productMap.get(line.productId)));
    if (cart.length !== before) {
      window.TrippersData.set(STORAGE.cart, cart);
      showToast("Out-of-stock items were removed from your cart.", "info");
    }
  }

  function optionsFor(product) {
    return Array.isArray(product?.options) ? product.options : [];
  }

  function unitPrice(line) {
    const product = productMap.get(line.productId);
    if (!product) return 0;
    let total = priceOf(product);
    optionsFor(product).forEach((option) => {
      const choice = (option.choices || []).find((entry) => entry.label === line.options?.[option.key]);
      if (choice) total += Math.max(0, Number(choice.price) || 0);
    });
    return total;
  }

  function subtotal() {
    return cart.reduce((sum, line) => sum + unitPrice(line) * line.quantity, 0);
  }

  function fulfillment() {
    return document.querySelector('input[name="fulfillment"]:checked')?.value || "Pickup";
  }

  function taxAmount() {
    const rate = Math.max(0, Number(settings.taxRate) || 0);
    return Math.round(subtotal() * rate * 100) / 100;
  }

  function deliveryAmount() {
    return fulfillment() === "Delivery" ? Math.max(0, Number(settings.deliveryFee) || 0) : 0;
  }

  function initCheckout() {
    renderSummary();
    document.querySelector("#checkout-form")?.addEventListener("submit", placeOrder);

    document.querySelectorAll('input[name="fulfillment"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        const delivery = radio.value === "Delivery" && radio.checked;
        const fields = document.querySelector("#delivery-fields");
        if (fields) fields.hidden = !delivery;
        ["address", "city", "zip"].forEach((id) => {
          const field = document.querySelector(`#${id}`);
          if (field) field.required = delivery;
        });
        const location = document.querySelector("#pickup-location");
        if (location) location.disabled = delivery;
        renderSummary();
      });
    });

    const feeLabels = document.querySelectorAll("[data-delivery-fee]");
    feeLabels.forEach((element) => { element.textContent = money(settings.deliveryFee); });

    const savedName = window.TrippersData.get(STORAGE.customerName, "");
    const savedEmail = window.TrippersData.get(STORAGE.customerEmail, "");
    if (savedName) setText("#first-name", savedName);
    if (savedEmail) setText("#email", savedEmail);
  }

  function renderSummary() {
    const container = document.querySelector("#checkout-summary");
    if (container) {
      container.innerHTML = cart.map((line) => {
        const product = productMap.get(line.productId);
        if (!product) return "";
        const details = optionsFor(product).map((option) => {
          const value = line.options?.[option.key];
          return value ? `${option.label || option.key}: ${value}` : "";
        }).filter(Boolean).join(" · ");
        return `<article class="summary-item"><div class="summary-item-image">${esc(product.emoji || "☕")}</div><div class="summary-item-copy"><h3>${esc(product.name)}</h3><p>${esc(details || product.category || "")}</p></div><strong>${esc(money(unitPrice(line) * line.quantity))}</strong></article>`;
      }).join("");
    }
    const count = cart.reduce((sum, line) => sum + line.quantity, 0);
    setText("#summary-count", `(${count})`);
    setText("#summary-subtotal", money(subtotal()));
    setText("#summary-tax", money(taxAmount()));
    setText("#summary-delivery", deliveryAmount() ? money(deliveryAmount()) : "Free");
    setText("#summary-total", money(subtotal() + taxAmount() + deliveryAmount()));
    const empty = document.querySelector("#summary-empty");
    if (empty) empty.hidden = cart.length > 0;
    const submit = document.querySelector("#place-order");
    if (submit) submit.disabled = cart.length === 0;
  }

  async function placeOrder(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.checkValidity()) {
      form.reportValidity();
      showToast("Please complete the required details.", "error");
      return;
    }
    if (!cart.length) {
      showToast("Your cart is empty.", "error");
      return;
    }
    if (!catalogLoaded || cart.some((line) => !productMap.has(line.productId))) {
      showToast("Menu prices are unavailable. Please refresh and try again.", "error");
      return;
    }

    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;

    const data = new FormData(form);
    const method = fulfillment();
    const name = String(data.get("firstName") || "Trippers guest").trim();
    const email = String(data.get("email") || "").trim();
    const note = String(data.get("note") || "").trim();
    const subtotalAmount = subtotal();
    const tax = taxAmount();
    const deliveryFee = deliveryAmount();
    const order = {
      channel: "online",
      status: "New",
      customer: name,
      customerEmail: email,
      phone: String(data.get("phone") || "").trim(),
      fulfillment: method,
      location: method === "Pickup" ? String(data.get("location") || "") : "",
      address: method === "Delivery"
        ? [data.get("address"), data.get("city"), data.get("zip")].filter(Boolean).join(", ")
        : "",
      payment: String(data.get("payment") || "Pay at Pickup"),
      note,
      items: cart.map((line) => {
        const product = productMap.get(line.productId);
        return {
          id: String(line.productId),
          name: product?.name || String(line.productId),
          quantity: line.quantity,
          price: unitPrice(line),
          options: line.options || {},
          notes: note
        };
      }),
      subtotal: subtotalAmount,
      tax,
      deliveryFee,
      total: Math.round((subtotalAmount + tax + deliveryFee) * 100) / 100
    };

    try {
      const result = await window.TrippersAPI.createOrder(order);
      const confirmed = result?.order || order;
      try { window.localStorage.setItem(STORAGE.lastOrder, JSON.stringify(confirmed)); } catch { /* Storage may be unavailable. */ }
      window.TrippersData.set(STORAGE.lastOrder, confirmed);
      window.TrippersData.set(STORAGE.customerName, name);
      if (email) window.TrippersData.set(STORAGE.customerEmail, email);
      window.TrippersData.set(STORAGE.cart, []);
      await window.TrippersData.flush();
      window.location.href = "website/order-success.html";
    } catch (error) {
      if (submit) submit.disabled = false;
      const message = location.protocol === "file:"
        ? "Preview mode: run npm start to place real orders."
        : (error.message || "We couldn't place your order. Please try again.");
      showToast(message, "error");
    }
  }

  function initSuccess() {
    const order = readLastOrder();
    if (!order) {
      setText("#success-order-number", "TRP-000000");
      setText("#success-email", "Your order has been sent to the Trippers team.");
      setHTML("#success-details", '<div class="success-summary"><span>Order</span><strong>Order details are unavailable on this device.</strong></div>');
      return;
    }

    setText("#success-order-number", order.id || "TRP-000000");
    setText("#success-email", order.customerEmail
      ? `Thanks, ${order.customer || "guest"}! We sent the details to ${order.customerEmail}.`
      : `Thanks, ${order.customer || "guest"}! Your order is with the Trippers team.`);

    const items = Array.isArray(order.items) ? order.items : [];
    const itemCount = items.reduce((sum, item) => sum + Math.max(0, Number(item.quantity) || 0), 0);
    const itemRows = items.map((item) => {
      const options = item.options && typeof item.options === "object" ? item.options : {};
      const details = Object.keys(options).sort().map((key) => `${key}: ${options[key]}`).join(" · ");
      return `<li><span>${Math.max(1, Number(item.quantity) || 1)} × ${esc(item.name || "Menu item")}${details ? `<small>${esc(details)}</small>` : ""}</span><strong>${esc(money((Number(item.price) || 0) * (Number(item.quantity) || 1)))}</strong></li>`;
    }).join("");

    setHTML("#success-details", `
      <div><span>Fulfillment</span><strong>${esc(order.fulfillment || "Pickup")}</strong></div>
      <div><span>Items</span><strong>${itemCount}</strong></div>
      <div><span>Total</span><strong>${esc(money(order.total))}</strong></div>
      <div><span>Email</span><strong>${esc(order.customerEmail || "Not provided")}</strong></div>
      <div class="success-summary"><span>Order</span><div class="success-order-items"><ul class="success-items">${itemRows}</ul></div></div>
    `);

    document.querySelector("#copy-order")?.addEventListener("click", async () => {
      const text = order.id || document.querySelector("#success-order-number")?.textContent || "";
      try {
        await navigator.clipboard.writeText(text);
        showToast("Order number copied.");
      } catch {
        showToast(`Order number: ${text}`, "info");
      }
    });
  }

  function readLastOrder() {
    try {
      const stored = window.localStorage.getItem(STORAGE.lastOrder);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch { /* Fall back to the shared mirror. */ }
    return window.TrippersData.get(STORAGE.lastOrder, null);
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
    if (element) element.textContent = value;
  }

  function setHTML(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.innerHTML = value;
  }
})();
