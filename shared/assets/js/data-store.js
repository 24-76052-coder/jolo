/* Trippers Coffee - Shared in-memory cache for products, orders, settings, and the guest cart (TrippersData).
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  let state = {};
  let version = 0;
  let user = null;
  let readyPromise = null;
  let readyUserId = undefined;
  // ---- Local storage keys and shared cache ----
  const pending = new Map();
  const CART_KEY = "trippersCart";
  const transientKeys = new Set(["trippersLastOrder", "trippersCustomerName", "trippersCustomerEmail", "trippersLoyaltyEmail"]);

  function clone(value) {
    if (value === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(value)); } catch { return value; }
  }

  function readLocalCart() {
    try {
      const value = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      return Array.isArray(value) ? value : [];
    } catch { return []; }
  }

  function writeLocalCart(value) {
    try { localStorage.setItem(CART_KEY, JSON.stringify(value)); } catch { /* Storage may be unavailable. */ }
  }

  async function push(key, value) {
    if (!user || transientKeys.has(key)) return;
    const writable = user.role === "customer" ? key === "trippersCart" :
      user.role === "cashier" ? key === "trippersCart" :
        ["trippersProducts", "trippersAdminInventory", "trippersProductStatus", "trippersSettings"].includes(key);
    if (!writable) return;
    const result = await window.TrippersAPI.putState(key, value, version);
    version = Number(result.version) || version;
    if (result.value !== undefined) state[key] = clone(result.value);
  }

  function set(key, value) {
    state[key] = clone(value);
    if (!user) {
      if (key === CART_KEY) writeLocalCart(state[key]);
      return true;
    }
    if (pending.has(key)) window.clearTimeout(pending.get(key));
    pending.set(key, window.setTimeout(() => {
      pending.delete(key);
      push(key, clone(state[key])).catch((error) => {
        window.dispatchEvent(new CustomEvent("trippers:save-error", { detail: { key, error } }));
      });
    }, 120));
    return true;
  }

  /** Apply a server-confirmed value without writing it back through PUT. */
  function replace(key, value) {
    if (pending.has(key)) {
      window.clearTimeout(pending.get(key));
      pending.delete(key);
    }
    state[key] = clone(value);
    return true;
  }

  function get(key, fallback) {
    return state[key] === undefined || state[key] === null ? fallback : clone(state[key]);
  }

  // ---- Hydration and server refresh ----
  async function ready(currentUser) {
    const requestedId = currentUser === undefined ? undefined : (currentUser?.id || null);
    if (readyPromise && (requestedId === undefined || readyUserId === requestedId)) return readyPromise;
    readyUserId = requestedId;
    readyPromise = (async () => {
      if (currentUser !== undefined) user = currentUser;
      else {
        try { user = (await window.TrippersAPI.me()).user || null; } catch { user = null; }
      }
      if (!user && (currentUser === null || currentUser === undefined)) {
        try { user = (await window.TrippersAPI.customerMe()).user || null; } catch { user = null; }
      }
      if (user) {
        const snapshot = await window.TrippersAPI.getState();
        state = snapshot.state || {};
        version = Number(snapshot.version) || 0;
        user = snapshot.user || user;
        // A guest cart is carried into the signed-in cart only when the
        // server-side cart is still empty.
        const localCart = readLocalCart();
        if (localCart.length && !(state.trippersCart || []).length) {
          state.trippersCart = localCart;
          try {
            const result = await window.TrippersAPI.putState(CART_KEY, localCart, version);
            version = Number(result.version) || version;
            if (result.value !== undefined) state.trippersCart = clone(result.value);
          } catch { /* Keep the local cart for this page load. */ }
        }
        try { localStorage.removeItem(CART_KEY); } catch { /* Storage may be unavailable. */ }
      } else {
        state = {};
        version = 0;
        try {
          const catalog = await window.TrippersAPI.catalog();
          state.trippersProducts = catalog.products || [];
          state.trippersSettings = catalog.defaults || {};
          state.trippersOrders = [];
        } catch { state = { trippersProducts: [], trippersSettings: {}, trippersOrders: [] }; }
        state.trippersCart = readLocalCart();
      }
      return user;
    })().catch((error) => { readyPromise = null; throw error; });
    return readyPromise;
  }

  async function refresh() {
    readyPromise = null;
    readyUserId = undefined;
    return ready(user);
  }

  async function flush() {
    for (const [key, timer] of [...pending]) {
      window.clearTimeout(timer);
      pending.delete(key);
      await push(key, clone(state[key]));
    }
  }

  function products() { return Array.isArray(state.trippersProducts) ? clone(state.trippersProducts) : []; }
  function inventory() { return clone(state.trippersAdminInventory || {}); }

  // ---- Public cache API ----
  window.TrippersData = {
    ready, refresh, flush, get, set, replace, products, inventory,
    orders: () => get("trippersOrders", []),
    attendance: () => get("trippersAttendance", []),
    inventoryHistory: () => get("trippersInventoryHistory", []),
    settings: () => get("trippersSettings", {}),
    getUser: () => user,
    getVersion: () => version
  };
})();
