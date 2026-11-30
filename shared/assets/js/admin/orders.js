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

  window.TrippersPage.start({
    portal: "admin",
    page: "orders",
    title: "Orders",
    init: () => { render(); bind(); A().bindOrderModals(); }
  });

  function visible() {
    return A().orders().filter((order) => {
      if (filter === "active" && !C().isActive(order.status)) return false;
      if (filter === "completed" && !["Delivered", "Completed"].includes(order.status)) return false;
      if (filter === "cancelled" && order.status !== "Cancelled") return false;
      if (channel !== "all" && order.channel !== channel) return false;
      if (search && !`${order.id} ${order.customer || ""} ${order.customerEmail || ""} ${(order.items || []).map((item) => item.name).join(" ")}`.toLowerCase().includes(search)) return false;
      return true;
    });
  }

  function render() {
    const all = A().orders();
    A().html("#order-summary", `
      <div class="manage-stat"><span>All orders</span><strong>${all.length}</strong><small>Lifetime transactions</small></div>
      <div class="manage-stat"><span>Active</span><strong>${all.filter((order) => C().isActive(order.status)).length}</strong><small>In the queue now</small></div>
      <div class="manage-stat"><span>In-store</span><strong>${all.filter((order) => order.channel === "pos").length}</strong><small>Counter sales</small></div>
      <div class="manage-stat"><span>Online</span><strong>${all.filter((order) => order.channel === "online").length}</strong><small>Website orders</small></div>`);

    const list = visible();
    A().html("#order-rows", list.length ? list.map((order) => {
      const next = C().next(order.status);
      const actions = `${next ? `<button class="manage-button secondary small" type="button" data-next="${C().escape(order.id)}" data-status="${C().escape(next)}">${C().escape(next)}</button>` : ""}
        ${order.status !== "Cancelled" && C().isActive(order.status) ? `<button class="manage-button danger small" type="button" data-cancel="${C().escape(order.id)}">Cancel</button>` : ""}`;
      return A().orderRow(order, actions);
    }).join("") : `<tr><td colspan="6" class="manage-table-empty">No orders match this filter.</td></tr>`);
    A().text("#order-count", `${list.length} of ${all.length} orders`);
  }

  function bind() {
    document.querySelectorAll("#order-tabs [data-filter]").forEach((button) => button.addEventListener("click", () => {
      filter = button.dataset.filter;
      document.querySelectorAll("#order-tabs [data-filter]").forEach((item) => item.classList.toggle("active", item === button));
      render();
    }));
    document.querySelector("#channel-filter")?.addEventListener("change", (event) => { channel = event.target.value; render(); });
    document.querySelector("#order-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#order-rows")?.addEventListener("click", async (event) => {
      const advance = event.target.closest("[data-next]");
      const cancel = event.target.closest("[data-cancel]");
      if (advance) await updateStatus(advance.dataset.next, advance.dataset.status);
      if (cancel && await U().confirmAction(`Cancel order ${cancel.dataset.cancel}? This cannot be undone.`)) await updateStatus(cancel.dataset.cancel, "Cancelled");
    });
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-order-view]");
      if (button) selected = A().orders().find((order) => order.id === button.dataset.orderView);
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
      const input = document.querySelector("#order-search");
      if (input) input.value = event.detail;
      render();
    });
  }

  async function updateStatus(id, status) {
    try {
      await window.TrippersAPI.updateOrderStatus(id, status);
      await window.TrippersData.refresh();
      render();
      U().toast(`${id} moved to ${status}`);
    } catch (error) {
      U().toast(error.message || "Could not update the order.", "error");
    }
  }
})();
