(function () {
  "use strict";

  const MIRROR_KEY = "trippersDataMirrorV2";
  let state = {};
  let version = 0;
  let user = null;
  let readyPromise = null;
  let readyUserId = null;
  const pending = new Map();

  try {
    state = JSON.parse(window.localStorage.getItem(MIRROR_KEY) || "{}") || {};
  } catch {
    state = {};
  }

  function clone(value) {
    if (value === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(value)); } catch { return value; }
  }

  function persistMirror() {
    try { window.localStorage.setItem(MIRROR_KEY, JSON.stringify(state)); } catch { /* Storage may be unavailable. */ }
  }

  async function push(key, value) {
    if (!user) return;
    try {
      const result = await window.TrippersAPI.putState(key, value, version);
      version = result.version;
      if (result.value !== undefined) state[key] = clone(result.value);
      persistMirror();
    } catch (error) {
      if (error.status === 409 && error.data?.state) {
        version = error.data.version;
        state = error.data.state;
        persistMirror();
        window.dispatchEvent(new CustomEvent("trippers:conflict", { detail: error.data }));
      }
      throw error;
    }
  }

  function set(key, value) {
    state[key] = clone(value);
    persistMirror();
    if (!user) return true;
    if (pending.has(key)) window.clearTimeout(pending.get(key).timer);
    const timer = window.setTimeout(() => {
      pending.delete(key);
      push(key, clone(state[key])).catch(() => { /* UI keeps the optimistic value. */ });
    }, 140);
    pending.set(key, { timer });
    return true;
  }

  function get(key, fallback) {
    const value = state[key];
    return value === undefined || value === null ? fallback : clone(value);
  }

  function readMirror() {
    try {
      return JSON.parse(window.localStorage.getItem(MIRROR_KEY) || "{}") || {};
    } catch {
      return {};
    }
  }

  async function ready(currentUser) {
    const requestedId = currentUser === undefined ? undefined : (currentUser?.id || null);
    if (readyPromise && (requestedId === undefined || readyUserId === requestedId)) return readyPromise;
    readyUserId = requestedId ?? null;
    readyPromise = (async () => {
      const me = currentUser === undefined ? await window.TrippersAPI.me() : { user: currentUser };
      user = me.user || null;
      if (user) {
        const snapshot = await window.TrippersAPI.getState();
        state = snapshot.state || {};
        version = Number(snapshot.version) || 0;
        user = snapshot.user || user;
      } else {
        state = readMirror();
        version = 0;
      }
      persistMirror();
      return user;
    })();
    return readyPromise;
  }

  async function refresh() {
    readyPromise = null;
    readyUserId = null;
    return ready(user);
  }

  async function flush() {
    for (const [key, item] of [...pending.entries()]) {
      window.clearTimeout(item.timer);
      pending.delete(key);
      await push(key, clone(state[key]));
    }
  }

  function products() {
    const stored = get("trippersProducts", null);
    return Array.isArray(stored) && stored.length ? stored : window.TrippersCatalog.clone(window.TrippersCatalog.products);
  }

  function inventory() {
    const stored = get("trippersAdminInventory", null);
    if (stored && typeof stored === "object") return stored;
    return Object.fromEntries(products().map((product) => [product.id, Number(product.stock) || 0]));
  }

  window.TrippersData = {
    ready,
    refresh,
    flush,
    get,
    set,
    products,
    inventory,
    orders: () => get("trippersOrders", []),
    attendance: () => get("trippersAttendance", []),
    inventoryHistory: () => get("trippersInventoryHistory", []),
    settings: () => get("trippersSettings", {}),
    getUser: () => user,
    getVersion: () => version
  };
})();
