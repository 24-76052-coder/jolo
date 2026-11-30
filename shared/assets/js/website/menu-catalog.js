/* Trippers Coffee - Menu category groups, combo expansion, pricing, and purchasability rules.
   IIFE module; exposes one window.Trippers* object. */

(() => {
  "use strict";

  const CATEGORY_GROUPS = [
    { name: "All", label: "All", categories: null },
    { name: "COFFEE", label: "COFFEE", categories: ["COFFEE"] },
    { name: "NON-COFFEE – ICED", label: "NON-COFFEE – ICED", categories: ["NON-COFFEE – ICED"] },
    { name: "PREMIUM NON-COFFEE", label: "PREMIUM NON-COFFEE", categories: ["PREMIUM NON-COFFEE"] },
    { name: "FRAPPE", label: "FRAPPE", categories: ["FRAPPE"] },
    { name: "UBE SERIES", label: "UBE SERIES", categories: ["UBE SERIES"] },
    { name: "MATCHA SERIES", label: "MATCHA SERIES", categories: ["MATCHA SERIES"] }
  ];
  const priceOf = (product) => Math.max(0, Number(product?.price) || 0);

  function basePurchasable(product) {
    if (!product) return false;
    const stock = Number(product.stock);
    return product.available !== false && product.status !== "Archived" && (!Number.isFinite(stock) || stock > 0);
  }

  function comboItemsFor(product, map) {
    if (!Array.isArray(product?.comboItems)) return [];
    return product.comboItems.map((item) => {
      const live = map?.get(String(item.id));
      return { id: String(item.id), name: live?.name || item.name || String(item.id), price: live ? priceOf(live) : priceOf(item), quantity: Math.max(1, Math.round(Number(item.quantity) || 1)) };
    });
  }

  function isPurchasable(product, map) {
    if (!product) return false;
    const parts = comboItemsFor(product, map);
    return parts.length ? parts.every((item) => basePurchasable(map?.get(item.id))) : basePurchasable(product);
  }

  function build(products) {
    const baseProducts = Array.isArray(products) ? products : [];
    const map = new Map(baseProducts.map((product) => [String(product.id), product]));
    const combos = baseProducts.filter((product) => Array.isArray(product.comboItems) && product.comboItems.length);
    return { products: baseProducts, baseProducts, combos, map };
  }

  function unitPrice(product, options = {}) {
    if (!product) return 0;
    return priceOf(product) + (Array.isArray(product.options) ? product.options.reduce((sum, option) => {
      const selected = (option.choices || []).find((choice) => choice.label === options[option.key]);
      return sum + Math.max(0, Number(selected?.price) || 0);
    }, 0) : 0);
  }

  function orderItemsFor(line, product, map) {
    const parts = comboItemsFor(product, map);
    if (parts.length) return parts.map((item) => ({ id: item.id, name: item.name, quantity: item.quantity * line.quantity, price: item.price, options: {}, notes: `Combo: ${product.name}` }));
    return [{ id: String(line.productId), name: product?.name || String(line.productId), quantity: line.quantity, price: unitPrice(product, line.options), options: line.options || {}, notes: "" }];
  }

  function includedItemsFor(product, map) {
    if (Array.isArray(product?.includedItems) && product.includedItems.length) return product.includedItems.map(String).filter(Boolean);
    if (typeof product?.includedItems === "string" && product.includedItems.trim()) return product.includedItems.split(/[,;]/).map((item) => item.trim()).filter(Boolean);
    return comboItemsFor(product, map).map((item) => item.name);
  }

  window.TrippersMenu = { CATEGORY_GROUPS, build, isPurchasable, unitPrice, priceOf, comboItemsFor, includedItemsFor, orderItemsFor };
})();
