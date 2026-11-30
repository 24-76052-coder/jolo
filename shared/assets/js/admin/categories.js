/* Trippers Coffee - Admin category CRUD, product reassignment on delete, and export.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const API = () => window.TrippersAPI;

  let categories = [];
  let search = "";
  let editingId = null;
  let slugTouched = false;

  window.TrippersPage.start({
    portal: "admin",
    page: "categories",
    title: "Categories",
    init: async () => {
      bind();
      await load();
    }
  });

  function visibleCategories() {
    return categories.filter((category) => {
      const haystack = `${category.name || ""} ${category.slug || ""} ${category.description || ""}`.toLowerCase();
      return !search || haystack.includes(search);
    }).slice().sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) || String(a.name || "").localeCompare(String(b.name || "")));
  }

  function statusPill(active) {
    const label = active ? "Active" : "Inactive";
    return `<span class="manage-pill ${active ? "good" : "muted"}">${C().escape(label)}</span>`;
  }

  function render() {
    const list = visibleCategories();
    A().html("#category-rows", list.length ? list.map((category) => {
      const id = C().escape(category.id);
      return `<tr>
        <td><strong>${C().escape(category.name)}</strong></td>
        <td>${C().escape(category.slug)}</td>
        <td>${C().escape(category.description || "—")}</td>
        <td>${C().escape(Number(category.productCount) || 0)}</td>
        <td>${statusPill(Boolean(category.active))}</td>
        <td>${C().escape(Number(category.sortOrder) || 0)}</td>
        <td><div class="cell-actions">
          <button class="manage-button secondary small" type="button" data-category-edit="${id}">Edit</button>
          <button class="manage-button danger small" type="button" data-category-delete="${id}">Delete</button>
        </div></td>
      </tr>`;
    }).join("") : `<tr><td colspan="7" class="manage-table-empty">No categories match this search.</td></tr>`);
    A().text("#category-count", `${list.length} of ${categories.length} categories`);
  }

  function bind() {
    document.querySelector("#add-category")?.addEventListener("click", () => openForm(null));
    document.querySelector("#category-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#category-rows")?.addEventListener("click", (event) => {
      const edit = event.target.closest("[data-category-edit]");
      const remove = event.target.closest("[data-category-delete]");
      if (edit) openForm(categories.find((category) => String(category.id) === edit.dataset.categoryEdit));
      if (remove) removeCategory(remove.dataset.categoryDelete);
    });
    document.querySelector("#category-name")?.addEventListener("input", (event) => {
      if (slugTouched) return;
      document.querySelector("#category-slug").value = slugify(event.target.value);
    });
    document.querySelector("#category-slug")?.addEventListener("input", () => { slugTouched = true; });
    document.querySelector("#category-form")?.addEventListener("submit", saveCategory);
    document.querySelectorAll("[data-category-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("category-modal")));
    wireBackdrop("category-modal");
    document.querySelector("#export-categories")?.addEventListener("click", exportCsv);
    window.addEventListener("trippers:search", (event) => {
      const value = String(event.detail || "");
      search = value.trim().toLowerCase();
      const input = document.querySelector("#category-search");
      if (input) input.value = value;
      render();
    });
  }

  function wireBackdrop(id) {
    const modal = document.getElementById(id);
    modal?.addEventListener("click", (event) => {
      if (event.target === modal) U().closeModal(id);
    });
  }

  function slugify(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  async function load() {
    try {
      const result = await API().getCategories();
      categories = Array.isArray(result?.categories) ? result.categories : [];
    } catch (error) {
      categories = [];
      U().toast(error.message || "Could not load categories.", "error");
    }
    render();
  }

  function openForm(category) {
    editingId = category ? String(category.id) : null;
    slugTouched = Boolean(category);
    A().text("#category-modal-title", category ? `Edit ${category.name}` : "Add category");
    document.querySelector("#category-name").value = category?.name || "";
    document.querySelector("#category-slug").value = category?.slug || "";
    document.querySelector("#category-description").value = category?.description || "";
    document.querySelector("#category-sort").value = Number(category?.sortOrder) || 0;
    document.querySelector("#category-active").value = category && !category.active ? "false" : "true";
    A().text("#category-error", "");
    U().openModal("category-modal");
  }

  async function saveCategory(event) {
    event.preventDefault();
    const name = document.querySelector("#category-name").value.trim();
    const sortOrder = Number(document.querySelector("#category-sort").value);
    if (name.length < 2 || name.length > 120 || !Number.isFinite(sortOrder) || sortOrder < 0) {
      A().text("#category-error", "Enter a name between 2 and 120 characters and a valid sort order.");
      return;
    }
    const payload = {
      name,
      slug: document.querySelector("#category-slug").value.trim(),
      description: document.querySelector("#category-description").value.trim(),
      active: document.querySelector("#category-active").value === "true",
      sortOrder: Math.round(sortOrder)
    };
    try {
      if (editingId) await API().updateCategory(editingId, payload);
      else await API().createCategory(payload);
      try { await window.TrippersData.refresh(); } catch (error) { U().toast(error.message || "Could not refresh the shared catalog.", "error"); }
      U().closeModal("category-modal");
      U().toast(editingId ? "Category updated" : "Category added");
      await load();
    } catch (error) {
      U().toast(error.message || "Could not save the category.", "error");
    }
  }

  async function removeCategory(id) {
    const category = categories.find((item) => String(item.id) === id);
    if (!category) return;
    const count = Number(category.productCount) || 0;
    const confirmed = await U().confirmAction(`Delete category "${category.name}"?`);
    if (!confirmed) return;

    let reassignTo = "";
    if (count > 0) {
      const destinations = categories.filter((item) => String(item.id) !== id);
      if (!destinations.length) {
        U().toast("Move the products in this category to another category before deleting it.", "error");
        return;
      }
      const options = destinations.map((item) => `${item.id} - ${item.name}`).join("\n");
      const answer = window.prompt(`This category has ${count} product(s). Enter the destination category ID:\n\n${options}`, String(destinations[0].id));
      if (answer === null) {
        U().toast("Category deletion cancelled.", "info");
        return;
      }
      reassignTo = String(answer).trim();
      const target = destinations.find((item) => String(item.id) === reassignTo);
      if (!target) {
        U().toast("Choose a valid destination category ID.", "error");
        return;
      }
    }

    try {
      const result = await API().deleteCategory(id, reassignTo);
      U().toast(result?.reassigned ? `Category deleted · ${result.reassigned} product(s) moved` : "Category deleted");
      try { await window.TrippersData.refresh(); } catch (error) { U().toast(error.message || "Could not refresh the shared catalog.", "error"); }
      await load();
    } catch (error) {
      U().toast(error.message || "Could not delete the category.", "error");
    }
  }

  function exportCsv() {
    const rows = [["Name", "Slug", "Description", "Products", "Status", "Sort order"]];
    visibleCategories().forEach((category) => rows.push([
      category.name, category.slug, category.description, Number(category.productCount) || 0,
      category.active ? "Active" : "Inactive", Number(category.sortOrder) || 0
    ]));
    U().downloadCsv("trippers-categories.csv", rows);
  }
})();
