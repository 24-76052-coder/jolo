/* Trippers Coffee - MySQL-backed financial reporting and expense register. */
(() => {
  "use strict";

  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => C().escape(value ?? "");
  const categoryLabels = {
    electricity: "Kuryente (Electricity)", rent: "Rent (Upa)", water: "Tubig (Water)",
    internet: "Internet", supplies: "Supplies", maintenance: "Maintenance", other: "Other Expenses"
  };

  let range = "month";
  let summary = null;
  let expenses = [];
  let editingId = "";
  let busy = false;
  let summaryRequest = 0;
  let expenseRequest = 0;

  function init() {
    if (!$(".finance-workspace") || !window.TrippersAPI) return;
    $("#finance-range")?.addEventListener("change", () => {
      const custom = $("#finance-range").value === "custom";
      $("#finance-custom-range").hidden = !custom;
      if (!custom) { range = $("#finance-range").value; void refresh(); }
    });
    $("#finance-apply")?.addEventListener("click", () => {
      range = "custom";
      void refresh();
    });
    $("#expense-category-filter")?.addEventListener("change", expenseReload);
    $("#expense-refresh")?.addEventListener("click", expenseReload);
    $("#expense-add")?.addEventListener("click", () => openExpense());
    $("#expense-form")?.addEventListener("submit", saveExpense);
    $("#expense-rows")?.addEventListener("click", expenseAction);
    document.querySelectorAll("[data-expense-close]").forEach((button) => button.addEventListener("click", closeExpense));
    $("#expense-modal")?.addEventListener("click", (event) => { if (event.target.id === "expense-modal") closeExpense(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeExpense(); });
    document.querySelectorAll("[data-finance-tab]").forEach((button) => button.addEventListener("click", () => selectTab(button.dataset.financeTab)));
    void refresh();
  }

  function selectTab(tab) {
    document.querySelectorAll("[data-finance-tab]").forEach((button) => {
      const active = button.dataset.financeTab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-finance-panel]").forEach((panel) => { panel.hidden = panel.dataset.financePanel !== tab; });
    if (tab === "expenses") void loadExpenses();
  }

  function params() {
    if (range === "custom") return { range, from: $("#finance-from")?.value || "", to: $("#finance-to")?.value || "" };
    return { range };
  }

  async function refresh() {
    if (range === "custom" && (!$("#finance-from")?.value || !$("#finance-to")?.value)) {
      U().toast("Choose both start and end dates for the report.", "error");
      return;
    }
    if (range === "custom" && $("#finance-from").value > $("#finance-to").value) {
      U().toast("The start date must be before or the same as the end date.", "error");
      return;
    }
    const requestId = ++summaryRequest;
    try {
      const nextSummary = await window.TrippersAPI.getFinanceSummary(params());
      if (requestId !== summaryRequest) return;
      summary = nextSummary;
      renderSummary();
      await loadExpenses();
    } catch (error) {
      if (requestId === summaryRequest) U().toast(error.message || "Could not load financial reports.", "error");
    }
  }

  function renderSummary() {
    if (!summary) return;
    const total = summary.totals || {};
    const cards = [
      ["Completed orders", String(total.sales || 0), "Paid orders delivered or completed"],
      ["Income", C().money(total.income || 0), "From paid completed orders"],
      ["Expenses", C().money(total.expenses || 0), `Recorded ${summary.period.from} to ${summary.period.to}`],
      ["After recorded expenses", C().money(total.netProfit || 0), "Income minus saved expenses; product costs may be missing"]
    ];
    $("#finance-kpis").innerHTML = cards.map(([label, value, note]) => `
      <article class="finance-kpi"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></article>`).join("");
    const periods = summary.periodSummaries || {};
    $("#finance-period-cards").innerHTML = [
      ["Daily", periods.daily], ["Weekly", periods.weekly], ["Monthly", periods.monthly], ["Yearly", periods.yearly]
    ].map(([label, row]) => `<article class="finance-period-card"><span>${esc(label)} income</span><strong>${esc(C().money(row?.income || 0))}</strong><small>${esc(C().money(row?.expenses || 0))} expenses · ${esc(C().money(row?.netProfit || 0))} after expenses</small></article>`).join("");
    renderMonthlyChart(summary.monthlySeries || []);
    renderMonthlyRows(summary.monthlySeries || []);
    renderBreakdown("#finance-category-breakdown", summary.expenseCategories || [], "label", "amount", "No expenses recorded in this period. Add an expense in the Expenses tab to track it here.");
    renderBreakdown("#finance-payment-breakdown", summary.paymentBreakdown || [], "method", "amount", "No paid completed sales in this period.", "sales");
    const currentFrom = $("#finance-from");
    const currentTo = $("#finance-to");
    if (!currentFrom.value) currentFrom.value = summary.period.from;
    if (!currentTo.value) currentTo.value = summary.period.to;
  }

  function renderMonthlyChart(rows) {
    const host = $("#finance-monthly-chart");
    if (!rows.length || !rows.some((row) => Number(row.income) || Number(row.expenses))) {
      host.innerHTML = `<p class="finance-empty">Income and expense records will appear here as they are recorded.</p>`;
      return;
    }
    const width = 800, height = 250, left = 70, top = 18, bottom = 46;
    const plotHeight = height - top - bottom;
    const observedMax = Math.max(...rows.flatMap((row) => [Number(row.income) || 0, Number(row.expenses) || 0]), 1);
    const step = observedMax / 4;
    const max = step * 4;
    const groupWidth = (width - left - 8) / rows.length;
    const barWidth = Math.min(15, groupWidth * .27);
    const grid = Array.from({ length: 5 }, (_, index) => {
      const value = step * index;
      const y = top + plotHeight - value / max * plotHeight;
      const label = value >= 1000000 ? `₱${(value / 1000000).toFixed(1)}m` : value >= 1000 ? `₱${Math.round(value / 1000)}k` : `₱${Math.round(value)}`;
      return `<g><line class="finance-gridline" x1="${left}" x2="${width}" y1="${y}" y2="${y}"/><text class="finance-axis-label" x="${left - 8}" y="${y + 4}" text-anchor="end">${esc(label)}</text></g>`;
    }).join("");
    const bars = rows.map((row, index) => {
      const x = left + index * groupWidth + groupWidth / 2;
      const incomeHeight = (Number(row.income) || 0) / max * plotHeight;
      const expenseHeight = (Number(row.expenses) || 0) / max * plotHeight;
      return `<g><rect class="finance-bar-income" x="${x - barWidth - 2}" y="${top + plotHeight - incomeHeight}" width="${barWidth}" height="${incomeHeight}" rx="3"><title>${esc(row.label)} income: ${esc(C().money(row.income))}</title></rect><rect class="finance-bar-expenses" x="${x + 2}" y="${top + plotHeight - expenseHeight}" width="${barWidth}" height="${expenseHeight}" rx="3"><title>${esc(row.label)} expenses: ${esc(C().money(row.expenses))}</title></rect><text x="${x}" y="${height - 12}" text-anchor="middle">${esc(String(row.label).split(" ")[0])}</text></g>`;
    }).join("");
    host.innerHTML = `<div class="finance-chart-legend"><span><i class="income"></i>Income</span><span><i class="expense"></i>Expenses</span></div><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Monthly income and expenses for the latest twelve months, in Philippine pesos" preserveAspectRatio="xMidYMid meet">${grid}${bars}</svg>`;
  }

  function renderMonthlyRows(rows) {
    const host = $("#finance-monthly-pl");
    if (!host) return;
    host.innerHTML = rows.length ? rows.map((row) => `<tr><td>${esc(row.label)}</td><td class="cell-right">${esc(C().money(row.income))}</td><td class="cell-right">${esc(C().money(row.expenses))}</td><td class="cell-right">${esc(C().money(row.netProfit))}</td></tr>`).join("") : `<tr><td colspan="4" class="manage-table-empty">No monthly records yet.</td></tr>`;
  }

  function renderBreakdown(selector, rows, labelKey, amountKey, emptyText, countKey = "entries") {
    const host = $(selector);
    if (!rows.length) { host.innerHTML = `<p class="finance-empty">${esc(emptyText)}</p>`; return; }
    const max = Math.max(...rows.map((row) => Number(row[amountKey]) || 0), 1);
    host.innerHTML = rows.map((row) => `<div class="finance-breakdown-row"><div><strong>${esc(row[labelKey])}</strong><span>${esc(C().money(row[amountKey]))} · ${esc(String(row[countKey] ?? 0))} ${countKey === "sales" ? "sales" : "records"}</span></div><div class="finance-track"><i style="width:${Math.max(0,Math.min(100,(Number(row[amountKey])||0)/max*100))}%"></i></div></div>`).join("");
  }

  function expenseParams() {
    const values = params();
    if (values.range === "custom") return { from: values.from, to: values.to, category: $("#expense-category-filter")?.value || "" };
    return { from: summary?.period?.from || "", to: summary?.period?.to || "", category: $("#expense-category-filter")?.value || "" };
  }

  async function loadExpenses() {
    const requestId = ++expenseRequest;
    try {
      const result = await window.TrippersAPI.getExpenses(expenseParams());
      if (requestId !== expenseRequest) return;
      expenses = result.expenses || [];
      $("#expense-expenses-month")?.replaceChildren();
      $("#expense-summary-month")?.replaceChildren();
      $("#finance-expense-summary").innerHTML = [
        ["Selected period", result.totalExpenses], ["This month", result.monthlyExpenses], ["This year", result.yearlyExpenses]
      ].map(([label, value]) => `<article class="finance-period-card"><span>${esc(label)} expenses</span><strong>${esc(C().money(value || 0))}</strong><small>Saved expense records</small></article>`).join("");
      renderExpenseRows();
    } catch (error) {
      if (requestId !== expenseRequest) return;
      $("#expense-rows").innerHTML = `<tr><td colspan="6" class="manage-table-empty">${esc(error.message || "Could not load expenses.")}</td></tr>`;
      U().toast(error.message || "Could not load expenses.", "error");
    }
  }

  function expenseReload() { void loadExpenses(); }

  function renderExpenseRows() {
    const host = $("#expense-rows");
    if (!expenses.length) host.innerHTML = `<tr><td colspan="6" class="manage-table-empty">No expenses match this period and category.</td></tr>`;
    else host.innerHTML = expenses.map((row) => `<tr><td>${esc(C().date(row.date))}</td><td><span class="manage-pill">${esc(row.categoryLabel || categoryLabels[row.category] || row.category)}</span></td><td>${esc(row.description)}</td><td class="cell-right">${esc(C().money(row.amount))}</td><td>${esc(row.createdBy || "—")}</td><td class="cell-right"><div class="cell-actions"><button class="btn manage-button secondary small" type="button" data-expense-edit="${esc(row.id)}">Edit</button><button class="btn manage-button danger small" type="button" data-expense-delete="${esc(row.id)}">Delete</button></div></td></tr>`).join("");
    $("#expense-count").textContent = `${expenses.length} of up to 500 expense records`;
  }

  function openExpense(row = null) {
    editingId = row?.id || "";
    $("#expense-modal-title").textContent = editingId ? "Edit expense" : "Add expense";
    $("#expense-save").textContent = editingId ? "Save changes" : "Save expense";
    $("#expense-id").value = editingId;
    $("#expense-category").value = row?.category || "electricity";
    $("#expense-amount").value = row?.amount ?? "";
    const now = new Date();
    const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    $("#expense-date").value = row?.date || localToday;
    $("#expense-description").value = row?.description || "";
    $("#expense-form-error").hidden = true;
    U().openModal("expense-modal");
  }

  function closeExpense() {
    if ($("#expense-modal")?.classList.contains("is-open")) U().closeModal("expense-modal");
  }

  async function expenseAction(event) {
    const edit = event.target.closest("[data-expense-edit]");
    if (edit) { const row = expenses.find((item) => item.id === edit.dataset.expenseEdit); if (row) openExpense(row); return; }
    const remove = event.target.closest("[data-expense-delete]");
    if (!remove || busy) return;
    const row = expenses.find((item) => item.id === remove.dataset.expenseDelete);
    if (!row || !window.confirm(`Delete the ${C().money(row.amount)} ${row.categoryLabel} expense dated ${C().date(row.date)}?`)) return;
    busy = true;
    try { await window.TrippersAPI.deleteExpense(row.id); U().toast("Expense deleted."); await refresh(); }
    catch (error) { U().toast(error.message || "Could not delete expense.", "error"); }
    finally { busy = false; }
  }

  async function saveExpense(event) {
    event.preventDefault();
    if (busy) return;
    const payload = {
      category: $("#expense-category").value,
      amount: $("#expense-amount").value,
      date: $("#expense-date").value,
      description: $("#expense-description").value.trim()
    };
    const errorNode = $("#expense-form-error");
    if (!payload.category || !payload.amount || !payload.date || !payload.description) {
      errorNode.textContent = "Complete each expense field before saving.";
      errorNode.hidden = false;
      return;
    }
    busy = true;
    const button = $("#expense-save");
    button.disabled = true;
    try {
      if (editingId) await window.TrippersAPI.updateExpense(editingId,payload);
      else await window.TrippersAPI.createExpense(payload);
      closeExpense();
      U().toast(editingId ? "Expense updated." : "Expense saved.");
      await refresh();
    } catch (error) {
      errorNode.textContent = error.message || "Could not save this expense.";
      errorNode.hidden = false;
    } finally { busy = false; button.disabled = false; }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
