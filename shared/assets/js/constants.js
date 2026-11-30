/* Trippers Coffee - Deployment base path, route builder, order statuses, and portal definitions (TrippersConfig).
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  // ---- Order status vocabulary ----
  const flow = ["New", "Confirmed", "Preparing", "Ready for Pickup", "Out for Delivery", "Delivered"];
  const all = [...flow, "Completed", "Cancelled"];
  const terminal = new Set(["Delivered", "Completed", "Cancelled"]);
  const fileMode = window.location.protocol === "file:";
  const pagePath = window.location.pathname || "/";
  const fileBase = /\/(?:admin|staff)\/[^/]+\//.test(pagePath)
    ? "../../"
    : /\/(?:admin|staff|website|auth)\//.test(pagePath) ? "../" : "./";
  const decodedPath = decodeURIComponent(pagePath);
  const appFolder = decodedPath.match(/^(.*)\/(?:admin|staff|website|auth)(?:\/|$)/);
  const deploymentBase = appFolder
    ? appFolder[1]
    : (decodedPath.endsWith("/") ? decodedPath.replace(/\/+$/, "") : decodedPath.replace(/\/[^/]*$/, ""));

  // ---- Deployment path and route helpers ----
  function normalize(value) {
    const path = String(value || "/");
    return path.startsWith("/") ? path : `/${path}`;
  }

  function route(path) {
    const value = normalize(path);
    if (fileMode) return fileBase + value.slice(1);
    if (!deploymentBase || value === deploymentBase || value.startsWith(`${deploymentBase}/`)) return value;
    return `${deploymentBase}${value}`;
  }

  function appRoute(path) {
    return route(path);
  }

  // ---- Shared configuration object ----
  const config = {
    roles: ["admin", "cashier"],
    roleLabels: { admin: "Admin", cashier: "Staff", customer: "Customer" },
    flow,
    all,
    terminal,
    route: appRoute,
    activeStatuses: flow.filter((status) => !terminal.has(status)),
    portals: {
      admin: { login: "/auth/login.php", home: "/admin/dashboard/" },
      cashier: { login: "/auth/login.php", home: "/staff/pos/" },
      customer: { login: "/auth/customer-login.html", home: "/website/index.html" }
    },
    next(status) {
      const index = flow.indexOf(status);
      return index >= 0 && index < flow.length - 1 ? flow[index + 1] : null;
    },
    statusClass(status) {
      return {
        New: "new",
        Confirmed: "confirmed",
        Preparing: "preparing",
        "Ready for Pickup": "ready",
        "Out for Delivery": "delivery",
        Delivered: "done",
        Completed: "done",
        Cancelled: "cancelled"
      }[status] || "new";
    },
    isActive(status) {
      return !terminal.has(status);
    },
    money(value) {
      return `₱${Math.round(Number(value) || 0).toLocaleString("en-PH")}`;
    },
    moneyDecimal(value) {
      return `₱${(Number(value) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    },
    date(value) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "—";
      return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric" }).format(date);
    },
    dateTime(value) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "—";
      return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
    },
    time(value) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "—";
      return new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit" }).format(date);
    },
    escape(value) {
      return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
      }[character]));
    },
    debounce(fn, wait = 180) {
      let timer;
      return (...args) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => fn(...args), wait);
      };
    }
  };

  window.TrippersConfig = config;
  window.TrippersFlow = {
    flow,
    all,
    terminal,
    labels: config.roleLabels,
    dashboards: {
      admin: config.portals.admin.home,
      cashier: config.portals.cashier.home,
      customer: config.portals.customer.home
    },
    next: config.next,
    className: config.statusClass,
    isActive: config.isActive
  };
})();
