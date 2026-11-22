(function () {
  "use strict";

  const escape = (value) => window.TrippersConfig.escape(value);

  const adminNav = [
    { key: "dashboard", label: "Dashboard", icon: "▦", href: "/admin/dashboard.html" },
    { key: "products", label: "Products", icon: "▣", href: "/admin/products.html" },
    { key: "inventory", label: "Inventory", icon: "▤", href: "/admin/inventory.html" },
    { key: "orders", label: "Orders", icon: "◷", href: "/admin/orders.html" },
    { key: "cashiers", label: "Cashiers", icon: "◎", href: "/admin/cashiers.html" },
    { key: "reports", label: "Reports", icon: "↗", href: "/admin/reports.html" },
    { key: "attendance", label: "Attendance", icon: "◒", href: "/admin/attendance.html" },
    { key: "settings", label: "Settings", icon: "⚙", href: "/admin/settings.html" }
  ];

  const cashierNav = [
    { key: "pos", label: "New order", icon: "▦", href: "/cashier/pos.html" },
    { key: "orders", label: "Current orders", icon: "◷", href: "/cashier/orders.html" },
    { key: "history", label: "Transaction history", icon: "▤", href: "/cashier/history.html" },
    { key: "attendance", label: "Attendance", icon: "◒", href: "/cashier/attendance.html" },
    { key: "settings", label: "Settings", icon: "⚙", href: "/cashier/settings.html" }
  ];

  function navMarkup(items, page, className) {
    return items.map((item) => `<a class="${className} ${item.key === page ? "active" : ""}" href="${item.href}"><span class="nav-icon">${item.icon}</span><span>${escape(item.label)}</span></a>`).join("");
  }

  function mountAdmin({ user, page, title }) {
    const sidebar = document.querySelector("[data-shell-sidebar]");
    const topbar = document.querySelector("[data-shell-topbar]");
    if (!sidebar || !topbar) return;

    sidebar.innerHTML = `
      <div class="admin-sidebar-brand">
        <a class="admin-sidebar-logo-link" href="/website/index.html" aria-label="Trippers Coffee website"><img class="admin-sidebar-logo-image" src="/shared/images/trippers-logo.svg" alt="Trippers Coffee"></a>
        <span class="admin-sidebar-admin-label">ADMIN</span>
        <button class="admin-sidebar-close" type="button" data-sidebar-close aria-label="Close navigation">×</button>
      </div>
      <nav class="admin-sidebar-nav" aria-label="Admin navigation">${navMarkup(adminNav, page, "shell-nav-link")}</nav>
      <div class="admin-sidebar-bottom">
        <a class="shell-side-link" href="/website/index.html" target="_blank" rel="noreferrer"><span>🏠</span> Customer site</a>
        <button class="shell-side-link" type="button" data-logout><span>▣</span> Logout</button>
        <div class="admin-user"><span class="admin-user-avatar" data-auth-avatar></span><span><strong data-auth-name></strong><small>Administrator</small></span><i></i></div>
      </div>`;

    topbar.innerHTML = `
      <div class="admin-topbar-left">
        <button class="admin-mobile-toggle" type="button" data-sidebar-toggle aria-label="Open navigation"><span></span><span></span><span></span></button>
        <span class="admin-topbar-context">${escape(title || "Dashboard")}</span>
      </div>
      <div class="admin-topbar-right">
        <label class="admin-topbar-search admin-search"><span aria-hidden="true">⌕</span><input type="search" data-page-search placeholder="Search this page..." autocomplete="off"></label>
        <button class="admin-theme-toggle" data-theme-toggle type="button" aria-label="Switch theme" title="Switch theme"><span data-theme-icon aria-hidden="true">☼</span><span data-theme-label>Light</span></button>
        <span class="admin-store-status"><i></i> Store online</span>
        <a class="admin-view-site" href="/website/index.html" target="_blank" rel="noreferrer">View site <span>↗</span></a>
        <span class="admin-topbar-user"><b class="admin-user-avatar" data-auth-avatar></b><span><strong data-auth-name></strong><small>Administrator</small></span></span>
      </div>`;

    ensureBackdrop("admin-sidebar-backdrop");
    wireSidebar(sidebar, "admin-sidebar-backdrop", "[data-sidebar-toggle]", "[data-sidebar-close]");
    document.querySelector("[data-page-search]")?.addEventListener("input", (event) => {
      window.dispatchEvent(new CustomEvent("trippers:search", { detail: event.target.value.trim() }));
    });
  }

  function mountCashier({ user, page, title }) {
    const sidebar = document.querySelector("[data-shell-sidebar]");
    const topbar = document.querySelector("[data-shell-topbar]");
    if (!sidebar || !topbar) return;

    sidebar.innerHTML = `
      <div class="sidebar-brand-wrap">
        <a class="coffee-brand" href="/website/index.html" aria-label="Trippers Coffee website"><img class="pos-logo-image" src="/shared/images/trippers-logo.svg" alt="Trippers Coffee"></a>
        <button class="sidebar-dismiss" type="button" data-sidebar-close aria-label="Close navigation">×</button>
      </div>
      <div class="store-switcher">
        <span class="store-avatar">T</span>
        <span class="store-switcher-copy"><strong>Trippers Coffee</strong><small><i class="open-dot"></i> Register open</small></span>
        <span class="switcher-chevron" aria-hidden="true">⌄</span>
      </div>
      <nav class="sidebar-nav" aria-label="Cashier navigation">
        <p class="nav-label">Service</p>
        ${navMarkup(cashierNav.slice(0, 2), page, "nav-item")}
        <p class="nav-label nav-label-spaced">Personal</p>
        ${navMarkup(cashierNav.slice(2), page, "nav-item")}
      </nav>
      <div class="sidebar-bottom">
        <div class="support-card"><span class="support-spark">✦</span><strong>Need a hand?</strong><p>Ask your admin for help.</p></div>
        <div class="cashier-profile">
          <span class="cashier-avatar" data-auth-avatar></span>
          <span><strong data-auth-name></strong><small data-auth-role>Cashier</small></span>
        </div>
      </div>`;

    topbar.innerHTML = `
      <div class="topbar-left">
        <button class="mobile-nav-toggle" type="button" data-sidebar-toggle aria-label="Open navigation" aria-expanded="false"><span></span><span></span><span></span></button>
        <div class="register-breadcrumb"><span class="breadcrumb-dot"></span><span>CASHIER / ${escape(title || "POS").toUpperCase()}</span><span class="breadcrumb-slash">/</span><strong>${escape(window.TrippersConfig.date(new Date()))}</strong></div>
      </div>
      <div class="topbar-right">
        <button class="pos-theme-toggle" data-theme-toggle type="button" aria-label="Switch theme" title="Switch theme"><span data-theme-icon aria-hidden="true">☼</span><span data-theme-label>Light</span></button>
        <div class="topbar-clock"><span class="clock-icon">◷</span><span data-live-time>--:--</span></div>
        <div class="connection-pill"><i></i> Online</div>
        <div class="topbar-user"><span class="topbar-user-avatar" data-auth-avatar></span><span class="topbar-user-name" data-auth-name></span></div>
      </div>`;

    ensureBackdrop("sidebar-backdrop");
    wireSidebar(sidebar, "sidebar-backdrop", "[data-sidebar-toggle]", "[data-sidebar-close]");

    const clock = () => {
      const live = document.querySelector("[data-live-time]");
      if (live) live.textContent = new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit" }).format(new Date());
    };
    clock();
    window.setInterval(clock, 30000);
  }

  function ensureBackdrop(id) {
    if (document.querySelector(`#${id}`)) return;
    const backdrop = document.createElement("div");
    backdrop.id = id;
    backdrop.className = "sidebar-backdrop";
    backdrop.hidden = true;
    document.body.appendChild(backdrop);
  }

  function wireSidebar(sidebar, backdropId, toggleSelector, closeSelector) {
    const backdrop = document.getElementById(backdropId);
    const toggle = document.querySelector(toggleSelector);
    const setOpen = (open) => {
      sidebar.classList.toggle("is-open", open);
      if (backdrop) backdrop.hidden = !open;
      toggle?.setAttribute("aria-expanded", String(open));
      document.body.classList.toggle("no-scroll", open);
    };
    toggle?.addEventListener("click", () => setOpen(!sidebar.classList.contains("is-open")));
    document.querySelector(closeSelector)?.addEventListener("click", () => setOpen(false));
    backdrop?.addEventListener("click", () => setOpen(false));
  }

  function mount(options) {
    if (options.portal === "cashier") mountCashier(options);
    else mountAdmin(options);
    window.TrippersAuth.renderUI(options.user);
  }

  window.TrippersShell = { mount };
})();
