/* Trippers Coffee - Admin attendance overview and staff clock records.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;

  let roleFilter = "all";
  let dateFilter = "all";
  let search = "";

  window.TrippersPage.start({
    portal: "admin",
    page: "attendance",
    title: "Attendance",
    init: async () => {
      await load();
      render();
      bind();
    }
  });

  let records = [];

  async function load() {
    try {
      const result = await window.TrippersAPI.getAttendance();
      records = (result.records || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.timeIn || "").localeCompare(String(a.timeIn || "")));
    } catch (error) {
      records = window.TrippersData.attendance() || [];
      U().toast(error.message || "Using the local attendance snapshot.", "info");
    }
  }

  function duration(record) {
    if (!record.timeIn || !record.timeOut) return "—";
    const minutes = Math.max(0, Math.round((new Date(record.timeOut) - new Date(record.timeIn)) / 60000));
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m`;
  }

  function visible() {
    const today = new Date().toISOString().slice(0, 10);
    return records.filter((record) => {
      if (roleFilter !== "all" && record.role !== roleFilter) return false;
      if (dateFilter === "today" && record.date !== today) return false;
      if (/^\d+$/.test(dateFilter)) {
        const cutoff = Date.now() - Number(dateFilter) * 86400000;
        if (new Date(record.date).getTime() < cutoff) return false;
      }
      return !search || `${record.userName || ""} ${record.role || ""}`.toLowerCase().includes(search);
    });
  }

  function render() {
    const today = new Date().toISOString().slice(0, 10);
    const todayRecords = records.filter((record) => record.date === today);
    const active = todayRecords.filter((record) => record.timeIn && !record.timeOut);
    const late = todayRecords.filter((record) => record.status === "Late");
    const people = new Set(records.map((record) => record.userId)).size;

    A().html("#attendance-summary", `
      <div class="manage-stat"><span>Clocked in today</span><strong>${todayRecords.length}</strong><small>Shift records for ${C().date(today)}</small></div>
      <div class="manage-stat"><span>Still on shift</span><strong>${active.length}</strong><small>No time-out yet</small></div>
      <div class="manage-stat ${late.length ? "alert" : ""}"><span>Late arrivals</span><strong>${late.length}</strong><small>Today</small></div>
      <div class="manage-stat"><span>Team members</span><strong>${people}</strong><small>With attendance history</small></div>`);

    const list = visible();
    A().html("#attendance-rows", list.length ? list.map((record) => `
      <tr>
        <td><strong>${C().escape(record.userName || "Team member")}</strong></td>
        <td><span class="manage-pill">${C().escape(C().roleLabels[record.role] || record.role || "—")}</span></td>
        <td>${C().date(record.date)}</td>
        <td>${record.timeIn ? C().time(record.timeIn) : "—"}</td>
        <td>${record.timeOut ? C().time(record.timeOut) : `<span class="manage-pill warn">On shift</span>`}</td>
        <td>${duration(record)}</td>
        <td><span class="manage-pill ${record.status === "Late" ? "warn" : "good"}">${C().escape(record.status || "On time")}</span></td>
      </tr>`).join("") : `<tr><td colspan="7" class="manage-table-empty">No attendance records for this filter.</td></tr>`);
    A().text("#attendance-count", `${list.length} of ${records.length} records`);
  }

  function bind() {
    document.querySelector("#attendance-role")?.addEventListener("change", (event) => { roleFilter = event.target.value; render(); });
    document.querySelector("#attendance-date")?.addEventListener("change", (event) => { dateFilter = event.target.value; render(); });
    document.querySelector("#attendance-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#export-attendance")?.addEventListener("click", () => {
      const rows = [["Member", "Role", "Date", "Time in", "Time out", "Duration", "Status"]];
      visible().forEach((record) => rows.push([record.userName, record.role, record.date, record.timeIn, record.timeOut, duration(record), record.status]));
      U().downloadCsv("trippers-attendance.csv", rows);
    });
    window.addEventListener("trippers:search", (event) => {
      search = event.detail.toLowerCase();
      const input = document.querySelector("#attendance-search");
      if (input) input.value = event.detail;
      render();
    });
  }
})();
