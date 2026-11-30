/* Trippers Coffee - Per-page bootstrap for admin and staff modules: auth, shell, and data warm-up.
   IIFE module; exposes one window.Trippers* object. */

(function () {
  "use strict";

  async function start({ roles, portal, page, title, init }) {
    const user = await window.TrippersAuth.require(roles || [portal], portal);
    if (!user) return null;
    // Mount the authenticated shell before loading store data. If a stale or
    // unavailable database endpoint fails, navigation and page-level recovery
    // remain visible instead of leaving an empty sidebar and top bar.
    window.TrippersShell.mount({ user, portal, page, title });
    window.TrippersAuth.renderUI(user);
    try {
      await window.TrippersData.ready(user);
    } catch (error) {
      console.error("Trippers store state could not be loaded.", error);
      window.TrippersUI?.toast?.("Some live data could not be loaded. Refresh the page or contact an administrator.", "error");
    }
    if (typeof init === "function") await init({ user });
    return user;
  }

  window.TrippersPage = { start };
})();
