/* Trippers Coffee - Customer account page: profile details and order history.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const page = document.body?.dataset.page || "";
  if (page !== "account") return;

  const customer = window.TrippersCustomer;
  const config = window.TrippersConfig;
  const esc = (value) => config.escape(value);
  const money = (value) => config.money(value);
  const dateTime = (value) => config.dateTime(value);
  const terminal = new Set(["Delivered", "Completed", "Cancelled"]);
  const labels = {
    New: "Pending",
    Confirmed: "Confirmed",
    Preparing: "Preparing",
    "Ready for Pickup": "Ready for Pickup",
    "Out for Delivery": "Ready for Pickup",
    Delivered: "Completed",
    Completed: "Completed",
    Cancelled: "Cancelled"
  };
  let activeUser = null;
  let orders = [];

  const start = async () => {
    await customer.ready();
    const user = customer.current();
    if (!user) {
      window.location.replace("auth/customer-login.html?next=account.html");
      return;
    }
    activeUser = user;
    bindTabs();
    bindForms();
    bindToggles();
    bindOrderDetails();
    renderProfile(user);
    showRegistrationNotice();
    loadOrders();
  };

  function showRegistrationNotice() {
    const query = new URLSearchParams(window.location.search);
    const registered = query.get("registered") === "1";
    if (!registered) return;
    const heading = document.querySelector(".account-heading");
    if (!heading || heading.querySelector("[data-registration-notice]")) return;
    const notice = document.createElement("p");
    notice.className = "auth-alert success";
    notice.setAttribute("data-registration-notice", "");
    notice.textContent = "Your account was created successfully. Welcome to Trippers Coffee!";
    heading.appendChild(notice);
  }

  async function loadOrders() {
    try {
      await window.TrippersData.ready(null);
      await window.TrippersData.refresh();
      const all = window.TrippersData.orders();
      orders = all;
      const mine = all.filter((order) => order.customerId === activeUser.id
        || (!order.customerId && String(order.customerEmail || "").toLowerCase() === activeUser.email.toLowerCase()));
      setHTML("#active-orders", orderList(mine.filter((order) => !terminal.has(order.status)), false));
      setHTML("#order-history", orderList(mine.filter((order) => terminal.has(order.status)), true));
      setText("#profile-order-count", String(mine.length));
    } catch (error) {
      setHTML("#active-orders", emptyState("We couldn't load orders right now.", error.message || "Please refresh and try again."));
      setHTML("#order-history", emptyState("We couldn't load order history right now.", error.message || "Please refresh and try again."));
    }
  }

  function orderList(orders, history) {
    if (!orders.length) {
      return emptyState(
        history ? "No completed orders yet." : "No active orders right now.",
        history ? "Your finished orders will appear here." : "Place an order and follow its status here."
      );
    }
    return `<div class="order-list">${orders.map((order) => {
      const status = labels[order.status] || order.status || "Pending";
      const statusClass = status === "Cancelled" ? "cancelled" : (terminal.has(order.status) ? "done" : "");
      const items = Array.isArray(order.items) ? order.items : [];
      const itemRows = items.map((item) => {
        const options = item.options && typeof item.options === "object"
          ? Object.values(item.options).filter(Boolean).join(" · ") : "";
        return `<li><span>${Math.max(1, Number(item.quantity) || 1)} × ${esc(item.name || "Menu item")}${options ? `<br><small>${esc(options)}</small>` : ""}</span><strong>${esc(money((Number(item.price) || 0) * (Number(item.quantity) || 1)))}</strong></li>`;
      }).join("");
      return `<article class="order-card">
        <div class="order-top"><div><h3>${esc(order.id || "TRP-000000")}</h3><p>${esc(dateTime(order.createdAt))} · ${esc(order.fulfillment || "Pickup")}</p></div><div class="order-total"><span>Total</span><strong>${esc(money(order.total))}</strong></div></div>
        <span class="status-pill ${statusClass}"><i class="bi ${status === "Cancelled" ? "bi-x-circle" : status === "Completed" ? "bi-check-circle" : "bi-hourglass-split"}" aria-hidden="true"></i>${esc(status)}</span>
        <ul class="order-items">${itemRows}</ul>
        <button class="account-empty-link" type="button" data-order-details="${esc(order.id || "")}"><i class="bi bi-eye" aria-hidden="true"></i>View details</button>
      </article>`;
    }).join("")}</div>`;
  }

  function emptyState(title, detail) {
    return `<div class="order-empty"><i class="bi bi-bag" aria-hidden="true"></i><h3>${esc(title)}</h3><p>${esc(detail)}</p><a class="account-empty-link" href="website/menu.html"><i class="bi bi-cup-hot" aria-hidden="true"></i>Browse the menu</a></div>`;
  }

  function renderProfile(user) {
    const avatar = user.avatar || customer.initials(user.name);
    setText("#profile-avatar", avatar);
    setText("#profile-name", user.name);
    setText("#profile-email", user.email);
    setText("#profile-contact", user.contact || "Not provided");
    setText("#profile-address", user.address || "Not provided");
    setText("#profile-member-since", user.createdAt ? config.date(user.createdAt) : "—");
    setText("#settings-name", user.name);
    setText("#settings-email", user.email);
    setText("#settings-contact", user.contact || "");
    setText("#settings-address", user.address || "");
  }

  function bindTabs() {
    const buttons = [...document.querySelectorAll("[data-account-tab]")];
    const show = (name) => {
      buttons.forEach((button) => button.classList.toggle("active", button.dataset.accountTab === name));
      document.querySelectorAll("[data-account-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.accountPanel !== name;
      });
      if (history.replaceState) history.replaceState(null, "", `${location.pathname}${location.search}#${name}`);
    };
    buttons.forEach((button) => button.addEventListener("click", () => show(button.dataset.accountTab)));
    const initial = (location.hash || "#profile").replace("#", "");
    show(["profile", "orders", "history", "settings"].includes(initial) ? initial : "profile");
    window.addEventListener("hashchange", () => {
      const next = (location.hash || "#profile").replace("#", "");
      show(["profile", "orders", "history", "settings"].includes(next) ? next : "profile");
      loadOrders();
    });
    document.querySelector("[data-account-edit]")?.addEventListener("click", (event) => {
      event.preventDefault();
      show("settings");
    });
  }

  function bindForms() {
    const profileForm = document.querySelector("#profile-form");
    profileForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      setFormMessage(profileForm, "", true);
      if (!profileForm.checkValidity()) {
        profileForm.classList.add("was-validated");
        profileForm.reportValidity();
        setFormMessage(profileForm, "Please complete all required profile fields.", false, true);
        return;
      }
      const data = new FormData(profileForm);
      try {
        const user = await customer.updateProfile({
          name: data.get("name"), email: data.get("email"), contact: data.get("contact"), address: data.get("address")
        });
        activeUser = user;
        renderProfile(user);
        setFormMessage(profileForm, "Your profile has been updated.", false, false, true);
      } catch (error) {
        setFormMessage(profileForm, error.message || "We couldn't update your profile.", false, true);
      }
    });

    const passwordForm = document.querySelector("#password-form");
    passwordForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      setFormMessage(passwordForm, "", true);
      if (!passwordForm.checkValidity()) {
        passwordForm.classList.add("was-validated");
        passwordForm.reportValidity();
        setFormMessage(passwordForm, "Please complete all password fields.", false, true);
        return;
      }
      const data = new FormData(passwordForm);
      try {
        await customer.changePassword({
          currentPassword: data.get("currentPassword"),
          newPassword: data.get("newPassword"),
          confirm: data.get("confirm")
        });
        passwordForm.reset();
        setFormMessage(passwordForm, "Your password has been changed.", false, false, true);
      } catch (error) {
        setFormMessage(passwordForm, error.message || "We couldn't change your password.", false, true);
      }
    });

    document.querySelector("[data-account-logout]")?.addEventListener("click", async (event) => {
      event.preventDefault();
      await customer.logout();
      window.location.href = "website/index.html";
    });
  }

  function bindToggles() {
    document.querySelectorAll("[data-password-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        const input = document.querySelector(button.dataset.passwordToggle);
        if (!input) return;
        const reveal = input.type === "password";
        input.type = reveal ? "text" : "password";
        button.innerHTML = `<i class="bi ${reveal ? "bi-eye-slash" : "bi-eye"}" aria-hidden="true"></i>`;
        button.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
      });
    });
  }

  function orderDetailsModal() {
    let modal = document.querySelector("#account-order-details");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.className = "modal fade";
    modal.id = "account-order-details";
    modal.tabIndex = -1;
    modal.setAttribute("aria-labelledby", "account-order-details-title");
    modal.innerHTML = `<div class="modal-dialog modal-dialog-centered modal-lg"><div class="modal-content">
      <div class="modal-header"><h2 class="modal-title h5" id="account-order-details-title">Order details</h2><button class="btn-close" type="button" data-bs-dismiss="modal" aria-label="Close"></button></div>
      <div class="modal-body" data-order-details-body></div>
      <div class="modal-footer"><button class="btn btn-secondary" type="button" data-bs-dismiss="modal">Close</button></div>
    </div></div>`;
    document.body.appendChild(modal);
    return modal;
  }

  function bindOrderDetails() {
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-order-details]");
      if (!button) return;
      const order = orders.find((item) => String(item.id) === String(button.dataset.orderDetails));
      if (!order) return;
      const body = orderDetailsModal().querySelector("[data-order-details-body]");
      const items = Array.isArray(order.items) ? order.items : [];
      const rows = items.map((item) => {
        const options = item.options && typeof item.options === "object"
          ? Object.values(item.options).filter(Boolean).join(" · ") : "";
        return `<li><span>${Math.max(1, Number(item.quantity) || 1)} × ${esc(item.name || "Menu item")}${options ? `<br><small>${esc(options)}</small>` : ""}${item.notes ? `<br><small>${esc(item.notes)}</small>` : ""}</span><strong>${esc(money((Number(item.price) || 0) * (Number(item.quantity) || 1)))}</strong></li>`;
      }).join("") || "<li>No items were recorded for this order.</li>";
      body.innerHTML = `<p class="mb-2"><strong>${esc(order.id || "—")}</strong> · ${esc(dateTime(order.createdAt))} · ${esc(order.fulfillment || "Pickup")}</p>
        <p class="mb-2">Status: <strong>${esc(order.status || "Pending")}</strong>${order.payment ? ` · ${esc(order.payment)}` : ""}${order.address ? `<br>${esc(order.address)}` : ""}</p>
        <ul class="order-items">${rows}</ul>
        <div class="d-flex justify-content-between"><span>Subtotal</span><strong>${esc(money(order.subtotal))}</strong></div>
        <div class="d-flex justify-content-between"><span>Tax</span><strong>${esc(money(order.tax))}</strong></div>
        <div class="d-flex justify-content-between"><span>Delivery</span><strong>${esc(money(order.deliveryFee))}</strong></div>
        <div class="d-flex justify-content-between border-top pt-2 mt-2"><span>Total</span><strong>${esc(money(order.total))}</strong></div>`;
      const modal = orderDetailsModal();
      if (window.bootstrap?.Modal) window.bootstrap.Modal.getOrCreateInstance(modal).show();
      else { modal.classList.add("show"); modal.style.display = "block"; }
    });
  }

  function setFormMessage(form, message, clear = false, isError = false, isSuccess = false) {
    const errorBox = form.querySelector("[data-form-error]");
    const successBox = form.querySelector("[data-form-success]");
    if (clear) {
      if (errorBox) errorBox.hidden = true;
      if (successBox) successBox.hidden = true;
      return;
    }
    const box = isSuccess ? successBox : errorBox;
    if (box) {
      box.textContent = message;
      box.hidden = !message;
      if (errorBox && box !== errorBox && message) errorBox.hidden = true;
      if (successBox && box !== successBox && message) successBox.hidden = true;
    }
  }

  function setText(selector, value) {
    const element = document.querySelector(selector);
    if (!element) return;
    if (element.matches("input, textarea, select")) element.value = value;
    else element.textContent = value;
  }

  function setHTML(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.innerHTML = value;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
