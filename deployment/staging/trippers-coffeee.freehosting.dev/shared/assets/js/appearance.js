/* ==========================================================================
   Trippers Coffee — shared appearance engine

   Nine coordinated dashboard themes. There are no manual colour pickers:
   choosing a preset derives every surface, text, border, status and button
   colour from that theme and saves it immediately for the current portal.
   ========================================================================== */
(function () {
  "use strict";

  const SIDEBAR_KEY = "trippersAdminSidebarCollapsed";
  const DEFAULT_PRESET_ID = "espresso-gold";
  const REPORTS_THEME_KEY = "trippersReportsTheme";
  const APPEARANCE_KEY = "trippersAppearancePreference";

  const isReportsPage = () => document.body?.dataset.page === "admin-reports";
  const reportsThemeOverride = () => {
    try {
      const value = localStorage.getItem(REPORTS_THEME_KEY);
      return value === "light" || value === "dark" ? value : null;
    } catch { return null; }
  };
  const rememberReportsTheme = (mode) => {
    if (!isReportsPage()) return;
    try { localStorage.setItem(REPORTS_THEME_KEY, mode); } catch { /* storage may be blocked */ }
  };

  // ---- Preset catalogue ----
  // Exactly nine coordinated presets. The IDs stay stable so saved accounts
  // keep their theme when the display names are refined.
  const PRESETS = [
    {
      id: "espresso-gold",
      name: "Coffee Classic",
      defaultMode: "dark",
      colors: {
        bgMain: "#160F0B", bgSidebar: "#20150F", bgHeader: "#1A110C",
        bgCard: "#291A12", bgSecondary: "#352318", colorPrimary: "#DDA52D",
        colorSecondary: "#C96B2C", textPrimary: "#F4E6D2", textSecondary: "#C1A68A",
        danger: "#C85B45", warning: "#E0A93A", success: "#68A879"
      }
    },
    {
      id: "copper-brew",
      name: "Espresso",
      defaultMode: "dark",
      colors: {
        bgMain: "#120C08", bgSidebar: "#1B120C", bgHeader: "#0D0806",
        bgCard: "#24170F", bgSecondary: "#2F1D12", colorPrimary: "#C98B4B",
        colorSecondary: "#A8642F", textPrimary: "#F5E7D6", textSecondary: "#C9A98B",
        danger: "#C25843", warning: "#DDA24C", success: "#6F9B72"
      }
    },
    {
      id: "mocha-cream",
      name: "Mocha",
      defaultMode: "dark",
      colors: {
        bgMain: "#241A12", bgSidebar: "#2E2118", bgHeader: "#1E150F",
        bgCard: "#35251A", bgSecondary: "#45301F", colorPrimary: "#E0B07A",
        colorSecondary: "#C99A6B", textPrimary: "#F8EDDD", textSecondary: "#D8C2A8",
        danger: "#C86B54", warning: "#E7B45E", success: "#86A97A"
      }
    },
    {
      id: "vanilla-cream",
      name: "Cream Latte",
      defaultMode: "light",
      colors: {
        bgMain: "#F6EADB", bgSidebar: "#E8D6BE", bgHeader: "#FCF5EA",
        bgCard: "#FFF9F0", bgSecondary: "#F0DFC7", colorPrimary: "#8A5428",
        colorSecondary: "#B27135", textPrimary: "#352318", textSecondary: "#6E5441",
        danger: "#A94435", warning: "#C77A21", success: "#4F7E56"
      }
    },
    {
      id: "forest-mocha",
      name: "Forest",
      defaultMode: "dark",
      colors: {
        bgMain: "#121A13", bgSidebar: "#172117", bgHeader: "#0D140E",
        bgCard: "#1E2A1E", bgSecondary: "#283728", colorPrimary: "#C9A24A",
        colorSecondary: "#6F8F63", textPrimary: "#F1EAD9", textSecondary: "#B9B39C",
        danger: "#B85C45", warning: "#D8A94F", success: "#6F9B72"
      }
    },
    {
      id: "cinnamon-roast",
      name: "Burgundy",
      defaultMode: "dark",
      colors: {
        bgMain: "#1A0E12", bgSidebar: "#241318", bgHeader: "#140A0D",
        bgCard: "#2E1820", bgSecondary: "#3B1F29", colorPrimary: "#D9A06B",
        colorSecondary: "#A84E63", textPrimary: "#F7E7E9", textSecondary: "#D3B0B6",
        danger: "#D05C62", warning: "#E0A24F", success: "#7C9C72"
      }
    },
    {
      id: "midnight-coffee",
      name: "Midnight",
      defaultMode: "dark",
      colors: {
        bgMain: "#121417", bgSidebar: "#191C21", bgHeader: "#0E1013",
        bgCard: "#22262C", bgSecondary: "#2C323A", colorPrimary: "#E2B44F",
        colorSecondary: "#6D8BB3", textPrimary: "#F2ECE2", textSecondary: "#B6AE9F",
        danger: "#C85B45", warning: "#E3B45F", success: "#6FA487"
      }
    },
    {
      id: "hazelnut-brown",
      name: "Rose Gold",
      defaultMode: "dark",
      colors: {
        bgMain: "#1C1214", bgSidebar: "#26171A", bgHeader: "#150C0F",
        bgCard: "#2F1C21", bgSecondary: "#3D242B", colorPrimary: "#E0A899",
        colorSecondary: "#C97C86", textPrimary: "#F8E9E6", textSecondary: "#D8B7B4",
        danger: "#D05C62", warning: "#E0A24F", success: "#7C9C72"
      }
    },
    {
      id: "caramel-latte",
      name: "Caramel",
      defaultMode: "light",
      colors: {
        bgMain: "#F3E2CE", bgSidebar: "#E5CDB2", bgHeader: "#FAF0E3",
        bgCard: "#FFF8EE", bgSecondary: "#EED9BF", colorPrimary: "#9A5B22",
        colorSecondary: "#C0823F", textPrimary: "#352318", textSecondary: "#6E5441",
        danger: "#A94435", warning: "#C77A21", success: "#4F7E56"
      }
    }
  ];

  const DEFAULT_PRESET = PRESETS[0];
  const DEFAULT_SETTINGS = {
    preset: DEFAULT_PRESET_ID,
    colors: { ...DEFAULT_PRESET.colors },
    buttons: {},
    radius: "medium",
    density: "comfortable",
    font: "montserrat",
    sidebar: "collapsible",
    mode: DEFAULT_PRESET.defaultMode
  };

  let state = clone(DEFAULT_SETTINGS);
  let previousState = null;
  let savedPreset = DEFAULT_PRESET_ID;
  let savedMode = DEFAULT_PRESET.defaultMode;
  let previewDirty = false;
  let saving = false;
  let bound = false;

  /* ---------- colour + object utilities ------------------------------------ */

  // ---- Colour and state helpers ----
  function clone(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch { return value; }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function toHex(value) {
    let hex = String(value == null ? "" : value).trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(hex)) hex = hex.split("").map((char) => char + char).join("");
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
    return "#" + hex.toUpperCase();
  }

  function hexToRgb(hex) {
    const value = toHex(hex) || "#000000";
    return [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];
  }

  function rgbToHex(r, g, b) {
    const part = (value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
    return ("#" + part(r) + part(g) + part(b)).toUpperCase();
  }

  function mix(first, second, amount) {
    const a = hexToRgb(first);
    const b = hexToRgb(second);
    const ratio = Math.max(0, Math.min(1, Number(amount) || 0));
    return rgbToHex(a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio, a[2] + (b[2] - a[2]) * ratio);
  }

  function lighten(hex, amount) { return mix(hex, "#FFF6E9", amount); }
  function darken(hex, amount) { return mix(hex, "#241609", amount); }

  function luminance(hex) {
    const channels = hexToRgb(hex).map((value) => {
      const channel = value / 255;
      return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    });
    return (channels[0] * 0.2126) + (channels[1] * 0.7152) + (channels[2] * 0.0722);
  }

  function contrastText(hex) { return luminance(hex) > 0.34 ? "#241609" : "#FFF8EF"; }

  function deriveButtons(colors, mode) {
    const primary = colors.colorPrimary;
    return {
      btnPrimaryBg: primary,
      btnPrimaryText: contrastText(primary),
      btnPrimaryHover: colors.colorPrimary === "#DDA52D" && mode === "dark"
        ? "#F0BC48"
        : (mode === "light" ? darken(primary, .12) : lighten(primary, .12)),
      btnPrimaryActive: mix(primary, colors.bgMain, .20),
      btnSecondaryBg: colors.bgSecondary,
      btnSecondaryText: primary,
      btnSecondaryHover: mix(colors.bgSecondary, primary, .22),
      btnSecondaryBorder: primary,
      btnDanger: colors.danger,
      btnDangerText: contrastText(colors.danger),
      btnDangerHover: lighten(colors.danger, .12),
      btnWarning: colors.warning,
      btnWarningText: contrastText(colors.warning),
      btnWarningHover: lighten(colors.warning, .12),
      btnSuccess: colors.success,
      btnSuccessText: contrastText(colors.success),
      btnSuccessHover: lighten(colors.success, .12),
      btnBorder: colors.colorPrimary === "#DDA52D" && mode === "dark"
        ? "#50351F"
        : mix(colors.bgSidebar, primary, .32),
      btnDisabledBg: mix(colors.bgSecondary, colors.bgMain, .28),
      btnDisabledText: mix(colors.textSecondary, colors.bgSecondary, .35)
    };
  }

  function deriveLightPalette(colors) {
    return {
      bgMain: mix(colors.bgMain, "#F8F0E4", .88),
      bgSidebar: mix(colors.bgSidebar, "#F1E5D4", .84),
      bgHeader: mix(colors.bgHeader, "#FCF6ED", .90),
      bgCard: mix(colors.bgCard, "#FFFCF7", .92),
      bgSecondary: mix(colors.bgSecondary, "#F5EADB", .84),
      colorPrimary: darken(colors.colorPrimary, .18),
      colorSecondary: darken(colors.colorSecondary, .12),
      textPrimary: darken(colors.textPrimary, .72),
      textSecondary: darken(colors.textSecondary, .52),
      danger: darken(colors.danger, .30),
      warning: darken(colors.warning, .26),
      success: darken(colors.success, .32)
    };
  }

  function deriveDarkPalette(colors) {
    return {
      bgMain: mix(colors.bgMain, "#160F0B", .74),
      bgSidebar: mix(colors.bgSidebar, "#20150F", .70),
      bgHeader: mix(colors.bgHeader, "#1A110C", .78),
      bgCard: mix(colors.bgCard, "#291A12", .68),
      bgSecondary: mix(colors.bgSecondary, "#352318", .60),
      colorPrimary: lighten(colors.colorPrimary, .30),
      colorSecondary: lighten(colors.colorSecondary, .22),
      textPrimary: lighten(colors.textPrimary, .82),
      textSecondary: lighten(colors.textSecondary, .54),
      danger: lighten(colors.danger, .16),
      warning: lighten(colors.warning, .16),
      success: lighten(colors.success, .16)
    };
  }

  function presetById(id) { return PRESETS.find((item) => item.id === id) || DEFAULT_PRESET; }
  function presetName(id) { return presetById(id).name; }

  function normaliseSettings(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const preset = PRESETS.find((item) => item.id === source.preset) || DEFAULT_PRESET;
    const mode = source.mode === "light" || source.mode === "dark" ? source.mode : preset.defaultMode;
    const colors = { ...preset.colors };
    return {
      preset: preset.id,
      colors,
      buttons: deriveButtons(colors, mode),
      radius: ["small", "medium", "large", "xl"].includes(source.radius) ? source.radius : DEFAULT_SETTINGS.radius,
      density: ["compact", "comfortable", "spacious"].includes(source.density) ? source.density : DEFAULT_SETTINGS.density,
      font: ["montserrat", "inter", "poppins", "roboto", "playfair"].includes(source.font) ? source.font : DEFAULT_SETTINGS.font,
      sidebar: ["collapsible", "fixed"].includes(source.sidebar) ? source.sidebar : DEFAULT_SETTINGS.sidebar,
      mode
    };
  }

  // Mirror the saved preset locally so public pages (including the sign-in
  // screen) can use the last appearance the user chose without a session.
  function readCachedAppearance() {
    try {
      const raw = localStorage.getItem(APPEARANCE_KEY);
      if (!raw) return null;
      const value = JSON.parse(raw);
      const preset = presetById(value.preset || value.themeId);
      return {
        preset: preset.id,
        mode: value.mode === "light" || value.mode === "dark" ? value.mode : preset.defaultMode
      };
    } catch { return null; }
  }

  function cacheAppearance() {
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ preset: state.preset, mode: state.mode }));
    } catch { /* storage may be blocked */ }
  }

  function notify(message, tone) {
    if (window.TrippersUI?.toast) {
      window.TrippersUI.toast(message, tone || "success");
      return;
    }
    if (tone === "error") window.console?.error(message);
    else window.console?.info(message);
  }

  function activePalette() {
    const preset = presetById(state.preset);
    if (state.mode === "light") {
      return preset.defaultMode === "light" ? { ...state.colors } : deriveLightPalette(state.colors);
    }
    return preset.defaultMode === "light" ? deriveDarkPalette(state.colors) : { ...state.colors };
  }

  /* ---------- public engine operations ------------------------------------- */

  // ---- Persistence: load, save, reset ----
  function loadAppearanceSettings() {
    const cached = readCachedAppearance();
    state = normaliseSettings(cached);
    savedPreset = state.preset;
    savedMode = state.mode;
    if (isReportsPage()) state.mode = reportsThemeOverride() || "light";
    applyVariables();
    window.TrippersAPI?.getPreferences?.().then((result) => {
      const preset = presetById(result.themeId);
      const serverMode = result.mode === "light" || result.mode === "dark" ? result.mode : preset.defaultMode;
      // A signed-out visitor keeps the latest locally mirrored choice; re-read
      // it here so a slow preferences response cannot overwrite a newer local
      // selection. Signed-in users always receive their own server preference,
      // including the default theme. Never mix the two sources.
      const latestCached = readCachedAppearance();
      const useLocal = result.authenticated === false && latestCached;
      savedPreset = useLocal ? latestCached.preset : preset.id;
      savedMode = useLocal ? latestCached.mode : serverMode;
      if (isReportsPage()) savedMode = reportsThemeOverride() || "light";
      if (previewDirty) {
        // The user started a preview before the preferences request returned.
        // Keep their selection but still record what the server considers saved.
        updateLivePreview();
        mountAppearance();
        return;
      }
      state = normaliseSettings({ preset: savedPreset, mode: savedMode });
      cacheAppearance();
      applyVariables();
      mountAppearance();
    }).catch(() => { /* Keep the local or default appearance until a session is available. */ });
    return clone(state);
  }

  function syncSaveState() {
    const pending = state.preset !== savedPreset || state.mode !== savedMode;
    document.querySelectorAll("[data-appearance-status]").forEach((badge) => {
      badge.hidden = false;
      badge.textContent = saving
        ? "Applying theme…"
        : pending
          ? "Previewing changes — apply to save"
          : "Saved to your account";
      badge.classList.toggle("is-pending", pending || saving);
    });
    document.querySelectorAll("[data-appearance-apply]").forEach((button) => {
      button.disabled = saving || pending === false;
    });
  }

  async function saveAppearanceSettings(options = {}) {
    if (saving) return false;
    previousState = clone(state);
    saving = true;
    syncSaveState();
    try {
      await window.TrippersAPI.updatePreferences({ themeId: presetById(state.preset).id, mode: state.mode });
      savedPreset = presetById(state.preset).id;
      savedMode = state.mode;
      previewDirty = false;
      cacheAppearance();
      if (!options.silent) notify(options.message || `${presetName(state.preset)} theme applied.`);
      return true;
    } catch (error) {
      notify(error.message || "The theme could not be saved to your account.", "error");
      return false;
    } finally {
      saving = false;
      syncSaveState();
    }
  }

  // Selecting a card previews the theme everywhere. It is only written to the
  // signed-in user's preferences when Apply Theme is pressed.
  function applyThemePreset(id, options = {}) {
    const preset = presetById(id);
    state.preset = preset.id;
    state.colors = { ...preset.colors };
    state.mode = preset.defaultMode;
    state.buttons = deriveButtons(state.colors, state.mode);
    applyVariables();
    if (options.persist === true) {
      saveAppearanceSettings({
        silent: options.silent,
        message: options.message || `${preset.name} theme applied across the dashboard.`
      });
    }
    return clone(state);
  }

  function applySelectedTheme() {
    if (state.preset === savedPreset && state.mode === savedMode) {
      notify(`${presetName(state.preset)} is already your active theme.`, "info");
      return Promise.resolve(true);
    }
    previewDirty = true;
    return saveAppearanceSettings({ message: `${presetName(state.preset)} theme applied.` });
  }

  function resetAppearanceSettings() {
    previewDirty = true;
    applyThemePreset(DEFAULT_PRESET_ID);
    return saveAppearanceSettings({ message: "Appearance reset to Espresso Gold." });
  }

  function restorePreviousSettings() {
    if (!previousState) {
      notify("No previous theme is available yet.", "info");
      return Promise.resolve(false);
    }
    previewDirty = true;
    state = normaliseSettings(previousState);
    applyVariables();
    return saveAppearanceSettings({ silent: true, message: "Previous theme restored." })
      .then((saved) => {
        if (saved) notify("Previous theme restored.");
        return saved;
      });
  }

  function updateLivePreview() {
    const preset = presetById(state.preset);
    const name = preset.name;
    document.querySelectorAll("[data-appearance-current]").forEach((node) => { node.textContent = name.toUpperCase(); });
    document.querySelectorAll("[data-appearance-name]").forEach((node) => { node.textContent = name; });
    document.querySelectorAll("[data-appearance-theme]").forEach((card) => {
      const selected = card.dataset.appearanceTheme === state.preset;
      card.classList.toggle("is-selected", selected);
      card.setAttribute("aria-pressed", String(selected));
    });
    syncSaveState();
  }

  function applyVariables() {
    const palette = activePalette();
    const buttons = deriveButtons(palette, state.mode);
    const primary = palette.colorPrimary;
    const secondary = palette.colorSecondary;
    const borderColor = buttons.btnBorder;
    const light = state.mode === "light";

    const variants = {
      "--bg-hover": light ? mix(palette.bgSecondary, "#FFFFFF", .10) : mix(palette.bgSecondary, primary, .12),
      "--border-color": borderColor,
      "--border-bright": mix(borderColor, primary, .38),
      "--color-primary-hover": buttons.btnPrimaryHover,
      "--color-secondary-hover": light ? darken(secondary, .10) : lighten(secondary, .12),
      "--text-muted": light ? darken(palette.textSecondary, .22) : palette.textSecondary,
      "--color-caramel": mix(secondary, palette.textPrimary, .38),
      "--color-clay": mix(secondary, palette.bgMain, .18),
      "--color-caramel-dark": mix(secondary, palette.bgMain, .42),
      "--status-available": buttons.btnSuccess,
      "--status-completed": buttons.btnSuccess,
      "--status-out": buttons.btnDanger,
      "--status-cancelled": buttons.btnDanger,
      "--status-low": buttons.btnWarning,
      "--status-available-text": light ? darken(buttons.btnSuccess, .42) : lighten(buttons.btnSuccess, .18),
      "--status-out-text": light ? darken(buttons.btnDanger, .38) : lighten(buttons.btnDanger, .18)
    };

    // Chart series come from the active palette. Reports read these variables
    // instead of carrying a second, page-local colour palette.
    const series = [
      primary,
      secondary,
      buttons.btnSuccess,
      buttons.btnWarning,
      buttons.btnDanger,
      mix(primary, palette.textPrimary, .42),
      mix(secondary, palette.bgMain, .32),
      mix(buttons.btnSuccess, palette.bgMain, .28),
      mix(buttons.btnWarning, palette.bgMain, .28),
      mix(buttons.btnDanger, palette.bgMain, .28),
      mix(primary, palette.bgSecondary, .48),
      mix(secondary, palette.textSecondary, .40)
    ];
    series.forEach((color, index) => {
      variants[`--report-series-${index}`] = light && index > 1
        ? darken(color, .12)
        : (index > 1 ? lighten(color, .10) : color);
    });

    const radius = { small: "8px", medium: "14px", large: "20px", xl: "28px" }[state.radius] || "14px";
    const density = {
      compact: { gap: "9px", padY: "12px", padX: "14px", stat: "120px", main: "20px" },
      comfortable: { gap: "14px", padY: "18px", padX: "20px", stat: "152px", main: "30px" },
      spacious: { gap: "22px", padY: "26px", padX: "28px", stat: "188px", main: "42px" }
    }[state.density] || { gap: "14px", padY: "18px", padX: "20px", stat: "152px", main: "30px" };
    // Keep the Trippers Coffee type identity across every saved font choice.
    const brandFont = { body: '"Montserrat", Arial, sans-serif', heading: '"Cormorant Garamond", Georgia, serif' };
    const font = {
      montserrat: brandFont,
      inter: brandFont,
      poppins: brandFont,
      roboto: brandFont,
      playfair: brandFont
    }[state.font] || brandFont;

    const cssVars = Object.assign({
      "--bg-main": palette.bgMain,
      "--bg-sidebar": palette.bgSidebar,
      "--bg-header": palette.bgHeader,
      "--bg-card": palette.bgCard,
      "--bg-secondary": palette.bgSecondary,
      "--color-primary": primary,
      "--color-secondary": secondary,
      "--text-primary": palette.textPrimary,
      "--text-secondary": palette.textSecondary,
      "--btn-primary-bg": buttons.btnPrimaryBg,
      "--btn-primary-text": buttons.btnPrimaryText,
      "--btn-primary-hover": buttons.btnPrimaryHover,
      "--btn-primary-active": buttons.btnPrimaryActive,
      "--btn-secondary-bg": buttons.btnSecondaryBg,
      "--btn-secondary-text": buttons.btnSecondaryText,
      "--btn-secondary-hover": buttons.btnSecondaryHover,
      "--btn-secondary-border": buttons.btnSecondaryBorder,
      "--btn-danger": buttons.btnDanger,
      "--btn-danger-text": buttons.btnDangerText,
      "--btn-danger-hover": buttons.btnDangerHover,
      "--btn-warning": buttons.btnWarning,
      "--btn-warning-text": buttons.btnWarningText,
      "--btn-warning-hover": buttons.btnWarningHover,
      "--btn-success": buttons.btnSuccess,
      "--btn-success-text": buttons.btnSuccessText,
      "--btn-success-hover": buttons.btnSuccessHover,
      "--btn-border": buttons.btnBorder,
      "--btn-disabled-bg": buttons.btnDisabledBg,
      "--btn-disabled-text": buttons.btnDisabledText,
      "--ui-radius": radius,
      "--ui-gap": density.gap,
      "--card-pad-y": density.padY,
      "--card-pad-x": density.padX,
      "--stat-min-height": density.stat,
      "--main-pad-top": density.main,
      "--font-body": font.body,
      "--font-heading": font.heading
    }, variants);

    const rgbVars = {
      "--color-primary-rgb": primary,
      "--color-secondary-rgb": secondary,
      "--text-primary-rgb": palette.textPrimary,
      "--border-color-rgb": borderColor,
      "--bg-main-rgb": palette.bgMain,
      "--bg-sidebar-rgb": palette.bgSidebar,
      "--bg-header-rgb": palette.bgHeader,
      "--bg-card-rgb": palette.bgCard,
      "--bg-secondary-rgb": palette.bgSecondary,
      "--status-available-rgb": buttons.btnSuccess,
      "--status-out-rgb": buttons.btnDanger,
      "--status-warning-rgb": buttons.btnWarning
    };
    Object.keys(rgbVars).forEach((name) => {
      cssVars[name] = hexToRgb(rgbVars[name]).join(", ");
    });

    Object.keys(cssVars).forEach((name) => {
      document.documentElement.style.setProperty(name, cssVars[name]);
    });

    document.documentElement.dataset.theme = state.mode;
    if (window.TrippersTheme?.set) window.TrippersTheme.set(state.mode, false);

    document.body?.classList.toggle("admin-sidebar-fixed", state.sidebar === "fixed");
    if (state.sidebar === "fixed") {
      document.body?.classList.remove("admin-sidebar-collapsed");
      try { localStorage.setItem(SIDEBAR_KEY, "0"); } catch { /* storage may be blocked */ }
    }

    updateLivePreview();
    return cssVars;
  }

  /* ---------- preset-only appearance UI ------------------------------------ */

  // ---- Settings panel rendering ----
  function themeCardMarkup(preset) {
    const colors = preset.colors;
    const buttons = deriveButtons(colors, preset.defaultMode);
    const paletteLine = [
      colors.bgMain, colors.bgSidebar, colors.bgCard, colors.colorPrimary,
      colors.colorSecondary, colors.textPrimary
    ];
    const samples = [
      { label: "Background", color: colors.bgMain, text: colors.textPrimary },
      { label: "Surface", color: colors.bgCard, text: colors.textPrimary },
      { label: "Accent", color: colors.colorPrimary, text: contrastText(colors.colorPrimary) },
      { label: "Button", color: buttons.btnPrimaryBg, text: buttons.btnPrimaryText }
    ];
    return `<button type="button" class="appearance-theme-card" data-appearance-theme="${preset.id}" aria-pressed="false" aria-label="Select ${escapeHtml(preset.name)} theme">
      <span class="appearance-theme-head">
        <span class="appearance-theme-dot" style="background:${colors.colorPrimary}"></span>
        <span class="appearance-theme-name">${escapeHtml(preset.name)}</span>
        <span class="appearance-theme-check"><i class="bi bi-check-circle-fill" aria-hidden="true"></i></span>
      </span>
      <span class="appearance-theme-palette" aria-hidden="true">${paletteLine.map((color) => `<i style="background:${color}"></i>`).join("")}</span>
      <span class="appearance-theme-samples">
        ${samples.map((sample) => `<span class="appearance-sample"><i style="background:${sample.color};color:${sample.text}">Aa</i><small>${sample.label}</small></span>`).join("")}
      </span>
      <span class="appearance-theme-buttons">
        <span style="background:${buttons.btnPrimaryBg};color:${buttons.btnPrimaryText}">Primary</span>
        <span style="background:${buttons.btnSecondaryBg};color:${buttons.btnSecondaryText};border-color:${buttons.btnSecondaryBorder}">Secondary</span>
      </span>
    </button>`;
  }

  function appearanceMarkup() {
    return `<section class="manage-card appearance-settings" aria-labelledby="appearance-title">
      <div class="manage-card-head">
        <span class="appearance-head-icon"><i class="bi bi-palette" aria-hidden="true"></i></span>
        <div>
          <h2 id="appearance-title">Appearance</h2>
          <p>Choose one of nine coordinated themes. Surfaces, text, borders and every button update instantly.</p>
        </div>
        <span class="appearance-current-label" data-appearance-current>${escapeHtml(presetName(state.preset).toUpperCase())}</span>
      </div>
      <div class="manage-card-body appearance-body">
        <div class="appearance-layout">
          <div class="appearance-theme-column">
            <div class="appearance-section-label"><span>Color themes</span><small>9 presets · one click</small></div>
            <div class="appearance-theme-grid" data-appearance-cards>${PRESETS.map(themeCardMarkup).join("")}</div>
          </div>
          <aside class="appearance-preview-column" aria-label="Live appearance preview">
            <div class="appearance-section-label"><span>Live preview</span><i class="bi bi-eye" aria-hidden="true"></i></div>
            <div class="appearance-demo">
              <div class="appearance-demo-sidebar">
                <span class="appearance-demo-brand"><i class="bi bi-cup-hot" aria-hidden="true"></i> Trippers</span>
                <span class="appearance-demo-nav is-active"><i class="bi bi-speedometer2" aria-hidden="true"></i> Dashboard</span>
                <span class="appearance-demo-nav"><i class="bi bi-box-seam" aria-hidden="true"></i> Products</span>
                <span class="appearance-demo-nav"><i class="bi bi-receipt" aria-hidden="true"></i> Orders</span>
                <span class="appearance-demo-nav"><i class="bi bi-gear" aria-hidden="true"></i> Settings</span>
              </div>
              <div class="appearance-demo-main">
                <div class="appearance-demo-topbar"><span>TRIPPERS COFFEE</span><i class="bi bi-bell" aria-hidden="true"></i></div>
                <div class="appearance-demo-content">
                  <p class="appearance-demo-kicker">YOUR WORKSPACE</p>
                  <h3>Dashboard</h3>
                  <div class="appearance-demo-stats">
                    <span><small>Sales today</small><strong>₱4,820</strong></span>
                    <span><small>Orders</small><strong>24</strong></span>
                  </div>
                  <div class="appearance-demo-controls">
                    <input class="appearance-demo-input" value="Search orders…" readonly aria-label="Sample search field">
                    <button type="button" class="appearance-demo-button primary">Add new</button>
                    <button type="button" class="appearance-demo-button secondary">Filter</button>
                  </div>
                  <div class="appearance-demo-status">
                    <span class="good">Available</span><span class="warn">Low stock</span><span class="bad">Cancelled</span>
                  </div>
                </div>
              </div>
            </div>
            <p class="appearance-preview-note">Active theme: <strong data-appearance-name>${escapeHtml(presetName(state.preset))}</strong></p>
            <div class="appearance-save-row">
              <span class="appearance-save-status"><i class="bi bi-check2-circle" aria-hidden="true"></i> <span data-appearance-status hidden>Saved to your account</span></span>
              <div class="appearance-save-actions">
                <button type="button" class="manage-button secondary" data-appearance-reset aria-label="Reset to the Espresso Gold default theme"><i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i> Reset to Default</button>
                <button type="button" class="manage-button primary" data-appearance-apply disabled><i class="bi bi-check2" aria-hidden="true"></i> Apply Theme</button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>`;
  }

  function mountAppearance() {
    document.querySelectorAll("[data-appearance-root]").forEach((root) => {
      if (root.dataset.appearanceMounted) return;
      root.dataset.appearanceMounted = "1";
      root.innerHTML = appearanceMarkup();
    });
    updateLivePreview();
  }

  /* ---------- Settings tabs ------------------------------------------------ */

  function activateSettingsPanel(panel) {
    if (!panel) return;
    document.querySelectorAll("[data-settings-panel]").forEach((candidate) => {
      candidate.hidden = candidate !== panel;
    });
    document.querySelectorAll("[data-settings-tab]").forEach((tab) => {
      const target = tab.dataset.settingsTarget ? document.querySelector(tab.dataset.settingsTarget) : null;
      const active = target === panel;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
  }

  function panelForHash() {
    const id = decodeURIComponent(location.hash.replace(/^#/, ""));
    if (!id) return null;
    return document.getElementById(id)?.closest("[data-settings-panel]") || null;
  }

  function bindSettingsTabs() {
    if (!document.querySelector("[data-settings-tabs]")) return;
    document.addEventListener("click", (event) => {
      const tab = event.target.closest("[data-settings-tab]");
      if (!tab) return;
      const target = tab.dataset.settingsTarget ? document.querySelector(tab.dataset.settingsTarget) : null;
      if (!target) return;
      activateSettingsPanel(target);
      if (window.history?.replaceState) {
        // Keep the current path: a bare "#hash" resolves against <base href>,
        // which used to send the user back to / and then to the dashboard.
        const url = new URL(window.location.href);
        url.hash = target.id;
        window.history.replaceState(null, "", url.toString());
      }
    });
    window.addEventListener("hashchange", () => {
      const panel = panelForHash();
      if (panel) activateSettingsPanel(panel);
    });
    const initial = panelForHash();
    if (initial) activateSettingsPanel(initial);
    else {
      const active = document.querySelector("[data-settings-tab].active");
      if (active?.dataset.settingsTarget) activateSettingsPanel(document.querySelector(active.dataset.settingsTarget));
    }
  }

  // ---- Event binding and boot ----
  function bind() {
    if (bound) return;
    bound = true;
    bindSettingsTabs();

    document.addEventListener("click", (event) => {
      const card = event.target.closest("[data-appearance-theme]");
      if (card) {
        previewDirty = true;
        applyThemePreset(card.dataset.appearanceTheme);
        return;
      }
      if (event.target.closest("[data-appearance-apply]")) {
        applySelectedTheme();
        return;
      }
      if (event.target.closest("[data-appearance-reset]")) resetAppearanceSettings();
    });

    document.addEventListener("click", (event) => {
      if (!event.target.closest("[data-theme-toggle]")) return;
      window.setTimeout(() => {
        const mode = document.documentElement.dataset.theme === "light" ? "light" : "dark";
        if (state.mode === mode) return;
        previewDirty = true;
        state.mode = mode;
        applyVariables();
        if (isReportsPage()) {
          rememberReportsTheme(mode);
          return;
        }
        saveAppearanceSettings({ silent: true });
      }, 0);
    });

  }

  /* ---------- boot --------------------------------------------------------- */

  loadAppearanceSettings();

  document.addEventListener("DOMContentLoaded", () => {
    bind();
    mountAppearance();
  });

  window.TrippersAppearance = {
    loadAppearanceSettings,
    saveAppearanceSettings,
    applyThemePreset,
    applySelectedTheme,
    resetAppearanceSettings,
    restorePreviousSettings,
    updateLivePreview,
    applyVariables,
    mountAppearance,
    getSettings: () => clone(state),
    presets: () => PRESETS.map((item) => item.id),
    themeCatalog: () => PRESETS.map((item) => ({
      id: item.id,
      name: item.name,
      defaultMode: item.defaultMode,
      colors: { ...item.colors },
      buttons: deriveButtons(item.colors, item.defaultMode)
    }))
  };

  Object.assign(window, {
    loadAppearanceSettings,
    saveAppearanceSettings,
    applyThemePreset,
    applySelectedTheme,
    resetAppearanceSettings,
    restorePreviousSettings,
    updateLivePreview,
    mountAppearance
  });
})();
