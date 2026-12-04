/* Trippers Coffee - Admin Activity Logs: filters, pagination, and CSV export.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const esc = (value) => C().escape(value);

  let logs = [];
  let users = [];
  let actions = [];
  let search = "";
  let action = "all";
  let userId = "all";
  let fromDate = "";
  let toDate = "";
  let selected = null;

  window.TrippersPage.start({
    portal: "admin",
    page: "activity-logs",
    title: "Activity Logs",
    init: async () => {
      await load();
      renderFilters();
      render();
      bind();
    }
  });

  async function load() {
    try {
      const first = await window.TrippersAPI.getAudit({ limit: 500, offset: 0 });
      logs = (first.logs || []).slice();
      actions = (first.actions || []).slice();
      for (let offset = 500; offset <= 10000; offset += 500) {
        const batch = await window.TrippersAPI.getAudit({ limit: 500, offset });
        const rows = batch.logs || [];
        logs.push(...rows);
        if (rows.length < 500) break;
      }
      logs.sort((a, b) => timestamp(b.at) - timestamp(a.at));
    } catch (error) {
      logs = [];
      actions = [];
      U().toast(error.message || "Could not load the activity log.", "error");
    }
    try {
      const result = await window.TrippersAPI.getUsers();
      users = result.users || [];
    } catch (error) {
      users = [];
      U().toast(error.message || "Could not load the user filter.", "error");
    }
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

  function actorOf(log) {
    if (log.actor) return String(log.actor);
    if (log.role) return C().roleLabels[log.role] || String(log.role);
    return "System";
  }

  function roleOf(log) {
    if (!log.role) return "System";
    return C().roleLabels[log.role] || String(log.role);
  }

  function haystack(log) {
    return `${actorOf(log)} ${roleOf(log)} ${log.action || ""} ${log.target || ""} ${log.detail || ""} ${log.id || ""} ${log.userId || ""}`.toLowerCase();
  }

  function renderFilters() {
    const actionSelect = document.querySelector("#log-action");
    const actionNames = [...new Set([...actions, ...logs.map((log) => log.action).filter(Boolean)])].sort();
    if (actionSelect) actionSelect.innerHTML = `<option value="all">All actions</option>${actionNames.map((value) => `<option value="${esc(value)}">${esc(value)}</option>`).join("")}`;
    const userSelect = document.querySelector("#log-user");
    if (userSelect) userSelect.innerHTML = `<option value="all">All users</option>${users.map((user) => `<option value="${esc(user.id)}">${esc(user.name || user.email || user.id)} · ${esc(C().roleLabels[user.role] || user.role || "User")}</option>`).join("")}`;
  }

  function visible() {
    return logs.filter((log) => {
      if (action !== "all" && log.action !== action) return false;
      if (userId !== "all" && String(log.userId || "") !== String(userId)) return false;
      const key = dayKey(log.at);
      if (fromDate && (!key || key < fromDate)) return false;
      if (toDate && (!key || key > toDate)) return false;
      if (search && !haystack(log).includes(search)) return false;
      return true;
    });
  }

  function render() {
    const today = dayKey(new Date());
    const actors = new Set(logs.map((log) => log.actor || log.role || log.userId || "system"));
    A().html("#log-summary", `
      <div class="manage-stat"><span>Total events</span><strong>${esc(String(logs.length))}</strong><small>Recorded audit entries</small></div>
      <div class="manage-stat"><span>Today</span><strong>${esc(String(logs.filter((log) => dayKey(log.at) === today).length))}</strong><small>Actions logged today</small></div>
      <div class="manage-stat"><span>Actors</span><strong>${esc(String(actors.size))}</strong><small>Users or system events</small></div>
      <div class="manage-stat"><span>Action types</span><strong>${esc(String(new Set(logs.map((log) => log.action).filter(Boolean)).size))}</strong><small>Distinct recorded actions</small></div>`);

    const list = visible();
    A().html("#log-rows", list.length ? list.map((log) => `
      <tr>
        <td>${esc(C().dateTime(log.at))}</td>
        <td><strong>${esc(actorOf(log))}</strong><br><small>${esc(roleOf(log))}</small></td>
        <td><span class="manage-pill">${esc(log.action || "—")}</span></td>
        <td>${esc(log.target || "—")}</td>
        <td>${esc(log.detail || "—")}</td>
        <td><div class="cell-actions"><button class="manage-button secondary small" type="button" data-log-view="${esc(log.id)}">View</button></div></td>
      </tr>`).join("") : `<tr><td colspan="6" class="manage-table-empty">No activity matches these filters.</td></tr>`);
    A().text("#log-count", `${list.length} of ${logs.length} events`);
  }

  function openDetails(id) {
    selected = logs.find((log) => log.id === id) || null;
    if (!selected) return;
    const log = selected;
    const user = users.find((item) => String(item.id) === String(log.userId));
    const body = document.querySelector("#log-detail-body");
    if (body) {
      body.innerHTML = `
        <p class="admin-kicker">AUDIT RECORD</p>
        <div class="manage-grid two">
          <div><p class="manage-hint">Log ID</p><strong>${esc(log.id || "—")}</strong></div>
          <div><p class="manage-hint">When</p><strong>${esc(C().dateTime(log.at))}</strong></div>
          <div><p class="manage-hint">Actor</p><strong>${esc(actorOf(log))}</strong></div>
          <div><p class="manage-hint">Role</p><strong>${esc(roleOf(log))}</strong></div>
          <div><p class="manage-hint">User ID</p><strong>${esc(log.userId || "—")}</strong></div>
          <div><p class="manage-hint">Action</p><span class="manage-pill">${esc(log.action || "—")}</span></div>
          <div><p class="manage-hint">Target</p><strong>${esc(log.target || "—")}</strong></div>
          <div><p class="manage-hint">Account status</p><strong>${esc(user?.status || "—")}</strong></div>
        </div>
        <p class="admin-kicker" style="margin-top:18px">DETAILS</p>
        <p class="manage-hint">${esc(log.detail || "No details were recorded for this event.")}</p>
        ${user ? `<p class="manage-hint" style="margin-top:12px">Matched account: ${esc(user.name || user.email || user.id)} · ${esc(user.email || "No email on file")}</p>` : ""}`;
    }
    U().openModal("log-detail-modal");
  }

  function clearFilters() {
    search = "";
    action = "all";
    userId = "all";
    fromDate = "";
    toDate = "";
    const searchInput = document.querySelector("#log-search");
    if (searchInput) searchInput.value = "";
    [["#log-action", "all"], ["#log-user", "all"], ["#log-from", ""], ["#log-to", ""]].forEach(([selector, value]) => {
      const input = document.querySelector(selector);
      if (input) input.value = value;
    });
    render();
  }

  function bind() {
    document.querySelector("#log-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#log-action")?.addEventListener("change", (event) => { action = event.target.value; render(); });
    document.querySelector("#log-user")?.addEventListener("change", (event) => { userId = event.target.value; render(); });
    document.querySelector("#log-from")?.addEventListener("change", (event) => { fromDate = event.target.value; render(); });
    document.querySelector("#log-to")?.addEventListener("change", (event) => { toDate = event.target.value; render(); });
    document.querySelector("#log-clear")?.addEventListener("click", clearFilters);
    document.querySelector("#log-rows")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-log-view]");
      if (button) openDetails(button.dataset.logView);
    });
    document.querySelectorAll("#log-detail-modal [data-modal-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("log-detail-modal")));
    document.querySelector("#log-detail-modal")?.addEventListener("click", (event) => {
      if (event.target.id === "log-detail-modal") U().closeModal("log-detail-modal");
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") U().closeModal("log-detail-modal");
    });
    document.querySelector("#export-logs")?.addEventListener("click", () => {
      const rows = [["Log ID", "When", "Actor", "Role", "User ID", "Action", "Target", "Details"]];
      visible().forEach((log) => rows.push([log.id, log.at, actorOf(log), roleOf(log), log.userId, log.action, log.target, log.detail]));
      U().downloadCsv("trippers-activity-logs.csv", rows);
      U().toast(`Exported ${rows.length - 1} event${rows.length === 2 ? "" : "s"}`);
    });
    window.addEventListener("trippers:search", (event) => {
      search = String(event.detail || "").trim().toLowerCase();
      const input = document.querySelector("#log-search");
      if (input) input.value = String(event.detail || "");
      render();
    });
  }
})();
