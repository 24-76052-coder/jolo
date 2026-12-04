<?php
declare(strict_types=1);

/**
 * Administrator sign-in page.
 * Customer accounts must use auth/customer-login.html instead.
 */
require_once dirname(__DIR__) . '/backend/includes/bootstrap.php';
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
<base href="../"><script>(function(){var p=decodeURIComponent(location.pathname),m=p.match(/^(.*)\/(?:admin|website|auth)(?:\/|$)/),b=m?m[1]:p.replace(/\/[^\/]*$/,"");document.querySelector("base").href=(location.protocol==="file:"?"../":(b||"")+"/");})();</script>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="shared/assets/images/favicon.ico" sizes="any">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" integrity="sha384-QWTKZyjpPEjISv5WaRU9OFeRpok6YctnYmDr5pNlyT2bRjXh0JMhjY6hW+ALEwIH" crossorigin="anonymous">
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css">
  <meta name="description" content="Trippers Coffee administrator sign in.">
  <title>Admin Sign In · Trippers Coffee</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="shared/assets/css/appearance.css?v=appearance-apply-theme-20261127&admin-login-20261204">
  <style>
    :root {
      color-scheme: dark;
      /* Follow the saved appearance preset instead of fixed brand values. */
      --gold: var(--color-primary, #DDA52D);
      --gold-bright: var(--color-primary-hover, #F0BC48);
      --espresso: var(--bg-main, #160F0B);
      --glass: rgba(var(--bg-main-rgb, 22, 15, 11), .78);
      --text: var(--text-primary, #F4E6D2);
      --muted: var(--text-secondary, #C1A68A);
    }
    * { box-sizing: border-box; }
    html { min-height: 100%; }
    body {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: flex-start;
      min-height: 100vh;
      min-height: 100svh;
      margin: 0;
      padding: clamp(16px, 4vw, 56px);
      overflow-x: hidden;
      overflow-y: auto;
      color: var(--text);
      font-family: "Montserrat", Arial, sans-serif;
      background-color: var(--espresso);
      background-image: linear-gradient(90deg, rgba(22,15,11,.94) 0%, rgba(22,15,11,.82) 34%, rgba(22,15,11,.42) 62%, rgba(22,15,11,.10) 100%), linear-gradient(0deg, rgba(22,15,11,.42), transparent 46%), url("shared/assets/images/backg.png");
      background-position: center, center, center;
      background-size: cover;
      background-attachment: fixed;
    }
    body:not([data-page]) { font-family: "Montserrat", Arial, sans-serif; }
    body::before { position: fixed; inset: 0; z-index: -1; content: ""; background: radial-gradient(ellipse at 16% 50%, rgba(216,146,56,.16), transparent 52%); pointer-events: none; }
    body::after { position: fixed; inset: 0; z-index: -1; content: ""; background: radial-gradient(ellipse at 100% 100%, rgba(0,0,0,.42), transparent 48%); pointer-events: none; }
    .shell { position: relative; z-index: 1; width: min(100%, 458px); margin-left: clamp(12px, 8vw, 140px); }
    body:not([data-page]) .card {
      position: relative;
      overflow: hidden;
      padding: clamp(26px, 4vw, 38px);
      border: 1px solid rgba(221,165,45,.45);
      border-radius: 22px;
      background: var(--glass);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      box-shadow: 0 30px 90px rgba(0,0,0,.52), 0 0 0 1px rgba(255,255,255,.035) inset;
    }
    .card::before { position: absolute; inset: 0; border-radius: inherit; content: ""; background: linear-gradient(145deg, rgba(255,255,255,.06), transparent 38%); pointer-events: none; }
    .card > * { position: relative; z-index: 1; }
    .brand { display: flex; align-items: center; flex-direction: column; padding-bottom: 22px; border-bottom: 1px solid rgba(221,165,45,.18); text-align: center; }
    .brand-mark { display: block; width: 132px; height: 132px; margin-bottom: 12px; padding: 9px; border: 1px solid rgba(221,165,45,.32); border-radius: 28px; background: rgba(35,22,15,.5); box-shadow: 0 10px 28px rgba(0,0,0,.3), 0 0 0 6px rgba(221,165,45,.06); }
    .login-logo { display: block; width: 100%; height: 100%; object-fit: contain; filter: drop-shadow(0 4px 8px rgba(0,0,0,.35)); }
    body:not([data-page]) .eyebrow { margin: 0 0 5px; color: var(--gold); font-size: 10px; font-weight: 800; letter-spacing: .24em; text-transform: uppercase; }
    body:not([data-page]) .brand-name { margin: 0; color: var(--text); font-family: "Cormorant Garamond", Georgia, serif; font-size: 24px; font-weight: 600; line-height: 1.1; }
    .intro { padding: 24px 0 22px; text-align: center; }
    body:not([data-page]) h1 { margin: 0 0 8px; color: var(--text); font-family: "Cormorant Garamond", Georgia, serif; font-size: clamp(30px, 4.6vw, 40px); font-weight: 600; letter-spacing: -.02em; line-height: 1.06; }
    .sub { max-width: 350px; margin: 0 auto; color: var(--muted); font-size: 13px; line-height: 1.6; }
    .field + .field { margin-top: 16px; }
    label { display: block; margin: 0 0 8px; color: #F5E3CC; font-size: 11px; font-weight: 700; letter-spacing: .06em; }
    body:not([data-page]) .login-input {
      display: block;
      width: 100%;
      min-height: 52px;
      padding: 0 15px;
      border: 1px solid rgba(221,165,45,.26);
      border-radius: 12px;
      outline: 0;
      color: var(--text);
      background: rgba(22,15,11,.56);
      font-family: "Montserrat", Arial, sans-serif;
      font-size: 14px;
      transition: border-color .2s ease, box-shadow .2s ease, background .2s ease;
    }
    .login-input::placeholder { color: rgba(205,178,149,.62); }
    .login-input:hover { border-color: rgba(221,165,45,.45); background: rgba(22,15,11,.66); }
    body:not([data-page]) .login-input:focus {
      border-color: var(--gold);
      box-shadow: 0 0 0 3px rgba(221,165,45,.16), 0 8px 22px rgba(0,0,0,.18);
      background: rgba(22,15,11,.72);
    }
    .pw { position: relative; }
    .pw .login-input { padding-right: 54px; }
    body:not([data-page]) .pw-toggle {
      position: absolute;
      top: 50%;
      right: 7px;
      transform: translateY(-50%);
      display: grid;
      place-items: center;
      width: 38px;
      height: 38px;
      padding: 0;
      border: 0;
      border-radius: 9px;
      color: var(--gold);
      background: rgba(221,165,45,.08);
      font-size: 17px;
      cursor: pointer;
      transition: color .18s ease, background .18s ease;
    }
    .pw-toggle:hover, .pw-toggle:focus-visible { color: var(--text); background: rgba(221,165,45,.18); }
    .pw-toggle:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
    .pw:focus-within .pw-toggle { background: rgba(221,165,45,.16); }
    body:not([data-page]) .pw:focus-within .login-input { border-color: var(--gold); box-shadow: 0 0 0 3px rgba(221,165,45,.16), 0 8px 22px rgba(0,0,0,.18); }
    .error { min-height: 16px; margin: 8px 0 0; color: #FFB4A1; font-size: 11.5px; line-height: 1.4; }
    .password-help { margin: 2px 0 0; color: var(--muted); font-size: 12px; line-height: 1.5; }
    button.submit {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      width: 100%;
      min-height: 52px;
      margin-top: 6px;
      border: 1px solid rgba(var(--color-primary-rgb, 221, 165, 45), .38);
      border-radius: 12px;
      color: var(--btn-primary-text, #241609);
      background: linear-gradient(135deg, var(--btn-primary-hover, #F0C35A), var(--btn-primary-bg, #D99A2E));
      box-shadow: 0 10px 24px rgba(var(--color-primary-rgb, 221, 165, 45), .22);
      font-family: "Montserrat", Arial, sans-serif;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: .02em;
      cursor: pointer;
      transition: filter .2s ease, transform .2s ease, box-shadow .2s ease;
    }
    button.submit:hover { background: linear-gradient(135deg, var(--gold-bright, #F7D078), var(--btn-primary-bg, #E3AA3D)); box-shadow: 0 14px 32px rgba(var(--color-primary-rgb, 221, 165, 45), .34); transform: translateY(-1px); }
    button.submit:active { transform: translateY(0); }
    button.submit:disabled { opacity: .72; cursor: wait; transform: none; box-shadow: none; }
    .submit .spinner-border { width: 15px; height: 15px; border-width: 2px; color: #241609; }
    @media (max-width: 700px) {
      body { align-items: center; justify-content: center; padding: 14px; background-image: linear-gradient(90deg, rgba(22,15,11,.90), rgba(22,15,11,.72)), linear-gradient(0deg, rgba(22,15,11,.38), transparent 60%), url("shared/assets/images/backg.png"); background-position: center, center, 60% center; }
      .shell { width: min(100%, 440px); margin: 0 auto; }
      body:not([data-page]) .card { padding: 24px 20px; border-radius: 20px; }
      .brand-mark { width: 104px; height: 104px; padding: 7px; border-radius: 24px; }
      body:not([data-page]) .brand-name { font-size: 21px; }
      .intro { padding: 20px 0 18px; }
      body:not([data-page]) h1 { font-size: 30px; }
      .sub { font-size: 12px; }
    }
    @media (max-width: 380px) {
      body { padding: 10px; }
      body:not([data-page]) .card { padding: 20px 16px; }
      .brand-mark { width: 92px; height: 92px; }
      body:not([data-page]) h1 { font-size: 27px; }
      body:not([data-page]) .login-input { min-height: 48px; font-size: 13px; }
      button.submit { min-height: 48px; }
    }
    @media (max-height: 760px) and (min-width: 701px) { body { align-items: flex-start; } }
    @media (prefers-reduced-motion: reduce) { .login-input, .pw-toggle, button.submit { transition: none; } }
  </style>
  <script src="shared/assets/js/appearance.js?v=appearance-apply-theme-20261127c" defer></script>
  <link rel="stylesheet" href="shared/assets/css/typography-refresh.css?v=typography-times-20261128">
  <link rel="stylesheet" href="shared/assets/css/admin/admin-consistency.css?v=admin-consistency-20261204b">
  <link rel="stylesheet" href="shared/assets/css/admin/signin-glass.css?v=signin-glass-20261205a">
</head>
<body class="admin-signin">
  <main class="shell">
    <section class="card" aria-labelledby="login-heading">
      <header class="brand">
        <span class="brand-mark"><img class="login-logo" src="shared/assets/images/logo.png" alt="Trippers Coffee logo"></span>
        <span class="eyebrow">Administrator</span>
        <span class="brand-name">Trippers Coffee</span>
      </header>

      <div class="intro">
        <h1 id="login-heading">Welcome <em>back.</em></h1>
        <p class="sub">Sign in to manage Trippers Coffee orders, payments, and sales.</p>
      </div>

      <form id="login-form" novalidate>
        <div class="field">
          <label for="identifier">Username or email</label>
          <input class="form-control login-input" id="identifier" type="text" autocomplete="username" placeholder="Enter your username or email" required>
        </div>
        <div class="field">
          <label for="password">Password</label>
          <div class="pw">
            <input class="form-control login-input" id="password" type="password" autocomplete="current-password" placeholder="Enter your password" required>
            <button class="pw-toggle" id="toggle-password" type="button" aria-label="Show password" aria-pressed="false" aria-controls="password"><i class="bi bi-eye-slash" aria-hidden="true"></i></button>
          </div>
        </div>
        <p class="error" id="login-error" role="alert" aria-live="polite"></p>
        <button class="btn submit" type="submit"><span>Sign in</span> <i class="bi bi-arrow-right" aria-hidden="true"></i></button>
      </form>

      <p class="login-signature">Administrator workspace · Customers sign in from the storefront.</p>
    </section>
  </main>
    <script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js" integrity="sha384-YvpcrYf0tY3lHB60NNkmXc5s9fDVZLESaAA55NDzOxhy9GkcIdslK1eN7N6jIeHz" crossorigin="anonymous" defer></script>
  <script src="shared/assets/js/constants.js"></script>
    <script src="shared/assets/js/api.js"></script>
  <script src="shared/assets/js/admin-login.js?v=admin-only-20261204" defer></script>
</body>
</html>
