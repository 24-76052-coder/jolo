/* Trippers Coffee - Admin order queue, details, and status transitions.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;

  let filter = "all";
  let channel = "all";
  let search = "";
  let selected = null;
  let page = 1;
  const perPage = 10;

  window.TrippersPage.start({
    portal: "admin",
    page: "orders",
    title: "Orders",
    init: () => { render(); bind(); A().bindOrderModals(); }
  });

  function visible() {
    return A().orders().filter((order) => {
      const pendingReview = order.channel === "online" && order.status === "New";
      if (filter === "pending" && !pendingReview) return false;
      if (filter === "active" && (!C().isActive(order.status) || pendingReview)) return false;
      if (filter === "completed" && !["Delivered", "Completed"].includes(order.status)) return false;
      if (filter === "cancelled" && order.status !== "Cancelled") return false;
      if (channel !== "all" && order.channel !== channel) return false;
      if (search && !`${order.id} ${order.customer || ""} ${order.customerEmail || ""} ${order.customerPhone || ""} ${(order.items || []).map((item) => item.name).join(" ")}`.toLowerCase().includes(search)) return false;
      return true;
    });
  }

  function render() {
    const all = A().orders();
    const pending = all.filter((order) => order.channel === "online" && order.status === "New").length;
    A().html("#order-summary", `
      <div class="manage-stat"><span>All orders</span><strong>${all.length}</strong><small>Lifetime transactions</small></div>
      <div class="manage-stat ${pending ? "alert" : ""}"><span>Pending review</span><strong>${pending}</strong><small>Online orders to check</small></div>
      <div class="manage-stat"><span>In-store</span><strong>${all.filter((order) => order.channel === "pos").length}</strong><small>Counter sales</small></div>
      <div class="manage-stat"><span>Online</span><strong>${all.filter((order) => order.channel === "online").length}</strong><small>Website orders</small></div>`);

    const list = visible();
    const totalPages = Math.max(1, Math.ceil(list.length / perPage));
    if (page > totalPages) page = totalPages;
    const start = (page - 1) * perPage;
    const slice = list.slice(start, start + perPage);
    A().html("#order-rows", slice.length ? slice.map((order) => {
      const next = C().next(order.status);
      const pendingReview = order.channel === "online" && order.status === "New";
      const actions = pendingReview ? "" : `${next ? `<button class="manage-button secondary small" type="button" data-next="${C().escape(order.id)}" data-status="${C().escape(next)}">${C().escape(next)}</button>` : ""}
        ${order.status !== "Cancelled" && C().isActive(order.status) ? `<button class="manage-button danger small" type="button" data-cancel="${C().escape(order.id)}">Cancel</button>` : ""}`;
      return A().orderRow(order, actions);
    }).join("") : `<tr><td colspan="6" class="manage-table-empty">No orders match this filter.</td></tr>`);
    A().text("#order-count", `${list.length} of ${all.length} orders`);
    renderPagination(totalPages);
  }

  function renderPagination(totalPages) {
    const host = document.querySelector("#order-pagination");
    if (!host) return;
    if (totalPages <= 1) { host.innerHTML = ""; return; }
    host.innerHTML = `
      <li class="page-item ${page <= 1 ? "disabled" : ""}"><button class="page-link" type="button" data-order-page="${page - 1}" aria-label="Previous page">&laquo;</button></li>
      ${Array.from({ length: totalPages }, (_, index) => index + 1).map((number) => `<li class="page-item ${number === page ? "active" : ""}"><button class="page-link" type="button" data-order-page="${number}">${number}</button></li>`).join("")}
      <li class="page-item ${page >= totalPages ? "disabled" : ""}"><button class="page-link" type="button" data-order-page="${page + 1}" aria-label="Next page">&raquo;</button></li>`;
  }

  function bind() {
    document.querySelectorAll("#order-tabs [data-filter]").forEach((button) => button.addEventListener("click", () => {
      filter = button.dataset.filter;
      page = 1;
      document.querySelectorAll("#order-tabs [data-filter]").forEach((item) => item.classList.toggle("active", item === button));
      render();
    }));
    document.querySelector("#channel-filter")?.addEventListener("change", (event) => { channel = event.target.value; page = 1; render(); });
    document.querySelector("#order-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); page = 1; render(); });
    document.querySelector("#order-pagination")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-order-page]");
      if (!button || button.parentElement.classList.contains("disabled")) return;
      page = Number(button.dataset.orderPage) || 1;
      render();
    });
    document.querySelector("#order-rows")?.addEventListener("click", async (event) => {
      const advance = event.target.closest("[data-next]");
      const cancel = event.target.closest("[data-cancel]");
      if (advance) await updateStatus(advance.dataset.next, advance.dataset.status);
      if (cancel && await U().confirmAction(`Cancel order ${cancel.dataset.cancel}? This cannot be undone.`)) await updateStatus(cancel.dataset.cancel, "Cancelled");
    });
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-order-view]");
      if (button) {
        selected = A().orders().find((order) => order.id === button.dataset.orderView);
        const pendingReview = selected?.channel === "online" && selected.status === "New";
        document.querySelector("#order-review-actions").hidden = !pendingReview;
      }
    });
    document.querySelector("#accept-online-order")?.addEventListener("click", async () => {
      if (!selected || selected.channel !== "online" || selected.status !== "New") return;
      if (!await U().confirmAction(`Accept online order ${selected.id} after checking its details?`)) return;
      await updateStatus(selected.id, "Confirmed", true);
    });
    document.querySelector("#reject-online-order")?.addEventListener("click", async () => {
      if (!selected || selected.channel !== "online" || selected.status !== "New") return;
      if (!await U().confirmAction(`Reject online order ${selected.id}? It will be marked cancelled.`)) return;
      await updateStatus(selected.id, "Cancelled", true);
    });
    document.querySelector("#print-receipt")?.addEventListener("click", () => {
      const order = selected || visible()[0];
      if (!order) {
        U().toast("Open an order first to print its receipt.", "info");
        return;
      }
      U().print(`Order ${order.id}`, A().printableOrder(order));
    });
    document.querySelector("#export-orders")?.addEventListener("click", () => {
      const rows = [["Order", "Created", "Customer", "Channel", "Items", "Total", "Status", "Payment"]];
      A().orders().forEach((order) => rows.push([order.id, order.createdAt, order.customer, order.channel, (order.items || []).length, order.total, order.status, order.payment]));
      U().downloadCsv("trippers-orders.csv", rows);
    });
    window.addEventListener("trippers:search", (event) => {
      search = event.detail.toLowerCase();
      page = 1;
      const input = document.querySelector("#order-search");
      if (input) input.value = event.detail;
      render();
    });
  }

  async function updateStatus(id, status, reviewed = false) {
    try {
      await window.TrippersAPI.updateOrderStatus(id, status, reviewed ? "Staff reviewed the online order" : "", { reviewed });
      await window.TrippersData.refresh();
      selected = null;
      document.querySelector("#order-review-actions").hidden = true;
      U().closeModal("order-detail-modal");
      render();
      U().toast(`${id} moved to ${status}`);
    } catch (error) {
      U().toast(error.message || "Could not update the order.", "error");
    }
  }
})();
