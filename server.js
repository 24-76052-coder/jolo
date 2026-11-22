const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = __dirname;
const dataDir = path.join(root, "data");
const dataFile = path.join(dataDir, "store.js");
const catalogSource = require(path.join(root, "shared", "js", "catalog.js"));
const port = Number(process.env.PORT) || 4173;

const SESSION_TTL = 12 * 60 * 60 * 1000;
const REMEMBER_TTL = 30 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE = "trippers_session";
const CSRF_COOKIE = "trippers_csrf";
const ROLES = ["admin", "cashier"];
const PORTALS = { admin: "admin", cashier: "cashier" };

const STATUS_FLOW = ["New", "Confirmed", "Preparing", "Ready for Pickup", "Out for Delivery", "Delivered"];
const ALL_STATUSES = [...STATUS_FLOW, "Completed", "Cancelled"];
const TERMINAL_STATUSES = new Set(["Delivered", "Completed", "Cancelled"]);

const SHARED_STATE_KEYS = new Set([
  "trippersProducts",
  "trippersAdminInventory",
  "trippersProductStatus",
  "trippersOrders",
  "trippersAttendance",
  "trippersInventoryHistory",
  "trippersSettings"
]);
const USER_STATE_KEYS = new Set([
  "trippersCart",
  "trippersLastOrder",
  "trippersCustomerName",
  "trippersLoyaltyEmail"
]);
const ALLOWED_STATE_KEYS = new Set([...SHARED_STATE_KEYS, ...USER_STATE_KEYS]);

const PAGE_ROUTES = new Map([
  ["/", "/website/index.html"],
  ["/admin", "/admin/login.html"],
  ["/admin/", "/admin/login.html"],
  ["/cashier", "/cashier/login.html"],
  ["/cashier/", "/cashier/login.html"]
]);

const PROTECTED_PREFIXES = [
  { prefix: "/admin/", role: "admin", login: "/admin/login.html" },
  { prefix: "/cashier/", role: "cashier", login: "/cashier/login.html" }
];

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

const loginAttempts = new Map();
const startedAt = Date.now();

function now() {
  return new Date().toISOString();
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString("hex");
}

function verifyPassword(user, password) {
  try {
    const candidate = Buffer.from(hashPassword(password || "", user.passwordSalt), "hex");
    const stored = Buffer.from(user.passwordHash, "hex");
    return stored.length === candidate.length && crypto.timingSafeEqual(stored, candidate);
  } catch {
    return false;
  }
}

function makeUser({ name, username, email, password, role, avatar }) {
  const salt = crypto.randomBytes(16).toString("hex");
  const normalizedEmail = normalizeEmail(email);
  return {
    id: `usr_${crypto.randomBytes(6).toString("hex")}`,
    name: String(name || "").trim() || "Trippers User",
    username: String(username || normalizedEmail.split("@")[0] || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "") || `user${Date.now().toString().slice(-5)}`,
    email: normalizedEmail,
    passwordSalt: salt,
    passwordHash: hashPassword(password, salt),
    role: ROLES.includes(role) ? role : "cashier",
    status: "Active",
    avatar: avatar || "",
    phone: "",
    createdAt: now(),
    lastLogin: null
  };
}

function defaultStore() {
  return {
    version: 1,
    users: [
      makeUser({ name: "Trippers Admin", username: "admin", email: "admin@tripperscoffee.com", password: "admin123", role: "admin" }),
      makeUser({ name: "Trippers Cashier", username: "cashier", email: "cashier@tripperscoffee.com", password: "cashier123", role: "cashier" })
    ],
    sessions: {},
    state: {
      trippersProducts: catalogSource.clone(catalogSource.products),
      trippersAdminInventory: Object.fromEntries(catalogSource.products.map((product) => [product.id, Number(product.stock) || 0])),
      trippersProductStatus: Object.fromEntries(catalogSource.products.map((product) => [product.id, "Active"])),
      trippersOrders: [],
      trippersAttendance: [],
      trippersInventoryHistory: [],
      trippersSettings: catalogSource.clone(catalogSource.defaults)
    },
    auditLogs: [],
    settings: {
      storeName: "Trippers Coffee",
      supportEmail: "hello@tripperscoffee.com",
      deliveryFee: 60,
      taxRate: 0.08,
      maintenanceMode: false
    }
  };
}

