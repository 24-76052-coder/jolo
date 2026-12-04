/* Trippers Coffee - Toast, dialog, and formatting helpers shared by admin and staff pages.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  let toastTimer;

  // ---- Notifications and confirmations ----
  function toast(message, tone = "success") {
    let element = document.querySelector("#app-toast");
    if (!element) {
      element = document.createElement("div");
      element.id = "app-toast";
      element.className = "toast app-toast";
      element.setAttribute("role", "status");
      element.setAttribute("aria-live", "polite");
      element.innerHTML = '<span class="app-toast-icon">✓</span><span data-toast-message></span>';
      document.body.appendChild(element);
    }
    const icon = element.querySelector(".app-toast-icon");
    const text = element.querySelector("[data-toast-message]");
    if (icon) icon.textContent = tone === "error" ? "!" : tone === "info" ? "i" : "✓";
    if (text) text.textContent = message;
    element.dataset.tone = tone;
    element.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => element.classList.remove("is-visible"), 3200);
  }

  function confirmAction(message) {
    return Promise.resolve(window.confirm(message));
  }

  // ---- Generic modals ----
  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    if (window.bootstrap?.Modal && modal.classList.contains("modal")) {
      window.bootstrap.Modal.getOrCreateInstance(modal).show();
      return;
    }
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    if (window.bootstrap?.Modal && modal.classList.contains("modal")) {
      window.bootstrap.Modal.getOrCreateInstance(modal).hide();
      return;
    }
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("no-scroll");
  }

  function statusBadge(status) {
    const safe = window.TrippersConfig.escape(status || "New");
    return `<span class="badge status-badge ${window.TrippersConfig.statusClass(status)}">${safe}</span>`;
  }

  function receiptHeader(reference, dateText) {
    const escape = window.TrippersConfig.escape;
    const settings = window.TrippersData?.settings?.() || {};
    const contact = [settings.phone, settings.supportEmail, settings.address]
      .map((value) => String(value || "").trim()).filter(Boolean);
    const storeName = String(settings.storeName || "Trippers Coffee").trim();
    const logo = window.TrippersConfig.route("/shared/assets/images/logo.png");
    return `<div class="print-brand"><div class="print-brand-store"><img class="print-brand-logo" src="${escape(logo)}" alt="${escape(storeName)} logo"><div><h1>${escape(storeName)}</h1><p>Good coffee. Good trips. Good memories.</p>${contact.length ? `<p class="print-contact">${contact.map(escape).join(" · ")}</p>` : ""}</div></div><div class="print-brand-reference"><strong>${escape(reference || "")}</strong><p class="print-muted">${escape(dateText || "")}</p></div></div>`;
  }

  // ---- Output helpers: print, CSV, empty states ----
  function print(title, html) {
    const frame = window.open("", "_blank", "width=760,height=900");
    if (!frame) {
      toast("Allow pop-ups to print this report", "error");
      return;
    }
    frame.document.write(`<!doctype html><html><head><title>${window.TrippersConfig.escape(title)}</title><style>
      *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#17110d;padding:32px;line-height:1.45}
      h1{font-size:24px;margin:0 0 4px}h2{font-size:16px;margin:24px 0 8px}p{margin:4px 0;color:#5d554f}
      table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12px}th,td{padding:9px 8px;border-bottom:1px solid #ddd;text-align:left}th{background:#f4eee7}
      .print-brand{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;border-bottom:2px solid #b98a3c;padding-bottom:14px;margin-bottom:18px}
      .print-brand-store{display:flex;align-items:center;gap:12px;min-width:0}.print-brand-logo{width:64px;height:64px;object-fit:contain;flex:0 0 auto}.print-brand h1{font-size:22px}.print-brand p{font-size:12px}.print-brand .print-contact{max-width:440px;margin-top:7px;font-size:11px;overflow-wrap:anywhere}.print-brand-reference{text-align:right;white-space:nowrap}
      .print-total{text-align:right;font-size:18px;font-weight:700}.print-muted{color:#777}.print-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px}
      @media print{body{padding:0}.no-print{display:none}}
    </style></head><body>${html}<script>window.onload=function(){window.print();}<\/script></body></html>`);
    frame.document.close();
  }

  function downloadCsv(filename, rows) {
    const csv = rows.map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function emptyState(icon, title, copy) {
    return `<div class="shell-empty"><span>${icon}</span><h3>${window.TrippersConfig.escape(title)}</h3><p>${window.TrippersConfig.escape(copy)}</p></div>`;
  }

  window.TrippersUI = { toast, confirmAction, openModal, closeModal, statusBadge, receiptHeader, print, downloadCsv, emptyState };
})();
