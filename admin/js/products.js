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
    const names = [...new Set(products().map((product) => product.category).filter(Boolean))].sort();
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
        <div class="admin-product-thumb">${product.image ? `<img src="${C().escape(product.image)}" alt="" loading="lazy">` : `<span>${product.emoji || "☕"}</span>`}</div>
        <div style="min-width:0;flex:1">
          <strong style="display:block;color:var(--admin-cream);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${C().escape(product.name)}</strong>
          <small style="display:block;color:var(--admin-muted);font-size:9px">${C().escape(product.category)}</small>
          <span style="display:block;margin-top:6px;color:var(--admin-gold);font-size:12px;font-weight:700">${C().money(product.price)}</span>
          <span class="manage-pill ${stockClass}" style="margin-top:5px">${archived(product) ? "Archived" : `${stock} in stock`}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px">
          <button class="admin-text-button" type="button" data-edit="${C().escape(product.id)}">Edit</button>
          <button class="admin-text-button" type="button" data-archive="${C().escape(product.id)}">${archived(product) ? "Restore" : "Archive"}</button>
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
    document.querySelectorAll("[data-product-close]").forEach((button) => button.addEventListener("click", () => U().closeModal("product-modal")));
    document.querySelector("#product-form")?.addEventListener("submit", saveProduct);
    document.querySelector("#product-upload")?.addEventListener("change", readImage);
    window.addEventListener("trippers:search", (event) => {
      search = event.detail.toLowerCase();
      const input = document.querySelector("#product-search");
      if (input) input.value = event.detail;
      render();
    });
  }

  function openForm(product) {
    editingId = product?.id || null;
    imageData = product?.image || "";
    A().text("#product-modal-title", product ? `Edit ${product.name}` : "Add product");
    document.querySelector("#product-name").value = product?.name || "";
    document.querySelector("#product-category").value = product?.category || "Coffee";
    document.querySelector("#product-price").value = product?.price ?? "";
    document.querySelector("#product-cost").value = product?.cost ?? "";
    document.querySelector("#product-stock").value = product ? stockOf(product) : "";
    document.querySelector("#product-threshold").value = product?.lowStockThreshold ?? 8;
    document.querySelector("#product-badge").value = product?.badge || "";
    document.querySelector("#product-emoji").value = product?.emoji || "☕";
    document.querySelector("#product-description").value = product?.description || "";
    document.querySelector("#product-image").value = product?.image?.startsWith("http") ? product.image : "";
    document.querySelector("#product-available").checked = product ? !archived(product) && product.available !== false : true;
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
        imageData = canvas.toDataURL("image/jpeg", 0.78);
        if (imageData.length > 900000) { U().toast("That image is still too large. Try a smaller one.", "error"); return; }
        document.querySelector("#product-image").value = "";
        U().toast("Image ready to save", "success");
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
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
      U().toast(error.message || "Could not save the product.", "error");
    }
  }

  function saveProduct(event) {
    event.preventDefault();
    const name = document.querySelector("#product-name").value.trim();
    const categoryName = document.querySelector("#product-category").value.trim();
    const price = Number(document.querySelector("#product-price").value);
    const stock = Number(document.querySelector("#product-stock").value);
    if (!name || !categoryName || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
      A().text("#product-error", "Enter a name, category, price and valid stock quantity.");
      return;
    }
    const nextProducts = products().map((product) => ({ ...product }));
    const nextInventory = { ...inventory() };
    const nextStatus = { ...statuses() };
    const urlValue = document.querySelector("#product-image").value.trim();
    const payload = {
      id: editingId || `product-${Date.now().toString(36)}`,
      name,
      category: categoryName,
      price: Math.round(price * 100) / 100,
      cost: Math.max(0, Number(document.querySelector("#product-cost").value) || 0),
      stock: stock,
      lowStockThreshold: Math.max(1, Number(document.querySelector("#product-threshold").value) || 8),
      badge: document.querySelector("#product-badge").value.trim(),
      emoji: document.querySelector("#product-emoji").value.trim() || "☕",
      description: document.querySelector("#product-description").value.trim(),
      image: urlValue || imageData || "",
      featured: document.querySelector("#product-featured").checked,
      bestSeller: document.querySelector("#product-bestseller").checked,
      available: document.querySelector("#product-available").checked,
      type: "drink",
      options: window.TrippersCatalog.clone(window.TrippersCatalog.products[0]?.options || [])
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
    nextStatus[payload.id] = payload.available ? "Active" : "Archived";
    persist(nextProducts, nextInventory, nextStatus, editingId ? "Product updated across all portals" : "Product added to the shared catalog");
  }

  function toggleArchive(id) {
    const product = products().find((item) => item.id === id);
    if (!product) return;
    const nextStatus = { ...statuses() };
    const nextProducts = products().map((item) => ({ ...item }));
    const restoring = archived(product);
    nextStatus[id] = restoring ? "Active" : "Archived";
    const target = nextProducts.find((item) => item.id === id);
    if (target) target.available = restoring;
    persist(nextProducts, { ...inventory() }, nextStatus, restoring ? "Product restored" : "Product archived");
  }
})();
