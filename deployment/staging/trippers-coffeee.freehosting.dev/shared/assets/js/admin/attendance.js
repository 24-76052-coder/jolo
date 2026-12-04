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
      await loadStaff();
      render();
      bind();
    }
  });

  let records = [];
  let staffRecords = [];

  async function loadStaff() {
    try {
      const result = await window.TrippersAPI.getUsers();
      staffRecords = (result.users || []).filter((user) => user.role === "cashier" && user.status !== "Inactive");
    } catch {
      staffRecords = [];
    }
    const select = document.querySelector("#attendance-staff");
    if (select) {
      select.innerHTML = `<option value="">Choose a staff record</option>${staffRecords.map((user) => `<option value="${C().escape(user.id)}">${C().escape(user.name)}</option>`).join("")}`;
    }
  }

  function localDateKey(value = new Date()) {
    const date = value instanceof Date ? value : new Date(`${String(value).slice(0, 10)}T00:00:00`);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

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
    const parseDateTime = (value) => new Date(String(value).replace(" ", "T"));
    const minutes = Math.max(0, Math.round((parseDateTime(record.timeOut) - parseDateTime(record.timeIn)) / 60000));
    if (!Number.isFinite(minutes)) return "—";
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m`;
  }

  function visible() {
    const today = localDateKey();
    return records.filter((record) => {
      if (roleFilter !== "all" && record.role !== roleFilter) return false;
      if (dateFilter === "today" && record.date !== today) return false;
      if (/^\d+$/.test(dateFilter)) {
        const cutoff = new Date();
        cutoff.setHours(0, 0, 0, 0);
        cutoff.setDate(cutoff.getDate() - Number(dateFilter) + 1);
        if (String(record.date).slice(0, 10) < localDateKey(cutoff)) return false;
      }
      return !search || `${record.userName || ""} ${record.role || ""}`.toLowerCase().includes(search);
    });
  }

  function render() {
    const today = localDateKey();
    const todayRecords = records.filter((record) => String(record.date).slice(0, 10) === today);
    const active = todayRecords.filter((record) => record.timeIn && !record.timeOut);
    const late = todayRecords.filter((record) => record.status === "Late");
    const people = new Set(records.map((record) => record.userId)).size;

    A().html("#attendance-summary", `
      <div class="manage-stat"><span>Shifts today</span><strong>${todayRecords.length}</strong><small>Attendance entries for ${C().date(today)}</small></div>
      <div class="manage-stat"><span>On shift now</span><strong>${active.length}</strong><small>Waiting to clock out</small></div>
      <div class="manage-stat ${late.length ? "alert" : ""}"><span>Late clock-ins</span><strong>${late.length}</strong><small>Today</small></div>
      <div class="manage-stat"><span>Team members</span><strong>${people}</strong><small>With attendance history</small></div>`);

    const list = visible();
    A().html("#attendance-rows", list.length ? list.map((record) => `
      <tr>
        <td><strong>${C().escape(record.userName || "Team member")}</strong></td>
        <td><span class="manage-pill">${record.role === "cashier" ? "Staff record" : C().escape(C().roleLabels[record.role] || record.role || "—")}</span></td>
        <td>${C().date(record.date)}</td>
        <td>${record.timeIn ? C().time(record.timeIn) : "—"}</td>
        <td>${record.timeOut ? C().time(record.timeOut) : `<span class="manage-pill warn">On shift</span>`}</td>
        <td>${duration(record)}</td>
        <td><span class="manage-pill ${record.status === "Late" ? "warn" : "good"}">${record.timeOut ? `Complete${record.status === "Late" ? " · Late" : record.status === "On time" ? " · On time" : ""}` : C().escape(record.status || "On time")}</span></td>
      </tr>`).join("") : `<tr><td colspan="7" class="manage-table-empty">No attendance records for this filter.</td></tr>`);
    A().text("#attendance-count", `${list.length} of ${records.length} records`);
  }

  function openRecord() {
    document.querySelector("#attendance-error").textContent = "";
    document.querySelector("#attendance-staff").value = "";
    document.querySelector("#attendance-shift-date").value = localDateKey();
    document.querySelector("#attendance-time-in").value = "";
    document.querySelector("#attendance-time-out").value = "";
    document.querySelector("#attendance-status").value = "On time";
    document.querySelector("#attendance-notes").value = "";
    U().openModal("attendance-modal");
  }

  async function saveRecord(event) {
    event.preventDefault();
    const errorNode = document.querySelector("#attendance-error");
    errorNode.textContent = "";
    const payload = {
      userId: document.querySelector("#attendance-staff").value,
      date: document.querySelector("#attendance-shift-date").value,
      timeIn: document.querySelector("#attendance-time-in").value,
      timeOut: document.querySelector("#attendance-time-out").value,
      status: document.querySelector("#attendance-status").value,
      notes: document.querySelector("#attendance-notes").value.trim()
    };
    if (!payload.userId) { errorNode.textContent = "Choose a staff record."; return; }
    if (!payload.date) { errorNode.textContent = "Choose a shift date."; return; }
    if (!payload.timeIn) { errorNode.textContent = "Enter a time in."; return; }
    const button = document.querySelector("#attendance-submit");
    button.disabled = true;
    try {
      await window.TrippersAPI.recordAttendance(payload);
      U().closeModal("attendance-modal");
      U().toast("Shift record saved");
      await load();
      render();
    } catch (error) {
      errorNode.textContent = error.message || "Could not save the shift.";
    } finally {
      button.disabled = false;
    }
  }

  function bind() {
    document.querySelector("#record-attendance-open")?.addEventListener("click", openRecord);
    document.querySelector("#attendance-form")?.addEventListener("submit", saveRecord);
    document.querySelectorAll("[data-attendance-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("attendance-modal")));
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
