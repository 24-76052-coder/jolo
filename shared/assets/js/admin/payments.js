/* Trippers Coffee - Admin payment ledger, manual recording, verification,
   refunds, and receipt printing. IIFE module. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const esc = (value) => C().escape(value);

  let payments = [];
  let orders = [];
  let search = "";
  let status = "all";
  let method = "all";
  let fromDate = "";
  let toDate = "";
  let selected = null;
  let page = 1;
  const perPage = 10;
  let focusOrder = "";
  let refundPaymentRecord = null;

  window.TrippersPage.start({
    portal: "admin",
    page: "payments",
    title: "Payments",
    init: async () => {
      const params = new URLSearchParams(window.location.search);
      focusOrder = String(params.get("order") || "").trim();
      if (focusOrder) search = focusOrder.toLowerCase();
      await load();
      renderFilters();
      render();
      bind();
      if (focusOrder) {
        const match = payments.find((payment) => String(payment.orderNumber || "").toLowerCase() === focusOrder.toLowerCase());
        if (match) openDetails(match.id);
      }
    }
  });

  async function load() {
    try {
      const result = await window.TrippersAPI.getPayments();
      payments = (result.payments || []).slice().sort((a, b) => timestamp(b.paidAt || b.createdAt) - timestamp(a.paidAt || a.createdAt));
    } catch (error) {
      payments = [];
      U().toast(error.message || "Could not load payments.", "error");
    }
    orders = A().orders();
  }

  function timestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 0 : date.getTime();
  }

  function dayKey(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function statusOf(payment) {
    return String(payment.status || "pending").toLowerCase();
  }

  function label(value) {
    const text = String(value || "pending");
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function badge(value) {
    const state = String(value || "pending").toLowerCase();
    const variant = state === "paid" ? "done" : state === "failed" || state === "refunded" ? "cancelled" : "new";
    return `<span class="badge status-badge ${esc(variant)}">${esc(label(value))}</span>`;
  }

  function netAmount(payment) {
    return Math.max(0, (Number(payment.amount) || 0) - (Number(payment.change) || 0));
  }

  function linkedOrder(payment) {
    if (!payment) return null;
    return orders.find((order) => order.id === payment.orderNumber || order.id === payment.orderId) || null;
  }

  function haystack(payment) {
    const order = linkedOrder(payment);
    return `${payment.id || ""} ${payment.orderId || ""} ${payment.orderNumber || ""} ${payment.customer || ""} ${payment.cashier || ""} ${payment.method || ""} ${payment.reference || ""} ${payment.providerReference || ""} ${order?.status || ""}`.toLowerCase();
  }

  function startOf(period) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    if (period === "week") date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    if (period === "month") date.setDate(1);
    return date;
  }

  function inPeriod(payment, period) {
    const when = timestamp(payment.paidAt || payment.createdAt);
    return when >= startOf(period).getTime();
  }

  function renderFilters() {
    const methods = [...new Set(payments.map((payment) => payment.method).filter(Boolean))].sort();
    const select = document.querySelector("#payment-method-filter");
    if (select) select.innerHTML = `<option value="all">All methods</option>${methods.map((value) => `<option value="${esc(value)}">${esc(label(value))}</option>`).join("")}`;
  }

  function visible() {
    return payments.filter((payment) => {
      if (status !== "all" && statusOf(payment) !== status) return false;
      if (method !== "all" && payment.method !== method) return false;
      const key = dayKey(payment.paidAt || payment.createdAt);
      if (fromDate && (!key || key < fromDate)) return false;
      if (toDate && (!key || key > toDate)) return false;
      if (search && !haystack(payment).includes(search)) return false;
      return true;
    });
  }

  function summaryCard(labelText, value, hint, tone = "") {
    return `<div class="manage-stat ${tone}"><span>${esc(labelText)}</span><strong>${esc(value)}</strong><small>${esc(hint)}</small></div>`;
  }

  function render() {
    const paidMonth = payments.filter((payment) => statusOf(payment) === "paid" && inPeriod(payment, "month"));
    const refundedMonth = payments.filter((payment) => statusOf(payment) === "refunded" && inPeriod(payment, "month"));
    const pending = payments.filter((payment) => ["pending", "failed"].includes(statusOf(payment)));
    const collected = paidMonth.reduce((total, payment) => total + netAmount(payment), 0);
    const refunded = refundedMonth.reduce((total, payment) => total + netAmount(payment), 0);
    A().html("#payment-summary", [
      summaryCard("Collected this month", C().moneyDecimal(collected), `${paidMonth.length} settled payment${paidMonth.length === 1 ? "" : "s"}`),
      summaryCard("Refunded this month", C().moneyDecimal(refunded), `${refundedMonth.length} refunded record${refundedMonth.length === 1 ? "" : "s"}`, refunded ? "alert" : ""),
      summaryCard("Net this month", C().moneyDecimal(collected - refunded), "Collected less refunds"),
      summaryCard("Pending payments", String(pending.length), C().moneyDecimal(pending.reduce((total, payment) => total + netAmount(payment), 0)) + " awaiting settlement", pending.length ? "alert" : "")
    ]);

    const list = visible();
    const totalPages = Math.max(1, Math.ceil(list.length / perPage));
    if (page > totalPages) page = totalPages;
    const start = (page - 1) * perPage;
    const slice = list.slice(start, start + perPage);

    A().html("#payment-rows", slice.length ? slice.map((payment) => {
      const state = statusOf(payment);
      const canRecord = state === "pending" || state === "failed";
      const canVerify = state === "pending" && Boolean(payment.providerReference);
      const canRefund = state === "paid";
      return `
      <tr>
        <td><strong>${esc(payment.id)}</strong><br><small>${esc(payment.reference || payment.providerReference || "No reference")}</small></td>
        <td><strong>${esc(payment.orderNumber || payment.orderId || "—")}</strong>${payment.orderStatus ? `<br>${U().statusBadge(payment.orderStatus)}` : ""}</td>
        <td><span class="manage-pill">${esc(label(payment.method || "—"))}</span></td>
        <td><strong>${esc(C().money(netAmount(payment)))}</strong>${Number(payment.change) ? `<br><small>Change ${esc(C().money(payment.change))}</small>` : ""}</td>
        <td>${badge(payment.status)}${payment.refundReason ? `<br><small>${esc(payment.refundReason)}</small>` : ""}</td>
        <td>${esc(C().dateTime(payment.paidAt || payment.createdAt))}</td>
        <td>${esc(payment.customer || "Guest")}<br><small>${esc(payment.cashier || "Online")}</small></td>
        <td><div class="cell-actions">
          <button class="manage-button secondary small" type="button" data-payment-view="${esc(payment.id)}">View</button>
          ${canRecord ? `<button class="manage-button primary small" type="button" data-payment-record="${esc(payment.orderNumber || "")}">Record</button>` : ""}
          ${canVerify ? `<button class="manage-button secondary small" type="button" data-payment-verify="${esc(payment.orderNumber || "")}">Verify</button>` : ""}
          ${canRefund ? `<button class="manage-button danger small" type="button" data-payment-refund="${esc(payment.id)}">Refund</button>` : ""}
        </div></td>
      </tr>`;
    }).join("") : `<tr><td colspan="8" class="manage-table-empty">No payments match these filters.</td></tr>`);
    A().text("#payment-count", `${list.length} of ${payments.length} payments`);
    renderPagination(totalPages);
  }

  function renderPagination(totalPages) {
    const host = document.querySelector("#payment-pagination");
    if (!host) return;
    if (totalPages <= 1) { host.innerHTML = ""; return; }
    host.innerHTML = `
      <li class="page-item ${page <= 1 ? "disabled" : ""}"><button class="page-link" type="button" data-payment-page="${page - 1}" aria-label="Previous page">&laquo;</button></li>
      ${Array.from({ length: totalPages }, (_, index) => index + 1).map((number) => `<li class="page-item ${number === page ? "active" : ""}"><button class="page-link" type="button" data-payment-page="${number}">${number}</button></li>`).join("")}
      <li class="page-item ${page >= totalPages ? "disabled" : ""}"><button class="page-link" type="button" data-payment-page="${page + 1}" aria-label="Next page">&raquo;</button></li>`;
  }

  function renderDetails(payment) {
    const order = linkedOrder(payment);
    const orderMarkup = order ? `
      <div class="row g-3" style="margin-top:16px">
        <div class="col-6 col-md-4"><p class="manage-hint mb-1">Order number</p><strong>${esc(order.id)}</strong></div>
        <div class="col-6 col-md-4"><p class="manage-hint mb-1">Order status</p>${U().statusBadge(order.status)}</div>
        <div class="col-6 col-md-4"><p class="manage-hint mb-1">Order total</p><strong>${esc(C().money(order.total))}</strong></div>
        <div class="col-6 col-md-4"><p class="manage-hint mb-1">Channel</p><strong>${esc(order.channel === "pos" ? "In-store" : "Online")}</strong></div>
        <div class="col-6 col-md-4"><p class="manage-hint mb-1">Customer</p><strong>${esc(order.customer || payment.customer || "Guest")}</strong></div>
        <div class="col-6 col-md-4"><p class="manage-hint mb-1">Placed</p><strong>${esc(C().dateTime(order.createdAt))}</strong></div>
      </div>` : `<p class="manage-hint" style="margin-top:16px">No linked order is available in the current order snapshot.</p>`;
    const refundMarkup = payment.status === "refunded" ? `
      <p class="admin-kicker" style="margin-top:18px">REFUND</p>
      <div class="row g-3">
        <div class="col-md-6"><p class="manage-hint mb-1">Reason</p><strong>${esc(payment.refundReason || "—")}</strong></div>
        <div class="col-md-6"><p class="manage-hint mb-1">Reference</p><strong>${esc(payment.refundReference || "—")}</strong></div>
        <div class="col-md-6"><p class="manage-hint mb-1">Refunded at</p><strong>${esc(payment.refundedAt ? C().dateTime(payment.refundedAt) : "—")}</strong></div>
      </div>` : "";
    const body = document.querySelector("#payment-detail-body");
    if (body) {
      body.innerHTML = `
        <p class="admin-kicker">PAYMENT RECORD</p>
        <div class="row g-3">
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Payment ID</p><strong>${esc(payment.id)}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Order ID</p><strong>${esc(payment.orderId || "—")}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Method</p><strong>${esc(label(payment.method || "—"))}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Status</p>${badge(payment.status)}</div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Amount</p><strong>${esc(C().money(netAmount(payment)))}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Change</p><strong>${esc(C().money(payment.change))}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Reference</p><strong>${esc(payment.reference || payment.providerReference || "—")}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Provider</p><strong>${esc(payment.provider || "—")}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Paid at</p><strong>${esc(payment.paidAt ? C().dateTime(payment.paidAt) : "—")}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Customer</p><strong>${esc(payment.customer || "Guest")}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Staff</p><strong>${esc(payment.cashier || "Online")}</strong></div>
          <div class="col-6 col-md-4"><p class="manage-hint mb-1">Created</p><strong>${esc(C().dateTime(payment.createdAt))}</strong></div>
        </div>
        ${refundMarkup}
        <p class="admin-kicker" style="margin-top:18px">LINKED ORDER</p>${orderMarkup}`;
    }
  }

  function openDetails(id) {
    selected = payments.find((payment) => payment.id === id) || null;
    if (!selected) return;
    renderDetails(selected);
    U().openModal("payment-detail-modal");
  }

  function printPayment() {
    if (!selected) {
      U().toast("Open a payment first to print its details.", "info");
      return;
    }
    const order = linkedOrder(selected);
    const header = order ? A().printableOrder(order) : U().receiptHeader(selected.id, C().dateTime(selected.createdAt));
    U().print(`Payment ${selected.id}`, `${header}
      <h2>Payment receipt</h2>
      <table><tbody>
        <tr><th>Payment ID</th><td>${esc(selected.id)}</td><th>Order</th><td>${esc(selected.orderNumber || selected.orderId || "—")}</td></tr>
        <tr><th>Method</th><td>${esc(label(selected.method || "—"))}</td><th>Status</th><td>${esc(label(selected.status))}</td></tr>
        <tr><th>Reference</th><td>${esc(selected.reference || selected.providerReference || "—")}</td><th>Staff</th><td>${esc(selected.cashier || "Online")}</td></tr>
        <tr><th>Amount</th><td>${esc(C().money(netAmount(selected)))}</td><th>Change</th><td>${esc(C().money(selected.change))}</td></tr>
        <tr><th>Paid at</th><td>${esc(selected.paidAt ? C().dateTime(selected.paidAt) : "—")}</td><th>Customer</th><td>${esc(selected.customer || "Guest")}</td></tr>
        ${selected.status === "refunded" ? `<tr><th>Refund reason</th><td colspan="3">${esc(selected.refundReason || "—")}</td></tr>` : ""}
      </tbody></table>`);
  }

  function clearFilters() {
    search = "";
    status = "all";
    method = "all";
    fromDate = "";
    toDate = "";
    page = 1;
    focusOrder = "";
    const searchInput = document.querySelector("#payment-search");
    if (searchInput) searchInput.value = "";
    const methodSelect = document.querySelector("#payment-method-filter");
    if (methodSelect) methodSelect.value = "all";
    ["#payment-from", "#payment-to"].forEach((selector) => {
      const input = document.querySelector(selector);
      if (input) input.value = "";
    });
    document.querySelectorAll("#payment-status-tabs [data-status-filter]").forEach((button) => {
      const active = button.dataset.statusFilter === "all";
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    render();
  }

  function openRecord(orderNumber = "") {
    document.querySelector("#record-payment-error").textContent = "";
    document.querySelector("#record-order").value = orderNumber || "";
    document.querySelector("#record-method").value = "Cash";
    document.querySelector("#record-reference").value = "";
    document.querySelector("#record-note").value = "";
    const summary = findPayment(orderNumber);
    document.querySelector("#record-amount").value = summary ? Number(summary.total || netAmount(summary)).toFixed(2) : "";
    updateRecordHint();
    U().openModal("payment-record-modal");
    (orderNumber ? document.querySelector("#record-amount") : document.querySelector("#record-order"))?.focus();
  }

  function findPayment(orderNumber) {
    if (!orderNumber) return null;
    return payments.find((payment) => String(payment.orderNumber || "").toLowerCase() === String(orderNumber).toLowerCase()) || null;
  }

  function updateRecordHint() {
    const hint = document.querySelector("#record-payment-hint");
    if (!hint) return;
    const orderNumber = document.querySelector("#record-order").value.trim();
    const payment = findPayment(orderNumber);
    const methodValue = document.querySelector("#record-method").value;
    if (payment) {
      hint.textContent = `Order total ${C().money(payment.total)}. Cash records the amount tendered and calculates change.`;
      if (methodValue !== "Cash" && !document.querySelector("#record-amount").value) {
        document.querySelector("#record-amount").value = Number(payment.total || 0).toFixed(2);
      }
    } else {
      hint.textContent = "Enter the order number first. Cash records the amount tendered and calculates change.";
    }
  }

  function openRefund(paymentId) {
    refundPaymentRecord = payments.find((payment) => payment.id === paymentId) || null;
    if (!refundPaymentRecord) return;
    document.querySelector("#refund-payment-error").textContent = "";
    document.querySelector("#refund-reason").value = "";
    document.querySelector("#refund-reference").value = "";
    document.querySelector("#refund-payment-target").textContent = `Order ${refundPaymentRecord.orderNumber || refundPaymentRecord.orderId} · ${label(refundPaymentRecord.method)} · ${C().money(netAmount(refundPaymentRecord))}`;
    U().openModal("payment-refund-modal");
    document.querySelector("#refund-reason").focus();
  }

  async function submitRecord(event) {
    event.preventDefault();
    const errorNode = document.querySelector("#record-payment-error");
    errorNode.textContent = "";
    const payload = {
      orderNumber: document.querySelector("#record-order").value.trim(),
      method: document.querySelector("#record-method").value,
      amountPaid: Number(document.querySelector("#record-amount").value || 0),
      reference: document.querySelector("#record-reference").value.trim(),
      note: document.querySelector("#record-note").value.trim()
    };
    if (!payload.orderNumber) { errorNode.textContent = "Enter the order number."; return; }
    if (!payload.amountPaid || payload.amountPaid <= 0) { errorNode.textContent = "Enter the amount received."; return; }
    if (payload.method !== "Cash" && !payload.reference) { errorNode.textContent = "Enter the approval code or transaction reference."; return; }
    const button = document.querySelector("#record-payment-submit");
    button.disabled = true;
    try {
      const result = await window.TrippersAPI.recordPayment(payload);
      U().closeModal("payment-record-modal");
      U().toast(Number(result.change) > 0 ? `Payment recorded. Change ${C().money(result.change)}` : "Payment recorded");
      await load();
      renderFilters();
      render();
    } catch (error) {
      errorNode.textContent = error.message || "Could not record the payment.";
    } finally {
      button.disabled = false;
    }
  }

  async function submitRefund(event) {
    event.preventDefault();
    const errorNode = document.querySelector("#refund-payment-error");
    errorNode.textContent = "";
    if (!refundPaymentRecord) { U().closeModal("payment-refund-modal"); return; }
    const reason = document.querySelector("#refund-reason").value.trim();
    if (!reason) { errorNode.textContent = "Enter a refund reason."; return; }
    const button = document.querySelector("#refund-payment-submit");
    button.disabled = true;
    try {
      await window.TrippersAPI.refundPayment({
        orderNumber: refundPaymentRecord.orderNumber,
        reason,
        reference: document.querySelector("#refund-reference").value.trim()
      });
      U().closeModal("payment-refund-modal");
      U().toast("Refund recorded. Process any provider-side refund separately.");
      refundPaymentRecord = null;
      await load();
      renderFilters();
      render();
    } catch (error) {
      errorNode.textContent = error.message || "Could not record the refund.";
    } finally {
      button.disabled = false;
    }
  }

  async function verifyPayment(orderNumber) {
    if (!orderNumber) return;
    if (!await U().confirmAction("Verify this payment with the provider? Only a confirmed provider session is marked paid.")) return;
    try {
      const result = await window.TrippersAPI.verifyPayment(orderNumber);
      U().toast(result.status === "paid" ? "Payment verified and marked paid" : "Payment is still pending at the provider", result.status === "paid" ? "success" : "info");
      await load();
      renderFilters();
      render();
    } catch (error) {
      U().toast(error.message || "Could not verify the payment.", "error");
    }
  }

  function bind() {
    document.querySelectorAll("#payment-status-tabs [data-status-filter]").forEach((button) => button.addEventListener("click", () => {
      status = button.dataset.statusFilter;
      page = 1;
      document.querySelectorAll("#payment-status-tabs [data-status-filter]").forEach((item) => {
        const active = item === button;
        item.classList.toggle("active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      render();
    }));
    document.querySelector("#payment-method-filter")?.addEventListener("change", (event) => { method = event.target.value; page = 1; render(); });
    document.querySelector("#payment-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); page = 1; render(); });
    document.querySelector("#payment-from")?.addEventListener("change", (event) => { fromDate = event.target.value; page = 1; render(); });
    document.querySelector("#payment-to")?.addEventListener("change", (event) => { toDate = event.target.value; page = 1; render(); });
    document.querySelector("#payment-clear")?.addEventListener("click", clearFilters);
    document.querySelector("#payment-rows")?.addEventListener("click", async (event) => {
      const view = event.target.closest("[data-payment-view]");
      const record = event.target.closest("[data-payment-record]");
      const refund = event.target.closest("[data-payment-refund]");
      const verify = event.target.closest("[data-payment-verify]");
      if (view) openDetails(view.dataset.paymentView);
      if (record) openRecord(record.dataset.paymentRecord);
      if (refund) openRefund(refund.dataset.paymentRefund);
      if (verify) await verifyPayment(verify.dataset.paymentVerify);
    });
    document.querySelector("#payment-pagination")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-payment-page]");
      if (!button || button.parentElement.classList.contains("disabled")) return;
      page = Number(button.dataset.paymentPage) || 1;
      render();
    });
    document.querySelector("#record-payment-open")?.addEventListener("click", () => openRecord(""));
    document.querySelector("#record-order")?.addEventListener("change", updateRecordHint);
    document.querySelector("#record-method")?.addEventListener("change", updateRecordHint);
    document.querySelector("#record-payment-form")?.addEventListener("submit", submitRecord);
    document.querySelector("#refund-payment-form")?.addEventListener("submit", submitRefund);
    document.querySelectorAll("[data-record-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("payment-record-modal")));
    document.querySelectorAll("[data-refund-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("payment-refund-modal")));
    document.querySelector("#print-payment")?.addEventListener("click", printPayment);
    document.querySelectorAll("#payment-detail-modal [data-modal-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("payment-detail-modal")));
    document.querySelector("#payment-detail-modal")?.addEventListener("click", (event) => {
      if (event.target.id === "payment-detail-modal") U().closeModal("payment-detail-modal");
    });
    document.querySelector("#export-payments")?.addEventListener("click", () => {
      const rows = [["Payment ID", "Order ID", "Order Number", "Order Status", "Customer", "Staff", "Method", "Amount", "Change", "Status", "Reference", "Refund Reason", "Paid At", "Created At"]];
      visible().forEach((payment) => rows.push([payment.id, payment.orderId, payment.orderNumber, payment.orderStatus, payment.customer, payment.cashier, payment.method, netAmount(payment), payment.change, payment.status, payment.reference || payment.providerReference, payment.refundReason, payment.paidAt, payment.createdAt]));
      U().downloadCsv("trippers-payments.csv", rows);
      U().toast(`Exported ${rows.length - 1} payment${rows.length === 2 ? "" : "s"}`);
    });
    window.addEventListener("trippers:search", (event) => {
      search = String(event.detail || "").trim().toLowerCase();
      page = 1;
      const input = document.querySelector("#payment-search");
      if (input) input.value = String(event.detail || "");
      render();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      U().closeModal("payment-detail-modal");
      U().closeModal("payment-record-modal");
      U().closeModal("payment-refund-modal");
    });
  }
})();
