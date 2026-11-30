/* Trippers Coffee - Shared rendering for the staff order queue.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const config = () => window.TrippersConfig;
  const data = () => window.TrippersData;
  const ui = () => window.TrippersUI;
  const escape = (value) => config().escape(value);
  const money = (value) => config().moneyDecimal(value);

  let mounted = false;
  let onChange = null;
  let refreshTimer = null;

  function mount({ user, onChange: callback } = {}) {
    if (!user || !["cashier", "admin"].includes(user.role)) return;
    onChange = typeof callback === "function" ? callback : null;
    if (mounted) {
      refresh();
      return;
    }
    mounted = true;
    document.querySelector("#queue-refresh")?.addEventListener("click", () => refresh(true));
    document.querySelector("#staff-queue")?.addEventListener("click", handleAction);
    render();
    window.clearInterval(refreshTimer);
    refreshTimer = window.setInterval(() => refresh(), 20000);
  }

  async function refresh(manual = false) {
    try {
      await data().refresh();
      render();
      if (typeof onChange === "function") onChange();
      if (manual) ui().toast("Queue refreshed", "info");
    } catch {
      if (manual) ui().toast("Could not refresh the queue", "error");
    }
  }

  function render() {
    const orders = (data().orders() || [])
      .filter((order) => config().isActive(order.status))
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const groups = {
      incoming: orders.filter((order) => ["New", "Confirmed"].includes(order.status)),
      preparing: orders.filter((order) => order.status === "Preparing"),
      ready: orders.filter((order) => order.status === "Ready for Pickup"),
      delivery: orders.filter((order) => order.status === "Out for Delivery")
    };
    for (const [name, list] of Object.entries(groups)) {
      const container = document.querySelector(`#queue-${name}`);
      const count = document.querySelector(`#queue-${name}-count`);
      if (count) count.textContent = String(list.length);
      if (!container) continue;
      container.innerHTML = list.length ? list.map(card).join("") : `<p class="queue-empty">Nothing here right now.</p>`;
    }
  }

  function card(order) {
    const items = Array.isArray(order.items) ? order.items : [];
    const summary = items.slice(0, 3).map((item) => `${Number(item.quantity) || 1}× ${item.name || "Item"}`).join(", ");
    const extra = items.length > 3 ? ` +${items.length - 3} more` : "";
    const delivery = order.fulfillment === "Delivery";
    const fulfillment = delivery ? "Delivery" : order.mode === "drive" ? "Drive-thru" : "Pickup";
    return `<article class="queue-card" data-order-id="${escape(order.id)}">
      <div class="queue-card-top"><strong>${escape(order.id)}</strong><span class="queue-status ${config().statusClass(order.status)}">${escape(order.status)}</span></div>
      <p class="queue-customer">${escape(order.customer || "Walk-in guest")} · ${escape(fulfillment)}</p>
      <p class="queue-items">${escape(summary + extra)}</p>
      <div class="queue-card-bottom"><span>${money(order.total)}</span><span>${escape(config().time(order.createdAt))}</span></div>
      <div class="queue-actions">${actions(order, delivery)}</div>
    </article>`;
  }

  function actions(order, delivery) {
    const buttons = [];
    if (order.status === "New") buttons.push(action("confirm", "Confirm"));
    if (["New", "Confirmed"].includes(order.status)) buttons.push(action("cancel", "Cancel", "ghost"));
    if (order.status === "Confirmed") buttons.push(action("prepare", "Start preparing"));
    if (order.status === "Preparing") buttons.push(action("ready", "Ready for pickup"));
    if (order.status === "Ready for Pickup" && delivery) buttons.push(action("deliver", "Out for delivery"));
    if (["Ready for Pickup", "Out for Delivery"].includes(order.status)) buttons.push(action("complete", "Mark delivered"));
    return buttons.join("");
  }

  function action(status, label, variant) {
    return `<button type="button" class="queue-action ${variant || ""}" data-queue-status="${status}">${label}</button>`;
  }

  async function handleAction(event) {
    const button = event.target.closest("[data-queue-status]");
    if (!button) return;
    const id = button.closest("[data-order-id]")?.dataset.orderId;
    const map = {
      confirm: "Confirmed",
      prepare: "Preparing",
      ready: "Ready for Pickup",
      deliver: "Out for Delivery",
      complete: "Delivered",
      cancel: "Cancelled"
    };
    const status = map[button.dataset.queueStatus];
    if (!id || !status) return;
    if (status === "Cancelled" && !(await ui().confirmAction(`Cancel ${id}? This cannot be undone.`))) return;
    button.disabled = true;
    try {
      await window.TrippersAPI.updateOrderStatus(id, status);
      await refresh();
      ui().toast(`${id} moved to ${status}`, "success");
    } catch (error) {
      button.disabled = false;
      ui().toast(error.message || "Could not update the order", "error");
    }
  }

  window.TrippersQueue = { mount, refresh, render };
})();
