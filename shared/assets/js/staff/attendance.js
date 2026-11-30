/* Trippers Coffee - Staff clock in/out and personal attendance history.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const config = () => window.TrippersConfig;
  const data = () => window.TrippersData;
  const ui = () => window.TrippersUI;
  const escape = (value) => config().escape(value);

  let user = null;
  let records = [];

  window.TrippersPage.start({
    portal: "cashier",
    page: "attendance",
    title: "Attendance",
    init: async ({ user: currentUser }) => {
      user = currentUser;
      bindEvents();
      await load();
    }
  });

  function bindEvents() {
    document.querySelector("#attendance-in")?.addEventListener("click", () => record("in"));
    document.querySelector("#attendance-out")?.addEventListener("click", () => record("out"));
    document.querySelector("#attendance-refresh")?.addEventListener("click", () => load(true));
  }

  async function load(manual = false) {
    try {
      const result = await window.TrippersAPI.getAttendance();
      records = Array.isArray(result.records) ? result.records.filter((entry) => !user?.id || entry.userId === user.id) : [];
      render();
      if (manual) ui().toast("Attendance refreshed", "info");
    } catch (error) {
      ui().toast(error.message || "Could not load attendance", "error");
    }
  }

  async function record(action) {
    try {
      await window.TrippersAPI.attendanceAction(action);
      try { await data().refresh(); } catch { /* The API response already has the update. */ }
      await load();
      ui().toast(action === "in" ? "Clocked in for today" : "Clocked out for today");
    } catch (error) {
      ui().toast(error.message || "Could not update attendance", "error");
    }
  }

  function todayRecord() {
    const key = dateKey(new Date());
    return records.find((entry) => entry.date === key) || null;
  }

  function render() {
    const today = todayRecord();
    const label = document.querySelector("#attendance-today-label");
    if (label) label.textContent = new Intl.DateTimeFormat("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date());

    const status = today?.timeIn
      ? (today.timeOut ? (today.status || "Complete") : "On shift")
      : "Not timed in";
    setText("#attendance-time-in", today?.timeIn ? config().time(today.timeIn) : "—");
    setText("#attendance-time-out", today?.timeOut ? config().time(today.timeOut) : "—");
    setText("#attendance-hours", today?.timeIn && today?.timeOut ? `${hours(today.timeIn, today.timeOut).toFixed(2)} h` : "—");
    setText("#attendance-status", status);
    setBadge("#attendance-today-badge", status);

    const inButton = document.querySelector("#attendance-in");
    const outButton = document.querySelector("#attendance-out");
    if (inButton) inButton.disabled = Boolean(today?.timeIn);
    if (outButton) outButton.disabled = !today?.timeIn || Boolean(today?.timeOut);

    const onTime = records.filter((entry) => entry.status === "On time").length;
    const late = records.filter((entry) => entry.status === "Late").length;
    const totalHours = records.reduce((sum, entry) => sum + (entry.timeIn && entry.timeOut ? hours(entry.timeIn, entry.timeOut) : 0), 0);
    setText("#attendance-days", String(records.length));
    setText("#attendance-total-hours", totalHours.toFixed(2));
    setText("#attendance-on-time", String(onTime));
    setText("#attendance-late", String(late));

    const sorted = records.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const wrap = document.querySelector("#attendance-table-wrap");
    const empty = document.querySelector("#attendance-empty");
    if (wrap) {
      wrap.hidden = sorted.length === 0;
      wrap.innerHTML = sorted.length ? `<table class="table table-hover align-middle manage-table"><thead><tr><th>Date</th><th>Time in</th><th>Time out</th><th>Hours</th><th>Status</th></tr></thead><tbody>${sorted.map((entry) => `<tr>
        <td><strong>${escape(config().date(entry.date))}</strong></td>
        <td>${escape(entry.timeIn ? config().time(entry.timeIn) : "—")}</td>
        <td>${escape(entry.timeOut ? config().time(entry.timeOut) : "—")}</td>
        <td>${entry.timeIn && entry.timeOut ? `${hours(entry.timeIn, entry.timeOut).toFixed(2)} h` : "—"}</td>
        <td>${badge(entry.status || (entry.timeIn ? "On shift" : "Not timed in"))}</td>
      </tr>`).join("")}</tbody></table>` : "";
    }
    if (empty) {
      empty.hidden = sorted.length > 0;
      empty.innerHTML = sorted.length ? "" : ui().emptyState("◷", "No shifts yet", "Clock in to start your attendance record.");
    }
  }

  function badge(status) {
    const tone = status === "Late" ? "warn" : status === "On time" ? "good" : "muted";
    return `<span class="manage-pill ${tone}">${escape(status)}</span>`;
  }

  function setBadge(selector, status) {
    const element = document.querySelector(selector);
    if (!element) return;
    element.className = `manage-pill ${status === "Late" ? "warn" : status === "On shift" ? "good" : "muted"}`;
    element.textContent = status;
  }

  function setText(selector, value) {
    const element = document.querySelector(selector);
    if (element) element.textContent = value;
  }

  function hours(start, end) {
    const from = new Date(start).getTime();
    const to = new Date(end).getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
    return (to - from) / 3600000;
  }

  function dateKey(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  }
})();