function loadStore() {
  const base = defaultStore();
  let parsed = null;
  try {
    delete require.cache[require.resolve(dataFile)];
    parsed = require(dataFile);
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== "object") return base;

  const retiredEmails = new Set(["staff@tripperscoffee.com", "customer@tripperscoffee.com", "it@tripperscoffee.com"]);
  const users = (Array.isArray(parsed.users) ? parsed.users : [])
    .filter((user) => !retiredEmails.has(normalizeEmail(user.email)))
    .filter((user) => ROLES.includes(user.role))
    .map((user) => ({
      ...user,
      username: user.username || normalizeEmail(user.email).split("@")[0] || `user${String(user.id || "").slice(-4)}`,
      status: user.status === "Suspended" ? "Suspended" : "Active",
      avatar: user.avatar || "",
      phone: user.phone || ""
    }));

  if (!users.some((user) => normalizeEmail(user.email) === base.users[0].email)) users.unshift(base.users[0]);
  if (!users.some((user) => normalizeEmail(user.email) === base.users[1].email)) users.push(base.users[1]);

  const legacyState = parsed.state && typeof parsed.state === "object" ? parsed.state : {};
  const products = Array.isArray(legacyState.trippersProducts) && legacyState.trippersProducts.length
    ? legacyState.trippersProducts
    : base.state.trippersProducts;
  const inventory = { ...base.state.trippersAdminInventory, ...(legacyState.trippersAdminInventory || {}) };
  const status = { ...base.state.trippersProductStatus, ...(legacyState.trippersProductStatus || {}) };

  const merged = {
    ...base,
    ...parsed,
    version: Number(parsed.version) || 1,
    users,
    sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    settings: { ...base.settings, ...(parsed.settings || {}) },
    state: {
      ...base.state,
      ...legacyState,
      trippersProducts: products,
      trippersAdminInventory: inventory,
      trippersProductStatus: status,
      trippersOrders: Array.isArray(legacyState.trippersOrders) ? legacyState.trippersOrders : [],
      trippersAttendance: Array.isArray(legacyState.trippersAttendance) ? legacyState.trippersAttendance : [],
      trippersInventoryHistory: Array.isArray(legacyState.trippersInventoryHistory) ? legacyState.trippersInventoryHistory : [],
      trippersSettings: { ...base.state.trippersSettings, ...(legacyState.trippersSettings || {}) }
    }
  };

  for (const [token, session] of Object.entries(merged.sessions)) {
    if (!session || !session.expiresAt || Date.parse(session.expiresAt) < Date.now()) delete merged.sessions[token];
  }
  return merged;
}

let store = loadStore();

function saveStore() {
  fs.mkdirSync(dataDir, { recursive: true });
  const tempFile = `${dataFile}.tmp`;
  fs.writeFileSync(tempFile, `module.exports = ${JSON.stringify(store, null, 2)};\n`, "utf8");
  fs.renameSync(tempFile, dataFile);
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeIdentifier(value) {
  return String(value || "").trim().toLowerCase();
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, passwordSalt, ...safe } = user;
  return safe;
}

function audit(actor, action, target, detail) {
  store.auditLogs.unshift({
    id: `log_${crypto.randomBytes(5).toString("hex")}`,
    at: now(),
    actor: actor ? actor.email : "system",
    role: actor ? actor.role : "system",
    action,
    target: target || "",
    detail: detail || ""
  });
  if (store.auditLogs.length > 500) store.auditLogs.length = 500;
}

function sendJson(response, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
    ...extraHeaders
  });
  response.end(payload);
}

function sendError(response, status, message, extra) {
  sendJson(response, status, { error: message, ...(extra || {}) });
}

