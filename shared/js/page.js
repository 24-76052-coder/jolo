(function () {
  "use strict";

  async function start({ roles, portal, page, title, init }) {
    const user = await window.TrippersAuth.require(roles || [portal], portal);
    if (!user) return null;
    await window.TrippersData.ready(user);
    window.TrippersShell.mount({ user, portal, page, title });
    window.TrippersAuth.renderUI(user);
    if (typeof init === "function") await init({ user });
    return user;
  }

  window.TrippersPage = { start };
})();
