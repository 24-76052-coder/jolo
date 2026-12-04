/* Trippers Coffee - Storefront controller: menu filters, category cards, product modal, cart drawer, and best sellers.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const STORAGE_CART = "trippersCart";
  const CATEGORY_GROUPS = window.TrippersMenu.CATEGORY_GROUPS;
  const page = document.body?.dataset.page || "";
  const view = document.body?.dataset.view || "home";
  const customer = () => window.TrippersCustomer;
  const menuData = () => window.TrippersMenu;
  const money = (value) => window.TrippersConfig.money(value);
  const esc = (value) => window.TrippersConfig.escape(value);
  const BEST_SELLER_PHOTOS = Object.freeze({
    "spanish-latte": "https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&crop=entropy&w=1200&h=900&q=88",
    "caramel-macchiato": "https://images.unsplash.com/photo-1572442388796-11668a67e53d?auto=format&fit=crop&crop=entropy&w=1200&h=900&q=88",
    "cafe-latte": "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&crop=entropy&w=1200&h=900&q=88",
    "matcha-latte": "https://images.unsplash.com/photo-1515823064-d6e0c04616a7?auto=format&fit=crop&crop=entropy&w=1200&h=900&q=88"
  });

  let catalog = {
    products: [],
    categories: [],
    bestSellers: [],
    defaults: {},
    storeName: "Trippers Coffee"
  };
  let bestSellerRows = [];
  let catalogLoaded = false;
  let productMap = new Map();
  let cart = [];
  let activeCategory = "All";
  let activeSort = "featured";
  let searchTerm = "";
  let selectedProduct = null;
  let selectedOptions = new Map();
  let modalQuantity = 1;
  let purchaseIntent = "cart";
  let cartBusy = false;
  let buying = false;
  let serverSummary = null;
  let toastTimer;
  let revealObserver;
  let lastFocused = null;
  const revealedTargets = new WeakSet();

  // ---- Boot: load the catalog, then wire the page ----
  document.addEventListener("DOMContentLoaded", async () => {
    if (page !== "storefront") return;
    bindHeroScroll();
    setLoading(true);
    try {
      await customer().ready();
      await window.TrippersData.ready(customer().current() || undefined);
      cart = normalizeCart(window.TrippersData.get(STORAGE_CART, []));
      await loadCatalog();
      if (catalogLoaded && catalog.products.length) void pruneUnavailableCartLines();
    } catch (error) {
      showCatalogError(error);
    } finally {
      setLoading(false);
    }
    init();
  });

  async function loadCatalog() {
    try {
      const data = await window.TrippersAPI.catalog();
      catalogLoaded = true;
      catalog = {
        products: Array.isArray(data.products) ? data.products : [],
        categories: Array.isArray(data.categories) ? data.categories : [],
        bestSellers: Array.isArray(data.bestSellers) ? data.bestSellers : [],
        defaults: data.defaults && typeof data.defaults === "object" ? data.defaults : {},
        storeName: data.storeName || "Trippers Coffee"
      };
      hideCatalogError();
    } catch (error) {
      catalogLoaded = false;
      catalog = {
        products: [], categories: [], bestSellers: [], defaults: {}, storeName: "Trippers Coffee"
      };
      showCatalogError(error);
    }
    const built = menuData().build(catalog.products);
    catalog.products = built.products;
    productMap = built.map;
    bestSellerRows = (catalog.bestSellers || []).map((row) => ({
      product: productMap.get(String(row.id)),
      quantity: Math.max(0, Number(row.quantity) || 0)
    })).filter((row) => row.product);
    document.querySelectorAll("[data-store-name]").forEach((element) => {
      element.textContent = catalog.storeName;
    });
  }

  function setLoading(loading) {
    const skeleton = document.querySelector("#menu-loading");
    if (skeleton) skeleton.hidden = !loading;
  }

  function showCatalogError(error) {
    const box = document.querySelector("#menu-error");
    if (box) {
      box.textContent = error?.message || "We couldn't load the live menu. Please refresh and try again.";
      box.hidden = false;
    }
    showToast("We couldn't load the live menu. Please refresh and try again.", "error");
  }

  function hideCatalogError() {
    const box = document.querySelector("#menu-error");
    if (box) {
      box.textContent = "";
      box.hidden = true;
    }
  }

  function init() {
    document.body.classList.add("js-ready");
    const groups = categoryGroups();
    activeCategory = initialCategory();
    if (activeCategory !== "All" && !groups.some((group) => group.name === activeCategory)) activeCategory = "All";
    renderMenuHero();
    renderCategoryPills();
    renderCategoryCards();
    renderMenu();
    renderBestSellers();
    renderContact();
    updateCartUI();
    if (view === "cart") void loadCartSummary("Delivery");
    refreshRevealAnimations();
    bindEvents();
    initScrollProgress();
    openDeepLinkedProduct();
  }

  function openDeepLinkedProduct() {
    const productId = new URLSearchParams(window.location.search).get("product");
    if (!productId || !productMap.has(String(productId))) return;
    purchaseIntent = "cart";
    openProductModal(productId);
  }

  function bindHeroScroll() {
    document.querySelector("#hero-scroll")?.addEventListener("click", (event) => {
      event.preventDefault();
      const target = document.querySelector("#best-sellers") || document.querySelector("#menu");
      if (!target) return;
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      target.focus({ preventScroll: true });
    });
  }

  // ---- Categories, filters, and URL state ----
  function normalizeCategoryName(value) {
    return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  }

  function categoryGroups() {
    const groups = CATEGORY_GROUPS.map((group) => ({
      name: group.name,
      label: group.label,
      icon: group.icon || "bi-tag",
      categories: group.categories ? [...group.categories] : null
    }));
    const known = new Map();
    groups.forEach((group) => (group.categories || []).forEach((name) => known.set(normalizeCategoryName(name), group)));
    catalog.categories.forEach((category) => {
      const name = String(category.name || category.label || "").trim();
      if (!name) return;
      const normalized = normalizeCategoryName(name);
      if (known.has(normalized)) {
        const matchingGroup = known.get(normalized);
        if (!matchingGroup) return;
        if (!matchingGroup.categories.some((item) => normalizeCategoryName(item) === normalized)) matchingGroup.categories.push(name);
        return;
      }
      const group = { name, label: String(category.label || name), icon: "bi-tag", categories: [name] };
      known.set(normalized, group);
      groups.push(group);
    });
    return groups;
  }

  function initialCategory() {
    if (view !== "menu") return "All";
    const requested = new URLSearchParams(window.location.search).get("category");
    if (!requested) return "All";
    const wanted = normalizeCategoryName(requested);
    const match = categoryGroups().find((group) =>
      normalizeCategoryName(group.name) === wanted ||
      normalizeCategoryName(group.label) === wanted ||
      (group.categories || []).some((name) => normalizeCategoryName(name) === wanted)
    );
    return match ? match.name : "All";
  }

  function activeGroup() {
    return categoryGroups().find((group) => group.name === activeCategory) || categoryGroups()[0];
  }

  function groupForCategory(categoryName) {
    return categoryGroups().find((group) =>
      normalizeCategoryName(group.name) === normalizeCategoryName(categoryName) ||
      (group.categories || []).some((name) => normalizeCategoryName(name) === normalizeCategoryName(categoryName))
    ) || categoryGroups()[0];
  }

  function displayCategory(product) {
    const categoryName = String(product?.category || "");
    const group = categoryGroups().find((item) => item.name !== "All" &&
      (item.categories || []).some((name) => normalizeCategoryName(name) === normalizeCategoryName(categoryName))
    );
    if (group) return group.label;
    const matched = catalog.categories.find((category) => category.name === product?.category);
    return matched?.label || categoryName || "Menu";
  }

  function renderMenuHero() {
    const image = document.querySelector("#menu-hero-image");
    if (!image) return;
    const featured = catalog.products.find((product) => product.featured && product.image && product.available !== false)
      || catalog.products.find((product) => product.bestSeller && product.image && product.available !== false)
      || catalog.products.find((product) => product.image);
    if (featured) {
      image.src = featured.image;
      image.onerror = () => { image.hidden = true; };
      image.hidden = false;
    }
  }

  function renderCategoryPills() {
    const container = document.querySelector("#category-pills");
    if (!container) return;
    const visibleGroups = categoryGroups().filter((group) => group.name === "All" || categoryProductCount(group) > 0);
    container.innerHTML = visibleGroups.map((group) => {
      const active = group.name === activeCategory;
      const count = categoryProductCount(group);
      return `<button class="category-pill${active ? " active" : ""}" type="button" data-category="${esc(group.name)}" role="tab" aria-selected="${active}"><i class="bi ${esc(group.icon)}" aria-hidden="true"></i><span class="category-pill-label">${esc(group.label)}</span><span class="category-count" aria-label="${count} ${count === 1 ? "item" : "items"}">${count}</span></button>`;
    }).join("");
  }

  function categoryProductCount(group) {
    if (!group.categories) return catalog.products.length;
    const names = new Set(group.categories.map(normalizeCategoryName));
    const countedCategories = catalog.categories.filter((category) => names.has(normalizeCategoryName(category.name || category.label)));
    if (countedCategories.length && countedCategories.every((category) => Number.isFinite(Number(category.productCount)))) {
      return countedCategories.reduce((total, category) => total + Math.max(0, Number(category.productCount) || 0), 0);
    }
    return catalog.products.filter((product) => names.has(normalizeCategoryName(product.category))).length;
  }

  function renderCategoryCards() {
    const grid = document.querySelector("#category-grid");
    if (!grid) return;
    if (!catalog.categories.length) {
      grid.innerHTML = '<div class="empty-menu"><h3>Menu categories are being prepared</h3><p>Categories will appear here as soon as the store publishes them.</p></div>';
      return;
    }
    grid.innerHTML = catalog.categories.map((category) => {
      const name = String(category.name || category.label || "");
      const label = String(category.label || name);
      const group = groupForCategory(name);
      const normalizedName = normalizeCategoryName(name);
      const theme = normalizedName.includes("premium") ? "premium"
        : normalizedName.includes("matcha") ? "matcha"
        : normalizedName.includes("ube") ? "ube"
        : normalizedName.includes("frappe") ? "frappe"
        : normalizedName.includes("noncoffee") || normalizedName.includes("tea") ? "noncoffee"
        : normalizedName.includes("coffee") ? "coffee"
        : "classic";
      const representative = catalog.products.find((product) => product.category === name && product.available)
        || catalog.products.find((product) => product.category === name);
      const image = representative?.image
        ? `<img src="${esc(representative.image)}" alt="" loading="lazy" onerror="this.style.display='none';this.parentElement.classList.add('is-fallback')">`
        : "";
      const count = catalog.products.filter((product) => product.category === name).length;
      const initial = Array.from(label.trim())[0] || "T";
      const icon = esc(group.icon || "bi-cup-hot");
      return `<a class="category-card category-card--${theme}" href="website/menu.html?category=${encodeURIComponent(group.name)}" aria-label="${esc(label)}, ${count} ${count === 1 ? "item" : "items"}">
        <span class="category-card-back category-card-back--red" aria-hidden="true"></span>
        <span class="category-card-back category-card-back--navy" aria-hidden="true"></span>
        <span class="category-card-face">
          <span class="category-card-corner category-card-corner--top" aria-hidden="true"><b>${esc(initial)}</b><i class="bi ${icon}"></i></span>
          <span class="category-card-kicker" aria-hidden="true">TRIPPERS COFFEE</span>
          <span class="category-card-image${image ? "" : " is-fallback"}">${image}<span class="category-card-fallback"><i class="bi ${icon}" aria-hidden="true"></i></span></span>
          <span class="category-card-body"><span class="category-card-label">MENU CATEGORY</span><h3>${esc(label)}</h3><span class="category-card-count">${count} ${count === 1 ? "item" : "items"}</span></span>
          <span class="category-card-corner category-card-corner--bottom" aria-hidden="true"><b>${esc(initial)}</b><i class="bi ${icon}"></i></span>
        </span>
      </a>`;
    }).join("");
  }

  function cartNext() {
    if (view === "menu") return "menu.html";
    if (view === "cart") return "cart.html";
    return "index.html#best-sellers";
  }

  function syncCategoryUrl() {
    if (view !== "menu") return;
    const url = new URL(window.location.href);
    if (activeCategory === "All") url.searchParams.delete("category");
    else url.searchParams.set("category", activeCategory);
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }

  // ---- DOM event wiring ----
  function bindEvents() {
    document.querySelector("#category-pills")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-category]");
      if (!button) return;
      activeCategory = button.dataset.category;
      renderCategoryPills();
      renderMenu();
      syncCategoryUrl();
      if (view === "menu" && window.innerWidth < 992) {
        document.querySelector("#menu-results")?.scrollIntoView({
          behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "start"
        });
      }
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
      syncCategoryUrl();
    });

    [
      document.querySelector("#product-grid"),
      document.querySelector("#favorites-grid"),
      document.querySelector("#best-sellers-grid")
    ].forEach((container) => {
      container?.addEventListener("click", (event) => {
        if (event.target.closest("button:disabled")) return;
        const buyButton = event.target.closest("[data-buy-product]");
        if (buyButton) {
          beginBuy(buyButton.dataset.buyProduct);
          return;
        }
        const addButton = event.target.closest("[data-add-product]");
        if (addButton) {
          if (customer().requireAuth(cartNext())) {
            purchaseIntent = "cart";
            openProductModal(addButton.dataset.addProduct);
          }
          return;
        }
        const target = event.target.closest("[data-product-id]");
        if (target) {
          purchaseIntent = "cart";
          openProductModal(target.dataset.productId);
        }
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
        if (!customer().requireAuth("checkout.html")) {
          event.preventDefault();
          return;
        }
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
    document.querySelector("#modal-buy")?.addEventListener("click", buyFromModal);
    document.querySelector("#modal-options")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-option-key]");
      if (!button || !selectedProduct) return;
      selectedOptions.set(button.dataset.optionKey, button.dataset.optionValue);
      try {
        let visitorId = localStorage.getItem("trippersVisitorId");
        if (!visitorId) { visitorId = crypto.randomUUID(); localStorage.setItem("trippersVisitorId", visitorId); }
        void window.TrippersAPI.trackEvent({ eventType: "product_interest", productId: selectedProduct.id, visitorId, eventKey: crypto.randomUUID(), pageUrl: location.pathname }).catch(() => {});
      } catch { /* Option selection works without analytics storage. */ }
      document.querySelectorAll(`[data-option-row="${button.dataset.optionKey}"] [data-option-key]`).forEach((option) => {
        option.classList.toggle("selected", option === button);
      });
      updateModalTotal();
    });

    document.querySelector("#main-nav")?.addEventListener("show.bs.collapse", () => {
      document.querySelector("#mobile-menu-toggle")?.classList.add("open");
    });
    document.querySelector("#main-nav")?.addEventListener("hidden.bs.collapse", () => {
      document.querySelector("#mobile-menu-toggle")?.classList.remove("open");
      document.querySelector("#mobile-menu-toggle")?.setAttribute("aria-expanded", "false");
    });
    document.querySelectorAll("#main-nav a").forEach((link) => link.addEventListener("click", closeMobileNav));

    document.querySelector("#back-to-top")?.addEventListener("click", (event) => {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (document.querySelector("#product-modal.is-open")) closeProductModal();
      else if (document.querySelector("#cart-drawer.is-open")) closeCart();
    });
  }

  function closeMobileNav() {
    const nav = document.querySelector("#main-nav");
    const toggle = document.querySelector("#mobile-menu-toggle");
    nav?.classList.remove("is-open");
    toggle?.classList.remove("open");
    toggle?.setAttribute("aria-expanded", "false");
    if (nav && window.bootstrap?.Collapse) {
      const instance = window.bootstrap.Collapse.getInstance(nav);
      if (instance) instance.hide();
    }
  }

  function initScrollProgress() {
    const progress = document.querySelector("#scroll-progress");
    const backToTop = document.querySelector("#back-to-top");
    if (!progress && !backToTop) return;
    const update = () => {
      const scrollable = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      if (progress) progress.style.width = `${Math.min(100, Math.max(0, (window.scrollY / scrollable) * 100))}%`;
      backToTop?.classList.toggle("is-visible", window.scrollY > 560);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });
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
    const targets = document.querySelectorAll(
      ".section-heading, .menu-tools, .menu-feature-heading, .product-card, .favorite-card, .category-card, .about-visual, .about-copy, .contact-details > div, .contact-form"
    );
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
    document.querySelectorAll("#cart-count, [data-cart-count]").forEach((count) => {
      count.classList.remove("is-bumping");
      void count.offsetWidth;
      count.classList.add("is-bumping");
    });
  }

  // ---- Pricing, options, and cart normalization ----
  function isPurchasable(product) {
    return menuData().isPurchasable(product, productMap);
  }

  function priceOf(product) {
    return menuData().priceOf(product);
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
    return menuData().unitPrice(product, options);
  }

  function makeCartKey(productId, options) {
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
      const key = String(entry.key || makeCartKey(productId, options));
      if (seen.has(key)) return items;
      seen.add(key);
      const quantity = Math.max(1, Math.min(99, Math.round(Number(entry.quantity) || 1)));
      const line = { key, productId, options, quantity };
      ["name", "size", "description", "image", "price", "subtotal", "available", "stock", "notes"].forEach((field) => {
        if (entry[field] !== undefined) line[field] = entry[field];
      });
      if (Array.isArray(entry.comboItems) && entry.comboItems.length) {
        line.comboItems = entry.comboItems.map((item) => ({
          id: String(item.id),
          name: String(item.name || item.id),
          price: Math.max(0, Number(item.price) || 0),
          quantity: Math.max(1, Math.round(Number(item.quantity) || 1))
        }));
      }
      items.push(line);
      return items;
    }, []);
  }

  function saveCart() {
    window.TrippersData.set(STORAGE_CART, cart);
    void window.TrippersData.flush();
  }

  async function pruneUnavailableCartLines() {
    if (!customer().current()) return;
    const stale = cart.filter((line) => line.available === false
      || (line.available === undefined && !isPurchasable(productMap.get(line.productId))));
    if (!stale.length) return;
    try {
      for (const line of stale) {
        await window.TrippersAPI.cartRemove({ ...linePayload(line), requestId: newRequestId() });
      }
      await window.TrippersData.refresh();
      cart = normalizeCart(window.TrippersData.get(STORAGE_CART, []));
      updateCartUI();
      window.TrippersCustomer?.updateCartCount?.();
      showToast("Out-of-stock items were removed from your cart.", "info");
    } catch { /* Keep the cart visible when a cleanup request fails. */ }
  }

  // ---- Menu and best-seller rendering ----
  function filteredProducts() {
    const items = catalog.products.filter((product) => {
      const group = activeGroup();
      const categoryMatch = !group.categories || group.categories.some((category) => normalizeCategoryName(category) === normalizeCategoryName(product.category));
      const searchMatch = !searchTerm || `${product.name} ${displayCategory(product)} ${product.category} ${product.size || ""} ${product.badge || ""} ${product.description || ""}`.toLowerCase().includes(searchTerm);
      return categoryMatch && searchMatch;
    });
    if (view !== "menu") return items;
    const sorted = [...items];
    if (activeSort === "price-low") sorted.sort((a, b) => priceOf(a) - priceOf(b));
    else if (activeSort === "price-high") sorted.sort((a, b) => priceOf(b) - priceOf(a));
    else if (activeSort === "best-sellers") {
      const sold = new Map(bestSellerRows.map((row) => [String(row.product.id), row.quantity]));
      sorted.sort((a, b) => (sold.get(String(b.id)) || 0) - (sold.get(String(a.id)) || 0) || a.name.localeCompare(b.name));
    } else if (activeSort === "name-asc") {
      sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    } else {
      sorted.sort((a, b) =>
        Number(Boolean(b.featured)) - Number(Boolean(a.featured)) ||
        Number(Boolean(b.bestSeller)) - Number(Boolean(a.bestSeller)) ||
        a.name.localeCompare(b.name)
      );
    }
    return sorted;
  }

  function renderMenu() {
    const items = filteredProducts();
    const grid = document.querySelector("#product-grid");
    if (grid) {
      const home = view !== "menu";
      const featured = items.filter((product) => product.featured);
      const shown = (featured.length ? featured : items).slice(0, 4);
      grid.innerHTML = (home ? shown : items).map(productCardTemplate).join("");
    }
    const count = document.querySelector("#menu-result-count");
    if (count) count.textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
    const empty = document.querySelector("#empty-menu");
    if (empty) empty.hidden = items.length > 0;
    refreshRevealAnimations();
  }

  function productCardTemplate(product) {
    const available = isPurchasable(product, productMap);
    const image = product.image
      ? `<img src="${esc(product.image)}" alt="${esc(product.name)}" loading="lazy" onerror="this.style.display='none'">`
      : "";
    const badge = !available
      ? '<span class="product-badge sold-out">Out of stock</span>'
      : product.badge ? `<span class="product-badge"><i class="bi bi-stars" aria-hidden="true"></i> ${esc(product.badge)}</span>` : "";
    return `<article class="product-card" data-product-id="${esc(product.id)}">
      <div class="product-image"><span class="product-image-fallback" aria-hidden="true"><i class="bi bi-cup-hot"></i></span>${image}${badge}</div>
      <div class="product-body"><p class="product-category">${esc(displayCategory(product))}</p><h3>${esc(product.name)}</h3>${product.size ? `<p class="product-size">${esc(product.size)}</p>` : ""}<p class="product-description">${esc(product.description || "Made fresh for your trip.")}</p>
        <div class="product-status"><span class="availability ${available ? "in-stock" : "sold-out"}"><i class="bi ${available ? "bi-check-circle-fill" : "bi-x-circle-fill"}" aria-hidden="true"></i>${available ? "Available" : "Out of stock"}</span></div>
        <div class="product-footer"><span class="product-price">${esc(money(product.price))}</span><div class="product-card-actions"><button class="product-details-link" type="button" data-view-product="${esc(product.id)}">View Details</button><div class="card-buy-actions"><button class="add-product" type="button" data-add-product="${esc(product.id)}"${available ? "" : " disabled"}><i class="bi bi-cart-plus" aria-hidden="true"></i>${available ? "Add" : "Sold out"}</button><button class="buy-now" type="button" data-buy-product="${esc(product.id)}"${available ? "" : " disabled"}><i class="bi bi-lightning-charge" aria-hidden="true"></i>${available ? "Buy Now" : "Sold out"}</button></div></div></div>
      </div>
    </article>`;
  }

  function favoriteCardTemplate(product) {
    const available = isPurchasable(product, productMap);
    const quantity = bestSellerRows.find((row) => String(row.product.id) === String(product.id))?.quantity || 0;
    const photos = bestSellerImageSources(product);
    const badge = !available
      ? '<span class="product-badge sold-out">Out of stock</span>'
      : `<span class="product-badge"><i class="bi bi-stars" aria-hidden="true"></i> ${quantity} sold</span>`;
    return `<article class="favorite-card" data-product-id="${esc(product.id)}">
      <div class="favorite-image"><img class="best-seller-photo" src="${esc(photos.src)}" data-fallback-src="${esc(photos.fallback)}" alt="${esc(product.name)}" loading="lazy" decoding="async" onerror="if(this.dataset.fallbackSrc){const fallback=this.dataset.fallbackSrc;this.dataset.fallbackSrc='';this.src=fallback}else{this.remove()}">${badge}</div>
      <div class="favorite-body"><p class="product-category">${esc(displayCategory(product))}</p><h3>${esc(product.name)}</h3><p>${esc(product.description || "")}</p><div class="favorite-footer"><span class="favorite-price">${esc(money(product.price))}</span><div class="card-buy-actions"><button class="favorite-add" type="button" data-add-product="${esc(product.id)}"${available ? "" : " disabled"}>${available ? "Add" : "Sold out"}</button><button class="buy-now" type="button" data-buy-product="${esc(product.id)}"${available ? "" : " disabled"}>${available ? "Buy Now" : "Sold out"}</button></div></div></div>
    </article>`;
  }

  function bestSellerImageSources(product) {
    const id = String(product?.id || "");
    const supplied = String(product?.image || "").trim();
    const hasUsableImage = supplied && !/(?:\?{3}|placeholder|no[-_ ]?image|image[-_ ]?missing)/i.test(supplied);
    const category = normalizeCategoryName(product?.category);
    const categoryFallback = category.includes("matcha")
      ? BEST_SELLER_PHOTOS["matcha-latte"]
      : category.includes("frappe")
        ? BEST_SELLER_PHOTOS["caramel-macchiato"]
        : category.includes("noncoffee") || category.includes("ube") || category.includes("tea")
          ? "https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&crop=entropy&w=1200&h=900&q=88"
          : BEST_SELLER_PHOTOS["cafe-latte"];
    const src = BEST_SELLER_PHOTOS[id] || (hasUsableImage ? supplied : categoryFallback);
    const fallback = categoryFallback === src && hasUsableImage && supplied !== src
      ? supplied
      : categoryFallback !== src
        ? categoryFallback
        : BEST_SELLER_PHOTOS["spanish-latte"];
    return { src, fallback };
  }

  function renderBestSellers() {
    const grid = document.querySelector("#best-sellers-grid");
    if (!grid) return;
    const products = bestSellerRows.slice(0, 4).map((row) => row.product);
    grid.innerHTML = products.length
      ? products.map(favoriteCardTemplate).join("")
      : '<div class="empty-menu best-sellers-empty"><i class="bi bi-cup-hot" aria-hidden="true"></i><h3>Best sellers are brewing</h3><p>Once completed orders are recorded, the most-ordered products will appear here.</p><a class="button button-outline" href="website/menu.html">Browse the menu</a></div>';
    refreshRevealAnimations();
  }

  function storeInfo() {
    const settings = window.TrippersData.settings() || {};
    return {
      name: settings.storeName || catalog.storeName || "Trippers Coffee",
      email: settings.supportEmail || "",
      phone: settings.phone || "",
      address: settings.address || "",
      hours: settings.hours || ""
    };
  }

  function renderContact() {
    const contact = document.querySelector("#contact-content");
    if (!contact) return;
    const settings = window.TrippersData?.settings?.() || {};
    const messengerUrl = String(settings.messengerUrl || window.TrippersConfig?.messengerUrl || "").trim();
    const rows = [
      { label: "Instagram", value: "tripperscoffee", icon: "bi-instagram", href: "https://www.instagram.com/tripperscoffee/" },
      { label: "TikTok", value: "trippers.coffee", icon: "bi-tiktok", href: "https://www.tiktok.com/@trippers.coffee" },
      { label: "Email", value: "tripperscoffee@gmail.com", icon: "bi-envelope", href: "mailto:tripperscoffee@gmail.com" }
    ];
    if (messengerUrl) rows.push({ label: "Messenger", value: "Trippers Coffee", icon: "bi-messenger", href: messengerUrl });
    contact.innerHTML = `<section class="contact-info-card" aria-labelledby="contact-info-title">
      <h3 id="contact-info-title" class="contact-info-title">Contact info</h3>
      <ul class="contact-info-list">
        ${rows.map((row) => {
          const external = /^https?:\/\//i.test(row.href);
          const inner = `<span class="contact-info-icon" aria-hidden="true"><i class="bi ${row.icon}"></i></span><span class="contact-info-text"><span class="contact-info-label">${esc(row.label)}</span>${row.href ? `<span class="contact-info-link">${esc(row.value)}</span>` : `<span class="contact-info-value">${esc(row.value)}</span><span class="contact-info-hint">Link not configured yet</span>`}</span>`;
          return `<li>${row.href ? `<a class="contact-info-row contact-info-anchor" href="${esc(row.href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""} aria-label="${esc(row.label)}: ${esc(row.value)}">${inner}</a>` : `<div class="contact-info-row">${inner}</div>`}</li>`;
        }).join("")}
      </ul>
    </section>`;
  }

  // ---- Product detail modal ----
  function openProductModal(productId) {
    const product = productMap.get(String(productId));
    if (!product) return;
    if (!isPurchasable(product)) {
      showToast(`Sorry, ${product.name} is out of stock.`, "error");
      return;
    }
    selectedProduct = product;
    try {
      let visitorId = localStorage.getItem("trippersVisitorId");
      if (!visitorId) { visitorId = crypto.randomUUID(); localStorage.setItem("trippersVisitorId", visitorId); }
      void window.TrippersAPI.trackEvent({ eventType: "product_view", productId: product.id, visitorId, eventKey: crypto.randomUUID(), pageUrl: location.pathname }).catch(() => {});
    } catch { /* Product details remain available without analytics storage. */ }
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
    setText("#modal-category", displayCategory(product));
    setText("#modal-product-name", product.name);
    setText("#modal-size", product.size || "");
    setText("#modal-description", product.description || "Made fresh for your trip.");
    renderModalOptions(product);
    updateModalQuantity();
    updateModalTotal();
    syncModalActions();
    openModal();
  }

  function syncModalActions() {
    const buyMode = purchaseIntent === "buy";
    const addButton = document.querySelector("#modal-add");
    const buyButton = document.querySelector("#modal-buy");
    if (addButton) addButton.hidden = buyMode;
    if (buyButton) {
      buyButton.hidden = !buyMode;
      buyButton.disabled = buying;
    }
    setText("#modal-intent-note", buyMode
      ? "Buy Now adds this item and takes you straight to checkout."
      : "Add to Cart keeps this item in your cart for later.");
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
    const total = money(unitPrice(selectedProduct, optionsObject(selectedOptions)) * modalQuantity);
    setText("#modal-total", total);
    setText("#modal-buy-total", total);
  }

  function setDisabledDuringRequest(selector, active) {
    document.querySelectorAll(selector).forEach((button) => {
      if (button.dataset.requestWasDisabled === undefined) {
        button.dataset.requestWasDisabled = button.disabled ? "1" : "0";
      }
      button.disabled = active || button.dataset.requestWasDisabled === "1";
    });
  }

  function setBuyingState(active) {
    buying = active;
    setDisabledDuringRequest("[data-buy-product], #modal-buy", active);
    document.querySelectorAll("[data-buy-product]").forEach((button) => {
      button.classList.toggle("is-busy", active);
    });
  }

  function setCartRequestBusy(active) {
    setDisabledDuringRequest("[data-add-product], #modal-add", active);
    setBuyingState(active);
  }

  function newRequestId() {
    return window.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  }

  function trackCartAdd(product) {
    if (!product?.id) return;
    try {
      let visitorId = localStorage.getItem("trippersVisitorId");
      if (!visitorId) { visitorId = crypto.randomUUID(); localStorage.setItem("trippersVisitorId", visitorId); }
      void window.TrippersAPI.trackEvent({ eventType: "add_to_cart", productId: product.id, visitorId, eventKey: crypto.randomUUID(), pageUrl: location.pathname }).catch(() => {});
    } catch { /* Cart changes are independent of analytics storage. */ }
  }

  function linePayload(line) {
    return {
      productId: line.productId,
      options: line.options || {},
      notes: line.notes || "",
      fulfillment: "Pickup"
    };
  }

  async function applyServerCart(result) {
    if (Array.isArray(result?.cart)) window.TrippersData.replace(STORAGE_CART, result.cart);
    if (result?.summary) serverSummary = result.summary;
    await window.TrippersData.refresh();
    cart = normalizeCart(window.TrippersData.get(STORAGE_CART, []));
    if (view === "cart") await loadCartSummary("Delivery");
    updateCartUI();
    animateCartCount();
    window.TrippersCustomer?.updateCartCount?.();
  }

  async function loadCartSummary(fulfillment = "Pickup") {
    if (!customer().current()) return;
    try {
      serverSummary = await window.TrippersAPI.cartSummary(fulfillment);
    } catch { /* The local estimate remains visible if the summary is unavailable. */ }
  }

  // ---- Cart and buy-now actions ----
  async function addToCart() {
    if (!selectedProduct || !isPurchasable(selectedProduct) || cartBusy) return;
    if (!customer().requireAuth(cartNext())) return;
    const name = selectedProduct.name;
    cartBusy = true;
    setCartRequestBusy(true);
    try {
      const result = await window.TrippersAPI.cartAdd({
        ...linePayload({ productId: selectedProduct.id, options: optionsObject(selectedOptions) }),
        quantity: modalQuantity,
        requestId: newRequestId()
      });
      trackCartAdd(selectedProduct);
      await applyServerCart(result);
      closeProductModal();
      showToast(`${name} added to your cart.`);
    } catch (error) {
      showToast(error.message || "We couldn't add that item. Please try again.", "error");
    } finally {
      cartBusy = false;
      setCartRequestBusy(false);
    }
  }

  function beginBuy(productId) {
    const product = productMap.get(String(productId));
    if (!product || !isPurchasable(product) || buying) return;
    if (!customer().requireAuth("checkout.html")) return;
    if (optionsFor(product).length) {
      purchaseIntent = "buy";
      openProductModal(product.id);
      showToast("Choose your options, then tap Buy Now.", "info");
      return;
    }
    void submitBuy(product, {}, 1);
  }

  async function buyFromModal() {
    if (!selectedProduct || !isPurchasable(selectedProduct) || buying) return;
    if (!customer().requireAuth("checkout.html")) return;
    await submitBuy(selectedProduct, optionsObject(selectedOptions), modalQuantity);
  }

  async function submitBuy(product, options, quantity) {
    if (buying) return;
    setCartRequestBusy(true);
    try {
      const result = await window.TrippersAPI.cartBuy({
        productId: String(product.id),
        options,
        quantity,
        notes: "",
        fulfillment: "Pickup",
        requestId: newRequestId()
      });
      trackCartAdd(product);
      await applyServerCart(result);
      closeProductModal();
      window.location.href = "website/checkout.html";
    } catch (error) {
      showToast(error.message || "We couldn't start your order. Please try again.", "error");
    } finally {
      setCartRequestBusy(false);
    }
  }

  async function handleCartAction(event) {
    const button = event.target.closest("[data-cart-action]");
    const row = event.target.closest("[data-line-key]");
    if (!button || !row || cartBusy) return;
    const line = cart.find((item) => item.key === row.dataset.lineKey);
    if (!line) return;
    const action = button.dataset.cartAction;
    let nextQuantity = line.quantity;
    if (action === "increase") {
      const product = productMap.get(line.productId);
      const unavailable = line.available === false || (line.available === undefined && (!product || !isPurchasable(product)));
      if (unavailable) {
        showToast("This item is out of stock.", "error");
        return;
      }
      nextQuantity = Math.min(99, line.quantity + 1);
    } else if (action === "decrease") {
      nextQuantity = line.quantity - 1;
    }
    if (nextQuantity < 0 || nextQuantity > 99) return;

    cartBusy = true;
    setCartRequestBusy(true);
    try {
      const payload = { ...linePayload(line), requestId: newRequestId() };
      const result = action === "remove" || nextQuantity === 0
        ? await window.TrippersAPI.cartRemove(payload)
        : await window.TrippersAPI.cartUpdate({ ...payload, quantity: nextQuantity });
      await applyServerCart(result);
    } catch (error) {
      showToast(error.message || "We couldn't update your cart. Please try again.", "error");
    } finally {
      cartBusy = false;
      setCartRequestBusy(false);
    }
  }

  function optionSummary(product, options) {
    const parts = optionsFor(product).map((option) => {
      const value = options?.[option.key];
      return value ? `${option.label || option.key}: ${value}` : "";
    }).filter(Boolean);
    return parts.join(" · ");
  }

  function cartLinePrice(line) {
    const product = productMap.get(line.productId);
    if (line.price !== undefined) return Math.max(0, Number(line.price) || 0);
    return product ? unitPrice(product, line.options) : 0;
  }

  function cartLineSubtotal(line) {
    if (line.subtotal !== undefined) return Math.max(0, Number(line.subtotal) || 0);
    return cartLinePrice(line) * line.quantity;
  }

  // ---- Cart drawer and cart-page rendering ----
  function cartItemTemplate(line) {
    const product = productMap.get(line.productId);
    const name = String(line.name || product?.name || line.productId);
    const size = String(line.size || product?.size || "");
    const description = String(line.description || product?.description || "");
    const image = String(line.image || product?.image || "");
    const available = line.available !== false && (!product || isPurchasable(product));
    const comboDetails = Array.isArray(line.comboItems) && line.comboItems.length
      ? `Combo: ${line.comboItems.map((item) => `${item.quantity} × ${item.name}`).join(" + ")}`
      : "";
    const optionText = optionSummary({ options: product?.options || [] }, line.options);
    const details = [size, description || product?.category || "Made fresh", comboDetails, optionText, available ? "" : "Out of stock"]
      .filter(Boolean).join(" · ");
    const imageMarkup = image
      ? `<img src="${esc(image)}" alt="${esc(name)}" loading="lazy" onerror="this.style.display='none'">`
      : `<span class="product-image-fallback" aria-hidden="true">${esc(product?.emoji || "☕")}</span>`;
    return `<article class="cart-item" data-line-key="${esc(line.key)}"><div class="cart-item-image">${imageMarkup}</div><div class="cart-item-copy"><h3>${esc(name)}</h3><p title="${esc(details)}">${esc(details)}</p><small>${esc(money(cartLinePrice(line)))} each</small><div class="cart-item-actions"><div class="cart-quantity"><button type="button" data-cart-action="decrease" aria-label="Decrease quantity of ${esc(name)}">−</button><span>${line.quantity}</span><button type="button" data-cart-action="increase" aria-label="Increase quantity of ${esc(name)}"${available ? "" : " disabled"}>+</button></div><button class="remove-cart-item" type="button" data-cart-action="remove">Remove</button></div></div><strong class="cart-item-price">${esc(money(cartLineSubtotal(line)))}</strong></article>`;
  }

  function cartSubtotal() {
    return cart.reduce((sum, line) => sum + cartLineSubtotal(line), 0);
  }

  function updateCartUI() {
    const count = cart.reduce((sum, line) => sum + line.quantity, 0);
    const isEmpty = cart.length === 0;
    const serverTotals = serverSummary && view === "cart" ? serverSummary : null;
    const subtotal = serverTotals ? Number(serverTotals.subtotal) || 0 : cartSubtotal();
    const tax = serverTotals ? Number(serverTotals.tax) || 0
      : Math.round(subtotal * Math.max(0, Number(catalog.defaults.taxRate) || 0) * 100) / 100;
    const deliveryFee = serverTotals ? Number(serverTotals.deliveryFee) || 0
      : Math.max(0, Number(catalog.defaults.deliveryFee) || 0);
    const total = serverTotals ? Number(serverTotals.total) || 0 : subtotal + tax + deliveryFee;
    const distinct = serverTotals ? Number(serverTotals.distinctProducts) || 0 : cart.length;
    const quantity = serverTotals ? Number(serverTotals.totalQuantity) || 0 : count;

    setText("#cart-count", count);
    setText("#menu-cart-count", count);
    setText("#cart-page-count", `(${distinct})`);
    setText("#cart-page-distinct", String(distinct));
    setText("#cart-page-quantity", String(quantity));
    setText("#drawer-count", `(${count})`);
    setText("#cart-subtotal", money(subtotal));
    setText("#cart-page-subtotal", money(subtotal));
    setText("#cart-page-tax", money(tax));
    setText("#cart-page-discount", money(serverTotals ? Number(serverTotals.discount) || 0 : 0));
    setText("#cart-page-delivery", money(deliveryFee));
    setText("#cart-page-total", money(total));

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

  // ---- Cart drawer open/close ----
  function openCart() {
    const drawer = document.querySelector("#cart-drawer");
    const backdrop = document.querySelector("#drawer-backdrop");
    if (!drawer) return;
    lastFocused = document.activeElement;
    drawer.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
    document.querySelector("#cart-button")?.setAttribute("aria-expanded", "true");
    backdrop?.removeAttribute("hidden");
    window.requestAnimationFrame(() => backdrop?.classList.add("is-visible"));
    document.body.classList.add("no-scroll");
    document.querySelector("#cart-close")?.focus();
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
    lastFocused?.focus?.();
  }

  function openModal() {
    const modal = document.querySelector("#product-modal");
    const backdrop = document.querySelector("#modal-backdrop");
    if (!modal) return;
    lastFocused = document.activeElement;
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    backdrop?.removeAttribute("hidden");
    window.requestAnimationFrame(() => backdrop?.classList.add("is-visible"));
    document.body.classList.add("no-scroll");
    document.querySelector("#modal-close")?.focus();
  }

  function closeProductModal() {
    const modal = document.querySelector("#product-modal");
    const backdrop = document.querySelector("#modal-backdrop");
    modal?.classList.remove("is-open");
    modal?.setAttribute("aria-hidden", "true");
    backdrop?.classList.remove("is-visible");
    window.setTimeout(() => backdrop?.setAttribute("hidden", ""), 300);
    document.body.classList.remove("no-scroll");
    lastFocused?.focus?.();
    selectedProduct = null;
    purchaseIntent = "cart";
  }

  // ---- Small UI utilities ----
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
