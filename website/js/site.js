(() => {
  "use strict";

  const STORAGE_CART = "trippersCart";
  const page = document.body?.dataset.page || "";
  const view = document.body?.dataset.view || "home";
  const money = (value) => window.TrippersConfig.money(value);
  const esc = (value) => window.TrippersConfig.escape(value);

  let catalog = { products: [], categories: [], defaults: {}, storeName: "Trippers Coffee" };
  let catalogLoaded = false;
  let productMap = new Map();
  let cart = [];
  let activeCategory = "All";
  let activeSort = "featured";
  let searchTerm = "";
  let selectedProduct = null;
  let selectedOptions = new Map();
  let modalQuantity = 1;
  let toastTimer;
  let revealObserver;
  const revealedTargets = new WeakSet();

  document.addEventListener("DOMContentLoaded", async () => {
    if (page !== "storefront") return;
    await window.TrippersData.ready(null);
    cart = normalizeCart(window.TrippersData.get(STORAGE_CART, []));
    await loadCatalog();
    if (catalogLoaded) pruneUnavailableCartLines();
    init();
  });

  async function loadCatalog() {
    try {
      const data = await window.TrippersAPI.catalog();
      catalogLoaded = true;
      catalog = {
        products: Array.isArray(data.products) ? data.products : [],
        categories: Array.isArray(data.categories) ? data.categories : [],
        defaults: data.defaults && typeof data.defaults === "object" ? data.defaults : {},
        storeName: data.storeName || "Trippers Coffee"
      };
    } catch (error) {
      const seed = window.TrippersCatalog;
      if (seed?.products?.length) {
        catalog = {
          products: seed.clone(seed.products),
          categories: seed.clone(seed.categories),
          defaults: { ...seed.defaults },
          storeName: "Trippers Coffee"
        };
        catalogLoaded = true;
        if (location.protocol !== "file:") showToast("Showing the local menu preview.", "info");
      } else {
        catalog = { products: [], categories: [], defaults: {}, storeName: "Trippers Coffee" };
        showToast("We couldn't load the menu. Please refresh and try again.", "error");
      }
    }
    productMap = new Map(catalog.products.map((product) => [String(product.id), product]));
    document.querySelectorAll("[data-store-name]").forEach((element) => {
      element.textContent = catalog.storeName;
    });
  }

  function init() {
    document.body.classList.add("js-ready");
    if (activeCategory !== "All" && !categoryNames().includes(activeCategory)) activeCategory = "All";
    renderCategoryPills();
    renderMenu();
    renderFavorites();
    updateCartUI();
    refreshRevealAnimations();
    bindEvents();
    initScrollProgress();
  }

  function categoryNames() {
    return ["All", ...catalog.categories.map((category) => category.name).filter(Boolean)];
  }

  function renderCategoryPills() {
    const container = document.querySelector("#category-pills");
    if (!container) return;
    const names = categoryNames();
    container.innerHTML = names.map((name) => {
      const active = name === activeCategory;
      return `<button class="category-pill${active ? " active" : ""}" type="button" data-category="${esc(name)}" role="tab" aria-selected="${active}">${esc(name === "All" ? "All" : (catalog.categories.find((category) => category.name === name)?.label || name))}</button>`;
    }).join("");
  }

  function bindEvents() {
    document.querySelector("#category-pills")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-category]");
      if (!button) return;
      activeCategory = button.dataset.category;
      renderCategoryPills();
      renderMenu();
    });

    document.querySelector("#menu-search")?.addEventListener("input", (event) => {
      searchTerm = event.target.value.trim().toLowerCase();
      event.target.closest(".menu-search")?.classList.toggle("has-value", Boolean(searchTerm));
      renderMenu();
    });

    document.querySelector("#clear-search")?.addEventListener("click", () => {
      searchTerm = "";
      const input = document.querySelector("#menu-search");
      if (input) input.value = "";
      input?.closest(".menu-search")?.classList.remove("has-value");
      renderMenu();
      input?.focus();
    });

    document.querySelector("#menu-sort")?.addEventListener("change", (event) => {
      activeSort = event.target.value || "featured";
      renderMenu();
    });

    document.querySelector("#reset-menu")?.addEventListener("click", () => {
      activeCategory = "All";
      searchTerm = "";
      activeSort = "featured";
      const input = document.querySelector("#menu-search");
      if (input) input.value = "";
      input?.closest(".menu-search")?.classList.remove("has-value");
      const sort = document.querySelector("#menu-sort");
      if (sort) sort.value = "featured";
      renderCategoryPills();
      renderMenu();
    });

    [document.querySelector("#product-grid"), document.querySelector("#favorites-grid"), document.querySelector("#menu-board")].forEach((container) => {
      container?.addEventListener("click", (event) => {
        if (event.target.closest("button:disabled")) return;
        const target = event.target.closest("[data-product-id], [data-menu-item]");
        if (!target || target.disabled) return;
        openProductModal(target.dataset.productId || target.dataset.menuItem);
      });
    });

    const cartButton = document.querySelector("#cart-button");
    cartButton?.addEventListener("click", () => {
      if (cartButton.tagName === "BUTTON") openCart();
    });
    document.querySelector("#cart-close")?.addEventListener("click", closeCart);
    document.querySelector("#drawer-backdrop")?.addEventListener("click", closeCart);
    document.querySelector("#continue-shopping")?.addEventListener("click", closeCart);
    [document.querySelector("#cart-items"), document.querySelector("#cart-page-items")].forEach((container) => {
      container?.addEventListener("click", handleCartAction);
    });

    document.querySelectorAll("[data-checkout-link]").forEach((link) => {
      link.addEventListener("click", (event) => {
        if (!cart.length) {
          event.preventDefault();
          showToast("Your cart is empty — find a favorite first.", "error");
          return;
        }
        if (cart.some((line) => !isPurchasable(productMap.get(line.productId)))) {
          event.preventDefault();
          showToast("Remove out-of-stock items before checkout.", "error");
          return;
        }
        if (link.tagName === "BUTTON") window.location.href = "website/checkout.html";
      });
    });

    document.querySelector("#modal-close")?.addEventListener("click", closeProductModal);
    document.querySelector("#modal-backdrop")?.addEventListener("click", closeProductModal);
    document.querySelector("#modal-minus")?.addEventListener("click", () => changeModalQuantity(-1));
    document.querySelector("#modal-plus")?.addEventListener("click", () => changeModalQuantity(1));
    document.querySelector("#modal-add")?.addEventListener("click", addToCart);
    document.querySelector("#modal-options")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-option-key]");
      if (!button || !selectedProduct) return;
      selectedOptions.set(button.dataset.optionKey, button.dataset.optionValue);
      document.querySelectorAll(`[data-option-row="${button.dataset.optionKey}"] [data-option-key]`).forEach((option) => {
        option.classList.toggle("selected", option === button);
      });
      updateModalTotal();
    });

    document.querySelector("#mobile-menu-toggle")?.addEventListener("click", () => {
      const nav = document.querySelector("#main-nav");
      const toggle = document.querySelector("#mobile-menu-toggle");
      if (!nav || !toggle) return;
      const open = !nav.classList.contains("is-open");
      nav.classList.toggle("is-open", open);
      toggle.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
    });

    document.querySelectorAll("#main-nav a").forEach((link) => link.addEventListener("click", closeMobileNav));
    document.querySelectorAll('a[href="#top"]').forEach((link) => link.addEventListener("click", goHome));
    document.querySelector("#hero-scroll")?.addEventListener("click", scrollToMenu);
    document.querySelector("#back-to-top")?.addEventListener("click", (event) => {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    document.querySelectorAll("[data-promo]").forEach((button) => {
      button.addEventListener("click", () => showToast(`${button.dataset.promo} is ready when you are.`));
    });
    document.querySelectorAll("[data-location]").forEach((button) => {
      button.addEventListener("click", () => showToast(`${button.dataset.location} location selected`));
    });

    document.querySelector("#contact-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      form.reset();
      showToast("Message sent — we'll get back to you soon.");
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (document.querySelector("#product-modal.is-open")) closeProductModal();
      else if (document.querySelector("#cart-drawer.is-open")) closeCart();
    });
  }

  function closeMobileNav() {
    document.querySelector("#main-nav")?.classList.remove("is-open");
    document.querySelector("#mobile-menu-toggle")?.classList.remove("open");
    document.querySelector("#mobile-menu-toggle")?.setAttribute("aria-expanded", "false");
  }

  function scrollToMenu(event) {
    event.preventDefault();
    const menu = document.querySelector("#menu");
    if (!menu) return;
    window.scrollTo({ top: Math.max(0, menu.offsetTop - 72), behavior: "smooth" });
  }

  function goHome(event) {
    event.preventDefault();
    if (view !== "home") {
      window.location.href = "/";
      return;
    }
    closeMobileNav();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function initScrollProgress() {
    const progress = document.querySelector("#scroll-progress");
    const backToTop = document.querySelector("#back-to-top");
    if (progress) {
      const update = () => {
        const scrollable = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        progress.style.width = `${Math.min(100, Math.max(0, (window.scrollY / scrollable) * 100))}%`;
        backToTop?.classList.toggle("is-visible", window.scrollY > 560);
      };
      update();
      window.addEventListener("scroll", update, { passive: true });
      window.addEventListener("resize", update, { passive: true });
    } else if (backToTop) {
      const update = () => backToTop.classList.toggle("is-visible", window.scrollY > 560);
      update();
      window.addEventListener("scroll", update, { passive: true });
    }

    const sectionLinks = [...document.querySelectorAll('#main-nav a[href^="#"]')];
    const sections = sectionLinks.map((link) => document.querySelector(link.getAttribute("href"))).filter(Boolean);
    if (!sections.length || !("IntersectionObserver" in window)) return;
    const sectionObserver = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      sectionLinks.forEach((link) => link.classList.toggle("active", link.getAttribute("href") === `#${visible.target.id}`));
    }, { rootMargin: "-28% 0px -58% 0px", threshold: [0, .2, .5] });
    sections.forEach((section) => sectionObserver.observe(section));
  }

  function refreshRevealAnimations() {
    if (!revealObserver && "IntersectionObserver" in window) {
      revealObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.12, rootMargin: "0px 0px -42px 0px" });
    }
    const targets = document.querySelectorAll(".section-heading, .menu-tools, .menu-board-group, .product-card, .story-visual, .story-copy, .story-stats > div, .favorite-card, .promotion-card, .location-card, .contact-details > div, .contact-form");
    targets.forEach((target, index) => {
      if (revealedTargets.has(target)) return;
      revealedTargets.add(target);
      target.classList.add("reveal-on-scroll");
      target.style.setProperty("--reveal-delay", `${Math.min(index % 6, 5) * 65}ms`);
      if (revealObserver) revealObserver.observe(target);
      else target.classList.add("is-visible");
    });
  }

  function animateCartCount() {
    const count = document.querySelector("#cart-count");
    if (!count) return;
    count.classList.remove("is-bumping");
    void count.offsetWidth;
    count.classList.add("is-bumping");
  }

  function isPurchasable(product) {
    if (!product) return false;
    const stock = Number(product.stock);
    return product.available !== false && (Number.isFinite(stock) ? stock > 0 : true);
  }

  function priceOf(product) {
    return Math.max(0, Number(product?.price) || 0);
  }

  function optionsFor(product) {
    return Array.isArray(product?.options) ? product.options : [];
  }

  function defaultOptionValues(product) {
    const values = new Map();
    optionsFor(product).forEach((option) => {
      const first = Array.isArray(option.choices) ? option.choices[0] : null;
      values.set(option.key, first?.label || "");
    });
    return values;
  }

  function optionsObject(values) {
    const result = {};
    values.forEach((value, key) => { result[key] = value; });
    return result;
  }

  function unitPrice(product, options = {}) {
    let total = priceOf(product);
    optionsFor(product).forEach((option) => {
      const choice = (option.choices || []).find((entry) => entry.label === options[option.key]);
      if (choice) total += Math.max(0, Number(choice.price) || 0);
    });
    return total;
  }

  function makeCartKey(productId, options) {
    const suffix = Object.keys(options || {}).sort().map((key) => `${key}=${options[key]}`).join("|");
    return `${productId}::${suffix}`;
  }

  function normalizeCart(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value.reduce((items, entry) => {
      if (!entry || !entry.productId || seen.has(String(entry.productId))) return items;
      seen.add(String(entry.productId));
      const options = entry.options && typeof entry.options === "object" ? entry.options : {};
      const quantity = Math.max(1, Math.min(99, Math.round(Number(entry.quantity) || 1)));
      items.push({
        key: String(entry.key || makeCartKey(entry.productId, options)),
        productId: String(entry.productId),
        options,
        quantity
      });
      return items;
    }, []);
  }

  function saveCart() {
    window.TrippersData.set(STORAGE_CART, cart);
  }

  function pruneUnavailableCartLines() {
    const before = cart.length;
    cart = cart.filter((line) => isPurchasable(productMap.get(line.productId)));
    if (cart.length !== before) {
      saveCart();
      showToast("Out-of-stock items were removed from your cart.", "info");
    }
  }

  function filteredProducts() {
    const items = catalog.products.filter((product) => {
      const categoryMatch = activeCategory === "All" || product.category === activeCategory;
      const searchMatch = !searchTerm || `${product.name} ${product.category} ${product.description || ""}`.toLowerCase().includes(searchTerm);
      return categoryMatch && searchMatch;
    });
    if (view !== "menu") return items;
    const sorted = [...items];
    if (activeSort === "price-low") sorted.sort((a, b) => priceOf(a) - priceOf(b));
    else if (activeSort === "price-high") sorted.sort((a, b) => priceOf(b) - priceOf(a));
    else if (activeSort === "best-sellers") sorted.sort((a, b) => Number(Boolean(b.bestSeller)) - Number(Boolean(a.bestSeller)) || a.name.localeCompare(b.name));
    else sorted.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || Number(Boolean(b.bestSeller)) - Number(Boolean(a.bestSeller)) || a.name.localeCompare(b.name));
    return sorted;
  }

  function renderMenu() {
    const items = filteredProducts();
    const grid = document.querySelector("#product-grid");
    if (grid) {
      grid.innerHTML = items.map(productCardTemplate).join("");
      refreshRevealAnimations();
    }
    const columns = document.querySelector("#menu-board-columns");
    if (columns) {
      const groups = menuGroups().filter((group) => items.some((item) => item.category === group.name));
      columns.innerHTML = ["left", "right"].map((side) => {
        const sideGroups = groups.filter((group) => group.side === side);
        if (!sideGroups.length) return '<div class="menu-board-column"></div>';
        return `<div class="menu-board-column">${sideGroups.map((group) => menuGroupTemplate(group, items.filter((item) => item.category === group.name))).join("")}${side === "left" ? addOnsTemplate() : ""}</div>`;
      }).join("");
      refreshRevealAnimations();
    }
    const empty = document.querySelector("#empty-menu");
    if (empty) empty.hidden = items.length > 0;
    document.querySelector("#menu-board")?.classList.toggle("is-filtered", activeCategory !== "All" || Boolean(searchTerm));
  }

  function menuGroups() {
    const groups = catalog.categories.map((category, index) => ({
      name: category.name,
      label: category.label || category.name,
      size: category.size || "",
      side: category.side || (index % 2 === 0 ? "left" : "right")
    }));
    const assigned = new Set(groups.map((group) => group.name));
    catalog.products.forEach((product) => {
      if (product.category && !assigned.has(product.category)) {
        assigned.add(product.category);
        groups.push({ name: product.category, label: product.category, size: "", side: groups.length % 2 === 0 ? "left" : "right" });
      }
    });
    return groups;
  }

  function menuGroupTemplate(group, items) {
    return `<section class="menu-board-group"><div class="menu-group-heading"><h4>${esc(group.label)}</h4><span>${esc(group.size)}</span></div><div class="menu-board-rows">${items.map(menuRowTemplate).join("")}</div></section>`;
  }

  function menuRowTemplate(product) {
    const name = `<span class="menu-item-name">${product.bestSeller ? '<i aria-hidden="true">●</i>' : ""}${esc(product.name)}</span>`;
    if (!isPurchasable(product)) {
      return `<div class="menu-board-row is-unavailable">${name}<strong>Out of stock</strong><b class="menu-row-add" aria-hidden="true">×</b></div>`;
    }
    return `<button class="menu-board-row" type="button" data-menu-item="${esc(product.id)}">${name}<strong>${esc(money(product.price))}</strong><b class="menu-row-add" aria-hidden="true">+</b></button>`;
  }

  function addOnsTemplate() {
    const addOns = new Map();
    catalog.products.forEach((product) => {
      optionsFor(product).filter((option) => option.key === "addon").forEach((option) => {
        (option.choices || []).forEach((choice) => {
          if (choice.label && choice.label.toLowerCase() !== "none") addOns.set(choice.label, Math.max(0, Number(choice.price) || 0));
        });
      });
    });
    if (!addOns.size) return "";
    const rows = [...addOns.entries()].map(([label, price]) => `<div class="menu-board-row"><span class="menu-item-name">${esc(label)}</span><strong>${esc(money(price))}</strong></div>`).join("");
    return `<section class="menu-board-group menu-addons"><div class="menu-group-heading"><h4>Add-ons</h4><span></span></div><div class="menu-board-rows">${rows}</div></section>`;
  }

  function productCardTemplate(product) {
    const available = isPurchasable(product);
    const badge = !available
      ? '<span class="product-badge sold-out">Out of stock</span>'
      : product.badge ? `<span class="product-badge">★ ${esc(product.badge)}</span>` : "";
    return `<article class="product-card" data-product-id="${esc(product.id)}"><div class="product-image"><span class="product-image-fallback" aria-hidden="true">${esc(product.emoji || "☕")}</span><img src="${esc(product.image || "")}" alt="${esc(product.name)}" loading="lazy" onerror="this.style.display='none'">${badge}</div><div class="product-body"><p class="product-category">${esc(product.category)}</p><h3>${esc(product.name)}</h3><p class="product-description">${esc(product.description || "")}</p><div class="product-footer"><span class="product-price">${esc(money(product.price))}</span><button class="add-product" type="button"${available ? "" : " disabled"}>${available ? "Add +" : "Sold out"}</button></div></div></article>`;
  }

  function favoriteCardTemplate(product) {
    const available = isPurchasable(product);
    const badge = !available
      ? '<span class="product-badge sold-out">Out of stock</span>'
      : '<span class="product-badge">★ Best Seller</span>';
    return `<article class="favorite-card" data-product-id="${esc(product.id)}"><div class="favorite-image"><span class="product-image-fallback" aria-hidden="true">${esc(product.emoji || "☕")}</span><img src="${esc(product.image || "")}" alt="${esc(product.name)}" loading="lazy" onerror="this.style.display='none'">${badge}</div><div class="favorite-body"><p class="product-category">${esc(product.category)}</p><h3>${esc(product.name)}</h3><p>${esc(product.description || "")}</p><div class="favorite-footer"><span class="favorite-price">${esc(money(product.price))}</span><button class="favorite-add" type="button"${available ? "" : " disabled"}>${available ? "Add +" : "Sold out"}</button></div></div></article>`;
  }

  function renderFavorites() {
    const grid = document.querySelector("#favorites-grid");
    if (!grid) return;
    const favorites = catalog.products.filter((product) => product.bestSeller || product.featured)
      .sort((a, b) => Number(Boolean(b.bestSeller)) - Number(Boolean(a.bestSeller)))
      .slice(0, 6);
    grid.innerHTML = favorites.map(favoriteCardTemplate).join("");
    refreshRevealAnimations();
  }

  function openProductModal(productId) {
    const product = productMap.get(String(productId));
    if (!product) return;
    if (!isPurchasable(product)) {
      showToast(`Sorry, ${product.name} is out of stock.`, "error");
      return;
    }
    selectedProduct = product;
    selectedOptions = defaultOptionValues(product);
    modalQuantity = 1;

    const imageElement = document.querySelector("#modal-image");
    if (imageElement) {
      imageElement.style.display = product.image ? "block" : "none";
      imageElement.src = product.image || "";
      imageElement.alt = product.name;
      imageElement.onerror = () => { imageElement.style.display = "none"; };
    }
    const badge = document.querySelector("#modal-badge");
    if (badge) {
      badge.textContent = product.badge ? `★ ${product.badge}` : "Freshly made";
      badge.hidden = !product.badge;
    }
    setText("#modal-category", product.category);
    setText("#modal-product-name", product.name);
    setText("#modal-description", product.description || "Made fresh for your trip.");
    renderModalOptions(product);
    updateModalQuantity();
    updateModalTotal();
    openModal();
  }

  function renderModalOptions(product) {
    const container = document.querySelector("#modal-options");
    if (!container) return;
    const sections = optionsFor(product).map((option) => {
      const choices = (option.choices || []).map((choice) => {
        const active = selectedOptions.get(option.key) === choice.label;
        const suffix = Number(choice.price) > 0 ? ` +${money(choice.price)}` : "";
        return `<button class="${active ? "selected" : ""}" type="button" data-option-key="${esc(option.key)}" data-option-value="${esc(choice.label)}" data-option-price="${Number(choice.price) || 0}">${esc(choice.label)}${suffix}</button>`;
      }).join("");
      return `<div class="option-section"><h3>${esc(option.label)}${option.required ? "" : ' <span>(optional)</span>'}</h3><div class="option-row" data-option-row="${esc(option.key)}">${choices}</div></div>`;
    }).join("");
    container.innerHTML = sections || '<p class="modal-description">No customizations needed — ready as-is.</p>';
  }

  function changeModalQuantity(amount) {
    modalQuantity = Math.max(1, Math.min(99, modalQuantity + amount));
    updateModalQuantity();
    updateModalTotal();
  }

  function updateModalQuantity() {
    setText("#modal-quantity", modalQuantity);
  }

  function updateModalTotal() {
    if (!selectedProduct) return;
    const options = optionsObject(selectedOptions);
    setText("#modal-total", money(unitPrice(selectedProduct, options) * modalQuantity));
  }

  function addToCart() {
    if (!selectedProduct || !isPurchasable(selectedProduct)) return;
    const options = optionsObject(selectedOptions);
    const key = makeCartKey(selectedProduct.id, options);
    const existing = cart.find((line) => line.key === key);
    if (existing) existing.quantity = Math.min(99, existing.quantity + modalQuantity);
    else cart.push({ key, productId: String(selectedProduct.id), options, quantity: modalQuantity });
    const name = selectedProduct.name;
    saveCart();
    updateCartUI();
    animateCartCount();
    closeProductModal();
    showToast(`${name} added to your cart.`);
  }

  function handleCartAction(event) {
    const button = event.target.closest("[data-cart-action]");
    const row = event.target.closest("[data-line-key]");
    if (!button || !row) return;
    const line = cart.find((item) => item.key === row.dataset.lineKey);
    if (!line) return;
    const action = button.dataset.cartAction;
    if (action === "increase") {
      if (!isPurchasable(productMap.get(line.productId))) {
        showToast("This item is out of stock.", "error");
        return;
      }
      line.quantity = Math.min(99, line.quantity + 1);
    }
    if (action === "decrease") line.quantity -= 1;
    if (action === "remove" || line.quantity <= 0) cart = cart.filter((item) => item.key !== line.key);
    saveCart();
    updateCartUI();
  }

  function optionSummary(product, options) {
    const parts = optionsFor(product).map((option) => {
      const value = options?.[option.key];
      if (!value) return "";
      return `${option.label || option.key}: ${value}`;
    }).filter(Boolean);
    return parts.join(" · ");
  }

  function cartItemTemplate(line) {
    const product = productMap.get(line.productId);
    if (!product) return "";
    const available = isPurchasable(product);
    const details = [optionSummary(product, line.options), available ? "" : "Out of stock"].filter(Boolean).join(" · ");
    return `<article class="cart-item" data-line-key="${esc(line.key)}"><div class="cart-item-image"><span class="product-image-fallback">${esc(product.emoji || "☕")}</span><img src="${esc(product.image || "")}" alt="" onerror="this.style.display='none'"></div><div class="cart-item-copy"><h3>${esc(product.name)}</h3><p title="${esc(details)}">${esc(details || product.category || "Made fresh")}</p><div class="cart-item-actions"><div class="cart-quantity"><button type="button" data-cart-action="decrease" aria-label="Decrease quantity">−</button><span>${line.quantity}</span><button type="button" data-cart-action="increase" aria-label="Increase quantity"${available ? "" : " disabled"}>+</button></div><button class="remove-cart-item" type="button" data-cart-action="remove">Remove</button></div></div><strong class="cart-item-price">${esc(money(unitPrice(product, line.options) * line.quantity))}</strong></article>`;
  }

  function cartSubtotal() {
    return cart.reduce((sum, line) => {
      const product = productMap.get(line.productId);
      return sum + (product ? unitPrice(product, line.options) * line.quantity : 0);
    }, 0);
  }

  function updateCartUI() {
    const count = cart.reduce((sum, line) => sum + line.quantity, 0);
    const isEmpty = cart.length === 0;
    setText("#cart-count", count);
    setText("#menu-cart-count", count);
    setText("#cart-page-count", count);
    setText("#drawer-count", `(${count})`);
    setText("#cart-subtotal", money(cartSubtotal()));
    setText("#cart-page-subtotal", money(cartSubtotal()));

    const deliveryFee = Math.max(0, Number(catalog.defaults.deliveryFee) || 0);
    const tax = Math.round(cartSubtotal() * Math.max(0, Number(catalog.defaults.taxRate) || 0) * 100) / 100;
    setText("#cart-page-tax", money(tax));
    setText("#cart-page-delivery", money(deliveryFee));
    setText("#cart-page-total", money(cartSubtotal() + tax + deliveryFee));

    const template = cart.map(cartItemTemplate).join("");
    setHTML("#cart-items", template);
    setHTML("#cart-page-items", template);

    const drawer = document.querySelector("#cart-drawer");
    drawer?.classList.toggle("is-empty", isEmpty);
    document.querySelector("#cart-empty")?.toggleAttribute("hidden", !isEmpty);
    document.querySelector("#cart-footer")?.toggleAttribute("hidden", isEmpty);
    document.querySelector("#cart-page-empty")?.toggleAttribute("hidden", !isEmpty);
    document.querySelector("#cart-page-footer")?.toggleAttribute("hidden", isEmpty);

    const placeOrder = document.querySelector("#checkout-button");
    if (placeOrder && placeOrder.tagName === "BUTTON") placeOrder.disabled = isEmpty;
    document.querySelectorAll("[data-checkout-link]").forEach((link) => {
      link.setAttribute("aria-disabled", String(isEmpty));
      if (isEmpty) link.setAttribute("tabindex", "-1");
      else link.removeAttribute("tabindex");
    });
  }

  function openCart() {
    const drawer = document.querySelector("#cart-drawer");
    const backdrop = document.querySelector("#drawer-backdrop");
    if (!drawer) return;
    drawer.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
    document.querySelector("#cart-button")?.setAttribute("aria-expanded", "true");
    backdrop?.removeAttribute("hidden");
    window.requestAnimationFrame(() => backdrop?.classList.add("is-visible"));
    document.body.classList.add("no-scroll");
  }

  function closeCart() {
    const drawer = document.querySelector("#cart-drawer");
    const backdrop = document.querySelector("#drawer-backdrop");
    drawer?.classList.remove("is-open");
    drawer?.setAttribute("aria-hidden", "true");
    document.querySelector("#cart-button")?.setAttribute("aria-expanded", "false");
    backdrop?.classList.remove("is-visible");
    window.setTimeout(() => backdrop?.setAttribute("hidden", ""), 300);
    document.body.classList.remove("no-scroll");
  }

  function openModal() {
    const modal = document.querySelector("#product-modal");
    const backdrop = document.querySelector("#modal-backdrop");
    if (!modal) return;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    backdrop?.removeAttribute("hidden");
    window.requestAnimationFrame(() => backdrop?.classList.add("is-visible"));
    document.body.classList.add("no-scroll");
  }

  function closeProductModal() {
    const modal = document.querySelector("#product-modal");
    const backdrop = document.querySelector("#modal-backdrop");
    modal?.classList.remove("is-open");
    modal?.setAttribute("aria-hidden", "true");
    backdrop?.classList.remove("is-visible");
    window.setTimeout(() => backdrop?.setAttribute("hidden", ""), 300);
    document.body.classList.remove("no-scroll");
    selectedProduct = null;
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
