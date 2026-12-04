/* Trippers Coffee - Storefront header, footer, mobile nav, and visit analytics.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const config = window.TrippersConfig || {};
  const route = (path) => (typeof config.route === "function" ? config.route(path) : path);
  const logo = route("/shared/assets/images/logo.png");

  const NAV = [
    { id: "home", label: "Home", href: "/website/index.html" },
    { id: "menu", label: "Menu", href: "/website/menu.html" },
    { id: "about", label: "Our Story", href: "/website/index.html#about" },
    { id: "contact", label: "Contact Us", href: "/website/index.html#contact" }
  ];

  const FOOTER_NAV = [
    { label: "Home", href: "/website/index.html" },
    { label: "About Us", href: "/website/index.html#about" },
    { label: "Menu", href: "/website/menu.html" },
    { label: "Best Sellers", href: "/website/index.html#best-sellers" },
    { label: "Contact", href: "/website/index.html#contact" }
  ];

  // ---- Header and footer markup ----
  function headerMarkup() {
    const links = NAV.map((item) => `<a class="nav-link" data-nav="${item.id}" href="${route(item.href)}">${item.label}</a>`).join("");
    const orderLink = `<a class="nav-order-link" href="${route("/website/menu.html")}">Order Now</a>`;
    return `<header class="site-header" id="top">
      <div class="scroll-progress" id="scroll-progress" aria-hidden="true"></div>
      <div class="header-inner container-fluid page-width navbar navbar-expand-lg">
        <a class="trippers-logo navbar-brand" href="${route("/website/index.html")}" aria-label="Trippers Coffee home"><img class="trippers-logo-image" src="${logo}" alt="Trippers Coffee"></a>
        <button class="navbar-toggler mobile-menu-toggle" id="mobile-menu-toggle" type="button" aria-controls="main-nav" aria-expanded="false" aria-label="Open navigation"><i class="bi bi-list" aria-hidden="true"></i></button>
        <div class="main-nav navbar-collapse collapse" id="main-nav"><nav class="navbar-nav" aria-label="Main navigation">${links}</nav></div>
        <div class="header-actions">
          ${orderLink}
          <a class="header-cart" href="${route("/website/cart.html")}" aria-label="View shopping cart"><i class="bi bi-cart3" aria-hidden="true"></i><span class="header-cart-label">Cart</span><b id="menu-cart-count" data-cart-count>0</b></a>
          <div data-customer-auth-slot></div>
        </div>
      </div>
    </header>`;
  }

  function footerMarkup() {
    const links = FOOTER_NAV.map((item) => `<a href="${route(item.href)}">${item.label}</a>`).join("");
    return `<footer class="site-footer" id="site-footer">
      <div class="page-width footer-main">
        <div class="footer-brand">
          <a class="trippers-logo" href="${route("/website/index.html")}" aria-label="Trippers Coffee home"><img class="trippers-logo-image" src="${logo}" alt="Trippers Coffee"></a>
          <p>Good coffee. Good trips. Good memories.</p>
          <a class="footer-email" data-footer-email href="mailto:hello@tripperscoffee.com">hello@tripperscoffee.com</a>
        </div>
        <nav class="footer-column" aria-label="Quick navigation"><h2>Explore</h2><a href="${route("/website/index.html")}">Home</a><a href="${route("/website/menu.html")}">Menu</a><a href="${route("/website/cart.html")}">Shopping Cart</a><a href="${route("/website/account.html")}">My Account</a></nav>
        <nav class="footer-column" aria-label="Company links"><h2>Trippers Coffee</h2>${links}<a href="${route("/website/privacy.html")}">Privacy Policy</a><a href="${route("/website/terms.html")}">Terms and Conditions</a></nav>
      </div>
      <div class="page-width footer-bottom"><span>© 2026 Trippers Coffee. Made for every trip.</span><span>Secure ordering · Pay at pickup</span></div>
    </footer>`;
  }

  function element(html) {
    const template = document.createElement("template");
    template.innerHTML = html.trim();
    return template.content.firstElementChild;
  }

  function initialNav() {
    const path = decodeURIComponent(window.location.pathname || "");
    if (/\/website\/menu\.html$/.test(path)) return "menu";
    if (/\/website\/index\.html$/.test(path) || /\/$/.test(path)) {
      return { about: "about", contact: "contact" }[window.location.hash.replace("#", "")] || "home";
    }
    return "";
  }

  function applyActive(id) {
    document.querySelectorAll("#main-nav [data-nav]").forEach((link) => {
      const active = link.dataset.nav === id;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function watchSections() {
    const path = decodeURIComponent(window.location.pathname || "");
    if (!/\/website\/index\.html$/.test(path) && !/\/$/.test(path)) return;
    const links = [...document.querySelectorAll('#main-nav [data-nav][href*="#"]')];
    const sections = links.map((link) => document.getElementById(new URL(link.href, window.location.href).hash.replace("#", ""))).filter(Boolean);
    if (!sections.length || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) applyActive(visible.target.id);
    }, { rootMargin: "-22% 0px -62% 0px", threshold: [0, 0.25, 0.5] });
    sections.forEach((section) => observer.observe(section));
  }

  function bindMobileNavigation() {
    const button = document.getElementById("mobile-menu-toggle");
    const nav = document.getElementById("main-nav");
    if (!button || !nav) return;

    const icon = button.querySelector("i");
    const setOpen = (open) => {
      nav.classList.toggle("show", open);
      button.setAttribute("aria-expanded", String(open));
      button.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
      icon?.classList.toggle("bi-list", !open);
      icon?.classList.toggle("bi-x-lg", open);
    };

    button.addEventListener("click", () => setOpen(button.getAttribute("aria-expanded") !== "true"));
    nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => setOpen(false)));
    document.addEventListener("click", (event) => {
      if (!nav.contains(event.target) && !button.contains(event.target)) setOpen(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && button.getAttribute("aria-expanded") === "true") {
        setOpen(false);
        button.focus();
      }
    });
  }

  function bindStickyHeader() {
    const header = document.querySelector(".site-header");
    if (!header) return;
    const update = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
  }

  // ---- Store hydration and navigation state ----
  async function hydrateStore() {
    if (!window.TrippersAPI?.catalog) return;
    try {
      const data = await window.TrippersAPI.catalog();
      const defaults = data.defaults || {};
      const email = String(defaults.supportEmail || "").trim();
      if (email) {
        document.querySelectorAll("[data-footer-email]").forEach((node) => {
          node.textContent = email;
          node.setAttribute("href", `mailto:${email}`);
        });
      }
      if (data.storeName) {
        document.querySelectorAll("[data-store-name]").forEach((node) => { node.textContent = data.storeName; });
      }
    } catch { /* The static fallback values remain usable. */ }
  }

  // ---- Boot ----
  function mount() {
    if (!document.body?.hasAttribute("data-shell")) return;
    if (document.querySelector(".site-header")) return;
    const main = document.querySelector("main");
    if (!main) return;
    main.parentNode.insertBefore(element(headerMarkup()), main);
    const footer = element(footerMarkup());
    if (main.nextSibling) main.parentNode.insertBefore(footer, main.nextSibling);
    else main.parentNode.appendChild(footer);
    bindMobileNavigation();
    bindStickyHeader();
    applyActive(initialNav());
    window.addEventListener("hashchange", () => applyActive(initialNav()));
    watchSections();
    hydrateStore();
    trackVisit();
  }

  function trackVisit() {
    try {
      const key = `trippers_visit_${location.pathname}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
      let visitorId = localStorage.getItem('trippersVisitorId');
      if (!visitorId) { visitorId = crypto.randomUUID(); localStorage.setItem('trippersVisitorId', visitorId); }
      window.TrippersAPI?.trackEvent?.({ eventType: 'website_visit', visitorId, eventKey: crypto.randomUUID(), pageUrl: location.pathname }).catch(() => {});
    } catch { /* Analytics is optional when browser storage is unavailable. */ }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
