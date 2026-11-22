(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TrippersCatalog = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const image = (id, width = 900) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=84`;

  const categories = [
    { name: "Coffee", label: "Coffee", size: "HOT/ICED · 16oz", side: "left" },
    { name: "Cold Coffee", label: "Cold Coffee", size: "ICED · 16oz", side: "right" },
    { name: "Frappe", label: "Frappe", size: "22oz", side: "left" },
    { name: "Tea", label: "Tea", size: "HOT/ICED · 16oz", side: "right" },
    { name: "Non-Coffee", label: "Non-Coffee", size: "ICED · 16oz", side: "right" },
    { name: "Bakery", label: "Bakery", size: "BAKED DAILY", side: "left" },
    { name: "Breakfast", label: "Breakfast", size: "ALL DAY", side: "left" }
  ];

  const drinkOptions = [
    {
      key: "size",
      label: "Size",
      required: true,
      choices: [
        { label: "Regular", price: 0 },
        { label: "Large", price: 25 }
      ]
    },
    {
      key: "temperature",
      label: "Temperature",
      required: true,
      choices: [
        { label: "Hot", price: 0 },
        { label: "Iced", price: 0 }
      ]
    },
    {
      key: "sugar",
      label: "Sweetness",
      choices: [
        { label: "Normal", price: 0 },
        { label: "Less sweet", price: 0 },
        { label: "No sugar", price: 0 }
      ]
    },
    {
      key: "addon",
      label: "Add-ons",
      choices: [
        { label: "None", price: 0 },
        { label: "Extra shot", price: 15 },
        { label: "Oat milk", price: 20 }
      ]
    }
  ];

  const products = [
    {
      id: "cafe-latte", name: "Cafe Latte", category: "Coffee", price: 120, cost: 48,
      stock: 28, lowStockThreshold: 8, type: "drink", emoji: "☕",
      description: "Velvety steamed milk and house espresso with a soft, balanced finish.",
      image: image("photo-1495474472287-4d71bcdd2085"), badge: "House favorite",
      featured: true, bestSeller: true, available: true, options: drinkOptions
    },
    {
      id: "americano", name: "Americano", category: "Coffee", price: 110, cost: 35,
      stock: 30, lowStockThreshold: 8, type: "drink", emoji: "☕",
      description: "Bold espresso shots and hot water for a clean, strong cup.",
      image: image("photo-1509042239860-f550ce710b93"), badge: "",
      featured: false, bestSeller: true, available: true, options: drinkOptions
    },
    {
      id: "spanish-latte", name: "Spanish Latte", category: "Coffee", price: 150, cost: 58,
      stock: 24, lowStockThreshold: 8, type: "drink", emoji: "☕",
      description: "Rich espresso blended with sweetened condensed milk for a silky treat.",
      image: image("photo-1461023058943-07fcbe16d735"), badge: "Best Seller",
      featured: true, bestSeller: true, available: true, options: drinkOptions
    },
    {
      id: "caramel-macchiato", name: "Caramel Macchiato", category: "Coffee", price: 160, cost: 62,
      stock: 22, lowStockThreshold: 8, type: "drink", emoji: "☕",
      description: "Silky milk, espresso and a soft ribbon of caramel.",
      image: image("photo-1572442388796-11668a67e53d"), badge: "Popular",
      featured: true, bestSeller: true, available: true, options: drinkOptions
    },
    {
      id: "mocha-latte", name: "Mocha Latte", category: "Coffee", price: 150, cost: 56,
      stock: 20, lowStockThreshold: 8, type: "drink", emoji: "☕",
      description: "Rich cocoa and espresso finished with steamed milk.",
      image: image("photo-1578314675249-a6910f80cc4e"), badge: "",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "caramel-latte", name: "Caramel Latte", category: "Coffee", price: 140, cost: 52,
      stock: 18, lowStockThreshold: 8, type: "drink", emoji: "☕",
      description: "Espresso, steamed milk and a warm caramel finish.",
      image: image("photo-1517701604599-bb29b565090c"), badge: "",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "vietnamese", name: "Vietnamese Coffee", category: "Coffee", price: 130, cost: 46,
      stock: 16, lowStockThreshold: 6, type: "drink", emoji: "☕",
      description: "Dark roast coffee with condensed milk, served bold and sweet.",
      image: image("photo-1514432324607-a09d9b4aefdd"), badge: "",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "iced-caramel-latte", name: "Iced Caramel Latte", category: "Cold Coffee", price: 145, cost: 54,
      stock: 18, lowStockThreshold: 8, type: "drink", emoji: "🥤",
      description: "Smooth espresso over ice with sweet caramel drizzle and frothy milk.",
      image: image("photo-1461023058943-07fcbe16d735"), badge: "Best Seller",
      featured: true, bestSeller: true, available: true, options: drinkOptions
    },
    {
      id: "cold-brew", name: "Cold Brew", category: "Cold Coffee", price: 140, cost: 42,
      stock: 14, lowStockThreshold: 6, type: "drink", emoji: "🧊",
      description: "Slow-steeped for 18 hours. Smooth, bold and refreshing.",
      image: image("photo-1517701604599-bb29b565090c"), badge: "Popular",
      featured: true, bestSeller: true, available: true, options: drinkOptions
    },
    {
      id: "iced-shaken-espresso", name: "Iced Shaken Espresso", category: "Cold Coffee", price: 135, cost: 48,
      stock: 12, lowStockThreshold: 6, type: "drink", emoji: "🧊",
      description: "A bright, layered iced espresso with a touch of sweetness.",
      image: image("photo-1509042239860-f550ce710b93"), badge: "",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "java-chip-frappe", name: "Java Chip Frappe", category: "Frappe", price: 175, cost: 72,
      stock: 9, lowStockThreshold: 5, type: "drink", emoji: "🥤",
      description: "Blended coffee with real chocolate chips and whipped cream.",
      image: image("photo-1572442388796-11668a67e53d"), badge: "Best Seller",
      featured: true, bestSeller: true, available: true, options: drinkOptions
    },
    {
      id: "caramel-frappe", name: "Caramel Frappe", category: "Frappe", price: 175, cost: 70,
      stock: 11, lowStockThreshold: 5, type: "drink", emoji: "🥤",
      description: "Ice-blended caramel coffee with a cloud of whipped cream.",
      image: image("photo-1541167760496-1628856ab772"), badge: "",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "cookies-cream-frappe", name: "Cookies & Cream Frappe", category: "Frappe", price: 180, cost: 74,
      stock: 8, lowStockThreshold: 5, type: "drink", emoji: "🥤",
      description: "Creamy blended vanilla, chocolate cookie crumbs and espresso.",
      image: image("photo-1572490122747-3968b75cc699"), badge: "New",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "matcha-latte", name: "Matcha Latte", category: "Tea", price: 160, cost: 62,
      stock: 7, lowStockThreshold: 6, type: "drink", emoji: "🍵",
      description: "Ceremonial matcha whisked with silky steamed milk.",
      image: image("photo-1515823064-d6e0c04616a7"), badge: "Best Seller",
      featured: true, bestSeller: true, available: true, options: drinkOptions
    },
    {
      id: "iced-green-tea", name: "Iced Green Tea", category: "Tea", price: 125, cost: 38,
      stock: 20, lowStockThreshold: 8, type: "drink", emoji: "🍵",
      description: "Light, citrusy green tea brewed fresh and served over ice.",
      image: image("photo-1556679343-c7306c1976bc"), badge: "",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "strawberry-latte", name: "Strawberry Latte", category: "Non-Coffee", price: 150, cost: 54,
      stock: 15, lowStockThreshold: 6, type: "drink", emoji: "🍓",
      description: "Sweet strawberry milk with a creamy, refreshing finish.",
      image: image("photo-1553530666-ba11a7da3888"), badge: "Popular",
      featured: true, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "ube-latte", name: "Ube Latte", category: "Non-Coffee", price: 150, cost: 56,
      stock: 13, lowStockThreshold: 6, type: "drink", emoji: "🍠",
      description: "Velvety purple yam and milk with a gently sweet finish.",
      image: image("photo-1517701604599-bb29b565090c"), badge: "",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "cookies-and-cream", name: "Cookies & Cream", category: "Non-Coffee", price: 160, cost: 58,
      stock: 10, lowStockThreshold: 5, type: "drink", emoji: "🥛",
      description: "Chilled milk, vanilla and chocolate cookie crumble.",
      image: image("photo-1572490122747-3968b75cc699"), badge: "",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "biscoff-latte", name: "Biscoff Latte", category: "Non-Coffee", price: 170, cost: 64,
      stock: 6, lowStockThreshold: 6, type: "drink", emoji: "🍪",
      description: "Caramelized biscuit spread, milk and a warm spiced finish.",
      image: image("photo-1461023058943-07fcbe16d735"), badge: "New",
      featured: false, bestSeller: false, available: true, options: drinkOptions
    },
    {
      id: "butter-croissant", name: "Butter Croissant", category: "Bakery", price: 85, cost: 34,
      stock: 12, lowStockThreshold: 6, type: "food", emoji: "🥐",
      description: "Flaky, golden layers made with real butter and baked fresh daily.",
      image: image("photo-1555507036-ab1f4038808a"), badge: "Baked Today",
      featured: true, bestSeller: true, available: true, options: []
    },
    {
      id: "blueberry-muffin", name: "Blueberry Muffin", category: "Bakery", price: 70, cost: 28,
      stock: 9, lowStockThreshold: 6, type: "food", emoji: "🧁",
      description: "A bakery classic with a tender crumb and bright berries.",
      image: image("photo-1587314168485-3236d6710814"), badge: "",
      featured: false, bestSeller: false, available: true, options: []
    },
    {
      id: "chocolate-croissant", name: "Chocolate Croissant", category: "Bakery", price: 95, cost: 38,
      stock: 7, lowStockThreshold: 5, type: "food", emoji: "🥐",
      description: "Buttery pastry filled with dark chocolate and baked until crisp.",
      image: image("photo-1623334044303-241021148842"), badge: "",
      featured: false, bestSeller: false, available: true, options: []
    },
    {
      id: "breakfast-sandwich", name: "Egg & Cheddar Sandwich", category: "Breakfast", price: 165, cost: 70,
      stock: 8, lowStockThreshold: 5, type: "food", emoji: "🥪",
      description: "Soft egg, aged cheddar and a warm toasted ciabatta.",
      image: image("photo-1525351484163-7529414344d8"), badge: "Popular",
      featured: true, bestSeller: false, available: true, options: []
    },
    {
      id: "granola-bar", name: "Honey Granola Bar", category: "Breakfast", price: 65, cost: 24,
      stock: 18, lowStockThreshold: 6, type: "food", emoji: "🍫",
      description: "A chewy oat bar with honey, seeds and just enough crunch.",
      image: image("photo-1558961363-fa8fdf82db35"), badge: "",
      featured: false, bestSeller: false, available: true, options: []
    }
  ];

  const byId = (id) => products.find((product) => product.id === id) || null;
  const clone = (value) => JSON.parse(JSON.stringify(value));

  return {
    categories,
    products,
    byId,
    clone,
    categoryNames: ["All", ...categories.map((category) => category.name)],
    defaults: {
      taxRate: 0.08,
      deliveryFee: 60,
      lowStockThreshold: 8,
      currency: "PHP"
    }
  };
});
