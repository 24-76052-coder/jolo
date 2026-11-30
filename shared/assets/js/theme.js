/* Trippers Coffee - Light/dark toggle for admin and staff, persisted in localStorage.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  const STORAGE_KEY = "trippersTheme";
  const root = document.documentElement;
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)");

  function storedTheme() {
    try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
  }

  function syncButtons(theme) {
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      const isLight = theme === "light";
      button.setAttribute("aria-label", isLight ? "Switch to dark mode" : "Switch to light mode");
      button.setAttribute("title", isLight ? "Switch to dark mode" : "Switch to light mode");
      button.setAttribute("aria-pressed", String(isLight));
      button.dataset.themeState = theme;
      const label = button.querySelector("[data-theme-label]");
      const icon = button.querySelector("[data-theme-icon]");
      if (label) label.textContent = isLight ? "Dark" : "Light";
      if (icon) icon.textContent = isLight ? "☾" : "☼";
    });
  }

  function setTheme(theme, persist = true) {
    const next = theme === "light" ? "light" : "dark";
    root.dataset.theme = next;
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, next); } catch { /* Continue without storage. */ }
    }
    syncButtons(next);
  }

  function toggle() {
    setTheme(root.dataset.theme === "light" ? "dark" : "light");
  }

  const reportsPage = document.body?.dataset.page === "admin-reports";
  const initial = storedTheme() || (reportsPage ? "light" : systemDark?.matches ? "dark" : "dark");
  setTheme(initial, false);

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-theme-toggle]");
    if (!button) return;
    event.preventDefault();
    toggle();
  });

  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY && event.newValue) setTheme(event.newValue, false);
  });

  document.addEventListener("DOMContentLoaded", () => syncButtons(root.dataset.theme));

  window.TrippersTheme = { set: setTheme, toggle, sync: () => syncButtons(root.dataset.theme) };
})();