function parseCookies(request) {
  const cookies = {};
  const header = request.headers.cookie || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

function cookieHeader(name, value, maxAge, httpOnly) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${httpOnly ? "; HttpOnly" : ""}`;
}

function createSession(user, remember) {
  const token = crypto.randomBytes(32).toString("hex");
  const csrf = crypto.randomBytes(16).toString("hex");
  const ttl = remember ? REMEMBER_TTL : SESSION_TTL;
  store.sessions[token] = {
    userId: user.id,
    csrf,
    createdAt: now(),
    expiresAt: new Date(Date.now() + ttl).toISOString()
  };
  return { token, csrf, ttl };
}

function sessionCookies(session) {
  const maxAge = Math.floor(session.ttl / 1000);
  return [
    cookieHeader(SESSION_COOKIE, session.token, maxAge, true),
    cookieHeader(CSRF_COOKIE, session.csrf, maxAge, false)
  ];
}

function clearSessionCookies(response) {
  response.setHeader("Set-Cookie", [
    cookieHeader(SESSION_COOKIE, "", 0, true),
    cookieHeader(CSRF_COOKIE, "", 0, false)
  ]);
}

function ensureGuestCsrf(request, response) {
  const cookies = parseCookies(request);
  if (cookies[CSRF_COOKIE]) return cookies[CSRF_COOKIE];
  const csrf = crypto.randomBytes(16).toString("hex");
  response.setHeader("Set-Cookie", cookieHeader(CSRF_COOKIE, csrf, Math.floor(REMEMBER_TTL / 1000), false));
  return csrf;
}

function requestUser(request) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const session = store.sessions[token];
  if (!session || Date.parse(session.expiresAt) < Date.now()) return null;
  const user = store.users.find((item) => item.id === session.userId);
  if (!user || user.status !== "Active") return null;
  return { user, session, token };
}

function requireAuth(request, response, roles) {
  const context = requestUser(request);
  if (!context) {
    sendError(response, 401, "Please sign in to continue.");
    return null;
  }
  if (roles && !roles.includes(context.user.role)) {
    sendError(response, 403, "Your role does not have access to this resource.");
    return null;
  }
  if (store.settings.maintenanceMode && !["GET", "HEAD"].includes(request.method) && context.user.role !== "admin") {
    sendError(response, 503, "The system is in maintenance mode. Please try again shortly.");
    return null;
  }
  return context;
}

function requireCsrf(request, response, context, fallbackToken) {
  const supplied = String(request.headers["x-csrf-token"] || "");
  const expected = context ? context.session.csrf : (parseCookies(request)[CSRF_COOKIE] || fallbackToken);
  if (!supplied || !expected || supplied.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    sendError(response, 403, "Invalid security token. Please refresh the page.");
    return false;
  }
  return true;
}

async function readBody(request) {
  let raw = "";
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 1024 * 1024) throw new Error("Request body is too large.");
  }
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid request body.");
  return parsed;
}

function isUserScopedKey(key, user) {
  return USER_STATE_KEYS.has(key) && key.endsWith(`::${user.id}`);
}

function nextOrderId() {
  const numbers = store.state.trippersOrders
    .map((order) => Number.parseInt(String(order.id || "").replace(/\D/g, ""), 10))
    .filter(Number.isFinite);
  return `#${Math.max(1041, ...numbers) + 1}`;
}

function findUser(identifier) {
  const value = normalizeIdentifier(identifier);
  if (!value) return null;
  return store.users.find((user) =>
    normalizeIdentifier(user.username) === value || normalizeEmail(user.email) === value) || null;
}

function validStatusTransition(from, to) {
  if (from === to) return true;
  const fromIndex = STATUS_FLOW.indexOf(from);
  const toIndex = STATUS_FLOW.indexOf(to);
  if (to === "Cancelled") return fromIndex >= 0 && fromIndex <= 2;
  if (to === "Completed") return fromIndex >= 0;
  if (fromIndex < 0 || toIndex < 0) return false;
  return true;
}

function catalogProducts() {
  const products = Array.isArray(store.state.trippersProducts) ? store.state.trippersProducts : [];
  const inventory = store.state.trippersAdminInventory || {};
  const statuses = store.state.trippersProductStatus || {};
  return products.map((product) => {
    const stock = Number(Object.prototype.hasOwnProperty.call(inventory, product.id) ? inventory[product.id] : product.stock);
    const status = statuses[product.id] || "Active";
    return {
      ...product,
      stock: Number.isFinite(stock) ? Math.max(0, stock) : 0,
      available: status !== "Archived" && product.available !== false && (Number.isFinite(stock) ? stock > 0 : false),
      status
    };
  });
}

function scopedStateFor(user) {
  const state = {};
  for (const key of SHARED_STATE_KEYS) state[key] = store.state[key];
  if (user.role === "cashier") {
    state.trippersAttendance = (state.trippersAttendance || []).filter((entry) => entry.userId === user.id);
    state.trippersInventoryHistory = [];
    state.trippersSettings = { currency: store.state.trippersSettings.currency, taxRate: store.state.trippersSettings.taxRate };
  }
  for (const key of USER_STATE_KEYS) {
    const scopedKey = `${key}::${user.id}`;
    if (scopedKey in store.state) state[scopedKey] = store.state[scopedKey];
  }
  return state;
}

function sanitizeOrders(value, user, current) {
  const incoming = Array.isArray(value) ? value : [];
  const existingById = new Map(current.map((order) => [order.id, order]));
  return incoming.map((order) => {
    const existing = existingById.get(order.id);
    if (!existing) return null;
    if (user.role === "cashier" && existing.cashierId && existing.cashierId !== user.id) {
      return { ...existing, status: order.status === existing.status ? order.status : existing.status };
    }
    return {
      ...existing,
      status: ALL_STATUSES.includes(order.status) ? order.status : existing.status,
      statusUpdatedAt: order.status !== existing.status ? now() : existing.statusUpdatedAt,
      statusUpdatedBy: order.status !== existing.status ? user.name : existing.statusUpdatedBy
    };
  }).filter(Boolean);
}

