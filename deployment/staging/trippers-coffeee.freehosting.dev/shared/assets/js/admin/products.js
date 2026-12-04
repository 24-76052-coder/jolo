/* Trippers Coffee - Admin product CRUD, filtering, images, options, and archive state.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const A = () => window.TrippersAdmin;
  const C = () => window.TrippersConfig;
  const U = () => window.TrippersUI;
  const D = () => window.TrippersData;

  let filter = "all";
  let search = "";
  let category = "All";
  let editingId = null;
  let imageData = "";

  window.TrippersPage.start({
    portal: "admin",
    page: "products",
    title: "Products",
    init: () => {
      renderFilters();
      render();
      bind();
    }
  });

  function products() { return D().products() || []; }
  function inventory() { return D().inventory() || {}; }
  function statuses() { return D().get("trippersProductStatus", {}) || {}; }
  function stockOf(product) { return Number(inventory()[product.id] ?? product.stock) || 0; }
  function archived(product) { return statuses()[product.id] === "Archived"; }

  function renderFilters() {
    const seeded = (window.TrippersCatalog?.categories || []).map((item) => item.name);
    if (!seeded.length) seeded.push("COFFEE", "NON-COFFEE – ICED", "PREMIUM NON-COFFEE", "FRAPPE", "UBE SERIES", "MATCHA SERIES");
    const names = [...new Set([...seeded, ...products().map((product) => product.category).filter(Boolean)])].sort();
    A().html("#category-options", names.map((name) => `<option value="${C().escape(name)}"></option>`).join(""));
    const select = document.querySelector("#category-filter");
    if (select) select.innerHTML = ["All", ...names].map((name) => `<option value="${C().escape(name)}">${C().escape(name)}</option>`).join("");
  }

  function visibleProducts() {
    const fallback = Number(D().settings().lowStockThreshold) || 8;
    return products().filter((product) => {
      if (filter === "active" && archived(product)) return false;
      if (filter === "archived" && !archived(product)) return false;
      if (filter === "low" && (archived(product) || stockOf(product) > (Number(product.lowStockThreshold) || fallback))) return false;
      if (category !== "All" && product.category !== category) return false;
      if (search && !`${product.name} ${product.category} ${product.description || ""}`.toLowerCase().includes(search)) return false;
      return true;
    });
  }

  function render() {
    const list = visibleProducts();
    A().html("#product-grid", list.length ? list.map((product) => {
      const stock = stockOf(product);
      const threshold = Number(product.lowStockThreshold) || 8;
      const stockClass = stock === 0 ? "bad" : stock <= threshold ? "warn" : "good";
      return `<article class="admin-product-card" data-product-id="${C().escape(product.id)}">
        <div class="admin-product-thumb"><span class="admin-thumb-fallback" ${product.image ? "hidden" : ""} aria-hidden="true">${product.emoji || "☕"}</span>${product.image ? `<img src="${C().escape(product.image)}" alt="" loading="lazy">` : ""}</div>
        <div style="min-width:0;flex:1">
          <strong style="display:block;color:var(--admin-cream);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${C().escape(product.name)}</strong>
          <small style="display:block;color:var(--admin-muted);font-size:9px">${C().escape(product.category)}</small>
          <small style="display:block;color:var(--admin-muted);font-size:9px">${C().escape(product.size || "")}</small>
          <span style="display:block;margin-top:6px;color:var(--admin-gold);font-size:12px;font-weight:700">${C().money(product.price)}</span>
          <span class="manage-pill ${stockClass}" style="margin-top:5px">${archived(product) ? "Archived" : `${stock} in stock`}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px">
          <button class="admin-text-button" type="button" data-edit="${C().escape(product.id)}">Edit</button>
          <button class="admin-text-button" type="button" data-archive="${C().escape(product.id)}">${archived(product) ? "Restore" : "Delete"}</button>
        </div>
      </article>`;
    }).join("") : U().emptyState("▣", "No products found", "Try a different search or add a new product to the catalog."));
    A().text("#product-count", `${list.length} of ${products().length} products`);
  }

  function bind() {
    document.querySelector("#add-product")?.addEventListener("click", () => openForm(null));
    document.querySelector("#product-search")?.addEventListener("input", (event) => { search = event.target.value.trim().toLowerCase(); render(); });
    document.querySelector("#category-filter")?.addEventListener("change", (event) => { category = event.target.value; render(); });
    document.querySelectorAll("#product-tabs [data-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        filter = button.dataset.filter;
        document.querySelectorAll("#product-tabs [data-filter]").forEach((item) => item.classList.toggle("active", item === button));
        render();
      });
    });
    document.querySelector("#product-grid")?.addEventListener("click", (event) => {
      const edit = event.target.closest("[data-edit]");
      const archive = event.target.closest("[data-archive]");
      if (edit) openForm(products().find((product) => product.id === edit.dataset.edit));
      if (archive) toggleArchive(archive.dataset.archive);
    });
    document.querySelector("#product-grid")?.addEventListener("error", (event) => {
      const image = event.target;
      if (!(image instanceof HTMLImageElement)) return;
      image.hidden = true;
      const fallback = image.parentElement?.querySelector(".admin-thumb-fallback");
      if (fallback) fallback.hidden = false;
    }, true);
    document.querySelectorAll("[data-product-close]").forEach((button) => button.addEventListener("click", closeProductModal));
    document.querySelector("#product-form")?.addEventListener("submit", saveProduct);
    document.querySelector("#product-upload")?.addEventListener("change", readImage);
    document.querySelector("#product-image")?.addEventListener("input", (event) => {
      imageData = event.target.value.trim();
      renderImagePreview();
    });
    document.querySelector("#product-image-remove")?.addEventListener("click", () => {
      imageData = "";
      document.querySelector("#product-image").value = "";
      document.querySelector("#product-upload").value = "";
      renderImagePreview();
    });
    document.querySelector("#product-image-preview-img")?.addEventListener("error", (event) => {
      event.currentTarget.hidden = true;
      const fallback = document.querySelector("#product-image-preview span");
      if (fallback) fallback.hidden = false;
    });
    window.addEventListener("trippers:search", (event) => {
      search = event.detail.toLowerCase();
      const input = document.querySelector("#product-search");
      if (input) input.value = event.detail;
      render();
    });
  }

  function closeProductModal() {
    const modal = document.querySelector("#product-modal");
    if (!modal) return;
    if (window.bootstrap?.Modal) window.bootstrap.Modal.getInstance(modal)?.hide();
    modal.classList.remove("show", "is-open");
    modal.setAttribute("aria-hidden", "true");
    modal.style.display = "none";
    document.body.classList.remove("no-scroll");
    document.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
  }

  function openForm(product) {
    editingId = product?.id || null;
    imageData = product?.image || "";
    A().text("#product-modal-title", product ? `Edit ${product.name}` : "Add product");
    document.querySelector("#product-name").value = product?.name || "";
    const categorySelect = document.querySelector("#product-category");
    const categoryValue = product?.category || "COFFEE";
    if (![...categorySelect.options].some((option) => option.value === categoryValue)) {
      categorySelect.add(new Option(categoryValue, categoryValue));
    }
    categorySelect.value = categoryValue;
    document.querySelector("#product-size").value = product?.size || "";
    document.querySelector("#product-price").value = product?.price ?? "";
    document.querySelector("#product-cost").value = product?.cost ?? "";
    document.querySelector("#product-stock").value = product ? stockOf(product) : "";
    document.querySelector("#product-threshold").value = product?.lowStockThreshold ?? 8;
    document.querySelector("#product-badge").value = product?.badge || "";
    document.querySelector("#product-emoji").value = product?.emoji || "☕";
    document.querySelector("#product-description").value = product?.description || "";
    const included = Array.isArray(product?.includedItems) ? product.includedItems : String(product?.includedItems || "").split(/[,;]/);
    document.querySelector("#product-included").value = included.map((item) => String(item).trim()).filter(Boolean).join(", ");
    document.querySelector("#product-image").value = /^https?:\/\//i.test(product?.image || "") ? product.image : "";
    document.querySelector("#product-upload").value = "";
    document.querySelector(".product-advanced").open = false;
    renderImagePreview();
    document.querySelector("#product-available").checked = product
      ? (product.enabled !== undefined ? product.enabled : !archived(product) && product.available !== false)
      : true;
    document.querySelector("#product-featured").checked = Boolean(product?.featured);
    document.querySelector("#product-bestseller").checked = Boolean(product?.bestSeller);
    A().text("#product-error", "");
    U().openModal("product-modal");
  }

  function readImage(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { U().toast("Choose an image file", "error"); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 640 / Math.max(image.width, image.height));
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        const resized = canvas.toDataURL("image/jpeg", 0.72);
        if (resized.length > 850000) { U().toast("That image is too large. Choose a smaller image.", "error"); return; }
        imageData = resized;
        document.querySelector("#product-image").value = "";
        renderImagePreview();
        U().toast("Image ready to save", "success");
      };
      image.onerror = () => U().toast("This image could not be opened. Try a JPG or PNG file.", "error");
      image.src = reader.result;
    };
    reader.onerror = () => U().toast("Could not read this image file. Please try again.", "error");
    reader.readAsDataURL(file);
  }

  function renderImagePreview() {
    const preview = document.querySelector("#product-image-preview");
    const image = document.querySelector("#product-image-preview-img");
    const fallback = preview?.querySelector("span");
    const remove = document.querySelector("#product-image-remove");
    if (!preview || !image) return;
    const hasImage = Boolean(imageData);
    image.hidden = !hasImage;
    if (fallback) fallback.hidden = hasImage;
    if (hasImage) image.src = imageData;
    if (remove) remove.hidden = !hasImage;
  }

  async function persist(nextProducts, nextInventory, nextStatus, message) {
    try {
      D().set("trippersProducts", nextProducts);
      D().set("trippersAdminInventory", nextInventory);
      D().set("trippersProductStatus", nextStatus);
      await D().flush();
      await D().refresh();
      renderFilters();
      render();
      U().closeModal("product-modal");
      U().toast(message);
    } catch (error) {
      const message = error.message || "Could not save the product.";
      A().text("#product-error", message);
      U().toast(message, "error");
    }
  }

  function saveProduct(event) {
    event.preventDefault();
    const name = document.querySelector("#product-name").value.trim();
    const categoryName = document.querySelector("#product-category").value.trim();
    const size = document.querySelector("#product-size").value.trim();
    const price = Number(document.querySelector("#product-price").value);
    const stock = Number(document.querySelector("#product-stock").value);
    if (!name || !categoryName || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
      A().text("#product-error", "Enter a product name, category, selling price, and valid stock quantity.");
      return;
    }
    A().text("#product-error", "");
    const nextProducts = products().map((product) => ({ ...product }));
    const nextInventory = { ...inventory() };
    const nextStatus = { ...statuses() };
    const urlValue = document.querySelector("#product-image").value.trim();
    const payload = {
      id: editingId || `product-${Date.now().toString(36)}`,
      name,
      category: categoryName,
      size,
      price: Math.round(price * 100) / 100,
      cost: Math.max(0, Number(document.querySelector("#product-cost").value) || 0),
      stock: stock,
      lowStockThreshold: Math.max(1, Number(document.querySelector("#product-threshold").value) || 8),
      badge: document.querySelector("#product-badge").value.trim(),
      emoji: document.querySelector("#product-emoji").value.trim() || "☕",
      description: document.querySelector("#product-description").value.trim(),
      includedItems: document.querySelector("#product-included").value.split(/[,;]/).map((item) => item.trim()).filter(Boolean),
      image: urlValue || imageData || "",
      featured: document.querySelector("#product-featured").checked,
      bestSeller: document.querySelector("#product-bestseller").checked,
      enabled: document.querySelector("#product-available").checked,
      available: document.querySelector("#product-available").checked,
      status: nextStatus[editingId] === "Archived" ? "archived" : "active",
      type: "drink",
      options: []
    };
    const index = nextProducts.findIndex((product) => product.id === payload.id);
    if (index >= 0) {
      payload.type = nextProducts[index].type || "drink";
      payload.options = nextProducts[index].options || payload.options;
      nextProducts[index] = { ...nextProducts[index], ...payload };
    } else {
      nextProducts.push(payload);
    }
    nextInventory[payload.id] = stock;
    nextStatus[payload.id] = payload.status === "archived" ? "Archived" : "Active";
    persist(nextProducts, nextInventory, nextStatus, editingId ? "Product updated across all portals" : "Product added to the shared catalog");
  }

  function toggleArchive(id) {
    const product = products().find((item) => item.id === id);
    if (!product) return;
    const nextStatus = { ...statuses() };
    const nextProducts = products().map((item) => ({ ...item }));
    const restoring = archived(product);
    if (!restoring && !window.confirm(`Delete ${product.name} from the customer menu? Sales history will be kept.`)) return;
    nextStatus[id] = restoring ? "Active" : "Archived";
    const target = nextProducts.find((item) => item.id === id);
    if (target) target.available = restoring;
    persist(nextProducts, { ...inventory() }, nextStatus, restoring ? "Product restored" : "Product archived");
  }
})();
