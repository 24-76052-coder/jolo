/* Trippers Coffee - Admin sidebar, top bar, badges, and sign-out wiring.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const escape = (value) => window.TrippersConfig.escape(value);
  const route = window.TrippersConfig.route;

  const adminNavGroups = [
    { label: "Overview", items: [
      { key: "dashboard", label: "Dashboard", icon: "speedometer2", href: route("/admin/dashboard/") }
    ] },
    { label: "Store management", items: [
      { key: "products", label: "Products", icon: "cup-hot", href: route("/admin/products/") },
      { key: "categories", label: "Categories", icon: "grid", href: route("/admin/categories/") },
      { key: "inventory", label: "Inventory", icon: "boxes", href: route("/admin/inventory/"), badge: "lowStock" },
      { key: "suppliers", label: "Suppliers & deliveries", icon: "truck", href: route("/admin/suppliers/") }
    ] },
    { label: "Sales & customers", items: [
      { key: "orders", label: "Orders", icon: "receipt", href: route("/admin/orders/"), badge: "pending" },
      { key: "pos", label: "Point of sale", icon: "shop", href: route("/admin/pos/") },
      { key: "customers", label: "Customers", icon: "people", href: route("/admin/customers/") },
      { key: "payments", label: "Payments", icon: "credit-card", href: route("/admin/payments/") },
      { key: "transactions", label: "Sales history", icon: "arrow-left-right", href: route("/admin/transactions/") }
    ] },
    { label: "Staff management", items: [
      { key: "staff", label: "Staff records", icon: "person-badge", href: route("/admin/staff/") },
      { key: "attendance", label: "Attendance", icon: "calendar-check", href: route("/admin/attendance/") }
    ] },
    { label: "Analytics", items: [
      { key: "reports", label: "Reports & Analytics", icon: "graph-up-arrow", href: route("/admin/reports/") },
      { key: "activity-logs", label: "Activity history", icon: "clock-history", href: route("/admin/activity-logs/") }
    ] },
    { label: "System", items: [
      { key: "settings", label: "Settings", icon: "gear", href: route("/admin/settings/") }
    ] }
  ];

  const adminSections = {
    dashboard: "Overview",
    products: "Store management",
    categories: "Store management",
    inventory: "Store management",
    suppliers: "Store management",
    orders: "Sales & customers",
    pos: "Sales & customers",
    customers: "Sales & customers",
    payments: "Sales & customers",
    transactions: "Sales & customers",
    staff: "Staff management",
    attendance: "Staff management",
    reports: "Analytics",
    "activity-logs": "Analytics",
    settings: "System"
  };

  function navMarkup(items, page, className) {
    return items.map((item) => {
      const active = item.key === page;
      const badge = item.badge ? `<span class="badge admin-nav-badge" data-admin-badge="${item.badge}" hidden></span>` : "";
      return `<a class="${className} ${active ? "active" : ""}" ${active ? 'aria-current="page"' : ""} href="${item.href}" title="${escape(item.label)}" data-tooltip="${escape(item.label)}"><span class="nav-icon"><i class="bi bi-${item.icon}" aria-hidden="true"></i></span><span>${escape(item.label)}</span>${badge}</a>`;
    }).join("");
  }

  function adminNavMarkup(page) {
    return adminNavGroups.map((group) => `<section class="admin-nav-group"><p class="admin-nav-label">${escape(group.label)}</p>${navMarkup(group.items, page, "shell-nav-link")}</section>`).join("");
  }

  function mountAdmin({ user, page, title }) {
    const sidebar = document.querySelector("[data-shell-sidebar]");
    const topbar = document.querySelector("[data-shell-topbar]");
    if (!sidebar || !topbar) return;

    sidebar.innerHTML = `
      <div class="admin-sidebar-brand">
        <a class="admin-sidebar-logo-link" href="${route("/website/index.html")}" aria-label="Trippers Coffee website"><img class="admin-sidebar-logo-image" src="${route("/shared/assets/images/logo.png")}" alt="Trippers Coffee"></a>
      </div>
      <nav class="admin-sidebar-nav" aria-label="Admin navigation">${adminNavMarkup(page)}</nav>
      <div class="admin-sidebar-bottom">
        <a class="shell-side-link" href="${route("/website/index.html")}" target="_blank" rel="noreferrer" data-tooltip="Customer site"><span class="shell-side-icon"><i class="bi bi-shop-window" aria-hidden="true"></i></span><span class="shell-side-label">Customer site</span></a>
        <button class="shell-side-link" type="button" data-logout data-tooltip="Sign out"><span class="shell-side-icon"><i class="bi bi-box-arrow-right" aria-hidden="true"></i></span><span class="shell-side-label">Sign out</span></button>
      </div>`;

    topbar.innerHTML = `
      <div class="admin-topbar-left">
        <button class="admin-mobile-toggle" type="button" data-sidebar-toggle aria-label="Toggle sidebar" aria-expanded="true" title="Toggle sidebar"><span></span><span></span><span></span></button>
        <img class="admin-topbar-logo" src="${route("/shared/assets/images/logo.png")}" alt="Trippers Coffee">
        <div class="admin-breadcrumb"><span>TRIPPERS COFFEE <i>›</i> ${escape((adminSections[page] || "Overview").toUpperCase())}</span><strong>${escape(title || "Dashboard")}</strong></div>
      </div>
      <div class="admin-topbar-right">
        <label class="admin-topbar-search admin-search"><span aria-hidden="true"><i class="bi bi-search" aria-hidden="true"></i></span><input type="search" data-page-search placeholder="Search this page..." autocomplete="off"></label>
        <button class="admin-theme-toggle" data-theme-toggle type="button" aria-label="Switch theme" title="Switch theme"><i data-theme-icon class="bi bi-sun" aria-hidden="true"></i><span data-theme-label>Light</span></button>
        <a class="admin-notification-link" href="${route("/admin/orders/")}" aria-label="View current orders" title="View current orders"><i class="bi bi-bell" aria-hidden="true"></i><b data-admin-notification-count hidden></b></a>
        <a class="admin-view-site" href="${route("/website/index.html")}" target="_blank" rel="noreferrer">View site <span><i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></span></a>
        <details class="shell-profile-menu"><summary class="admin-topbar-user"><b class="admin-user-avatar" data-auth-avatar></b><span><strong data-auth-name></strong><small data-auth-role>Administrator</small></span><span class="shell-profile-caret" aria-hidden="true">⌄</span></summary><div class="shell-profile-popover"><strong data-auth-name></strong><small data-auth-email></small><a href="${route("/admin/settings/#profile-form")}">Profile information</a><a href="${route("/admin/settings/#password-form")}">Change password</a><button type="button" data-logout>Sign out</button></div></details>
      </div>`;

    ensureBackdrop("admin-sidebar-backdrop");
    wireSidebar(sidebar, "admin-sidebar-backdrop", "[data-sidebar-toggle]", { desktopClosable: true });
    document.body.classList.remove("admin-sidebar-collapsed");

    const setBadge = (element, count) => {
      if (!element) return;
      const value = Number(count) || 0;
      if (!value) { element.hidden = true; element.textContent = ""; return; }
      element.hidden = false;
      element.textContent = value > 99 ? "99+" : String(value);
    };
    const paintBadges = (pending, lowStock) => {
      setBadge(document.querySelector("[data-admin-notification-count]"), pending);
      setBadge(sidebar.querySelector('[data-admin-badge="pending"]'), pending);
      setBadge(sidebar.querySelector('[data-admin-badge="lowStock"]'), lowStock);
    };
    // Show the cached values immediately, then reconcile them with MySQL.
    paintBadges(
      (window.TrippersData?.orders() || []).filter((order) => window.TrippersConfig.isActive(order.status)).length,
      (window.TrippersAdmin?.lowStock?.() || []).length
    );
    window.TrippersAPI?.getDashboard?.({ range: "month" })
      .then((result) => paintBadges(result?.stats?.pending || 0, result?.stats?.lowStock || 0))
      .catch(() => { /* Cached values remain visible if the API is unavailable. */ });
    document.querySelector("[data-page-search]")?.addEventListener("input", (event) => {
      const value = event.target.value.trim();
      const pageInputs = ["#product-search", "#stock-search", "#order-search", "#team-search", "#attendance-search", "#category-search", "#supplier-search", "#stock-in-search", "#customer-search", "#payment-search", "#transaction-search", "#audit-search"]
        .map((selector) => document.querySelector(selector))
        .filter(Boolean);
      if (pageInputs.length) {
        pageInputs.forEach((input) => {
          if (input.value === value) return;
          input.value = value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
      } else {
        // Pages without a dedicated search field still get a useful topbar filter.
        document.querySelectorAll("main tbody tr").forEach((row) => {
          row.hidden = value !== "" && !row.textContent.toLowerCase().includes(value.toLowerCase());
        });
      }
      window.dispatchEvent(new CustomEvent("trippers:search", { detail: value }));
    });
  }

  function ensureBackdrop(id) {
    if (document.querySelector(`#${id}`)) return;
    const backdrop = document.createElement("div");
    backdrop.id = id;
    backdrop.className = "sidebar-backdrop";
    backdrop.hidden = true;
    document.body.appendChild(backdrop);
  }

  function wireSidebar(sidebar, backdropId, toggleSelector, options = {}) {
    const backdrop = document.getElementById(backdropId);
    const toggle = document.querySelector(toggleSelector);
    const desktopBreakpoint = Number(options.desktopBreakpoint) || 801;
    const isDesktop = () => options.desktopClosable && window.matchMedia(`(min-width: ${desktopBreakpoint}px)`).matches;
    const isOpen = () => isDesktop()
      ? !document.body.classList.contains("admin-sidebar-hidden")
      : sidebar.classList.contains("is-open");
    const setToggleState = (open) => {
      if (!toggle) return;
      toggle.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
      toggle.setAttribute("title", open ? "Close navigation" : "Open navigation");
    };
    setToggleState(isOpen());
    const setOpen = (open) => {
      sidebar.classList.toggle("is-open", open);
      if (options.desktopClosable) document.body.classList.toggle("admin-sidebar-hidden", !open);
      if (backdrop) backdrop.hidden = !open || isDesktop();
      setToggleState(open);
      document.body.classList.toggle("no-scroll", open && !isDesktop());
    };
    toggle?.addEventListener("click", () => setOpen(!isOpen()));
    backdrop?.addEventListener("click", () => setOpen(false));
  }

  function mount(options) {
    mountAdmin(options);
    window.TrippersAuth.renderUI(options.user);
  }

  window.TrippersShell = { mount };
})();