function systemOverview() {
  const orders = store.state.trippersOrders;
  const today = new Date().toISOString().slice(0, 10);
  const todayOrders = orders.filter((order) => String(order.createdAt || "").slice(0, 10) === today);
  const revenue = orders
    .filter((order) => !TERMINAL_STATUSES.has(order.status) || order.status === "Delivered" || order.status === "Completed")
    .reduce((sum, order) => sum + (Number(order.total) || 0), 0);
  let storeSize = 0;
  try { storeSize = fs.statSync(dataFile).size; } catch { storeSize = 0; }
  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    nodeVersion: process.version,
    platform: process.platform,
    memoryUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    storeSizeKb: Math.round(storeSize / 1024),
    version: store.version,
    maintenanceMode: Boolean(store.settings.maintenanceMode),
    counts: {
      users: store.users.length,
      admins: store.users.filter((user) => user.role === "admin").length,
      cashiers: store.users.filter((user) => user.role === "cashier").length,
      activeSessions: Object.keys(store.sessions).length,
      orders: orders.length,
      ordersToday: todayOrders.length,
      revenue: Math.round(revenue * 100) / 100,
      auditLogs: store.auditLogs.length
    }
  };
}

function recordInventory(productId, quantity, type, reason, actor) {
  const product = store.state.trippersProducts.find((item) => item.id === productId);
  store.state.trippersInventoryHistory.unshift({
    id: `inv_${crypto.randomBytes(5).toString("hex")}`,
    at: now(),
    productId,
    productName: product ? product.name : productId,
    type,
    quantity: Number(quantity) || 0,
    reason: reason || "",
    actor: actor ? actor.name : "system"
  });
  if (store.state.trippersInventoryHistory.length > 500) store.state.trippersInventoryHistory.length = 500;
}

function handleApi(request, response, pathname) {
  const method = request.method || "GET";

  if (pathname === "/api/health" && method === "GET") {
    ensureGuestCsrf(request, response);
    sendJson(response, 200, { ok: true, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
    return;
  }

  if (pathname === "/api/catalog" && method === "GET") {
    ensureGuestCsrf(request, response);
    sendJson(response, 200, {
      products: catalogProducts(),
      categories: catalogSource.categories,
      defaults: { ...catalogSource.defaults, ...(store.state.trippersSettings || {}) },
      storeName: store.settings.storeName
    });
    return;
  }

  if (pathname === "/api/auth/login" && method === "POST") {
    readBody(request).then((body) => {
      const ip = request.socket.remoteAddress || "unknown";
      const attempt = loginAttempts.get(ip);
      if (attempt && attempt.until > Date.now() && attempt.count >= 5) {
        sendError(response, 429, "Too many sign-in attempts. Try again in a few minutes.");
        return;
      }
      const identifier = body.identifier || body.email || body.username;
      const user = findUser(identifier);
      const passwordOk = user && verifyPassword(user, body.password);
      const portal = String(body.portal || "");
      const portalOk = user && (!portal || PORTALS[portal] === user.role);

      if (!passwordOk || user.status !== "Active" || !portalOk) {
        const next = attempt && attempt.until > Date.now() ? { count: attempt.count + 1, until: attempt.until } : { count: 1, until: Date.now() + 10 * 60 * 1000 };
        loginAttempts.set(ip, next);
        if (passwordOk && !portalOk) {
          sendError(response, 403, `This account belongs to the ${user.role === "admin" ? "Admin" : "Cashier"} portal.`);
        } else if (user && user.status !== "Active") {
          sendError(response, 403, "This account is inactive. Ask your admin for help.");
        } else {
          sendError(response, 401, "Incorrect username or password.");
        }
        return;
      }

      loginAttempts.delete(ip);
      const session = createSession(user, Boolean(body.remember));
      user.lastLogin = now();
      audit(user, "auth.login", user.email, `${user.role} signed in`);
      saveStore();
      response.setHeader("Set-Cookie", sessionCookies(session));
      sendJson(response, 200, { user: publicUser(user) });
    }).catch(() => sendError(response, 400, "Invalid sign-in request."));
    return;
  }

  if (pathname === "/api/auth/forgot" && method === "POST") {
    readBody(request).then((body) => {
      const portal = String(body.portal || "");
      const identifier = normalizeIdentifier(body.identifier || body.email);
      const user = findUser(identifier);
      audit(null, "auth.forgot", identifier, `${portal || "unknown"} portal recovery request`);
      saveStore();
      if (user && (!portal || PORTALS[portal] === user.role)) {
        const demoPassword = user.role === "admin" ? "admin123" : "cashier123";
        sendJson(response, 200, {
          ok: true,
          message: `For this demo, the ${user.role} password is ${demoPassword}. Please change it in Settings after signing in.`
        });
      } else {
        sendJson(response, 200, { ok: true, message: "If that account exists, recovery instructions have been prepared. Contact your admin if you need access." });
      }
    }).catch(() => sendError(response, 400, "Invalid recovery request."));
    return;
  }

  if (pathname === "/api/auth/me" && method === "GET") {
    const context = requestUser(request);
    sendJson(response, 200, { user: publicUser(context?.user), maintenanceMode: Boolean(store.settings.maintenanceMode) });
    return;
  }

  if (pathname === "/api/auth/logout" && method === "POST") {
    const context = requestUser(request);
    if (context && !requireCsrf(request, response, context)) return;
    if (context) {
      delete store.sessions[context.token];
      audit(context.user, "auth.logout", context.user.email, "Signed out");
      saveStore();
    }
    clearSessionCookies(response);
    sendJson(response, 200, { ok: true });
    return;
  }

  if (pathname === "/api/profile" && method === "PATCH") {
    const context = requireAuth(request, response, ROLES);
    if (!context || !requireCsrf(request, response, context)) return;
    readBody(request).then((body) => {
      const user = context.user;
      const email = normalizeEmail(body.email || user.email);
      if (email !== user.email && store.users.some((item) => item.email === email)) {
        sendError(response, 409, "That email is already in use.");
        return;
      }
      if (body.password) {
        if (String(body.password).length < 6) {
          sendError(response, 400, "New passwords must be at least 6 characters.");
          return;
        }
        if (!verifyPassword(user, body.currentPassword)) {
          sendError(response, 403, "Your current password is incorrect.");
          return;
        }
        const salt = crypto.randomBytes(16).toString("hex");
        user.passwordSalt = salt;
        user.passwordHash = hashPassword(body.password, salt);
      }
      user.name = String(body.name || user.name).trim().slice(0, 80) || user.name;
      user.email = email;
      if (body.avatar !== undefined) user.avatar = String(body.avatar).slice(0, 400);
      if (body.phone !== undefined) user.phone = String(body.phone).slice(0, 40);
      audit(user, "profile.update", user.email, "Profile updated");
      saveStore();
      sendJson(response, 200, { user: publicUser(user) });
    }).catch(() => sendError(response, 400, "Invalid profile update."));
    return;
  }

  if (pathname === "/api/users" && method === "GET") {
    const context = requireAuth(request, response, ["admin"]);
    if (!context) return;
    sendJson(response, 200, { users: store.users.map(publicUser) });
    return;
  }

  if (pathname === "/api/users" && method === "POST") {
    const context = requireAuth(request, response, ["admin"]);
    if (!context || !requireCsrf(request, response, context)) return;
    readBody(request).then((body) => {
      const name = String(body.name || "").trim();
      const email = normalizeEmail(body.email);
      const username = String(body.username || email.split("@")[0] || "").trim().toLowerCase();
      const password = String(body.password || "");
      const role = ROLES.includes(body.role) ? body.role : "cashier";
      if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 6) {
        sendError(response, 400, "Provide a name, valid email, and a password of at least 6 characters.");
        return;
      }
      if (store.users.some((user) => user.email === email || normalizeIdentifier(user.username) === username)) {
        sendError(response, 409, "That email or username is already in use.");
        return;
      }
      const user = makeUser({ name, username, email, password, role, avatar: body.avatar });
      store.users.push(user);
      audit(context.user, "users.create", email, `Created ${role} account`);
      saveStore();
      sendJson(response, 201, { user: publicUser(user) });
    }).catch(() => sendError(response, 400, "Invalid user request."));
    return;
  }

  const userMatch = pathname.match(/^\/api\/users\/([\w-]+)$/);
  if (userMatch && (method === "PATCH" || method === "DELETE")) {
    const context = requireAuth(request, response, ["admin"]);
    if (!context || !requireCsrf(request, response, context)) return;
    const target = store.users.find((user) => user.id === userMatch[1]);
    if (!target) {
      sendError(response, 404, "Account not found.");
      return;
    }
    if (method === "DELETE") {
      if (target.id === context.user.id) {
        sendError(response, 400, "You cannot delete your own account.");
        return;
      }
      if (target.role === "admin" && store.users.filter((user) => user.role === "admin" && user.status === "Active").length <= 1) {
        sendError(response, 400, "At least one active admin must remain.");
        return;
      }
      store.users = store.users.filter((user) => user.id !== target.id);
      for (const [token, session] of Object.entries(store.sessions)) {
        if (session.userId === target.id) delete store.sessions[token];
      }
      audit(context.user, "users.delete", target.email, `Deleted ${target.role} account`);
      saveStore();
      sendJson(response, 200, { ok: true });
      return;
    }
    readBody(request).then((body) => {
      const nextRole = ROLES.includes(body.role) ? body.role : target.role;
      const nextStatus = ["Active", "Suspended"].includes(body.status) ? body.status : target.status;
      if (target.id === context.user.id && (nextRole !== "admin" || nextStatus !== "Active")) {
        sendError(response, 400, "You cannot change your own role or suspend yourself.");
        return;
      }
      if (target.role === "admin" && (nextRole !== "admin" || nextStatus !== "Active") &&
          store.users.filter((user) => user.role === "admin" && user.status === "Active").length <= 1) {
        sendError(response, 400, "At least one active admin must remain.");
        return;
      }
      const nextEmail = normalizeEmail(body.email || target.email);
      const nextUsername = String(body.username || target.username || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
      if (store.users.some((user) => user.id !== target.id && (user.email === nextEmail || normalizeIdentifier(user.username) === nextUsername))) {
        sendError(response, 409, "That email or username is already in use.");
        return;
      }
      const before = `${target.role}/${target.status}`;
      target.name = String(body.name || target.name).trim().slice(0, 80) || target.name;
      target.email = nextEmail;
      if (nextUsername) target.username = nextUsername;
      target.role = nextRole;
      target.status = nextStatus;
      if (body.password && String(body.password).length >= 6) {
        const salt = crypto.randomBytes(16).toString("hex");
        target.passwordSalt = salt;
        target.passwordHash = hashPassword(body.password, salt);
      }
      if (nextStatus === "Suspended") {
        for (const [token, session] of Object.entries(store.sessions)) {
          if (session.userId === target.id) delete store.sessions[token];
        }
      }
      audit(context.user, "users.update", target.email, `${before} → ${nextRole}/${nextStatus}`);
      saveStore();
      sendJson(response, 200, { user: publicUser(target) });
    }).catch(() => sendError(response, 400, "Invalid account update."));
    return;
  }

  if (pathname === "/api/state" && method === "GET") {
    const context = requireAuth(request, response, ROLES);
    if (!context) return;
    sendJson(response, 200, {
      version: store.version,
      user: publicUser(context.user),
      state: scopedStateFor(context.user)
    });
    return;
  }

  const stateMatch = pathname.match(/^\/api\/state\/([A-Za-z0-9_:-]+)$/);
  if (stateMatch && method === "PUT") {
    const context = requireAuth(request, response, ROLES);
    if (!context || !requireCsrf(request, response, context)) return;
    const key = decodeURIComponent(stateMatch[1]);
    const isCashier = context.user.role === "cashier";
    if (!isUserScopedKey(key, context.user) && !(ALLOWED_STATE_KEYS.has(key) && !isCashier)) {
      sendError(response, 403, "Your role cannot change this data.");
      return;
    }
    readBody(request).then((body) => {
      if (Number.isFinite(body.version) && body.version !== store.version) {
        sendError(response, 409, "Data changed in another session. Reload to continue.", {
          version: store.version,
          state: scopedStateFor(context.user)
        });
        return;
      }
      let value = body.value;
      if (key === "trippersOrders") {
        if (!Array.isArray(value)) {
          sendError(response, 400, "Orders must be a list.");
          return;
        }
        value = sanitizeOrders(value, context.user, store.state.trippersOrders);
      }
      if (key === "trippersProducts" && !Array.isArray(value)) {
        sendError(response, 400, "Products must be a list.");
        return;
      }
      if ((key === "trippersAdminInventory" || key === "trippersProductStatus") &&
          (!value || typeof value !== "object" || Array.isArray(value))) {
        sendError(response, 400, `${key} must be an object.`);
        return;
      }
      store.state[key] = value;
      store.version += 1;
      audit(context.user, "state.update", key, `Updated ${Array.isArray(value) ? `${value.length} records` : "value"}`);
      saveStore();
      sendJson(response, 200, { version: store.version, value });
    }).catch(() => sendError(response, 400, "Invalid state payload."));
    return;
  }

  if (pathname === "/api/orders" && method === "POST") {
    const context = requestUser(request);
    const guestCsrf = context ? null : ensureGuestCsrf(request, response);
    const isStaff = context && ["admin", "cashier"].includes(context.user.role);
    if (!requireCsrf(request, response, context, guestCsrf)) return;
    readBody(request).then((body) => {
      const channel = body.channel === "pos" ? "pos" : "online";
      if (channel === "pos" && !isStaff) {
        sendError(response, 403, "Only staff can create in-store orders.");
        return;
      }
      const items = Array.isArray(body.items) ? body.items : [];
      if (!items.length || items.length > 100) {
        sendError(response, 400, "Add at least one item to the order.");
        return;
      }
      const cleanItems = items.map((item) => {
        const quantity = Math.max(1, Math.min(99, Math.round(Number(item.quantity) || 1)));
        const price = Math.max(0, Math.round((Number(item.price) || 0) * 100) / 100);
        return {
          id: String(item.id || ""),
          name: String(item.name || "Menu item").slice(0, 120),
          quantity,
          price,
          options: item.options && typeof item.options === "object" ? item.options : {},
          notes: String(item.notes || "").slice(0, 200)
        };
      });
      const subtotal = Math.round(cleanItems.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
      const tax = Math.max(0, Math.round((Number(body.tax) || 0) * 100) / 100);
      const deliveryFee = Math.max(0, Math.round((Number(body.deliveryFee) || 0) * 100) / 100);
      const total = Math.round((subtotal + tax + deliveryFee) * 100) / 100;
      const status = channel === "pos" && ALL_STATUSES.includes(body.status) ? body.status : (channel === "pos" ? "Preparing" : "New");
      const customer = String(body.customer || "").trim().slice(0, 120) || "Walk-in guest";

      const order = {
        ...body,
        id: nextOrderId(),
        createdAt: now(),
        status,
        channel,
        customer,
        customerEmail: normalizeEmail(body.customerEmail || (context && channel === "online" ? context.user.email : "")),
        items: cleanItems,
        subtotal,
        tax,
        deliveryFee,
        total,
        placedBy: context ? context.user.name : customer,
        cashierId: isStaff ? context.user.id : null,
        payment: String(body.payment || body.paymentMethod || (channel === "pos" ? "Counter" : "Pay at Pickup")).slice(0, 60)
      };

      store.state.trippersOrders.unshift(order);
      const inventory = store.state.trippersAdminInventory || {};
      for (const item of cleanItems) {
        if (Object.prototype.hasOwnProperty.call(inventory, item.id)) {
          const before = Math.max(0, Number(inventory[item.id]) || 0);
          const after = Math.max(0, before - item.quantity);
          inventory[item.id] = after;
          recordInventory(item.id, -item.quantity, "sale", `${order.id} · ${customer}`, context?.user);
        }
      }
      store.state.trippersAdminInventory = inventory;
      store.version += 1;
      audit(context?.user, "order.create", order.id, `${channel} order placed · ₱${total.toFixed(2)}`);
      saveStore();
      sendJson(response, 201, { order, version: store.version });
    }).catch(() => sendError(response, 400, "Invalid order payload."));
    return;
  }

  const orderMatch = pathname.match(/^\/api\/orders\/(#[A-Za-z0-9-]+)$/);
  if (orderMatch && method === "PATCH") {
    const context = requireAuth(request, response, ["admin", "cashier"]);
    if (!context || !requireCsrf(request, response, context)) return;
    const id = decodeURIComponent(orderMatch[1]);
    const order = store.state.trippersOrders.find((item) => item.id === id);
    if (!order) {
      sendError(response, 404, "Order not found.");
      return;
    }
    readBody(request).then((body) => {
      const status = String(body.status || "");
      if (!ALL_STATUSES.includes(status)) {
        sendError(response, 400, "Unknown order status.");
        return;
      }
      if (!validStatusTransition(order.status, status)) {
        sendError(response, 409, `Cannot move an order from ${order.status} to ${status}.`);
        return;
      }
      const previous = order.status;
      order.status = status;
      order.statusUpdatedAt = now();
      order.statusUpdatedBy = context.user.name;
      store.version += 1;
      audit(context.user, "order.status", id, `${previous} → ${status}`);
      saveStore();
      sendJson(response, 200, { order, version: store.version });
    }).catch(() => sendError(response, 400, "Invalid status update."));
    return;
  }

  if (pathname === "/api/attendance" && method === "GET") {
    const context = requireAuth(request, response, ROLES);
    if (!context) return;
    const records = store.state.trippersAttendance || [];
    sendJson(response, 200, {
      records: context.user.role === "admin" ? records : records.filter((entry) => entry.userId === context.user.id)
    });
    return;
  }

  if (pathname === "/api/attendance" && method === "POST") {
    const context = requireAuth(request, response, ROLES);
    if (!context || !requireCsrf(request, response, context)) return;
    readBody(request).then((body) => {
      const action = String(body.action || "");
      if (!["in", "out"].includes(action)) {
        sendError(response, 400, "Unknown attendance action.");
        return;
      }
      const date = now().slice(0, 10);
      let record = (store.state.trippersAttendance || []).find((entry) => entry.userId === context.user.id && entry.date === date);
      const at = now();
      if (action === "in") {
        if (record && record.timeIn) {
          sendError(response, 409, "You are already timed in for today.");
          return;
        }
        if (!record) {
          record = {
            id: `att_${crypto.randomBytes(5).toString("hex")}`,
            userId: context.user.id,
            userName: context.user.name,
            role: context.user.role,
            date,
            timeIn: at,
            timeOut: null
          };
          store.state.trippersAttendance.unshift(record);
        } else {
          record.timeIn = at;
        }
        const hour = new Date(at).getHours();
        record.status = hour >= 9 ? "Late" : "On time";
      } else {
        if (!record || !record.timeIn) {
          sendError(response, 409, "Time in first before timing out.");
          return;
        }
        if (record.timeOut) {
          sendError(response, 409, "You are already timed out for today.");
          return;
        }
        record.timeOut = at;
      }
      audit(context.user, "attendance", date, `Timed ${action}`);
      store.version += 1;
      saveStore();
      sendJson(response, 200, { record, version: store.version });
    }).catch(() => sendError(response, 400, "Invalid attendance request."));
    return;
  }

  if (pathname === "/api/audit" && method === "GET") {
    const context = requireAuth(request, response, ["admin"]);
    if (!context) return;
    sendJson(response, 200, { logs: store.auditLogs.slice(0, 200) });
    return;
  }

  if (pathname === "/api/system/overview" && method === "GET") {
    const context = requireAuth(request, response, ["admin"]);
    if (!context) return;
    sendJson(response, 200, systemOverview());
    return;
  }

  if (pathname === "/api/settings" && method === "GET") {
    const context = requireAuth(request, response, ["admin"]);
    if (!context) return;
    sendJson(response, 200, { settings: store.settings });
    return;
  }

  if (pathname === "/api/settings" && method === "PATCH") {
    const context = requireAuth(request, response, ["admin"]);
    if (!context || !requireCsrf(request, response, context)) return;
    readBody(request).then((body) => {
      store.settings.storeName = String(body.storeName || store.settings.storeName).slice(0, 80);
      store.settings.supportEmail = String(body.supportEmail || store.settings.supportEmail).slice(0, 120);
      store.settings.deliveryFee = Math.max(0, Number(body.deliveryFee) || 0);
      store.settings.taxRate = Math.max(0, Math.min(1, Number(body.taxRate) || 0));
      store.settings.maintenanceMode = Boolean(body.maintenanceMode);
      store.state.trippersSettings.deliveryFee = store.settings.deliveryFee;
      store.state.trippersSettings.taxRate = store.settings.taxRate;
      audit(context.user, "settings.update", "platform", store.settings.maintenanceMode ? "Maintenance enabled" : "Settings updated");
      saveStore();
      sendJson(response, 200, { settings: store.settings });
    }).catch(() => sendError(response, 400, "Invalid settings payload."));
    return;
  }

  sendError(response, 404, "API endpoint not found.");
}

function pageGuard(pathname) {
  for (const rule of PROTECTED_PREFIXES) {
    if (!pathname.startsWith(rule.prefix) || !pathname.endsWith(".html")) continue;
    if (pathname.endsWith("/login.html")) return null;
    return rule;
  }
  return null;
}

function redirect(response, location) {
  response.writeHead(302, { Location: location, "Cache-Control": "no-store" });
  response.end();
}

function methodIsReadonly(method) {
  return method === "GET" || method === "HEAD";
}

function serveStatic(request, response, pathname) {
  if (!methodIsReadonly(request.method)) {
    sendError(response, 405, "Method not allowed.");
    return;
  }

  const guard = pageGuard(pathname);
  if (guard) {
    const context = requestUser(request);
    if (!context || context.user.role !== guard.role) {
      const next = encodeURIComponent(pathname + (request.url.includes("?") ? `?${request.url.split("?")[1]}` : ""));
      redirect(response, `${guard.login}?next=${next}${context && context.user.role !== guard.role ? "&error=forbidden" : ""}`);
      return;
    }
  }

  let resolvedPath = PAGE_ROUTES.get(pathname) || pathname;
  const normalized = path.normalize(resolvedPath).replace(/^([/\\])+/, "");
  if (normalized.split(/[/\\]/)[0] === "data" || normalized.startsWith(".")) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }
  const filePath = path.resolve(root, normalized);
  if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }
  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    fs.createReadStream(filePath).pipe(response);
  });
}

const server = http.createServer((request, response) => {
  let pathname;
  try {
    const parsed = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    response.writeHead(400);
    response.end("Bad request");
    return;
  }
  if (pathname.startsWith("/api/")) {
    handleApi(request, response, pathname);
    return;
  }
  serveStatic(request, response, pathname);
});

saveStore();
server.listen(port, "127.0.0.1", () => {
  console.log(`Trippers Coffee is running at http://localhost:${port}`);
  console.log("Website: /  Admin: /admin/login.html  Cashier: /cashier/login.html");
  console.log("Demo accounts: admin@tripperscoffee.com / admin123 · cashier@tripperscoffee.com / cashier123");
  console.log("Press Ctrl+C to stop the server.");
});
