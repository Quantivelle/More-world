/* ============================================================
   OpenChat — client. No frameworks, no dependencies.
   Talks to ./api/* (see server.js). The model key lives server-side.
   ============================================================ */
(() => {
  "use strict";

  /* ---------------------------------------------------------
     0. helpers
     --------------------------------------------------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.prototype.slice.call(r.querySelectorAll(s));
  const on = (el, ev, fn, o) => el && el.addEventListener(ev, fn, o);
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const icon = (id, cls = "ic") => `<svg class="${cls}"><use href="#${id}"/></svg>`;

  const CFG = {
    brand: "OpenChat",
    storeKey: "openchat.v1",
    maxChats: 80,
    storageBudget: 1.1 * 1024 * 1024,
    titleWords: 7,
  };

  /* Colour system. Accent colours only drive buttons, links and highlights;
     canvas colours drive the main background, sidebar, top bar, composer,
     sheets and panels. Every swatch owns literal colours, so selecting one
     never repaints the other options. */
  const ACCENT_GROUPS = [{"id":"classic","label":"Classic","premium":false},{"id":"signature","label":"Signature","premium":true},{"id":"mono","label":"Mono & metal","premium":false},{"id":"premium","label":"Premium","premium":true}];
  const ACCENTS = [{"id":"clay","name":"Clay","group":"classic","premium":false,"color":"#c2613f","color2":"#e08e70"},{"id":"moss","name":"Moss","group":"classic","premium":false,"color":"#5b7f52","color2":"#8fb083"},{"id":"indigo","name":"Indigo","group":"classic","premium":false,"color":"#4f63a8","color2":"#8296d8"},{"id":"plum","name":"Plum","group":"classic","premium":false,"color":"#8a5a86","color2":"#bd93b8"},{"id":"old-money","name":"Old Money","group":"signature","premium":true,"color":"#4f5b3a","color2":"#9aa478"},{"id":"royal","name":"Royal","group":"signature","premium":true,"color":"#4b2e83","color2":"#9a7bd1"},{"id":"champagne","name":"Champagne","group":"signature","premium":true,"color":"#9a7b3f","color2":"#d8bd7d"},{"id":"burgundy","name":"Burgundy","group":"signature","premium":true,"color":"#7b2d3b","color2":"#bd6a76"},{"id":"emerald","name":"Emerald","group":"signature","premium":true,"color":"#2f6b4f","color2":"#65ad86"},{"id":"sapphire","name":"Sapphire","group":"signature","premium":true,"color":"#2c5aa0","color2":"#6f9bd8"},{"id":"pure-black","name":"Pure Black","group":"mono","premium":false,"color":"#171717","color2":"#555555"},{"id":"pure-white","name":"Pure White","group":"mono","premium":false,"color":"#d8d8d8","color2":"#ffffff"},{"id":"copper","name":"Copper","group":"mono","premium":false,"color":"#a85a32","color2":"#dfa078"},{"id":"slate","name":"Slate","group":"mono","premium":false,"color":"#52616e","color2":"#91a1b0"},{"id":"amber","name":"Amber","group":"premium","premium":true,"color":"#a66a1e","color2":"#dca54f"},{"id":"teal","name":"Teal","group":"premium","premium":true,"color":"#2f7b75","color2":"#67b8ae"},{"id":"rose","name":"Rose","group":"premium","premium":true,"color":"#a84f68","color2":"#d98aa0"},{"id":"graphite","name":"Graphite","group":"premium","premium":true,"color":"#4b5563","color2":"#8893a4"},{"id":"aurora","name":"Aurora","group":"premium","premium":true,"color":"#3b7a83","color2":"#8f79c9"},{"id":"sunset","name":"Sunset","group":"premium","premium":true,"color":"#c45b3e","color2":"#e9a05e"}];
  const SURFACE_GROUPS = [{"id":"light","label":"Light canvases","premium":false},{"id":"signature","label":"Signature canvases","premium":true},{"id":"dark","label":"Dark canvases","premium":false}];
  const SURFACES = [{"id":"bone","name":"Original","note":"Warm parchment, light or dark","group":"light","mode":"adaptive","premium":false,"previewMode":"light","vars":{"light":{"--bone":"#f0eee6","--paper":"#f8f7f2","--panel":"#fbfaf6","--sunk":"#e9e7dd","--ink":"#1f1e1d","--ink-2":"#4b4842","--muted":"#7a756b","--faint":"#a39d91","--line":"#e2dfd4","--line-2":"#d3cfc1","--code-bg":"#f2f0e8","--code-ink":"#2c2a26","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"},"dark":{"--bone":"#262624","--paper":"#1d1d1b","--panel":"#30302e","--sunk":"#191918","--ink":"#ecebe4","--ink-2":"#c8c5bb","--muted":"#97938a","--faint":"#6f6c64","--line":"#3b3b38","--line-2":"#484843","--code-bg":"#222220","--code-ink":"#e6e4dc","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}},{"id":"pure-white","name":"Pure White","note":"True white, crisp grey lines","group":"light","mode":"light","premium":false,"previewMode":"light","vars":{"light":{"--bone":"#ffffff","--paper":"#ffffff","--panel":"#fafafa","--sunk":"#f1f1f1","--ink":"#111111","--ink-2":"#3f3f3f","--muted":"#6b6b6b","--faint":"#9a9a9a","--line":"#e6e6e6","--line-2":"#d4d4d4","--code-bg":"#f5f5f5","--code-ink":"#202020","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"},"dark":{"--bone":"#ffffff","--paper":"#ffffff","--panel":"#fafafa","--sunk":"#f1f1f1","--ink":"#111111","--ink-2":"#3f3f3f","--muted":"#6b6b6b","--faint":"#9a9a9a","--line":"#e6e6e6","--line-2":"#d4d4d4","--code-bg":"#f5f5f5","--code-ink":"#202020","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"}}},{"id":"cloud","name":"Cloud","note":"Cool blue-grey, adaptive","group":"light","mode":"adaptive","premium":false,"previewMode":"light","vars":{"light":{"--bone":"#f3f6f8","--paper":"#fbfcfd","--panel":"#ffffff","--sunk":"#e8edf1","--ink":"#1d2630","--ink-2":"#455360","--muted":"#71808c","--faint":"#9aa7b1","--line":"#dde5eb","--line-2":"#c6d2dc","--code-bg":"#eef3f6","--code-ink":"#26333c","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"},"dark":{"--bone":"#1c232a","--paper":"#151b21","--panel":"#252f38","--sunk":"#10161b","--ink":"#eaf1f6","--ink-2":"#c2cfd9","--muted":"#91a1ae","--faint":"#667788","--line":"#33414c","--line-2":"#43525e","--code-bg":"#1b242c","--code-ink":"#dce8ef","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}},{"id":"sand","name":"Sand","note":"Soft beige, warm brown ink","group":"light","mode":"adaptive","premium":false,"previewMode":"light","vars":{"light":{"--bone":"#f4eee2","--paper":"#fbf7ef","--panel":"#fffcf5","--sunk":"#e9dfcd","--ink":"#2a241c","--ink-2":"#554a3a","--muted":"#857763","--faint":"#b1a18a","--line":"#e5d9c4","--line-2":"#d1c1a7","--code-bg":"#f1e9da","--code-ink":"#352d21","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"},"dark":{"--bone":"#2b251d","--paper":"#1f1a14","--panel":"#363024","--sunk":"#15110c","--ink":"#f3ecdf","--ink-2":"#d3c5ae","--muted":"#a6977f","--faint":"#7d6f5b","--line":"#473d2f","--line-2":"#5b4e3c","--code-bg":"#241e16","--code-ink":"#eadfc9","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}},{"id":"ivory","name":"Ivory","note":"Cream paper with quiet contrast","group":"light","mode":"light","premium":false,"previewMode":"light","vars":{"light":{"--bone":"#fbf7ec","--paper":"#fffdf7","--panel":"#fffaf0","--sunk":"#efe7d6","--ink":"#282318","--ink-2":"#574d3b","--muted":"#8a7d66","--faint":"#b6a88f","--line":"#e9dfcb","--line-2":"#d8c9ae","--code-bg":"#f5efdf","--code-ink":"#322b1e","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"},"dark":{"--bone":"#fbf7ec","--paper":"#fffdf7","--panel":"#fffaf0","--sunk":"#efe7d6","--ink":"#282318","--ink-2":"#574d3b","--muted":"#8a7d66","--faint":"#b6a88f","--line":"#e9dfcb","--line-2":"#d8c9ae","--code-bg":"#f5efdf","--code-ink":"#322b1e","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"}}},{"id":"rose-paper","name":"Rose Paper","note":"Blush paper, plum dark mode","group":"light","mode":"adaptive","premium":false,"previewMode":"light","vars":{"light":{"--bone":"#faf1f1","--paper":"#fff8f8","--panel":"#fffbfb","--sunk":"#f0e3e4","--ink":"#2d2024","--ink-2":"#5c434a","--muted":"#8e6f77","--faint":"#b79aa1","--line":"#ecdcdf","--line-2":"#dcc2c7","--code-bg":"#f5e9ea","--code-ink":"#38262b","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"},"dark":{"--bone":"#2a1f22","--paper":"#1e171a","--panel":"#35272b","--sunk":"#140f11","--ink":"#f6e9eb","--ink-2":"#d6bdc2","--muted":"#aa8d95","--faint":"#7f626a","--line":"#49373c","--line-2":"#5c454b","--code-bg":"#231a1d","--code-ink":"#f0dfe2","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}},{"id":"old-money","name":"Old Money","note":"Heritage cream and olive","group":"signature","mode":"adaptive","premium":true,"previewMode":"light","vars":{"light":{"--bone":"#eee9dc","--paper":"#f8f4e8","--panel":"#fdfaf0","--sunk":"#ded6c0","--ink":"#27301f","--ink-2":"#4f5740","--muted":"#7d8067","--faint":"#a9a98e","--line":"#dcd4bd","--line-2":"#c4b99b","--code-bg":"#eae4d2","--code-ink":"#2f3525","--overlay":"rgba(20,19,17,.45)","--sh-1":"0 1px 2px rgba(31,30,29,.06), 0 8px 24px rgba(31,30,29,.07)","--sh-2":"0 2px 6px rgba(31,30,29,.1), 0 18px 48px rgba(31,30,29,.14)"},"dark":{"--bone":"#22261c","--paper":"#171b13","--panel":"#2d3225","--sunk":"#10140d","--ink":"#eef0df","--ink-2":"#c9ccb0","--muted":"#969b81","--faint":"#6f755e","--line":"#3b4230","--line-2":"#4c543e","--code-bg":"#1c2117","--code-ink":"#e3e7d0","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}},{"id":"royal","name":"Royal","note":"Midnight navy with gold ink","group":"signature","mode":"dark","premium":true,"previewMode":"dark","vars":{"light":{"--bone":"#10162c","--paper":"#0b1124","--panel":"#182142","--sunk":"#080d1c","--ink":"#f3edda","--ink-2":"#cfc7ad","--muted":"#a39a80","--faint":"#756e59","--line":"#2b3760","--line-2":"#3d4c7a","--code-bg":"#111a38","--code-ink":"#e8e0c6","--overlay":"rgba(0,0,0,.70)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"},"dark":{"--bone":"#10162c","--paper":"#0b1124","--panel":"#182142","--sunk":"#080d1c","--ink":"#f3edda","--ink-2":"#cfc7ad","--muted":"#a39a80","--faint":"#756e59","--line":"#2b3760","--line-2":"#3d4c7a","--code-bg":"#111a38","--code-ink":"#e8e0c6","--overlay":"rgba(0,0,0,.70)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}},{"id":"pure-black","name":"Pure Black","note":"Absolute black canvas","group":"dark","mode":"dark","premium":false,"previewMode":"dark","vars":{"light":{"--bone":"#000000","--paper":"#080808","--panel":"#101010","--sunk":"#191919","--ink":"#f5f5f5","--ink-2":"#cfcfcf","--muted":"#9a9a9a","--faint":"#6f6f6f","--line":"#262626","--line-2":"#3a3a3a","--code-bg":"#101010","--code-ink":"#eaeaea","--overlay":"rgba(0,0,0,.78)","--sh-1":"0 1px 2px rgba(0,0,0,.8), 0 8px 24px rgba(0,0,0,.65)","--sh-2":"0 2px 8px rgba(0,0,0,.9), 0 20px 52px rgba(0,0,0,.8)"},"dark":{"--bone":"#000000","--paper":"#080808","--panel":"#101010","--sunk":"#191919","--ink":"#f5f5f5","--ink-2":"#cfcfcf","--muted":"#9a9a9a","--faint":"#6f6f6f","--line":"#262626","--line-2":"#3a3a3a","--code-bg":"#101010","--code-ink":"#eaeaea","--overlay":"rgba(0,0,0,.78)","--sh-1":"0 1px 2px rgba(0,0,0,.8), 0 8px 24px rgba(0,0,0,.65)","--sh-2":"0 2px 8px rgba(0,0,0,.9), 0 20px 52px rgba(0,0,0,.8)"}}},{"id":"obsidian","name":"Obsidian","note":"Near-black neutral graphite","group":"dark","mode":"dark","premium":false,"previewMode":"dark","vars":{"light":{"--bone":"#0e1012","--paper":"#131619","--panel":"#1a1e22","--sunk":"#0a0c0e","--ink":"#eef1f3","--ink-2":"#c5ccd1","--muted":"#8e989f","--faint":"#657077","--line":"#262c31","--line-2":"#374047","--code-bg":"#151a1e","--code-ink":"#dce5ea","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"},"dark":{"--bone":"#0e1012","--paper":"#131619","--panel":"#1a1e22","--sunk":"#0a0c0e","--ink":"#eef1f3","--ink-2":"#c5ccd1","--muted":"#8e989f","--faint":"#657077","--line":"#262c31","--line-2":"#374047","--code-bg":"#151a1e","--code-ink":"#dce5ea","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}},{"id":"forest","name":"Forest","note":"Deep green, low glare","group":"dark","mode":"dark","premium":false,"previewMode":"dark","vars":{"light":{"--bone":"#101a14","--paper":"#0c140f","--panel":"#18261d","--sunk":"#08100b","--ink":"#e9f2e9","--ink-2":"#c1d2c2","--muted":"#8fa791","--faint":"#667d69","--line":"#2a4030","--line-2":"#3b5541","--code-bg":"#122017","--code-ink":"#dcebdd","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"},"dark":{"--bone":"#101a14","--paper":"#0c140f","--panel":"#18261d","--sunk":"#08100b","--ink":"#e9f2e9","--ink-2":"#c1d2c2","--muted":"#8fa791","--faint":"#667d69","--line":"#2a4030","--line-2":"#3b5541","--code-bg":"#122017","--code-ink":"#dcebdd","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}},{"id":"midnight","name":"Midnight","note":"Blue-black evening canvas","group":"dark","mode":"dark","premium":false,"previewMode":"dark","vars":{"light":{"--bone":"#0d1320","--paper":"#0a0f19","--panel":"#151d2c","--sunk":"#070b12","--ink":"#e9eef7","--ink-2":"#c2cde0","--muted":"#8e9ab0","--faint":"#657189","--line":"#263248","--line-2":"#36445e","--code-bg":"#111a29","--code-ink":"#dce6f5","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"},"dark":{"--bone":"#0d1320","--paper":"#0a0f19","--panel":"#151d2c","--sunk":"#070b12","--ink":"#e9eef7","--ink-2":"#c2cde0","--muted":"#8e9ab0","--faint":"#657189","--line":"#263248","--line-2":"#36445e","--code-bg":"#111a29","--code-ink":"#dce6f5","--overlay":"rgba(0,0,0,.62)","--sh-1":"0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.35)","--sh-2":"0 2px 8px rgba(0,0,0,.5), 0 20px 52px rgba(0,0,0,.5)"}}}];
  const SURFACE_KEYS = ["--bone","--paper","--panel","--sunk","--ink","--ink-2","--muted","--faint","--line","--line-2","--code-bg","--code-ink","--overlay","--sh-1","--sh-2"];

  function accentButton(a, current) {
    const active = a.id === current;
    return `<button type="button" class="swatch${active ? " on" : ""}${a.premium ? " premium" : ""}" data-v="${a.id}" aria-pressed="${active}" aria-label="${esc(a.name)} accent" title="${esc(a.name)}">
      <span class="swatch-dot" style="background:linear-gradient(135deg,${a.color},${a.color2})"></span>
      <span class="swatch-name">${esc(a.name)}</span>
      ${a.premium ? '<span class="swatch-tag" aria-hidden="true">✦</span>' : ""}
    </button>`;
  }
  function accentPickerHtml(current) {
    return `<div class="accent-picker" id="accentPicker">` +
      ACCENT_GROUPS.map((g) => {
        const items = ACCENTS.filter((a) => a.group === g.id);
        if (!items.length) return "";
        return `<div class="accent-group-label${g.premium ? " accent-premium" : ""}">${g.premium ? icon("i-spark", "ic sm") : ""}<span>${esc(g.label)}</span></div>` +
          `<div class="swatches">${items.map((a) => accentButton(a, current)).join("")}</div>`;
      }).join("") +
      `</div>`;
  }

  function surfaceButton(s, current) {
    const active = s.id === current;
    const v = s.vars[s.previewMode] || s.vars.light;
    return `<button type="button" class="surface-card${active ? " on" : ""}${s.premium ? " premium" : ""}" data-v="${s.id}" aria-pressed="${active}" aria-label="${esc(s.name)} canvas" title="${esc(s.name)}">
      <span class="surface-preview" style="--pv-bg:${v["--bone"]};--pv-side:${v["--panel"]};--pv-card:${v["--paper"]};--pv-line:${v["--line"]};--pv-ink:${v["--ink"]}">
        <span class="surface-preview-side"></span>
        <span class="surface-preview-main">
          <span class="surface-preview-bar"></span>
          <span class="surface-preview-bar short"></span>
          <span class="surface-preview-bubble"></span>
        </span>
      </span>
      <span class="surface-copy"><b>${esc(s.name)}</b><small>${esc(s.note)}</small></span>
      ${s.premium ? '<span class="surface-tag" aria-hidden="true">✦</span>' : ""}
    </button>`;
  }
  function surfacePickerHtml(current) {
    return `<div class="surface-picker" id="surfacePicker">` +
      SURFACE_GROUPS.map((g) => {
        const items = SURFACES.filter((s) => s.group === g.id);
        if (!items.length) return "";
        return `<div class="surface-group-label${g.premium ? " accent-premium" : ""}">${g.premium ? icon("i-spark", "ic sm") : ""}<span>${esc(g.label)}</span></div>` +
          `<div class="surface-grid">${items.map((s) => surfaceButton(s, current)).join("")}</div>`;
      }).join("") +
      `</div>`;
  }

  /* ---------------------------------------------------------
     1. state
     --------------------------------------------------------- */
  const defaults = {
    theme: "auto",
    accent: "clay",
    surface: "bone",
    textSize: 16,
    codeSize: 13.5,
    wrap: true,
    anim: true,
    sounds: true,
    web: true, // the web tool is linked to the background search system by default
    webAuto: false, // auto-accept website permissions (Settings)
    think: false,
    model: "",
    memory: "",
    collapsed: false, // the sidebar starts open on desktop
  };

  /* localStorage is user-editable and older builds wrote different shapes.
     Keep every setting in a valid range so a stale or corrupted install can
     never produce broken CSS, a dead theme switch or a non-working slider. */
  function normalizeSettings(st) {
    if (!st || typeof st !== "object" || Array.isArray(st)) st = {};
    if (!["auto", "light", "dark"].includes(st.theme)) st.theme = defaults.theme;
    const accent = ACCENTS.find((a) => a.id === st.accent) || ACCENTS[0];
    st.accent = accent.id;
    const surface = SURFACES.find((x) => x.id === st.surface) || SURFACES[0];
    st.surface = surface.id;
    const number = (v, fallback, min, max) => {
      if (v == null || v === "" || typeof v === "boolean") return fallback;
      const n = Number(v);
      return Number.isFinite(n) ? clamp(n, min, max) : fallback;
    };
    st.textSize = number(st.textSize, defaults.textSize, 14, 20);
    st.codeSize = number(st.codeSize, defaults.codeSize, 11, 17);
    const boolean = (v, fallback) => (typeof v === "boolean" ? v : fallback);
    st.wrap = boolean(st.wrap, defaults.wrap);
    st.anim = boolean(st.anim, defaults.anim);
    st.sounds = boolean(st.sounds, defaults.sounds);
    st.web = boolean(st.web, defaults.web);
    st.webAuto = boolean(st.webAuto, defaults.webAuto);
    st.think = boolean(st.think, defaults.think);
    st.collapsed = boolean(st.collapsed, defaults.collapsed);
    st.sidebarHiddenV2 = boolean(st.sidebarHiddenV2, defaults.sidebarHiddenV2);
    st.model = typeof st.model === "string" ? st.model : "";
    st.memory = typeof st.memory === "string" ? st.memory : "";
    return st;
  }

  /* Validate every stored collection before any render or save routine
     touches it. A single null chat or a string where an array belongs must
     not be able to stop the whole app from starting. */
  function normalizeState() {
    const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
    const arr = (v) => (Array.isArray(v) ? v : []);
    const str = (v, fallback = "") => (typeof v === "string" ? v : fallback);
    const text = (v) => (typeof v === "string" ? v : String(v == null ? "" : v));
    const num = (v, fallback = 0) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    };
    const bool = (v) => !!v;
    const id = (v) => (typeof v === "string" && v ? v : uid());

    S.chats = arr(S.chats).map((c) => {
      if (!c || typeof c !== "object" || Array.isArray(c)) return null;
      const msgs = arr(c.msgs).map((m) => {
        if (!m || typeof m !== "object" || Array.isArray(m)) return null;
        return {
          ...m,
          id: id(m.id),
          role: m.role === "user" || m.role === "assistant" ? m.role : "assistant",
          content: text(m.content),
          steps: arr(m.steps).map((x) => (x && typeof x === "object" && !Array.isArray(x) ? { ...x } : {})),
          attachments: arr(m.attachments).map((x) => (x && typeof x === "object" && !Array.isArray(x) ? { ...x } : {})),
          hidden: bool(m.hidden),
          ts: num(m.ts, Date.now()),
        };
      }).filter(Boolean);
      return {
        ...c,
        id: id(c.id),
        title: str(c.title, "New chat"),
        msgs,
        created: num(c.created, Date.now()),
        updated: num(c.updated, Date.now()),
        project: typeof c.project === "string" ? c.project : null,
        archived: bool(c.archived),
        pinned: bool(c.pinned),
        unread: bool(c.unread),
        incognito: bool(c.incognito),
        memory: c.memory === "off" ? "off" : "on",
      };
    }).filter(Boolean);

    S.projects = arr(S.projects).map((x) => {
      if (!x || typeof x !== "object" || Array.isArray(x)) return null;
      return { ...x, id: id(x.id), name: str(x.name, "Project"), instructions: str(x.instructions), created: num(x.created, Date.now()) };
    }).filter(Boolean);

    S.tasks = arr(S.tasks).map((x) => {
      if (!x || typeof x !== "object" || Array.isArray(x)) return null;
      const dueAt = typeof x.dueAt === "number" && Number.isFinite(x.dueAt) ? x.dueAt : parseDueText(x.due);
      return {
        ...x,
        id: id(x.id),
        text: str(x.text),
        due: str(x.due),
        dueAt: Number.isFinite(dueAt) ? dueAt : null,
        fired: bool(x.fired),
        done: bool(x.done),
        created: num(x.created, Date.now()),
        updatedAt: num(x.updatedAt, Date.now()),
      };
    }).filter(Boolean);

    S.taskLog = arr(S.taskLog).map((x) => {
      if (!x || typeof x !== "object" || Array.isArray(x)) return null;
      return { at: num(x.at, Date.now()), op: str(x.op), text: str(x.text), from: str(x.from), to: str(x.to) };
    }).filter(Boolean).slice(0, 12);

    S.artifacts = arr(S.artifacts).map((x) => {
      if (!x || typeof x !== "object" || Array.isArray(x)) return null;
      return {
        ...x,
        id: id(x.id),
        hash: str(x.hash),
        chatId: typeof x.chatId === "string" ? x.chatId : null,
        chatTitle: str(x.chatTitle, "Chat"),
        msgId: typeof x.msgId === "string" ? x.msgId : null,
        lang: str(x.lang, "text"),
        code: text(x.code),
        name: str(x.name, "Artifact"),
        created: num(x.created, Date.now()),
        updated: num(x.updated, Date.now()),
      };
    }).filter(Boolean).slice(-60);

    S.webSearches = num(S.webSearches, 0);
    S.webLinked = bool(S.webLinked);
    S.settings = normalizeSettings({ ...defaults, ...obj(S.settings) });
    if (typeof S.activeChatId !== "string" || !S.chats.some((c) => c.id === S.activeChatId)) S.activeChatId = null;
    if (!["chats", "projects", "tasks", "artifacts"].includes(S.section)) S.section = "chats";
    if (!["active", "archived"].includes(S.listFilter)) S.listFilter = "active";
    S.incognito = bool(S.incognito);
    S.models = arr(S.models).filter((x) => x && typeof x === "object" && !Array.isArray(x));
    S.keyOk = bool(S.keyOk);
  }

  let S = {
    chats: [],
    projects: [],
    tasks: [],
    taskLog: [], // what changed recently, so the assistant follows the newest info
    artifacts: [],
    webSearches: 0, // how many web searches this device made
    settings: { ...defaults },
    activeChatId: null,
    temp: null,
    section: "chats",
    listFilter: "active",
    incognito: false,
    models: [],
    keyOk: false,
  };

  const streams = new Map(); // chatId -> {ctrl, assistant} — one stream per chat, chats are independent
  let micRecognition = null;
  let holding = false;
  let lastMicSend = 0;
  let soundCtx = null;
  let pending = [];
  let currentReason = "";

  /* ---------------------------------------------------------
     2. storage
     --------------------------------------------------------- */
  function load() {
    try {
      const raw = localStorage.getItem(CFG.storeKey);
      if (!raw) return;
      let d = JSON.parse(raw);
      if (!d || typeof d !== "object") d = {};
      S.chats = Array.isArray(d.chats)
        ? d.chats.map((chat) => {
            if (!chat || !Array.isArray(chat.msgs)) return chat;
            return {
              ...chat,
              msgs: chat.msgs.map((message) => {
                if (!message || message.role !== "assistant" || typeof message.content !== "string") return message;
                /* a stored PowerPoint block becomes a card again on reload */
                const pptxStored = typeof extractPptOps === "function" ? extractPptOps(message.content) : { ops: [], clean: message.content };
                const storedContent = pptxStored.clean;
                if (pptxStored.ops.length) {
                  const op = pptxStored.ops[0];
                  const key = typeof pptTemplateKey === "function" ? pptTemplateKey(op.template || op.kind || op.deck || "pitch-deck") : "pitch-deck";
                  const restoredProse = String(storedContent || "").trim();
                  /* A deck that was already built keeps the file it was built
                     with: rebuilding it here would drop the stored bytes and
                     leave a card whose Download has to build the deck again,
                     which fails whenever the template tool cannot be reached. */
                  const already = message.pptx && message.pptx.filename
                    ? message.pptx
                    : null;
                  return {
                    ...message,
                    /* a deck-only message still says what it built after a reload */
                    content: restoredProse || (typeof derivePptPlan === "function" ? derivePptPlan(op) : ""),
                    pptx: already || {
                      template: key,
                      filename: pptxFilename(op.filename, key),
                      plan: { template: PPT_TEMPLATES[key] || key + ".pptx", slides: op.slides },
                      slideCount: Array.isArray(op.slides) ? op.slides.length : 0,
                      size: 0,
                      summary: "",
                      fileKey: "",
                    },
                  };
                }
                const pdf = typeof extractPdfOps === "function" ? extractPdfOps(storedContent) : { ops: [], clean: storedContent };
                if (pdf.ops.length) {
                  const op = pdf.ops[0];
                  const data = op.data && typeof op.data === "object" ? op.data : {};
                  const filename = String(op.filename || "filled.pdf").trim().replace(/[\\/:*?"<>|]+/g, "-");
                  return {
                    ...message,
                    content: String(pdf.clean || "").trim(),
                    pdf: { filename: /\.pdf$/i.test(filename) ? filename : filename + ".pdf", template: String(op.template || "form"), data, size: 0, summary: "" },
                  };
                }
                const extracted = typeof extractDocOps === "function" ? extractDocOps(storedContent) : { ops: [], clean: storedContent };
                if (!extracted.ops.length) return { ...message, content: extracted.clean };
                const op = extracted.ops[0];
                const data = op.data && typeof op.data === "object" ? op.data : op;
                const filename = typeof safeDocxName === "function" ? safeDocxName(op.filename, op.template || "document") : String(op.filename || "document.docx");
                const template = typeof docTemplateKey === "function" ? docTemplateKey(op.template || op.kind || "document") : String(op.template || op.kind || "document");
                return {
                  ...message,
                  content: typeof condenseDocumentPlan === "function"
                    ? condenseDocumentPlan(extracted.clean) || (typeof deriveDocumentPlan === "function" ? deriveDocumentPlan(op) : "")
                    : extracted.clean,
                  doc: {
                    template,
                    filename,
                    data,
                    size: 0,
                    summary: String(extracted.summary || "").trim(),
                  },
                };
              }),
            };
          })
        : [];
      S.projects = Array.isArray(d.projects) ? d.projects : [];
      S.tasks = (Array.isArray(d.tasks) ? d.tasks : []).map((t) => {
        const task = t && typeof t === "object" && !Array.isArray(t) ? t : {};
        return {
          ...task,
          // old tasks only had a free-text "when" -> give them a real timestamp
          dueAt: typeof task.dueAt === "number" ? task.dueAt : parseDueText(task.due),
          fired: !!task.fired,
        };
      });
      S.taskLog = Array.isArray(d.taskLog) ? d.taskLog : [];
      S.artifacts = Array.isArray(d.artifacts) ? d.artifacts : [];
      S.webSearches = Number(d.webSearches) || 0;
      S.webLinked = !!d.webLinked;
      S.settings = { ...defaults, ...(d.settings && typeof d.settings === "object" && !Array.isArray(d.settings) ? d.settings : {}) };
      S.activeChatId = typeof d.activeChatId === "string" ? d.activeChatId : null;
    } catch (e) {
      console.warn("state load failed", e);
    }
    // first run (or an old install) -> the side menu starts hidden
    if (typeof S.settings.collapsed !== "boolean") S.settings.collapsed = true;
    /* one-time link of the web tool: installs from before it was linked by
       default carry a stale "off" that was never an explicit choice - the
       switch stays free afterwards, whatever the user picks persists */
    if (!S.webLinked) {
      S.settings.web = true;
      S.webLinked = true;
    }
  }

  let saveTimer = 0;
  function save(now) {
    clearTimeout(saveTimer);
    const doIt = () => {
      try {
        /* hidden tool turns make the model remember what it ran, but
           they are not part of the conversation and never need to be stored */
        const chats = S.chats.slice(-CFG.maxChats).map((c) =>
          c.msgs.some((m) => m.hidden) ? { ...c, msgs: c.msgs.filter((m) => !m.hidden) } : c
        );
        const payload = {
          chats,
          projects: S.projects,
          tasks: S.tasks,
          taskLog: (S.taskLog || []).slice(0, 12),
          artifacts: S.artifacts.slice(-60),
          webSearches: S.webSearches || 0,
          webLinked: !!S.webLinked,
          settings: S.settings,
          activeChatId: S.activeChatId,
        };
        let json = JSON.stringify(payload);
        /* Shrink in one step: dropping a single chat at a time re-serialised
           the whole history on every pass, which froze the app for as long as
           it took to fit. The old loop stays underneath as a safety net. */
        if (json.length > CFG.storageBudget && chats.length > 1) {
          const avg = json.length / chats.length;
          let drop = avg > 0 ? Math.ceil((json.length - CFG.storageBudget) / avg) : 1;
          drop = Math.max(1, Math.min(drop, chats.length - 1));
          chats.splice(0, drop);
          payload.chats = chats;
          json = JSON.stringify(payload);
          while (json.length > CFG.storageBudget && chats.length > 1) {
            chats.shift();
            payload.chats = chats;
            json = JSON.stringify(payload);
          }
        }
        try {
          localStorage.setItem(CFG.storeKey, json);
        } catch (e) {
          /* the browser's own quota is full: keep the newest half of the
             history and try again, so a full disk never costs the whole
             conversation - it costs the oldest part of it */
          for (let attempt = 0; attempt < 5 && chats.length > 1; attempt += 1) {
            chats.splice(0, Math.ceil(chats.length / 2));
            payload.chats = chats;
            json = JSON.stringify(payload);
            try {
              localStorage.setItem(CFG.storeKey, json);
              break;
            } catch {}
          }
          console.warn("state save: the browser storage is full — kept the newest " + chats.length + " chats");
        }
      } catch (e) {
        console.warn("state save failed", e);
      }
    };
    if (now) doIt();
    else saveTimer = setTimeout(doIt, 400);
  }

  /* ---------------------------------------------------------
     3. markdown + syntax highlighting
     --------------------------------------------------------- */
  const HL = {
    js: {
      kw: "const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|super|this|typeof|instanceof|delete|void|async|await|import|export|from|default|try|catch|finally|throw|in|of|yield|static|get|set|null|undefined|true|false",
    },
    py: {
      kw: "def|class|return|if|elif|else|for|while|break|continue|import|from|as|with|try|except|finally|raise|lambda|yield|global|nonlocal|pass|and|or|not|in|is|None|True|False|self|async|await",
    },
    sh: { kw: "if|then|else|elif|fi|for|while|do|done|case|esac|function|return|export|local|source|echo|cd|set" },
    sql: {
      kw: "select|from|where|insert|into|values|update|set|delete|create|table|alter|add|column|drop|index|join|left|right|inner|outer|on|group|by|order|having|limit|offset|union|all|distinct|as|and|or|not|null|primary|key|foreign|references|default",
    },
    c: {
      kw: "auto|break|case|char|const|continue|default|do|double|else|enum|extern|float|for|goto|if|inline|int|long|register|restrict|return|short|signed|sizeof|static|struct|switch|typedef|union|unsigned|void|volatile|while|class|namespace|template|typename|public|private|protected|virtual|new|delete|this|true|false|nullptr",
    },
    css: { kw: "" },
  };
  HL.ts = HL.js;
  HL.jsx = HL.js;
  HL.tsx = HL.js;
  HL.mjs = HL.js;
  HL.json = HL.js;
  HL.java = HL.c;
  HL.kt = HL.c;
  HL.cpp = HL.c;
  HL.cc = HL.c;
  HL.csharp = HL.c;
  HL.cs = HL.c;
  HL.go = HL.c;
  HL.rs = HL.c;
  HL.php = HL.js;

  const RULES = {};
  function buildRules() {
    const word = (kw) => `\\b(?:${kw})\\b`;
    RULES.js = new RegExp(
      `(?<com>\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*)|(?<str>\`(?:\\\\.|[^\`\\\\])*\`|"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')|(?<num>\\b\\d+(?:\\.\\d+)?\\b)|(?<kw>${word(HL.js.kw)})|(?<fn>\\b[A-Za-z_$][\\w$]*(?=\\s*\\())|(?<var>\\b[A-Za-z_$][\\w$]*\\b)|(?<pun>[{}()\\[\\];,.:?!+\\-*/%=<>&|^~]+)`,
      "g"
    );
    RULES.py = new RegExp(
      `(?<com>#[^\\n]*)|(?<str>"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')|(?<num>\\b\\d+(?:\\.\\d+)?\\b)|(?<kw>${word(HL.py.kw)})|(?<fn>\\b[A-Za-z_][\\w]*(?=\\s*\\())|(?<var>\\b[A-Za-z_][\\w]*\\b)|(?<pun>[{}()\\[\\];,.:+\\-*/%=<>&|^~]+)`,
      "g"
    );
    RULES.sh = new RegExp(
      `(?<com>#[^\\n]*)|(?<str>"(?:\\\\.|[^"\\\\])*"|'[^']*')|(?<num>\\b\\d+\\b)|(?<kw>${word(HL.sh.kw)})|(?<var>\\$\\{?[A-Za-z_][\\w]*\\}?)|(?<pun>[|&;()<>]{1,2})`,
      "g"
    );
    RULES.sql = new RegExp(
      `(?<com>--[^\\n]*)|(?<str>'(?:''|[^'])*')|(?<num>\\b\\d+(?:\\.\\d+)?\\b)|(?<kw>${word(HL.sql.kw)})|(?<fn>\\b[A-Za-z_][\\w]*(?=\\s*\\())|(?<var>\\b[A-Za-z_][\\w]*\\b)`,
      "g"
    );
    RULES.c = new RegExp(
      `(?<com>\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*)|(?<str>"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')|(?<num>\\b\\d+(?:\\.\\d+)?\\b)|(?<kw>${word(HL.c.kw)})|(?<fn>\\b[A-Za-z_][\\w]*(?=\\s*\\())|(?<var>\\b[A-Za-z_][\\w]*\\b)|(?<pun>[{}()\\[\\];,.:?!+\\-*/%=<>&|^~]+)`,
      "g"
    );
    RULES.html = new RegExp(
      `(?<com><!--[\\s\\S]*?-->)|(?<str>"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')|(?<tag><\\/?[A-Za-z][\\w:-]*)|(?<kw>\\b[a-z-]+(?==))|(?<var>"(?:\\\\.|[^"\\\\])*")|(?<pun>[<>/=]+)`,
      "g"
    );
    RULES.css = new RegExp(
      `(?<com>\\/\\*[\\s\\S]*?\\*\\/)|(?<str>"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')|(?<num>\\b\\d+(?:\\.\\d+)?(?:px|em|rem|%|vh|vw|ms|s)?\\b)|(?<kw>[.#]?[A-Za-z][\\w-]*(?=[^{}]*\\{))|(?<var>--[\\w-]+)|(?<pun>[{}:;,>+~*]+)`,
      "g"
    );
  }
  buildRules();

  function highlight(code, lang) {
    const key = (lang || "").toLowerCase();
    let rules = RULES[key];
    if (!rules) {
      if (["js", "javascript", "ts", "typescript", "jsx", "tsx", "mjs", "json"].includes(key)) rules = RULES.js;
      else if (["py", "python"].includes(key)) rules = RULES.py;
      else if (["sh", "bash", "shell", "zsh", "console"].includes(key)) rules = RULES.sh;
      else if (["sql"].includes(key)) rules = RULES.sql;
      else if (["java", "kt", "kotlin", "cpp", "c", "cc", "cs", "csharp", "go", "rust", "rs"].includes(key)) rules = RULES.c;
      else if (["html", "htm", "xml", "svg", "vue"].includes(key)) rules = RULES.html;
      else if (["css", "scss", "less"].includes(key)) rules = RULES.css;
      else return esc(code);
    }
    const re = new RegExp(rules.source, rules.flags);
    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(code)) !== null) {
      if (m.index > last) out += esc(code.slice(last, m.index));
      const g = m.groups || {};
      let cls = "";
      for (const k of Object.keys(g)) {
        if (g[k] !== undefined) {
          cls = k === "var" && g.kw === undefined ? "tok-var" : "tok-" + (k === "kw" ? "kw" : k);
          break;
        }
      }
      if (cls === "tok-var" && g.attr) cls = "tok-attr";
      out += `<span class="${cls}">${esc(m[0])}</span>`;
      last = m.index + m[0].length;
      if (m[0].length === 0) re.lastIndex++;
    }
    out += esc(code.slice(last));
    return out;
  }

  function inlineMd(s) {
    return (
      esc(s)
        .replace(/`([^`\n]+)`/g, (m, c) => "<code>" + c + "</code>")
        .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>")
        .replace(/~~([^~\n]+)~~/g, "<del>$1</del>")
        .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
        .replace(/(^|\s)(https?:\/\/[^\s<>"]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
    );
  }

  /* every label a model may put on the document block — the payload is
     machine data, never something the user should read in the chat */
  const isDocFenceLang = (lang) => {
    const l = String(lang || "").toLowerCase().trim();
    return l === "files" || /^(?:doc|docx|docu|document|word|worddoc|worddocument)$/.test(l);
  };
  const isPdfFenceLang = (lang) => /^(?:pdf|pdf-form|pdfform)$/.test(String(lang || "").toLowerCase().trim());
  /* every label a model may put on the deck block — exactly like the
     document and PDF blocks above, its payload is machine data and is
     never something the user should read in the chat */
  const isPptFenceLang = (lang) =>
    /^(?:pptx|ppt|pptm|powerpoint|slides?|slide-deck|deck|decks|presentation)$/.test(String(lang || "").toLowerCase().trim());
  /* Is this fenced block really a deck? The label alone is not enough: a
     model may write an ordinary code block under a word like "slides", and
     hiding it would lose the answer. A block that is a deck — or a deck the
     parser could not quite read — is machine data and stays hidden, so a
     malformed payload is never printed as JSON either. */
  function looksLikeDeckPayload(code) {
    const s = String(code == null ? "" : code).trim();
    if (!s) return true; // a fence that has only just been opened
    if (!/[\[{]/.test(s)) return false; // prose or commands: leave it visible
    try {
      if (extractPptOps("```pptx\n" + s + "\n```").ops.length) return true;
    } catch {}
    return /"(?:slides|template|kind|deck|index|fields)"\s*:/.test(s);
  }
  /* the task tool block — tool data, never rendered */
  const isTaskToolFenceLang = (lang) => /^(?:task|tasks|reminder|reminders|todo|todos|remind)$/.test(String(lang || "").toLowerCase().trim());
  /* true when some code or text is a tool call (web_search / web_fetch and
     friends, in any of the shapes models write them) — tool calls are shown
     as system status only, never as code on screen */
  function looksLikeToolCallCode(code) {
    const s = String(code == null ? "" : code);
    if (/"tool_calls"\s*:/.test(s)) return true;
    if (/"(?:name|tool_name)"\s*:\s*"(?:web_search|web_fetch|memory|task|tasks|reminder|reminders|todo|todos|remind)"/i.test(s)) return true;
    if (/"function"\s*:\s*\{[\s\S]{0,200}?"name"\s*:\s*"(?:web_search|web_fetch)"/i.test(s)) return true;
    if (/<(?:tool_use|tool_call|invoke)\b/i.test(s) && /web_(?:search|fetch)/i.test(s)) return true;
    return false;
  }
  /* tool-call code out of the visible text: tool jackets and any bare JSON
     that is a tool call. The plan prose around it stays. */
  function stripToolCallCode(text) {
    let s = String(text == null ? "" : text);
    // fenced tool blocks, whatever the label
    s = s.replace(/```[ \t]*[\w+-]*[ \t]*\r?\n?([\s\S]*?)```/g, (m, body) => {
      const lang = (m.match(/```[ \t]*([\w+-]*)/) || [])[1] || "";
      return isTaskToolFenceLang(lang) || looksLikeToolCallCode(body) ? "" : m;
    });
    // tool_use / invoke style blocks
    s = s.replace(
      /<(?:tool_use|tool_call|invoke)\b[\s\S]*?<\/(?:tool_use|tool_call|invoke)>|<(?:tool_use|tool_call|invoke)\b[^>]*\/>/gi,
      (m) => (looksLikeToolCallCode(m) ? "" : m)
    );
    // bare tool-call JSON objects (balanced braces from a hinted start)
    const open = /"(?:tool_calls|name|tool_name|function)"\s*:/g;
    let hit;
    while ((hit = open.exec(s))) {
      let start = s.lastIndexOf("{", hit.index);
      if (start < 0) continue;
      let depth = 0;
      let end = -1;
      for (let i = start; i < s.length; i++) {
        const c = s[i];
        if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          if (!depth) {
            end = i + 1;
            break;
          }
        }
      }
      if (end < 0) continue;
      const frag = s.slice(start, end);
      if (!looksLikeToolCallCode(frag)) continue;
      s = s.slice(0, start) + "\n" + s.slice(end);
      open.lastIndex = 0;
    }
    return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  /* a tool round wipes the note the model wrote before calling the tool -
     but a finished file block (document, PDF, deck) in that text is a
     deliverable and must survive the wipe */
  function keepFileToolBlocks(text) {
    const s = String(text == null ? "" : text);
    const kept = [];
    s.replace(/```[ \t]*([\w+-]*)[ \t]*\r?\n?([\s\S]*?)```/g, (m, lang, body) => {
      if (isDocFenceLang(lang) || isPdfFenceLang(lang) || isPptFenceLang(lang)) {
        kept.push(m);
      }
      return m;
    });
    return kept.join("\n\n");
  }

  function md(text) {
    const safeText = typeof visibleDocumentText === "function" ? visibleDocumentText(text) : String(text || "");
    const lines = safeText.split(/\r?\n/);
    const out = [];
    let i = 0;
    const listStack = [];
    const closeLists = (toDepth) => {
      while (listStack.length > toDepth) out.push(`</${listStack.pop()}>`);
    };
    while (i < lines.length) {
      const line = lines[i];
      // fenced code
      const fence = line.match(/^\s*```+\s*([\w+-]*)\s*$/);
      if (fence) {
        closeLists(0);
        const lang = (fence[1] || "").toLowerCase();
        const buf = [];
        i++;
        while (i < lines.length && !/^\s*```+\s*$/.test(lines[i])) buf.push(lines[i++]);
        i++;
        const code = buf.join("\n");
        if (lang === "memory") continue; // memory tool call — never rendered
        // the document tool block: raw JSON, never rendered — not even while it streams
        if (isDocFenceLang(lang)) continue;
        if (isPdfFenceLang(lang)) continue;
        // the deck block is machine data too — never shown as code
        if (isPptFenceLang(lang) && looksLikeDeckPayload(code)) continue;
        // task / reminder tool blocks are tool data, never rendered
        if (isTaskToolFenceLang(lang)) continue;
        // tool calls are shown as system status only — never as code
        if (looksLikeToolCallCode(code)) continue;
        if (lang === "run") {
          out.push(`<pre class="run-out"><code>${esc(code)}</code></pre>`);
          continue;
        }
        const artifactLang = ["html", "htm", "svg", "xml", "markdown", "md"].includes(lang);
        out.push(
          `<div class="code-block"><div class="code-head"><span class="lang">${esc(lang || "code")}</span>` +
            `<span class="sp"></span>` +
            `<button class="cp" title="Copy" data-copy>${icon("i-copy", "ic sm")}</button>` +
            (artifactLang ? `<button class="op" title="Open as artifact" data-artifact="${esc(lang)}">${icon("i-artifacts", "ic sm")}</button>` : "") +
            `</div><pre><code>${highlight(code, lang)}</code></pre></div>`
        );
        continue;
      }
      // blank
      if (!line.trim()) {
        closeLists(0);
        i++;
        continue;
      }
      // heading
      const h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        closeLists(0);
        const lv = Math.min(h[1].length + 1, 4);
        out.push(`<h${lv}>${inlineMd(h[2])}</h${lv}>`);
        i++;
        continue;
      }
      // hr
      if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
        closeLists(0);
        out.push("<hr>");
        i++;
        continue;
      }
      // blockquote
      if (/^\s*>\s?/.test(line)) {
        closeLists(0);
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
        out.push(`<blockquote>${md(buf.join("\n"))}</blockquote>`);
        continue;
      }
      // table
      if (line.includes("|") && lines[i + 1] && /^\s*\|?[\s:-]*\|[\s:|-]*$/.test(lines[i + 1])) {
        closeLists(0);
        const cells = (r) =>
          r.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((c) => inlineMd(c.trim()));
        const head = cells(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
        out.push(
          `<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>` +
            rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") +
            `</tbody></table>`
        );
        continue;
      }
      // list
      const ul = line.match(/^\s*[-*+]\s+(.*)$/);
      const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ul || ol) {
        const depth = (line.match(/^\s*/)[0].length >> 1) + 1;
        const tag = ul ? "ul" : "ol";
        while (listStack.length > depth) out.push(`</${listStack.pop()}>`);
        while (listStack.length < depth) {
          out.push(`<${tag}>`);
          listStack.push(tag);
        }
        out.push(`<li>${inlineMd((ul || ol)[1])}</li>`);
        i++;
        continue;
      }
      // paragraph
      closeLists(0);
      const buf = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^\s*```/.test(lines[i]) &&
        !/^\s*#{1,4}\s/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i])
      )
        buf.push(lines[i++]);
      out.push(`<p>${inlineMd(buf.join("\n")).replace(/\n/g, "<br>")}</p>`);
    }
    closeLists(0);
    return out.join("");
  }

  /* ---------------------------------------------------------
     4. status indicator (mirrors the APK's WorkingTurnProgress:
        isThinking / isSearching + animated spark states + status
        sounds: enter, exit, processing, reconnecting, reconnected,
        disconnected, tool_approval_needed, user_input_end)
     --------------------------------------------------------- */
  const STATUS = {
    working: { state: "thinking", text: "Claude is working", sound: null },
    reminder: { state: "reminder", text: "Claude is reminding you", sound: "user_input_end" },
    task: { state: "task", text: "Claude is setting up a task", sound: null },
    document: { state: "writing", text: "Creating your document", sound: null },
    pdf: { state: "writing", text: "Creating your PDF", sound: null },
    pptx: { state: "writing", text: "Creating your PowerPoint deck", sound: null },
    pdferror: { state: "error", text: "The PDF could not be built", sound: null },
    pptxerror: { state: "error", text: "The slide deck could not be built", sound: null },
    docerror: { state: "error", text: "The document could not be built", sound: null },
    docskip: { state: "error", text: "No file was built for this reply", sound: null },
    truncated: { state: "error", text: "The answer is incomplete", sound: null },
    thinking: { state: "thinking", text: "Claude is thinking", sound: "processing" },
    decide: { state: "thinking", text: "Working out whether the web is needed", sound: null },
    searching: { state: "searching", text: "Searching the web…", sound: "processing" },
    searched: { state: "ready", text: "Searched the web", sound: "processing" },
    writing: { state: "writing", text: "Claude is typing", sound: "processing" },
    memory: { state: "memory", text: "Claude is recalling your memory", sound: null },
    saved: { state: "saved", text: "Saved to your memory", sound: "user_input_end" },
    reconnecting: { state: "reconnecting", text: "Reconnecting…", sound: "reconnecting" },
    reconnected: { state: "writing", text: "Reconnected", sound: "reconnected" },
    disconnected: { state: "reconnecting", text: "Disconnected", sound: "disconnected" },
    ready: { state: "ready", text: "Ready", sound: null },
    done: { state: "ready", text: "Answer ready", sound: null },
    stopped: { state: "ready", text: "Step stopped", sound: "exit" },
    error: { state: "error", text: "Something went wrong", sound: "disconnected" },
  };
  const STATUS_ICON = {
    working: "i-spark",
    reminder: "i-bell",
    task: "i-tasks",
    thinking: "i-spark",
    writing: "i-spark",
    decide: "i-spark",
    searching: "i-globe",
    searched: "i-check",
    memory: "i-user",
    saved: "i-check",
    document: "i-file",
    pdf: "i-file",
    pptx: "i-file",
    pdferror: "i-x",
    pptxerror: "i-x",
    docerror: "i-x",
    docskip: "i-file",
    truncated: "i-x",
    done: "i-check",
    reconnecting: "i-refresh",
    reconnected: "i-check",
    disconnected: "i-x",
    ready: "i-check",
    stopped: "i-stop",
    error: "i-x",
  };
  /* what the assistant actually did during a step — the one-liner shown on the
     collapsed step and the list shown when the step is opened */
  const STEP_INFO = {
    working: {
      info: "Getting ready to answer — reading the chat and your message.",
      lines: [
        "Read the conversation so far, including your latest message.",
        "Picked the model for this turn.",
        "Sent the request to the server and waited for the first token.",
      ],
    },
    reminder: {
      info: "A task deadline was reached — speaking up on my own.",
      lines: [
        "Checked the tasks you set and found one whose deadline had passed.",
        "Waited for any running answer to finish before starting.",
        "Started a reply on my own — you did not have to ask.",
      ],
    },
    task: {
      info: "You asked for a reminder — setting it up now.",
      lines: [
        "Picked the task out of your message and worked out its deadline.",
        "Checked the clock so the deadline lands in the right local time.",
        "Added it to your task list — it will remind you when it is due.",
      ],
    },
    thinking: {
      info: "Working out the answer before writing it.",
      lines: [
        "Broke the request into the pieces it needs.",
        "Weighed the context from earlier in the chat.",
        "Drafted an approach, then checked it against what you asked for.",
      ],
    },
    searching: {
      info: "The assistant is looking it up on the web.",
      lines: [
        "The assistant decided the answer needs current information.",
        "It asked the web search tool for fresh information.",
        "The results went back to the model, which used them for the answer.",
      ],
    },
    decide: {
      info: "Working out whether the answer needs current information.",
      lines: [
        "The web search feature is on, so the assistant checks whether the question needs current information.",
        "If it does, the assistant can look it up itself while it answers.",
        "If it does not, no website is touched at all.",
      ],
    },
    searched: {
      info: "The web was searched for this answer.",
      lines: [
        "The assistant asked the web for current information and used what it found.",
      ],
    },
    writing: {
      info: "Composing the reply, word by word.",
      lines: [
        "Writing the answer in Markdown.",
        "The reply arrives in small pieces as the model produces it.",
        "Every piece is appended to the message as soon as it lands.",
      ],
    },
    memory: {
      info: "Recalling what I know about you.",
      lines: [
        "Read the memory items saved on this device.",
        "Picked the ones that match what you asked.",
        "Added them to the prompt so the answer can use them.",
      ],
    },
    saved: {
      info: "Saving the new facts to your memory.",
      lines: ["Wrote the new items to the memory file on this device."],
    },
    document: {
      info: "The Word file is being built on this device.",
      lines: [
        "Your content and the chosen template are prepared in the background — none of it is shown in the chat.",
        "Loaded the .docx template that ships with this app.",
        "Filled its tags with the values from the tool call.",
        "Assembled the file in the browser — nothing was uploaded.",
        "The card under the answer carries the Preview and the Download buttons.",
      ],
    },
    pptx: {
      info: "The PowerPoint deck is being built on this device.",
      lines: [
        "Your content and the chosen template are prepared in the background — none of it is shown in the chat.",
        "Loaded the .pptx template that ships with this app.",
        "Filled its placeholders with the values from the tool call, slide by slide.",
        "Assembled the file in the browser — nothing was uploaded.",
        "The card under the answer carries the Preview and the Download buttons.",
      ],
    },
    pptxerror: {
      info: "The PowerPoint deck could not be built.",
      lines: [
        "The tool module (js/ppt.js), the template, or the generator could not be reached — the app may be offline, or the server may be running an older copy of the app.",
        "Nothing was uploaded: the file is always built on this device.",
        "Restart the app server (stop it and run `node server.js` again), reload the page once with Ctrl+Shift+R, then ask again.",
      ],
    },
    truncated: {
      info: "The model stopped before the work was finished.",
      lines: [
        "The app asked it to carry on from the exact point it stopped, more than once.",
        "It added no new content, so the reply you see is what it managed to produce.",
        "Send the message again, split the task into smaller parts, or pick a different model in Settings.",
      ],
    },
    docskip: {
      info: "The user asked for a file, but none was built from this reply.",
      lines: [
        "The message looked like a request for a document, but no document tool call arrived.",
        "The reply could not be turned into a file on its own — it carries no headings or table to build from.",
        'Ask again mentioning ".docx" or "Word document", or press Ctrl+K and run "export chat as word document".',
      ],
    },
    docerror: {
      info: "The Word file could not be built.",
      lines: [
        "The template could not be loaded, or the data did not fit it — the app may be offline.",
        "Nothing was uploaded: the file is always built on this device.",
        "The answer above is complete — ask again to retry, or use the export command.",
      ],
    },
    ready: {
      info: "The turn is finished.",
      lines: ["Nothing is running now — waiting for your next message."],
    },
    done: {
      info: "The reply is complete and waiting for you.",
      lines: [
        "The answer finished streaming and is now in the chat.",
        "It is stored in this conversation, ready to be edited or regenerated.",
        "Nothing is running — send the next message to continue.",
      ],
    },
    stopped: {
      info: "You stopped this turn.",
      lines: ["The reply was cut off before it finished."],
    },
    error: {
      info: "The request failed.",
      lines: ["The server could not finish this turn."],
    },
    reconnecting: {
      info: "Reconnecting to the server.",
      lines: ["The connection dropped — trying to come back."],
    },
    reconnected: {
      info: "Back online.",
      lines: ["The connection is back."],
    },
    disconnected: {
      info: "The connection was lost.",
      lines: ["The server could not be reached."],
    },
  };

  const liveStreams = new Map(); // chatId -> {status, meta, msgId}
  let statusMsgId = null; // the message the status row belongs to
  /* which panels / steps the user has opened (UI state, never saved) */
  const openPanels = new Set(); // message ids
  const openSteps = new Set(); // "<message id>|<step index>"

  const stepCountText = (n) => (n ? n + (n === 1 ? " step" : " steps") : "");
  const stepClock = (at) =>
    new Date(at || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  /* the per-message status row: the label, how many steps it took and a
     chevron that opens the step list right underneath it */
  function statusRowHtml(m) {
    const steps = m.steps || [];
    const last = steps[steps.length - 1];
    const key = last ? last.kind : "ready";
    const s = STATUS[key] || STATUS.ready;
    const open = openPanels.has(m.id);
    return (
      `<button class="msg-status" type="button" data-state="${s.state}" data-msg="${esc(m.id || "")}" aria-expanded="${open ? "true" : "false"}">` +
      `<span class="ms-text">${esc(s.text)}</span>` +
      `<span class="ms-meta">${esc(stepCountText(steps.length))}</span>` +
      `<svg class="ic sm ms-chev"><use href="#i-chevron"/></svg>` +
      `</button>`
    );
  }

  /* the extra detail of a single step — what the assistant really did there */
  function stepLines(s, m) {
    const out = (s.lines || []).slice();
    if (s.kind === "memory" && s.n) {
      out.push("Loaded " + s.n + " remembered item" + (s.n === 1 ? "" : "s") + " from this device.");
    }
    if (s.kind === "writing") {
      const n = ((m && m.content) || "").length;
      if (n) out.push("The reply so far is " + n + " characters long.");
    }
    if (s.kind === "thinking") {
      const r = stepReason(s, m);
      if (r) out.push("Used " + r.length + " characters of thinking for this step.");
    }
    return out;
  }

  /* the model's own reasoning, sliced down to the window of this step */
  function stepReason(s, m) {
    const all = (m && m.reason) || "";
    if (!all) return "";
    return all.trim();
  }

  function stepRowHtml(m, s, i) {
    const key = (m.id || "") + "|" + i;
    const open = openSteps.has(key);
    const lines = stepLines(s, m);
    const label = s.label || (STATUS[s.kind] || {}).text || s.kind;
    const think = s.kind === "thinking" ? stepReason(s, m) : "";
    return (
      `<div class="step">` +
      `<button class="step-row" type="button" data-step="${esc(key)}" data-msg="${esc(m.id || "")}" aria-expanded="${open ? "true" : "false"}">` +
      `<span class="step-ic">${icon(STATUS_ICON[s.kind] || "i-spark", "ic sm")}</span>` +
      `<span class="step-txt">` +
      `<span class="step-head"><b>${esc(label)}</b><span class="step-time">${esc(stepClock(s.at))}</span></span>` +
      `<small class="step-info" data-idx="${i}">${esc(s.info || "")}</small>` +
      `</span>` +
      `<svg class="ic sm step-chev"><use href="#i-chevron"/></svg>` +
      `</button>` +
      `<div class="step-detail" ${open ? "" : "hidden"}>` +
      (lines.length
        ? `<ul class="step-lines">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`
        : `<p class="step-empty">Nothing was recorded for this step.</p>`) +
      (think
        ? `<div class="step-think"><b>AI thinking</b><pre>${esc(think)}</pre></div>`
        : "") +
      `</div>` +
      `</div>`
    );
  }

  /* the step list itself — closed by default, opened by the status row */
  function stepsPanelHtml(m) {
    const steps = m.steps || [];
    if (!steps.length) return "";
    const open = openPanels.has(m.id);
    return (
      `<div class="msg-steps" ${open ? "" : "hidden"}>` +
      `<div class="ms-head"><span>System status</span><span class="ms-head-meta">${esc(stepCountText(steps.length))}</span></div>` +
      `<div class="step-list">${steps.map((s, i) => stepRowHtml(m, s, i)).join("")}</div>` +
      `</div>`
    );
  }

  function paintStatusRow(m) {
    if (!m) return;
    const node = $("#threadInner").querySelector('[data-id="' + m.id + '"]');
    if (!node) return;
    const row = node.querySelector(".msg-status");
    if (!row) return;
    const steps = m.steps || [];
    const last = steps[steps.length - 1];
    const key = last ? last.kind : "ready";
    const s = STATUS[key] || STATUS.ready;
    row.dataset.state = s.state;
    row.querySelector(".ms-text").textContent = s.text;
    row.querySelector(".ms-meta").textContent = stepCountText(steps.length);
    row.setAttribute("aria-expanded", openPanels.has(m.id) ? "true" : "false");
  }

  /* rebuild the step list whenever a step is added or changed */
  function paintStepList(m) {
    if (!m) return;
    const node = $("#threadInner").querySelector('[data-id="' + m.id + '"]');
    if (!node) return;
    const wrap = node.querySelector(".msg-status-wrap");
    if (!wrap) return;
    const steps = m.steps || [];
    let panel = wrap.querySelector(".msg-steps");
    if (!steps.length) {
      if (panel) panel.remove();
      return;
    }
    if (!panel) {
      wrap.insertAdjacentHTML("beforeend", stepsPanelHtml(m));
      return;
    }
    const list = panel.querySelector(".step-list");
    if (list) list.innerHTML = steps.map((s, i) => stepRowHtml(m, s, i)).join("");
    const meta = panel.querySelector(".ms-head-meta");
    if (meta) meta.textContent = stepCountText(steps.length);
    panel.hidden = !openPanels.has(m.id);
  }

  function setStatus(key) {
    const s = STATUS[key];
    if (!s) return;
    if (s.sound) blip(s.sound);
  }

  /* the APK records every step of a turn (WholeStep) — keep the same trail */
  function logStep(m, kind, label, detail) {
    if (!m) return;
    m.steps = m.steps || [];
    const last = m.steps[m.steps.length - 1];
    const now = Date.now();
    const preset = STEP_INFO[kind] || {};
    if (last && last.kind === kind) {
      if (detail) last.info = detail;
      last.at = now;
    } else {
      if (last && last.kind === "thinking" && last.reasonTo == null) last.reasonTo = currentReason.length;
      const step = {
        at: now,
        kind,
        label: label || (STATUS[kind] || {}).text || kind,
        info: detail || preset.info || "",
        lines: (preset.lines || []).slice(),
      };
      if (kind === "memory") step.n = memCount();
      if (kind === "thinking") step.reasonFrom = currentReason.length;
      m.steps.push(step);
    }
    paintStatusRow(m);
    paintStepList(m);
  }

  /* a step can report a live number (characters written, reasoning length) */
  function touchStep(m, kind, info) {
    if (!m || !m.steps || !m.steps.length) return;
    const last = m.steps[m.steps.length - 1];
    if (!last || last.kind !== kind || last.info === info) return;
    last.info = info;
    const node = $("#threadInner").querySelector('[data-id="' + m.id + '"]');
    if (!node) return;
    const el = node.querySelector('.step-info[data-idx="' + (m.steps.length - 1) + '"]');
    if (el) el.textContent = info;
  }

  /* a step can be rewritten with live information (the web search keeps
     reporting while it works in the background) */
  function setStepInfo(m, kind, info, lines) {
    if (!m || !m.steps || !m.steps.length) return;
    // the last step of that kind - the search keeps reporting even after
    // the answer has started to stream
    let target = null;
    for (let i = m.steps.length - 1; i >= 0; i--) {
      if (m.steps[i].kind === kind) {
        target = m.steps[i];
        break;
      }
    }
    if (!target) return;
    if (info != null) target.info = info;
    if (lines && lines.length) target.lines = lines.slice();
    paintStatusRow(m);
    paintStepList(m);
  }

  /* ---------------------------------------------------------
     4b. web search ("Web search in answers")

     The server owns the feature: it searches, reads the pages and
     keeps the result in its cache, all in the background. This client
     keeps the switch, the decision request and the search counter in
     step with the server; results arrive through the model's web tool.
     --------------------------------------------------------- */

  /* ask the server how many searches this device made and keep the
     counter in step with it */
  async function syncWebState() {
    try {
      const r = await fetch("/api/websearch/state");
      const j = await r.json();
      if (j && typeof j.searches === "number" && j.searches !== S.webSearches) {
        S.webSearches = j.searches;
        save();
        return j;
      }
      return j;
    } catch {
      return null;
    }
  }

  /* the server is the authority: the switch has to be on there too */
  async function setWebFeature(on) {
    S.settings.web = !!on;
    applySettings();
    save();
    try {
      await fetch("/api/websearch/config", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: S.settings.web }),
      });
    } catch {}
    return S.settings.web;
  }

  /* on start this device's switch is the truth and is pushed to the server,
     so a stale server-side config can never keep the linked search system
     dark after the user turned it on here */
  async function readWebFeature() {
    try {
      await setWebFeature(S.settings.web);
    } catch {}
    // the search counter lives on the server
    await syncWebState();
  }

  const lastUserQuery = (chat) => {
    if (!chat || !chat.msgs) return "";
    for (let i = chat.msgs.length - 1; i >= 0; i--) {
      const m = chat.msgs[i];
      if (m && m.role === "user" && typeof m.content === "string" && m.content.trim()) return m.content.trim();
    }
    return "";
  };

  /* ask the server whether this message needs current information - the
     same decision the Claude app makes, done here for free (no model call) */
  async function askDecision(text, lastTurnSearched) {
    try {
      const r = await fetch("/api/websearch/decide", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, lastTurnSearched: !!lastTurnSearched }),
      });
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  }

  /* ---------------------------------------------------------
     4c. the tool approval gate (web_fetch / page reads)

     Cloned from the app: the assistant may ask to open a website,
     and the user says yes (once, for this chat, for this website,
     always) or no. The answer goes back to the server, which then
     reads the page and hands it to the model.

     Requests are queued so one permission sheet can never replace
     another. Closing the sheet with the X or the backdrop counts as
     Deny - the answer is never left hanging on a forgotten sheet.
     --------------------------------------------------------- */
  const approvalQueue = [];
  let activeApproval = null;
  let sheetDismiss = null;

  function askToolApproval(meta) {
    /* auto-accept (Settings -> Auto-accept websites): the permission is
       granted on the spot and remembered on the server as "always", so
       neither this nor any later request ever shows a sheet again */
    if (S.settings.webAuto && meta && meta.id) {
      return fetch("/api/tool-approval", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: meta.id, approved: true, option: "always" }),
      })
        .then((r) => r.json())
        .then((j) => (j && j.ok !== false ? { approved: true, option: "always" } : { approved: false, option: "deny", timedOut: true }))
        .catch(() => ({ approved: false, option: "deny", timedOut: true }));
    }
    return new Promise((resolve) => {
      approvalQueue.push({ meta, resolve, done: false, timer: 0 });
      pumpApproval();
    });
  }

  function pumpApproval() {
    if (activeApproval || !approvalQueue.length) return;
    activeApproval = approvalQueue.shift();
    showApproval(activeApproval);
  }

  function finishApproval(item, result, notifyServer, quiet) {
    if (!item || item.done) return;
    item.done = true;
    clearTimeout(item.timer);
    if (activeApproval === item) activeApproval = null;
    sheetDismiss = null;
    closeSheet();
    (async () => {
      let final = result;
      if (notifyServer) {
        const ctrl = new AbortController();
        const netTimer = setTimeout(() => ctrl.abort(), 10000);
        try {
          const r = await fetch("/api/tool-approval", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: item.meta.id, approved: result.approved === true, option: result.option || "deny" }),
            signal: ctrl.signal,
          });
          const j = await r.json().catch(() => ({}));
          if (!j.ok) {
            if (!quiet) toast("That permission request expired - the answer continues without the website.");
            final = { approved: false, option: "deny", timedOut: true };
          }
        } catch {
          if (!quiet) toast("The permission answer could not be sent - the answer continues without the website.");
          final = { approved: false, option: "deny", timedOut: true };
        } finally {
          clearTimeout(netTimer);
        }
      }
      try {
        item.resolve(final);
      } catch {}
      setTimeout(pumpApproval, 0);
    })();
  }

  function cancelApproval(toolUseId, why) {
    if (!activeApproval) return;
    const meta = activeApproval.meta;
    if (toolUseId && meta && meta.toolUseId && meta.toolUseId !== toolUseId) return;
    /* tell the server too: a stopped turn should not stay parked on a
       permission nobody will answer */
    finishApproval(activeApproval, { approved: false, option: "deny", timedOut: true }, true, true);
    if (why) toast(why);
  }

  function showApproval(item) {
    const meta = item.meta || {};
    const opts = Array.isArray(meta.options) ? meta.options : [];
    const rows = opts
      .map(
        (o) =>
          `<div class="rowset"><div class="lbl"><b>${esc(o.label)}</b></div>
           <button class="btn ghost" data-opt="${esc(o.id)}">${esc(o.label)}</button></div>`
      )
      .join("");
    const html = `
      <div class="rowset">
        <div class="lbl"><b>${esc(meta.header || meta.title || "Allow this?")}</b>
        <small>${esc(meta.url || "")}</small></div>
      </div>
      ${rows}
      <div class="rowset">
        <div class="lbl"><b>${esc(meta.denyLabel || "Deny")}</b>
        <small>The assistant gets no access to this website</small></div>
        <button class="btn danger" data-opt="deny">${esc(meta.denyLabel || "Deny")}</button>
      </div>`;
    /* the client gives up a couple of seconds after the server does, so a
       late tap can never look like an approval that was honoured */
    const serverMs = Number(meta.timeoutMs) > 0 ? Number(meta.timeoutMs) : 120000;
    item.timer = setTimeout(() => {
      finishApproval(item, { approved: false, option: "deny", timedOut: true }, false);
      toast("The permission request timed out.");
    }, Math.max(5000, serverMs + 2000));
    openSheet(
      "Permission",
      html,
      (root) => {
        root.querySelectorAll("[data-opt]").forEach((b) => {
          b.addEventListener("click", async () => {
            const opt = b.dataset.opt;
            root.querySelectorAll("[data-opt]").forEach((x) => {
              x.disabled = true;
            });
            finishApproval(item, { approved: opt !== "deny", option: opt }, true);
          });
        });
      },
      () => {
        /* X / backdrop = a real denial, not a silent abandoned request */
        finishApproval(item, { approved: false, option: "deny", denied: true }, true);
      }
    );
  }

  function currentStatusMsg() {
    const chat = activeChat();
    if (!chat) return null;
    if (statusMsgId) {
      const m = chat.msgs.find((x) => x.id === statusMsgId);
      if (m) return m;
    }
    for (let i = chat.msgs.length - 1; i >= 0; i--) {
      if (chat.msgs[i].role === "assistant") return chat.msgs[i];
    }
    return null;
  }
  const findMsg = (id) => {
    const chat = activeChat();
    if (!chat) return null;
    return chat.msgs.find((x) => x.id === id) || null;
  };

  /* status follows the chat you are looking at */
  function setStatusFor(chat, key, meta) {
    if (!chat) return;
    const rec = liveStreams.get(chat.id) || {};
    rec.status = key;
    rec.meta = meta || "";
    liveStreams.set(chat.id, rec);
    const m = chat.msgs.find((x) => x.id === rec.msgId) || currentStatusMsg();
    logStep(m, key, (STATUS[key] || {}).text, meta);
  }
  function syncStatus() {
    const m = currentStatusMsg();
    if (m) {
      paintStatusRow(m);
      paintStepList(m);
    }
  }

  /* ---------------------------------------------------------
     5. audio cues (synthesised — no asset weight)
     --------------------------------------------------------- */
  function blip(kind) {
    if (!S.settings.sounds) return;
    try {
      soundCtx = soundCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (soundCtx.state === "suspended") soundCtx.resume();
      const t = soundCtx.currentTime;
      const o = soundCtx.createOscillator();
      const g = soundCtx.createGain();
      const cfg = {
        enter: [660, 0.07, 0.03],
        exit: [420, 0.09, 0.03],
        tick: [1200, 0.02, 0.015],
        done: [880, 0.12, 0.035],
        processing: [520, 0.05, 0.012],
        user_input_end: [740, 0.1, 0.028],
        tool_approval_needed: [380, 0.18, 0.03],
        reconnecting: [500, 0.16, 0.022],
        reconnected: [660, 0.14, 0.03],
        disconnected: [320, 0.22, 0.03],
      }[kind] || [700, 0.05, 0.02];
      o.type = kind === "tool_approval_needed" ? "triangle" : "sine";
      o.frequency.setValueAtTime(cfg[0], t);
      if (kind === "exit" || kind === "disconnected") o.frequency.exponentialRampToValueAtTime(cfg[0] * 0.7, t + cfg[1]);
      if (kind === "done" || kind === "reconnected") o.frequency.exponentialRampToValueAtTime(cfg[0] * 1.25, t + cfg[1]);
      if (kind === "reconnecting") {
        o.frequency.setValueAtTime(cfg[0], t);
        o.frequency.exponentialRampToValueAtTime(cfg[0] * 0.8, t + cfg[1]);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(cfg[2], t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + cfg[1]);
      o.connect(g).connect(soundCtx.destination);
      o.start(t);
      o.stop(t + cfg[1] + 0.02);
    } catch {}
  }

  /* ---------------------------------------------------------
     5. dom build helpers
     --------------------------------------------------------- */

  /* the row of buttons under a message. It is built again whenever the
     message gains a file, so a document, PDF or deck finished after the
     reply was painted still gets its Download button here. */
  function buildActionRow(m) {
    const acts = document.createElement("div");
    acts.className = "acts";
    const b = (id, label, fn, cls) => {
      const btn = document.createElement("button");
      btn.title = label;
      btn.setAttribute("aria-label", label);
      if (cls) btn.className = cls;
      btn.innerHTML = icon(id, "ic sm");
      on(btn, "click", fn);
      return btn;
    };
    acts.appendChild(b("i-copy", "Copy", () => copyText(m.content)));
    if (m.role === "user") acts.appendChild(b("i-edit", "Edit and resend", () => editMessage(m)));
    else {
      acts.appendChild(b("i-refresh", m.error ? "Retry" : "Regenerate", () => regenerate(m)));
      acts.appendChild(b("i-volume", "Read aloud", () => speak(m.content)));
      // a document built for this answer stays downloadable forever
      if (m.doc && m.doc.filename)
        acts.appendChild(b("i-download", "Download " + m.doc.filename, () => downloadDocx(m.doc)));
      if (m.pdf && m.pdf.filename)
        acts.appendChild(b("i-download", "Download " + m.pdf.filename, () => downloadPdf(m.pdf)));
      // a deck built for this answer stays downloadable forever, exactly
      // like the Word file and the PDF
      if (m.pptx && m.pptx.filename && !m.pptx.previewOnly)
        acts.appendChild(b("i-download", "Download " + m.pptx.filename, () => downloadPptx(m.pptx)));
    }
    return acts;
  }

  /* put a fresh action row into a message that is already on screen */
  function refreshActionRow(m, host) {
    if (!host) return;
    const node = host.querySelector(".acts");
    if (!node) return;
    const fresh = buildActionRow(m);
    node.replaceWith(fresh);
  }

  function msgNode(m, opts = {}) {
    const wrap = document.createElement("div");
    wrap.className = "msg " + m.role;
    wrap.dataset.id = m.id || "";
    const av = document.createElement("div");
    av.className = "avatar";
    av.innerHTML = m.role === "user" ? esc((S.settings.name || "Y").slice(0, 1).toUpperCase()) : icon("i-spark", "ic sm");
    const body = document.createElement("div");
    body.className = "body";
    if (m.role === "user") {
      body.innerHTML = inlineMd(m.content);
      if (m.images && m.images.length) {
        const th = document.createElement("div");
        th.className = "thumbs";
        for (const u of m.images) {
          const im = document.createElement("img");
          im.src = u;
          im.alt = "attachment";
          th.appendChild(im);
        }
        body.insertBefore(th, body.firstChild);
      }
    } else {
      body.innerHTML = md(m.content);
    }
    const meta = document.createElement("div");
    meta.className = "meta";
    const t = new Date(m.created || Date.now());
    meta.innerHTML =
      `<span>${m.role === "user" ? "You" : "OpenChat"}</span>` +
      `<span>·</span><span>${t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>` +
      (m.steps && m.steps.length ? `<span>·</span><span>${m.steps.length} steps</span>` : "") +
      (m.error ? `<span>·</span><span style="color:var(--err)">failed</span>` : "");
    const acts = buildActionRow(m);
    const col = document.createElement("div");
    if (m.role === "assistant") {
      // the per-message status row lives where the thinking block used to be,
      // with the step list folded right underneath it
      const sw = document.createElement("div");
      sw.className = "msg-status-wrap";
      sw.innerHTML = statusRowHtml(m) + stepsPanelHtml(m);
      col.appendChild(sw);
    }
    col.appendChild(body);
    // a Word file built for this answer gets its own card, right under the
    // reply: file name, a preview of the page and the download button
    const docCard = m.role === "assistant" ? docCardHtml(m) : "";
    if (docCard) col.insertAdjacentHTML("beforeend", docCard);
    const pdfCard = m.role === "assistant" ? pdfCardHtml(m) : "";
    if (pdfCard) col.insertAdjacentHTML("beforeend", pdfCard);
    // a filled template deck gets the same card: preview and download
    const pptxCard = m.role === "assistant" ? pptxCardHtml(m) : "";
    if (pptxCard) col.insertAdjacentHTML("beforeend", pptxCard);
    col.appendChild(meta);
    col.appendChild(acts);
    wrap.appendChild(av);
    wrap.appendChild(col);
    if (opts.streaming) wrap.classList.add("is-stream");
    return wrap;
  }

  function copyText(t) {
    const value = typeof visibleDocumentText === "function"
      ? visibleDocumentText(t)
      : String(t == null ? "" : t);
    navigator.clipboard?.writeText(value).then(
      () => toast("Copied"),
      () => toast("Copy failed")
    );
  }

  /* ---------------------------------------------------------
     6. chat model helpers
     --------------------------------------------------------- */
  const activeChat = () => {
    if (S.temp && S.temp.id === S.activeChatId) return S.temp;
    return S.chats.find((c) => c.id === S.activeChatId) || null;
  };

  function newChat(opts = {}) {
    const c = {
      id: uid(),
      title: opts.title || "New chat",
      msgs: [],
      created: Date.now(),
      updated: Date.now(),
      project: opts.project || null,
      incognito: !!S.incognito,
    };
    if (S.incognito) {
      S.temp = c; // never written to storage
    } else {
      S.temp = null;
      S.chats.unshift(c);
    }
    S.activeChatId = c.id;
    S.section = "chats";
    save();
    renderAll();
    return c;
  }

  function ensureChat() {
    const c = activeChat();
    if (c) return c;
    return newChat();
  }

  function titleFrom(text) {
    const clean = text.replace(/\s+/g, " ").trim();
    const words = clean.split(" ").slice(0, CFG.titleWords).join(" ");
    return words.length > 60 ? words.slice(0, 60) + "…" : words || "New chat";
  }

  function projectOf(chat) {
    return chat && chat.project ? S.projects.find((p) => p.id === chat.project) : null;
  }

  function systemPrompt(chat, extra, taskNote) {
    const parts = [];
    if (!(chat && chat.memory === "off")) {
      const p = projectOf(chat);
      if (p && p.instructions) parts.push(`Project "${p.name}" instructions:\n${p.instructions}`);
      if (S.settings.memory) parts.push(`User memory:\n${S.settings.memory}`);
      if (MEM.enabled) {
        const lastUser = chat && [...chat.msgs].reverse().find((m) => m.role === "user");
        const block = memContextBlock(lastUser ? lastUser.content : "");
        if (block) parts.push(block);
        if (MEM.auto) parts.push(MEM_TOOL_DOC);
      }
      if (S.settings.think)
        parts.push("Think step by step before answering. Keep the final answer well organised and self-contained.");
    }
    /* the web tool is linked independently of the memory switch and of the
       Web toggle - the model must always know the tool and how to call it */
    parts.push(webToolDoc());
    // the assistant can always manage the task list
    parts.push(taskSystemBlock());
    // the assistant can create HTML artifacts (presentations, dashboards, etc.)
    parts.push(ARTIFACT_TOOL_DOC);
    // the assistant can hand back a finished Word file
    parts.push(documentToolDoc());
    // the assistant can hand back a filled PDF form
    parts.push(pdfToolDoc());
    // the assistant can hand back a filled PowerPoint template
    parts.push(pptToolDoc());
    // only when this turn's message really asks for a file
    const docNote = documentRequestNote(chat);
    if (docNote) parts.push(docNote);
    // only when this turn's message really asks for a slide deck
    const pptNote = pptRequestNote(chat);
    if (pptNote) parts.push(pptNote);
    if (taskNote) {
      parts.push(
        taskNote +
          " It is already saved, so do not emit a tool call for it. Mention it in one short line and carry on with the rest of the request."
      );
    }
    if (extra) parts.push(extra);
    if (!parts.length) return "";
    return parts.join("\n\n");
  }

  /* ---------------------------------------------------------
     7. sending + streaming
     --------------------------------------------------------- */
  async function send(text, opts = {}) {
    const content = (text ?? $("#input").value).trim();
    if (!content) return;
    const chat = ensureChat();
    if (streams.has(chat.id)) {
      toast("This chat is still generating");
      return;
    }
    /* each fresh user turn starts a new decision - the previous search
       still counts as the turn before, but it must not leak into this one.
       An edited message is judged on its own text, not on the last turn. */
    chat.prevTurnSearched = !editingMsgId && chat.lastTurnSearched === true;
    chat.lastTurnSearched = false;
    $("#input").value = "";
    autoGrow();
    setEditingHint(false);

    const imgs = pending.filter((p) => p.dataURL);
    pending = [];
    const strip = $("#attachStrip");
    strip.innerHTML = "";
    strip.hidden = true;

    /* an edited message replaces ITSELF in place: the answer under it is
       answered again there, and everything after it is left alone */
    let edited = null;
    if (editingMsgId) {
      const idx = chat.msgs.findIndex((x) => x.id === editingMsgId);
      editingMsgId = null;
      if (idx >= 0 && chat.msgs[idx].role === "user") edited = { msg: chat.msgs[idx], idx };
    }
    if (edited) {
      const { msg, idx } = edited;
      msg.content = content;
      msg.created = Date.now();
      if (imgs.length) msg.images = imgs.map((i) => i.dataURL);
      // the old answer goes, a fresh one is streamed in its place
      let aIdx = idx + 1;
      while (aIdx < chat.msgs.length && chat.msgs[aIdx].hidden) aIdx++;
      const old = chat.msgs[aIdx];
      const oldNode = old && old.role === "assistant" ? $("#threadInner").querySelector('[data-id="' + old.id + '"]') : null;
      const anchor = oldNode ? oldNode.nextElementSibling : null;
      if (old && old.role === "assistant" && !old.hidden) {
        // the hidden tool turns belong to this answer and leave with it
        chat.msgs.splice(idx + 1, aIdx - idx);
        if (oldNode) oldNode.remove();
      }
      // show the edited text where it is
      const editedNode = $("#threadInner").querySelector('[data-id="' + msg.id + '"]');
      if (editedNode) editedNode.replaceWith(msgNode(msg));
      chat.updated = Date.now();
      save();
      renderList();
      blip("enter");
      await stream(chat, {
        history: chat.msgs.slice(0, idx + 1),
        insertAt: idx + 1,
        before: anchor,
        detectUser: msg,
      });
      return;
    }

    const userMsg = { id: uid(), role: "user", content, created: Date.now() };
    if (imgs.length) userMsg.images = imgs.map((i) => i.dataURL);
    chat.msgs.push(userMsg);
    if (chat.title === "New chat" && !chat.titled) {
      chat.title = titleFrom(content);
      chat.titled = true;
    }
    chat.updated = Date.now();
    save();
    appendMsg(userMsg);
    blip("enter");
    await stream(chat, opts);
  }

  function appendMsg(m, before) {
    const thread = $("#thread");
    const atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 120;
    const node = msgNode(m);
    const inner = $("#threadInner");
    // "before" puts the message at a given place in the thread (regenerate)
    if (before && before.parentNode === inner) inner.insertBefore(node, before);
    else inner.appendChild(node);
    $("#welcome").style.display = "none";
    if (atBottom) thread.scrollTop = thread.scrollHeight;
    renderList();
    return node;
  }

  /* ---------------------------------------------------------
     the model is asked for the task command FIRST, in a small
     focused call, so the change is applied before the answer is
     written. otherwise the model answers with the old info and
     only afterwards the task changes.
     --------------------------------------------------------- */
  const TASK_EXTRACT_SYSTEM = `You read a user message and report the task command it contains.

Reply with ONE JSON object and nothing else — no prose, no markdown fence.

If the message asks for a reminder, timer, alarm, or a task to be created, changed, completed or removed, reply with:
{"op":"add","text":"short title","due":"YYYY-MM-DD HH:MM","dueIn":"in 30 minutes"}
- "op" is one of: add, update, complete, delete
- "text" is the task title, in the user's own words
- use "due" for an absolute date and time, "dueIn" for a relative one ("in 30 minutes", "tomorrow 9:00", "next friday at 5pm")
- for update, complete and delete add "id" (the task id) or "find" (the current title)

If the message does not ask for any task, reply with exactly: {}

Never explain. Output only the JSON.`;

  const TASK_HINT_RE =
    /\b(remind\s+me|remind|reminder|set\s+(?:a|an|the)?\s*(?:timer|reminder|alarm|alert)|timer\s+for|alarm\s+for|don'?t\s+let\s+me\s+forget|do\s+not\s+let\s+me\s+forget|ping\s+me|nudge\s+me|alert\s+me|notify\s+me|remember\s+to|make\s+sure\s+(?:i|to)|wake\s+me|tell\s+me|let\s+me)\b/i;
  /* "tell me at 5pm", "let me know in 20 minutes", "wake me at 7", "notify me in 1 hour" */
  const TASK_TIME_HINT_RE =
    /\b(?:tell|let|wake|prompt|nudge|ping|remind|buzz|message|notify|remember|alert)\s+me\b[^.?!]{0,30}\b(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)?|\d+\s*(?:min|mins|minute|minutes|hour|hours|hr|hrs|day|days)\b|tomorrow|today|tonight|noon|midnight|\d{4}-\d{2}-\d{2}|in\s+\d+)\b/i;

  /* the message talks about a task that already exists */
  function messageTouchesTask(text) {
    const low = String(text || "").toLowerCase();
    for (const t of S.tasks) {
      const words = tidyTitle(t.text).toLowerCase().split(/\s+/).filter((w) => w.length > 2);
      if (words.length && words.some((w) => low.includes(w))) return true;
    }
    return false;
  }

  /* could this message be about a task? */
  function looksLikeTaskRequest(text) {
    const s = String(text || "");
    if (TASK_HINT_RE.test(s)) return true;
    if (TASK_TIME_HINT_RE.test(s)) return true;
    if (findTimeExpr(s) && messageTouchesTask(s)) return true;
    return false;
  }

  /* one small call that only asks for the task command */
  async function extractTaskCommand(text, signal) {
    const model = S.settings.model || (S.models[0] && S.models[0].id) || "";
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: TASK_EXTRACT_SYSTEM },
            { role: "user", content: String(text || "").slice(0, 2000) },
          ],
          temperature: 0.1,
          max_tokens: 300,
        }),
        signal,
      });
      if (!res.ok) return [];
      const body = await res.text();
      let raw = "";
      for (const line of body.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const p = line.slice(5).trim();
        if (p === "[DONE]") continue;
        try {
          const j = JSON.parse(p);
          const d = j.choices && j.choices[0] && j.choices[0].delta;
          if (d && d.content) raw += d.content;
        } catch {}
      }
      raw = raw.trim();
      if (!raw) return [];
      // a fenced block, a bare object, or a json array — take whatever it is
      const { ops } = extractTaskOps(raw);
      if (ops.length) return ops;
      try {
        const j = JSON.parse(raw);
        const arr = Array.isArray(j) ? j : [j];
        return arr.filter((o) => o && typeof o === "object" && o.op);
      } catch {}
      return [];
    } catch {
      return [];
    }
  }

  /* ---------------------------------------------------------
     is the work actually finished?
     finish_reason alone is not enough: a provider reports "stop"
     for a payload cut in half, a deck that only got some of its
     slides, or an answer that ends inside a code block. The app
     looks at what it has, so a long task only stops when the
     work itself is complete.
     Returns "" when the answer is finished, otherwise why not.
     --------------------------------------------------------- */
  function unfinishedWork(text) {
    const s = String(text || "");
    if (!s.trim()) return "";
    /* an odd number of fences means a block was opened and never closed */
    const fences = (s.match(/```/g) || []).length;
    if (fences % 2 !== 0) return "a code or file block was left open";
    /* a deck that is missing slides of the template it chose */
    try {
      if (typeof extractPptOps === "function" && typeof pptBuildPlan === "function") {
        const ops = extractPptOps(s).ops;
        const plan = ops.length ? pptBuildPlan(ops[ops.length - 1]) : null;
        const entry = plan && typeof pptTemplateEntry === "function" ? pptTemplateEntry(plan.key) : null;
        const want = entry && Array.isArray(entry.slides) ? entry.slides.length : 0;
        if (want && plan.slides.length < want) return plan.slides.length + " of " + want + " slides written";
      }
    } catch {}
    return "";
  }

  /* what to say to a model that has to carry on: name what is still open,
     and never let it restart, apologise or write a second plan */
  function continuationNudge(reason) {
    if (reason && /slides written$/.test(reason)) {
      return (
        "The deck is not finished: only " + reason +
        ". Emit the whole deck again in ONE ```pptx payload, with every slide of that template in order, " +
        "keeping the slides already written and adding the missing ones. " +
        "Do not write a plan, do not apologise, and do not emit a second deck."
      );
    }
    if (reason) {
      return (
        "The reply was cut off — " + reason +
        ". Continue from exactly the final character: the same block, list or file payload, the same structure, " +
        "topic, tone and filename intent. Do not repeat or rewrite what is already written, do not apologise, " +
        "do not start a second block or a new plan, and close the block only when the content is complete."
      );
    }
    return (
      "Continue the reply from exactly the final character. Keep the same structure, topic, tone and filename intent. " +
      "Do not repeat, restart, summarize or rewrite earlier content, and do not add a new plan or a second block."
    );
  }

  async function stream(chat, opts = {}) {
    const models = S.models;
    const model = opts.model || S.settings.model || (models[0] && models[0].id);

    /* the turn is registered from the very first moment: the stop button works
       right away, and a second message cannot slip in while this one runs */
    const ctrl = new AbortController();
    streams.set(chat.id, { ctrl, assistant: null });
    setBusy(true, chat.id);
    const bail = () => {
      streams.delete(chat.id);
      setBusy(false, chat.id);
    };

    /* the task work happens BEFORE the answer is written:
       1. the app reads the request itself
       2. if that was not enough, the model is asked for the command in a
          small call of its own
       3. only then is the answer generated, so it uses the newest info */
    let taskDone = null;
    if (!opts.reminder) {
      const lastUser = opts.detectUser || [...chat.msgs].reverse().find((m) => m.role === "user");
      if (lastUser) {
        taskDone = applyIntent(detectTaskIntent(lastUser.content, lastUser.created));
        if (!taskDone && looksLikeTaskRequest(lastUser.content)) {
          const ops = await extractTaskCommand(lastUser.content, ctrl.signal);
          if (ctrl.signal.aborted) return bail(); // the user pressed stop
          if (ops.length) {
            const r = applyTaskOps(ops);
            const touched = [...r.added, ...r.updated, ...r.completed, ...r.removed];
            if (touched.length) {
              const what = r.added.length
                ? "Set up " + r.added.map((x) => '"' + x.text + '"').join(", ")
                : r.updated.length
                ? "Moved " + r.updated.map((x) => '"' + x.text + '"').join(", ")
                : r.completed.length
                ? "Finished " + r.completed.map((x) => '"' + x.text + '"').join(", ")
                : "Removed " + r.removed.map((x) => '"' + x.text + '"').join(", ");
              taskDone = {
                step: what + ".",
                toast: r.added.length
                  ? "Task added — " + r.added.map((x) => x.text).join(", ")
                  : r.updated.length
                  ? "Task updated — " + r.updated.map((x) => x.text).join(", ")
                  : r.completed.length
                  ? "Task done — " + r.completed.map((x) => x.text).join(", ")
                  : "Task removed",
                note:
                  "The user also asked about a task, and the app has already applied it: " +
                  touched.map((x) => '"' + x.text + '" is now due ' + fmtDueFull(x.dueAt)).join(", ") +
                  ". Use this new information — do not repeat the older details from the conversation.",
              };
            }
          }
        }
      }
    }
    if (ctrl.signal.aborted) return bail();

    const sys = systemPrompt(chat, opts.systemExtra, taskDone && taskDone.note);
    const messages = [];
    if (sys) messages.push({ role: "system", content: sys });
    // a regeneration only shows the model the history up to that point
    for (const m of opts.history || chat.msgs) {
      /* tool traffic is kept in the chat so the model remembers it,
         but it is never shown as a message */
      if (m.role === "tool") {
        if (m.tool_call_id) messages.push({ role: "tool", tool_call_id: m.tool_call_id, content: m.content || "" });
        continue;
      }
      if (m.role !== "user" && m.role !== "assistant") continue;
      if (m.error) continue; // never feed a failed reply back to the model
      if (m.tool_calls && m.tool_calls.length) {
        const turn = {
          role: "assistant",
          content: visibleDocumentText(m.content) || null,
          tool_calls: m.tool_calls,
        };
        if (m.reasoning_details && m.reasoning_details.length) turn.reasoning_details = m.reasoning_details;
        else if (m.reasoning) turn.reasoning = m.reasoning;
        messages.push(turn);
        continue;
      }
      if (!m.content && !(m.images && m.images.length)) continue;
      if (m.images && m.images.length) {
        const visible = m.role === "assistant" ? visibleDocumentText(m.content) : String(m.content || "");
        const parts = [{ type: "text", text: visible || " " }];
                for (const u of m.images || []) {
          parts.push({ type: "image_url", image_url: { url: u } });
        }
        messages.push({ role: m.role, content: parts });
      } else {
        messages.push({
          role: m.role,
          content: m.role === "assistant" ? visibleDocumentText(m.content) : String(m.content || ""),
        });
      }
    }
    // a transient trigger (the assistant answering on its own) — it is not
    // stored in the chat, the user never typed it
    if (opts.trigger) messages.push({ role: "user", content: opts.trigger });

    const assistant = { id: uid(), role: "assistant", content: "", created: Date.now(), model: model || "", steps: [] };
    // a regenerated answer takes the place of the old one
    if (opts.insertAt != null) chat.msgs.splice(opts.insertAt, 0, assistant);
    else chat.msgs.push(assistant);
    statusMsgId = assistant.id;
    const node = appendMsg(assistant, opts.before);
    node.classList.add("is-stream");

    let acc = "";
    let reason = "";
    let lastPaint = 0;
    let raf = 0;
    // Document creation is decided by the AI from intent and the document skill.
    // The app activates this turn only after it actually sees a document block.
    let docTurn = false;
    currentReason = "";
    const paintFrame = () => {
      raf = 0;
      const now = performance.now();
      if (now - lastPaint < 70) {
        raf = requestAnimationFrame(paint);
        return;
      }
      lastPaint = now;
      assistant.content = acc; // keep the state in sync so switching chats never loses the reply
      const live = $("#threadInner").querySelector('[data-id="' + assistant.id + '"]');
      if (live) {
        const slice = acc.length > 24000 ? acc.slice(-24000) : acc;
        // the document is written behind the scenes: its JSON and the half
        // written block never reach the chat. A brief plan before the block
        // remains visible, while the skeleton replaces only the tool payload.
        if (!docTurn) {
          const detected = DOC_FENCE_RE.test(acc) || extractDocOps(acc).ops.length > 0 ||
            typeof extractPdfOps === "function" && (PDF_FENCE_RE.test(acc) || extractPdfOps(acc).ops.length > 0) ||
            (typeof PPT_FENCE_RE !== "undefined" && PPT_FENCE_RE.test(acc)) ||
            (typeof extractPptOps === "function" && extractPptOps(acc).ops.length > 0);
          docTurn = detected;
        }
        const lb = live.querySelector(".body");
        if (docTurn) {
          const plan = condenseDocumentPlan(visibleDocumentPlan(acc));
          const pptParsed = typeof extractPptOps === "function" ? extractPptOps(acc).ops : [];
          const pdfParsed = typeof extractPdfOps === "function" ? extractPdfOps(acc).ops : [];
          const parsed = extractDocOps(acc).ops;
          /* a deck that arrives with no prose still says what is being built,
             instead of leaving the reply looking empty while it streams */
          const fallbackPlan = pptParsed.length
            ? derivePptPlan(pptParsed[0])
            : parsed.length
            ? deriveDocumentPlan(parsed[0])
            : "";
          const visiblePlan = plan || fallbackPlan;
          if (lb) lb.innerHTML = visiblePlan ? md(visiblePlan) : "";
          const pptDetected =
            (typeof PPT_FENCE_RE !== "undefined" && PPT_FENCE_RE.test(acc)) || pptParsed.length > 0;
          const pdfDetected =
            (typeof PDF_FENCE_RE !== "undefined" && PDF_FENCE_RE.test(acc)) || pdfParsed.length > 0;
          if (pptDetected) showPptxCreating(assistant, live, chat);
          else if (pdfDetected) showPdfCreating(assistant, live, chat);
          else showDocCreating(assistant, live, chat);
        } else if (lb) {
          lb.innerHTML = md(slice);
        }
        const th = $("#thread");
        const active = activeChat();
        if (active && active.id === chat.id && th.scrollHeight - th.scrollTop - th.clientHeight < 160) {
          th.scrollTop = th.scrollHeight;
        }
      }
      // let the open step report what it is doing right now
      const last = (assistant.steps || [])[(assistant.steps || []).length - 1];
      if (last && last.kind === "writing") {
        touchStep(assistant, "writing", "Composing the reply — " + acc.length + " characters so far.");
      } else if (last && last.kind === "thinking") {
        touchStep(assistant, "thinking", "Working out the answer — " + reason.length + " characters of reasoning so far.");
      }
    };
    /* One frame that fails must never cost the user their answer: the stream
       keeps running and the next frame paints what it can. */
    const paint = () => {
      try {
        paintFrame();
      } catch (e) {
        console.warn("[paint]", (e && e.message) || e);
      }
    };

    setBusy(true, chat.id);
    let failed = false;
    let maxOut = 131072; // document turns are not capped by a page count; the provider may still publish a lower token limit
    let firstToken = false;
    let contentStarted = false;
    let suppressToolContent = false;
    const usedMemory = sys.includes("User memory");
    /* the turn starts as ordinary work - "Searching the web…" only appears
       when the assistant really goes and searches */
    const baseStatus = "working";
    liveStreams.set(chat.id, { msgId: assistant.id });
    if (taskDone) {
      // the task was set up before the request went out
      setStatusFor(chat, "task", taskDone.step);
      toast(taskDone.toast);
    }
    if (opts.reminder) {
      setStatusFor(chat, "reminder", "A task deadline was reached — speaking up on my own.");
    } else {
      setStatusFor(chat, "working");
    }
    if (usedMemory && !opts.reminder) {
      const n = memCount();
      setStatusFor(chat, "memory", "Pulled " + n + " remembered item" + (n === 1 ? "" : "s") + " into the prompt.");
      setTimeout(() => {
        if (!firstToken && streams.has(chat.id)) setStatusFor(chat, baseStatus);
      }, 900);
    }
    /* the web search: the assistant decides by itself whether the answer
       needs current information, exactly like the Claude app does. The app
       only decides whether the tool is on the table - it never searches by
       itself, so a message that needs no current information touches no
       website at all. */
    if (S.settings.web && !opts.reminder && !opts.trigger) {
      const q = lastUserQuery(chat);
      if (q) {
        setStatusFor(chat, "decide", "Working out whether the web is needed…");
        const prevSearched = chat.prevTurnSearched === true;
        const d = await askDecision(q, prevSearched);
        if (d && d.decision === "offline") {
          setStepInfo(assistant, "decide", "No web search - " + (d.explain || "the answer does not depend on current information"));
        } else if (d && d.decision === "search") {
          setStepInfo(assistant, "decide", "The assistant will look it up if the answer needs current information.");
        } else if (d && d.decision === "defer") {
          setStepInfo(assistant, "decide", "The web is available - the assistant will look it up only if the answer needs current information.");
        }
      }
    }
    /* a request for a file is a document turn before the first token even
       arrives: the reply stays off screen while the file is built, the system
       status says what is happening and the preview shows its skeleton until
       the real document lands */
    docTurn = !!docTurn;
    try {
      /* Every continuation resends the original request plus everything
         written so far. Re-sending the earlier continuations as well would
         grow the request quadratically and a long task would die of its own
         context, so the base is kept fixed. */
      const baseMsgs = messages;
      let msgs = messages;
      let continuationRound = 0;
      let lastTruncatedLength = -1;
      let stalledTruncations = 0;
      let shortDeckNudges = 0;
      /* a long task keeps going until it is finished; this ceiling only
         exists so a model that never finishes cannot run forever */
      const maxContinuations = 60;
      for (;;) {
        continuationRound++;
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model,
            messages: msgs,
            temperature: 0.7,
            // long documents need room to breathe; models that cap lower
            // are retried below with the old limit
            max_tokens: maxOut,
            reasoning: S.settings.think ? "on" : "off",
            // the server gives the model the web_search tool and the model
            // decides by itself whether it needs it
            /* a continuation already carries the search results in its
               context: letting it reach for the web again is how a turn
               turns into a search loop */
            web: !!S.settings.web && continuationRound === 1,
            webQuery: lastUserQuery(chat),
            lastTurnSearched: chat.prevTurnSearched === true,
            chatId: chat.id || "",
          }),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          const why = j.message || j.detail || j.error || `HTTP ${res.status}`;
          /* Some models publish lower output limits than OpenRouter's request
             default. Retry downward instead of treating the provider limit as a
             document page limit; document length is never chosen or hard-capped by the app. */
          if (maxOut > 65536 && res.status === 400 && /max[_ ]?tokens|too large|maximum|exceed/i.test(String(why))) {
            maxOut = 65536;
            toast("This model has a lower output limit — continuing at 65,536 tokens");
            continue;
          }
          if (maxOut > 32768 && res.status === 400 && /max[_ ]?tokens|too large|maximum|exceed/i.test(String(why))) {
            maxOut = 32768;
            toast("This model has a lower output limit — continuing at 32,768 tokens");
            continue;
          }
          if (maxOut > 16384 && res.status === 400 && /max[_ ]?tokens|too large|maximum|exceed/i.test(String(why))) {
            maxOut = 16384;
            toast("This model has a lower output limit — continuing at 16,384 tokens");
            continue;
          }
          if (maxOut > 8192 && res.status === 400 && /max[_ ]?tokens|too large|maximum|exceed/i.test(String(why))) {
            maxOut = 8192;
            toast("This model has an 8,192-token output limit — continuing with that provider limit");
            continue;
          }
          throw new Error(
            j.error === "no_api_key"
              ? "Server has no OpenRouter key. Set OPENROUTER_API_KEY and restart."
              : why
          );
        }
        const used = res.headers.get("x-openchat-model");
        if (used) assistant.model = used;

        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        let sawDone = false;
        let finishReason = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) {
            buf += dec.decode();
            break;
          }
          buf += dec.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") {
              /* the server ends every round with a terminator, so there can
                 be more than one - keep reading until the server closes the
                 response, otherwise the rest of the answer is lost */
              sawDone = true;
              continue;
            }
            try {
              const j = JSON.parse(payload);
              // the server tells us what it is doing (a web search it runs
              // by itself while it answers)
              const meta = j.__openchat;
              if (meta && meta.type === "empty_answer") {
                if (!acc) acc = meta.text || "";
                setStatusFor(chat, "error", "The model returned no answer");
                continue;
              }
              if (meta && meta.type === "tool_use") {
                suppressToolContent = true;
                /* the model said something before it called the tool
                   ("I'll look that up"). That belongs in the step list,
                   not in the answer, so it is moved out of the body. */
                const beforeTool = acc.trim();
                acc = keepFileToolBlocks(acc);
                assistant.content = acc;
                if (beforeTool) {
                  logStep(
                    assistant,
                    "searching",
                    (meta.tool || "web_search").replace(/_/g, " "),
                    beforeTool
                  );
                  if (!raf) raf = requestAnimationFrame(paint);
                }
                continue;
              }
              if (meta && meta.type === "tool_round_start") {
                suppressToolContent = true;
                acc = keepFileToolBlocks(acc);
                assistant.content = acc;
                continue;
              }
              if (meta && meta.type === "tool_round_end") {
                suppressToolContent = false;
                acc = keepFileToolBlocks(acc);
                assistant.content = acc;
                continue;
              }
              if (meta && meta.type === "web_search") {
                if (meta.state === "searching") {
                  setStatusFor(chat, "searching", "Searching the web…");
                  setStepInfo(assistant, "searching", "Searching the web…", [
                    "The assistant decided it needs current information.",
                    "Searching for “" + (meta.query || "") + "”…",
                  ]);
                } else if (meta.state === "done") {
                  chat.lastTurnSearched = true;
                  // the server counts the searches - it is the only one that
                  // really runs them
                  if (typeof meta.searches === "number") {
                    S.webSearches = meta.searches;
                    save();
                  }
                  setStatusFor(chat, "searched", "Searched the web - " + (meta.results || 0) + " results.");
                  setStepInfo(
                    assistant,
                    "searched",
                    "Searched for “" + (meta.query || "") + "” - " + (meta.results || 0) + " results" +
                      (meta.provider ? " via " + meta.provider : "") + ".",
                    [
                      "The assistant asked the web for current information.",
                      "Found " + (meta.results || 0) + " results" + (meta.provider ? " via " + meta.provider : "") + ".",
                      "The results went back to the model, which used them for the answer.",
                    ]
                  );
                }
                continue;
              }
              if (meta && meta.type === "tool_approval") {
                setStatusFor(chat, "searching", "Waiting for your permission to open " + (meta.domain || "") + "…");
                setStepInfo(
                  assistant,
                  "searching",
                  "Waiting for your permission to open " + (meta.domain || "") + ".",
                  [
                    "The assistant wants to read one more page.",
                    "The answer is waiting for you to allow it (or deny it) in the permission sheet.",
                  ]
                );
                const answer = await askToolApproval(meta);
                if (!answer.approved) {
                  setStepInfo(assistant, "searching", "The assistant was not allowed to open " + (meta.domain || "") + ".");
                }
                continue;
              }
              if (meta && meta.type === "web_fetch") {
                if (meta.state === "requested") {
                  setStatusFor(chat, "searching", "Opening " + (meta.domain || "") + "…");
                  setStepInfo(assistant, "searching", "Opening " + (meta.url || "") + "…", [
                    "The assistant wants to read one page.",
                    "Waiting for your permission to open " + (meta.domain || "") + ".",
                  ]);
                } else if (meta.state === "fetching") {
                  setStepInfo(assistant, "searching", "Opening " + (meta.url || "") + "…", [
                    "Permission given - the page is being read.",
                  ]);
                } else if (meta.state === "done") {
                  chat.lastTurnSearched = true;
                  setStatusFor(chat, "searched", "Fetched link");
                  setStepInfo(
                    assistant,
                    "searched",
                    "Fetched link - " + (meta.domain || "") + " (" + (meta.length || 0) + " characters)",
                    ["The page was read and handed to the model."]
                  );
                } else if (meta.state === "denied") {
                  /* the server timed out or the turn ended - never leave a
                     permission sheet behind for a request nobody waits for */
                  cancelApproval(meta.toolUseId, "");
                  setStepInfo(assistant, "searched", "The assistant was not allowed to open " + (meta.domain || "") + ".", [
                    "No access to this website - the answer continues without it.",
                  ]);
                } else if (meta.state === "error") {
                  setStepInfo(assistant, "searched", "The page could not be read: " + (meta.error || "unknown error"), []);
                }
                continue;
              }
              const ch = j.choices && j.choices[0];
              const d = ch && ch.delta;
              if (ch && ch.finish_reason) finishReason = ch.finish_reason;
              if (!d) continue;
              // thinking models stream their reasoning separately
              const think =
                d.reasoning ||
                d.reasoning_content ||
                (Array.isArray(d.reasoning_details) ? d.reasoning_details.map((r) => r.text || "").join("") : "");
              if (think) {
                if (!suppressToolContent && S.settings.think) {
                  reason += think;
                  currentReason = reason;
                  assistant.reason = reason;
                }
                if (!acc) {
                  if (!firstToken) {
                    firstToken = true;
                    if (!docTurn && S.settings.think) setStatusFor(chat, "thinking");
                  }
                  if (!raf) raf = requestAnimationFrame(paint);
                }
              }
              if (d.content) {
                if (suppressToolContent) continue;
                if (!contentStarted) {
                  contentStarted = true;
                  if (!docTurn) setStatusFor(chat, "writing");
                }
                acc += d.content;
                if (!raf) raf = requestAnimationFrame(paint);
              }
            } catch {}
          }
          if (sawDone) continue;
        }
        // flush a trailing line that never got its newline
        if (buf.trim().startsWith("data:")) {
          const payload = buf.trim().slice(5).trim();
          if (payload && payload !== "[DONE]") {
            try {
              const j = JSON.parse(payload);
              const d = j.choices && j.choices[0] && j.choices[0].delta;
              if (d && d.content) acc += d.content;
              if (d && d.reasoning && S.settings.think) reason += d.reasoning;
            } catch {}
          }
        }
        /* Stop only when the work is finished: the provider ended the reply
           naturally AND the answer itself holds nothing half-written. A
           truncated stream, an open fence and a half-filled deck are all
           continuation signals, never a reason to abandon the task. */
        let why = unfinishedWork(acc);
        /* a deck may be deliberately shorter than its template, so that is
           asked for once and then accepted as finished */
        if (why && /slides written$/.test(why)) {
          if (shortDeckNudges >= 1) why = "";
          else shortDeckNudges += 1;
        }
        if ((finishReason !== "length" && !why) || !acc) {
          if (!sawDone && acc && finishReason !== "length") {
            console.warn("[stream] ended without [DONE], kept", acc.length, "chars");
          }
          break;
        }
        const truncatedLength = acc.length;
        if (truncatedLength === lastTruncatedLength) {
          stalledTruncations++;
        } else {
          lastTruncatedLength = truncatedLength;
          stalledTruncations = 0;
        }
        if (stalledTruncations >= 3) {
          setStatusFor(chat, "truncated", "The model stopped adding new content — keeping the work completed so far.");
          break;
        }
        if (continuationRound >= maxContinuations) {
          setStatusFor(chat, "truncated", "Stopped after " + maxContinuations + " continuations — the task is still unfinished.");
          break;
        }
        setStatusFor(
          chat,
          "writing",
          (why ? "Still working — " + why + ". " : "The answer was cut off — ") +
            "continuing where it stopped (continuation " + continuationRound + ")."
        );
        msgs = baseMsgs.concat([
          { role: "assistant", content: acc },
          { role: "user", content: continuationNudge(why) },
        ]);
      }
    } catch (e) {
      if (e.name !== "AbortError") {
        failed = true;
        assistant.error = true;
        const msg =
          e instanceof TypeError
            ? "Lost the connection to the server. Make sure server.js is running, then retry."
            : e.message || String(e);
        const hasPendingToolPayload =
          DOC_FENCE_RE.test(acc) ||
          (typeof PDF_FENCE_RE !== "undefined" && PDF_FENCE_RE.test(acc)) ||
          (typeof PPT_FENCE_RE !== "undefined" && PPT_FENCE_RE.test(acc));
        if (!hasPendingToolPayload) acc += (acc ? "\n\n" : "") + `⚠︎ ${msg}`;
        assistant.retryable = true;
        toast("Request failed");
        setStatusFor(chat, "error", "The request failed: " + msg);
        blip("exit");
      } else {
        setStatusFor(chat, "stopped");
      }
    } finally {
      if (raf) cancelAnimationFrame(raf);
      // tool suppression only lasts while a tool round is streaming — if the
      // bracket event was lost, the answer must still reach the screen
      suppressToolContent = false;
      streams.delete(chat.id);
      cancelApproval();
      node.classList.remove("is-stream");
      // the UI must never stay stuck because of post-processing
      setBusy(false, chat.id);
      syncStatus();

      // the model may have emitted memory / task / file / doc tool calls
      let memChangedHere = false;
      try {
        if (!failed && acc) {
          const { memory: memOps, clean: afterMem } = extractOps(acc);
          const { ops: taskOps, clean: stripped } = extractTaskOps(afterMem);
          const { ops: pdfOps, clean: afterPdf, summary: pdfSummary } = typeof extractPdfOps === "function"
            ? extractPdfOps(stripped)
            : { ops: [], clean: stripped, summary: "" };
          const { ops: pptOps, clean: afterPptx, summary: pptSummary } = typeof extractPptOps === "function"
            ? extractPptOps(afterPdf)
            : { ops: [], clean: afterPdf, summary: "" };
          const { ops: docOps, clean: afterDoc, summary: documentSummary } = extractDocOps(afterPptx);
          let clean = afterDoc;

          // a deck-only answer still shows what was built, never raw JSON
          if (pptOps.length && !clean.trim()) clean = derivePptPlan(pptOps[0]);
          /* A deck reads the way a document does: the reply states what the
             deck holds, and whatever the model wrote after the block is kept
             as the note under the card — so the same words never appear
             twice in a row. A reply with real substance in it is left as the
             model wrote it; only the short plan-plus-note shape is restated. */
          if (pptOps.length && !docOps.length && !pdfOps.length && clean.trim().length <= 600) {
            const deckPlan = derivePptPlan(pptOps[0]);
            if (String(deckPlan || "").trim()) clean = deckPlan;
          }

          // Keep only a short plan from document turns; never expose internal
          // document-writing analysis or the payload as chat prose.
          if (docOps.length && clean.trim()) {
            clean = deriveDocumentPlan(docOps[0]);
          }
          if (docOps.length && !clean.trim()) {
            clean = deriveDocumentPlan(docOps[0]);
          }

          // the assistant manages the task list on its own
          let taskRes = { added: [], updated: [], completed: [], removed: [], failed: [] };
          if (taskOps.length) taskRes = applyTaskOps(taskOps);

          const touched = [...taskRes.added, ...taskRes.updated, ...taskRes.completed, ...taskRes.removed];
          if (touched.length) {
            const what = taskRes.added.length
              ? "Set up " + taskRes.added.map((t) => '"' + t.text + '"').join(", ")
              : taskRes.updated.length
              ? "Moved " + taskRes.updated.map((t) => '"' + t.text + '"').join(", ")
              : taskRes.completed.length
              ? "Finished " + taskRes.completed.map((t) => '"' + t.text + '"').join(", ")
              : "Removed " + taskRes.removed.map((t) => '"' + t.text + '"').join(", ");
            setStatusFor(chat, "task", what + ".");
            if (taskRes.added.length) toast("Task added — " + taskRes.added.map((t) => t.text).join(", "));
            else if (taskRes.updated.length) toast("Task updated — " + taskRes.updated.map((t) => t.text).join(", "));
            else if (taskRes.completed.length) toast("Task done — " + taskRes.completed.map((t) => t.text).join(", "));
            else if (taskRes.removed.length) toast("Task removed — " + taskRes.removed.map((t) => t.text).join(", "));
          }
          if (taskRes.failed.length) console.warn("[task-ops]", taskRes.failed);
          // the model answered with nothing but the call — say it in words
          if (!clean.trim() && touched.length) {
            clean = "Done — " + touched.map((t) => '"' + t.text + '"').join(", ") + (touched.length > 1 ? " are set." : " is set.");
          }

          if (memOps.length && (MEM.enabled || MEM.auto)) {
            const { applied, losses } = applyMemoryOps(memOps, { source: "auto" });
            if (applied.length) {
              memChangedHere = true;
              updateMemUI();
              setStatusFor(chat, "saved", "Stored " + applied.length + " new item" + (applied.length === 1 ? "" : "s") + " in your memory.");
              toast(`Memory ${applied.length > 1 ? "updated" : "saved"} on this device`);
            }
            if (losses.length) toast(`Skipped ${losses.length} memory item(s) — not personal data or sensitive`);
          }
          // strip every tool block from the visible answer, whatever tool it was
          // (assign even when it becomes empty — an empty string is a valid result)
          acc = clean;

          // the Word file: built in the background on this device. It has
          // its own guard — a failure here must never cost the user their answer
          let builtDoc = null;
          if (docOps.length) {
            showDocCreating(assistant, null, chat);
            builtDoc = await runDocOps(docOps, chat, assistant, documentSummary);
          }
          let builtPdf = null;
          if (pdfOps.length) {
            if (typeof showPdfCreating === "function") showPdfCreating(assistant, null, chat);
            builtPdf = await runPdfOps(pdfOps, chat, assistant, pdfSummary);
          }
          // the PowerPoint deck: the chosen template is filled on this device
          let builtPptx = null;
          if (pptOps.length) {
            if (typeof showPptxCreating === "function") showPptxCreating(assistant, null, chat);
            builtPptx = await runPptxOps(pptOps, chat, assistant, pptSummary);
          }
          if (!acc && (builtDoc || builtPdf || builtPptx)) acc = "";
        }
      } catch (e) {
        console.warn("[tool-ops]", (e && e.message) || e);
      }

      if (!acc && reason && !(assistant.doc && assistant.doc.filename) && !(assistant.pdf && assistant.pdf.filename) && !(assistant.pptx && assistant.pptx.filename)) {
        // Thinking output is never a substitute for the final answer. If an
        // Extended Thinking model stops without content, the turn reports that
        // instead of leaking its internal reasoning into the chat bubble.
        acc = "";
      }
      // the turn is over -> a built file is what the status row ends on,
      // otherwise close the trail with a final "Answer ready" step
      const lastKind = ((assistant.steps || []).slice(-1)[0] || {}).kind;
      const readyDoc = !failed && assistant.doc && assistant.doc.filename ? assistant.doc : null;
      const readyPdf = !failed && assistant.pdf && assistant.pdf.filename ? assistant.pdf : null;
      /* a preview-only card is not a finished file: the failure status stays */
      const readyPptx = !failed && assistant.pptx && assistant.pptx.filename && !assistant.pptx.previewOnly
        ? assistant.pptx
        : null;
      if (readyDoc) {
        setStatusFor(
          chat,
          "done",
          "Answer ready — " + readyDoc.filename + " was generated. Preview it on the card below, or press Download to save it."
        );
      } else if (readyPdf) {
        setStatusFor(
          chat,
          "done",
          "Answer ready — " + readyPdf.filename + " was generated. Preview it on the card below, or press Download to save it."
        );
      } else if (readyPptx) {
        setStatusFor(
          chat,
          "done",
          "Answer ready — " + readyPptx.filename + " was generated. Preview it on the card below, or press Download to save it."
        );
        /* an answer the model never finished is never reported as complete */
      } else if (!failed && !readyDoc && !readyPdf && !readyPptx && acc && lastKind !== "stopped" && lastKind !== "error" && lastKind !== "docerror" && lastKind !== "pdferror" && lastKind !== "pptxerror" && lastKind !== "truncated" && lastKind !== "docskip") {
        const chars = acc.length;
        const words = acc.trim() ? acc.trim().split(/\s+/).length : 0;
        setStatusFor(chat, "done", "The reply is complete — " + chars + " characters, " + words + " word" + (words === 1 ? "" : "s") + ".");
      }
      assistant.content = acc;
      assistant.reason = reason;
      // the reasoning is only known now — refresh the step list so the
      // thinking step can show it
      paintStepList(assistant);
      const liveNode = $("#threadInner").querySelector('[data-id="' + assistant.id + '"]');
      if (liveNode) {
        const lb = liveNode.querySelector(".body");
        lb.innerHTML = failed ? `<p class="tok-err">${esc(acc)}</p>` : md(acc);
        // the turn is final: the real card replaces the skeleton, and a
        // failed or interrupted build just clears the skeleton away
        refreshDocCard(assistant, liveNode);
      }
      setBusy(false, chat.id);
      liveStreams.delete(chat.id);
      const endKind = ((assistant.steps || []).slice(-1)[0] || {}).kind;
      const completedDocument = !failed && assistant.doc && assistant.doc.filename;
      if (!failed && acc && endKind !== "stopped" && !completedDocument) {
        blip("done");
        const active = activeChat();
        if (active && active.id === chat.id) setStatus(memChangedHere ? "saved" : "ready");
      }
      chat.updated = Date.now();
      save();
      renderList();
      const th = $("#thread");
      if (opts.insertAt != null) {
        // a regenerated answer: keep it in view where it belongs
        const n = $("#threadInner").querySelector('[data-id="' + assistant.id + '"]');
        if (n && n.scrollIntoView) {
          try {
            n.scrollIntoView({ block: "center" });
          } catch {}
        }
      } else {
        th.scrollTop = th.scrollHeight;
      }
      if (!failed) {
        syncArtifacts(chat);
        if (!opts.noReflect) maybeReflect(chat);
      }
    }
    return assistant;
  }

  function setBusy(b, chatId) {
    const cur = activeChat();
    if (chatId && cur && cur.id !== chatId) return; // belongs to another chat
    const btn = $("#btnSend");
    btn.classList.toggle("stop", b);
    btn.innerHTML = icon(b ? "i-stop" : "i-send");
    btn.setAttribute("aria-label", b ? "Stop generating" : "Send message");
    $("#input").placeholder = b ? "Generating…" : "Message " + CFG.brand;
  }

  function syncComposer() {
    const cur = activeChat();
    setBusy(!!(cur && streams.has(cur.id)));
  }

  function stop() {
    const cur = activeChat();
    const s = cur && streams.get(cur.id);
    if (s) {
      s.ctrl.abort();
      toast("Stopped");
      blip("exit");
    }
  }

  /* editing a message never removes anything: the text goes back into the
     composer, and when it is sent it replaces that very message in place */
  let editingMsgId = null;
  function setEditingHint(on) {
    const el = $("#input");
    if (!el) return;
    el.placeholder = on ? "Editing your message — send to replace it (Esc to cancel)" : "Message " + CFG.brand;
  }
  function editMessage(m) {
    const chat = activeChat();
    if (!chat) return;
    editingMsgId = m.id;
    $("#input").value = m.content;
    $("#input").focus();
    autoGrow();
    setEditingHint(true);
    toast("Editing — send to replace it in place");
  }
  function cancelEdit() {
    if (!editingMsgId) return;
    editingMsgId = null;
    $("#input").value = "";
    autoGrow();
    setEditingHint(false);
    toast("Edit cancelled");
  }

  /* regenerate ONE answer, in the place where it already is.
     the messages after it are never touched. */
  async function regenerate(target) {
    const chat = activeChat();
    if (!chat) return;
    editingMsgId = null; // a regenerate is not an edit
    setEditingHint(false);
    const m = target || [...chat.msgs].reverse().find((x) => x.role === "assistant" && !x.hidden);
    if (!m) return;
    const i = chat.msgs.indexOf(m);
    if (i < 0) return;
    if (streams.has(chat.id)) {
      toast("This chat is still generating");
      return;
    }
    // the user message that this answer belongs to
    let u = i - 1;
    while (u >= 0 && chat.msgs[u].role !== "user") u--;
    if (u < 0) return;
    const history = chat.msgs.slice(0, u + 1);
    const userMsg = chat.msgs[u];
    // the old answer (and its hidden tool turns) leaves; what follows stays
    let start = i;
    while (start > u + 1 && chat.msgs[start - 1].hidden) start--;
    const oldNode = $("#threadInner").querySelector('[data-id="' + m.id + '"]');
    const anchor = oldNode ? oldNode.nextElementSibling : null;
    chat.msgs.splice(start, i - start + 1);
    if (oldNode) oldNode.remove();
    save();
    await stream(chat, { history, insertAt: start, before: anchor, detectUser: userMsg });
  }

  /* ---------------------------------------------------------
     8a. chat-list options
     A chat row stays quiet: actions live in one floating menu, opened
     by a long press on any device, a right click or the keyboard.
     --------------------------------------------------------- */
  const CHAT_PRESS_MS = 520;
  let chatPress = null;
  let chatMenuChatId = null;
  let chatMenuAnchor = null;
  let chatMenuOpenedAt = 0;
  let suppressChatClick = false;
  let suppressChatClickTimer = 0;

  function markSuppressedChatClick() {
    suppressChatClick = true;
    clearTimeout(suppressChatClickTimer);
    suppressChatClickTimer = setTimeout(() => (suppressChatClick = false), 800);
  }
  function clearSuppressedChatClick() {
    clearTimeout(suppressChatClickTimer);
    suppressChatClick = false;
  }
  function consumeSuppressedChatClick() {
    if (!suppressChatClick) return false;
    clearSuppressedChatClick();
    return true;
  }
  function focusWithoutScroll(el) {
    if (!el || typeof el.focus !== "function") return;
    try { el.focus({ preventScroll: true }); } catch { el.focus(); }
  }

  function startChatPress(row, point) {
    cancelChatPress();
    const press = { pointerId: point.id, x: point.x, y: point.y, timer: 0 };
    chatPress = press;
    press.timer = setTimeout(() => {
      if (chatPress !== press) return;
      chatPress = null;
      markSuppressedChatClick(); // lifting the finger must not open the chat
      openChatMenu(row.dataset.chatId, row, press.x + 6, press.y + 6, true);
      try { if (navigator.vibrate) navigator.vibrate(12); } catch {}
    }, CHAT_PRESS_MS);
  }
  function moveChatPress(point) {
    if (!chatPress || point.id !== chatPress.pointerId) return;
    if (Math.hypot(point.x - chatPress.x, point.y - chatPress.y) > 10) cancelChatPress();
  }
  function pointerPressPoint(e) {
    return { id: e.pointerId ?? "pointer", x: e.clientX, y: e.clientY };
  }
  function touchPressPoint(e, wantedId) {
    const list = (e.touches && e.touches.length ? e.touches : e.changedTouches) || [];
    let t = list[0];
    if (wantedId && typeof wantedId === "string" && wantedId.startsWith("touch-")) {
      const id = Number(wantedId.slice(6));
      t = list.find((x) => (x.identifier || 0) === id) || t;
    }
    return t ? { id: "touch-" + (t.identifier || 0), x: t.clientX, y: t.clientY } : null;
  }
  function cancelChatPress() {
    if (!chatPress) return;
    clearTimeout(chatPress.timer);
    chatPress = null;
  }

  function setChatMenuOpen(on) {
    const row = chatMenuAnchor && chatMenuAnchor.closest ? chatMenuAnchor.closest(".chat-row") : null;
    $$(".chat-row").forEach((r) => {
      r.setAttribute("aria-expanded", "false");
      r.classList.remove("is-menu-open");
    });
    if (!on || !row) return;
    row.setAttribute("aria-expanded", "true");
    row.classList.add("is-menu-open");
  }
  function positionChatMenu(menu, x, y) {
    const m = 8;
    const r = menu.getBoundingClientRect();
    const maxX = Math.max(m, window.innerWidth - r.width - m);
    const maxY = Math.max(m, window.innerHeight - r.height - m);
    menu.style.left = Math.round(clamp(x, m, maxX)) + "px";
    menu.style.top = Math.round(clamp(y, m, maxY)) + "px";
  }
  function closeChatMenu(restoreFocus) {
    const menu = $("#chatMenu");
    const backdrop = $("#chatMenuBackdrop");
    const focusTarget = chatMenuAnchor && chatMenuAnchor.closest
      ? chatMenuAnchor.closest(".chat-row") || chatMenuAnchor
      : chatMenuAnchor;
    setChatMenuOpen(false);
    if (menu) {
      menu.hidden = true;
      menu.setAttribute("aria-hidden", "true");
    }
    if (backdrop) backdrop.hidden = true;
    chatMenuChatId = null;
    chatMenuAnchor = null;
    if (restoreFocus && focusTarget && focusTarget.isConnected) focusWithoutScroll(focusTarget);
  }
  function openChatMenu(id, anchor, x, y, fromLongPress) {
    const c = S.chats.find((item) => item.id === id);
    const menu = $("#chatMenu");
    const backdrop = $("#chatMenuBackdrop");
    if (!c || !menu || !backdrop) return;
    closeChatMenu();

    const actions = [
      { act: "pin", icon: "i-pin", label: c.pinned ? "Unpin" : "Pin to top" },
      { act: "rename", icon: "i-edit", label: "Edit name" },
      { act: "archive", icon: "i-archive", label: c.archived ? "Unarchive" : "Archive" },
      { act: "delete", icon: "i-trash", label: "Delete", danger: true },
    ];
    menu.innerHTML =
      `<div class="cm-head" role="presentation"><span class="cm-kicker">Chat options</span><span class="cm-name">${esc(c.title)}</span></div>` +
      `<div class="cm-sep" role="separator"></div>` +
      actions
        .map(
          (a) =>
            (a.danger ? `<div class="cm-sep" role="separator"></div>` : "") +
            `<button type="button" class="cm-item${a.danger ? " danger" : ""}" role="menuitem" tabindex="-1" data-cm-act="${a.act}">` +
            `${icon(a.icon, "ic sm")}<span>${esc(a.label)}</span></button>`
        )
        .join("");

    chatMenuChatId = id;
    chatMenuAnchor = anchor || null;
    chatMenuOpenedAt = fromLongPress ? Date.now() : 0;
    menu.setAttribute("aria-label", "Chat options for " + c.title);
    menu.style.visibility = "hidden";
    menu.hidden = false;
    menu.setAttribute("aria-hidden", "false");
    backdrop.hidden = false;
    setChatMenuOpen(true);

    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    const px = Number.isFinite(x) ? x : r ? r.left + 12 : 16;
    const py = Number.isFinite(y) ? y : r ? r.bottom + 4 : 16;
    positionChatMenu(menu, px, py);
    menu.style.visibility = "";
    focusWithoutScroll(menu.querySelector(".cm-item"));
  }

  function chatRowFor(id) {
    return $$(".chat-row", $("#list")).find((r) => r.dataset.chatId === id) || null;
  }
  function runChatMenuAction(act, id) {
    const c = S.chats.find((item) => item.id === id);
    if (!c) return;
    closeChatMenu();
    if (act === "pin") {
      c.pinned = !c.pinned;
      save();
      renderAll();
      toast(c.pinned ? "Chat pinned" : "Chat unpinned");
    } else if (act === "rename") {
      beginChatRename(c);
    } else if (act === "archive") {
      c.archived = !c.archived;
      save();
      renderAll();
      toast(c.archived ? "Chat archived" : "Chat unarchived");
    } else if (act === "delete") {
      confirmDeleteChat(c);
    }
  }
  function beginChatRename(c) {
    const row = chatRowFor(c.id);
    if (!row) {
      const t = prompt("Rename chat", c.title);
      if (t && t.trim() && t.trim() !== c.title) {
        c.title = t.trim();
        save();
        renderAll();
        toast("Chat renamed");
      }
      return;
    }
    const txt = row.querySelector(".txt");
    if (txt) txt.hidden = true;
    row.classList.add("is-editing");

    const input = document.createElement("input");
    input.type = "text";
    input.className = "row-rename";
    input.value = c.title;
    input.maxLength = 120;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", "Chat name");
    row.appendChild(input);
    focusWithoutScroll(input);
    input.select();

    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      const next = commit ? input.value.trim() : "";
      if (next && next !== c.title) {
        c.title = next;
        save();
        renderAll();
        toast("Chat renamed");
      } else {
        renderList();
      }
    };
    on(input, "pointerdown", (e) => e.stopPropagation());
    on(input, "click", (e) => e.stopPropagation());
    on(input, "contextmenu", (e) => e.stopPropagation());
    on(input, "keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    });
    on(input, "blur", () => finish(true));
  }
  function confirmDeleteChat(c) {
    openSheet(
      "Delete chat?",
      `<div class="rowset"><div class="lbl"><b>${esc(c.title)}</b><small>This chat and its messages will be removed from this device.</small></div></div>
       <div class="btnrow"><button class="btn ghost" id="cmCancelDelete" type="button">Cancel</button>
       <button class="btn danger" id="cmConfirmDelete" type="button">Delete chat</button></div>`,
      (root) => {
        on($("#cmCancelDelete", root), "click", () => closeSheet());
        focusWithoutScroll($("#cmCancelDelete", root));
        on($("#cmConfirmDelete", root), "click", () => {
          const active = streams.get(c.id);
          if (active) {
            try { active.ctrl.abort(); } catch {}
            streams.delete(c.id);
            setBusy(false);
          }
          cancelApproval();
          S.chats = S.chats.filter((x) => x.id !== c.id);
          if (S.activeChatId === c.id) S.activeChatId = null;
          save(true);
          closeSheet();
          renderAll();
          toast("Chat deleted");
        });
      }
    );
  }

  function chatGroup(label) {
    const head = document.createElement("div");
    head.className = "chat-group";
    head.textContent = label;
    return head;
  }
  function makeChatRow(c) {
    const row = document.createElement("div");
    row.className = "row chat-row" + (c.id === S.activeChatId ? " is-on" : "");
    row.dataset.chatId = c.id;
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.setAttribute("aria-label", "Open chat: " + c.title + ". Hold for options.");
    row.setAttribute("aria-haspopup", "menu");
    row.setAttribute("aria-expanded", "false");
    row.setAttribute("aria-keyshortcuts", "Shift+F10");
    row.title = c.title + " · hold or right-click for options";

    const txt = document.createElement("span");
    txt.className = "txt";
    txt.textContent = c.title;
    row.appendChild(txt);

    const openThisChat = () => {
      S.activeChatId = c.id;
      S.incognito = false;
      $("#btnIncognito").setAttribute("aria-pressed", "false");
      save();
      renderAll();
      closeDrawer();
    };
    on(row, "click", (e) => {
      const t = e.target && e.target.closest ? e.target : null;
      if (row.classList.contains("is-editing") || (t && t.closest("button,input"))) return;
      if (consumeSuppressedChatClick()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      openThisChat();
    });
    on(row, "keydown", (e) => {
      if (e.target !== row || row.classList.contains("is-editing")) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openThisChat();
      } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        const r = row.getBoundingClientRect();
        openChatMenu(c.id, row, r.left + 12, r.bottom + 4);
      }
    });
    return row;
  }

  /* ---------------------------------------------------------
     8. rendering
     --------------------------------------------------------- */
  function renderThread() {
    const thread = $("#thread");
    const inner = $("#threadInner");
    const chat = activeChat();
    inner.innerHTML = "";
    editingMsgId = null; // a new chat is never an edit
    setEditingHint(false);
    $("#welcome").style.display = chat && chat.msgs.length ? "none" : "";
    if (!chat) return;
    for (const m of chat.msgs) if (!m.hidden) inner.appendChild(msgNode(m));
    thread.scrollTop = thread.scrollHeight;
  }

  function renderList() {
    closeChatMenu();
    cancelChatPress();
    const list = $("#list");
    const sec = S.section;
    list.innerHTML = "";
    const q = ($("#searchInput").value || "").toLowerCase().trim();

    if (sec === "chats") {
      let chats = S.chats.slice().sort((a, b) => b.updated - a.updated);
      if (q)
        chats = chats.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.msgs.some((m) => !m.hidden && String(m.content || "").toLowerCase().includes(q))
        );
      chats = chats.filter((c) => (S.listFilter === "archived" ? !!c.archived : !c.archived));
      chats.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
      if (!chats.length) {
        list.innerHTML = `<div class="list-empty">${q ? "No chats match." : S.listFilter === "archived" ? "No archived chats." : "No chats yet."}</div>`;
        return;
      }

      const pinned = chats.filter((c) => !!c.pinned);
      const recent = chats.filter((c) => !c.pinned);
      const recentLabel = q ? "Results" : S.listFilter === "archived" ? "Archive" : "Recents";
      if (pinned.length) {
        list.appendChild(chatGroup("Pinned"));
        pinned.forEach((c) => list.appendChild(makeChatRow(c)));
      }
      if (recent.length) {
        list.appendChild(chatGroup(recentLabel));
        recent.forEach((c) => list.appendChild(makeChatRow(c)));
      }
      return;
    }

    if (sec === "projects") {
      const head = document.createElement("div");
      head.className = "list-head";
      head.innerHTML = `<span>Projects</span><span class="meta">${S.projects.length}</span>`;
      on(head, "click", sheetNewProject);
      list.appendChild(head);
      if (!S.projects.length) {
        list.innerHTML = `<div class="list-empty">No projects yet.<br>Tap “Projects →” to create one.</div>`;
        return;
      }
      for (const p of S.projects) {
        const row = document.createElement("div");
        row.className = "row" + (p.pinned ? " is-on" : "");
        const chats = S.chats.filter((c) => c.project === p.id).length;
        row.innerHTML = `${icon("i-projects", "ic sm")}<span class="txt">${esc(p.name)}</span><span class="meta">${chats} chat${chats === 1 ? "" : "s"}</span>`;
        const acts = document.createElement("span");
        acts.className = "row-act";
        const mk = (id, label, fn) => {
          const b = document.createElement("button");
          b.title = label;
          b.innerHTML = icon(id, "ic sm");
          on(b, "click", (e) => {
            e.stopPropagation();
            fn();
          });
          return b;
        };
        acts.appendChild(
          mk("i-pin", p.pinned ? "Unpin" : "Pin", () => {
            p.pinned = !p.pinned;
            save();
            renderList();
            toast(p.pinned ? "Project pinned" : "Project unpinned");
          })
        );
        acts.appendChild(
          mk("i-edit", "Rename", () => {
            const v = prompt("Rename project", p.name);
            if (v && v.trim()) {
              p.name = v.trim();
              save();
              renderAll();
              toast("Project renamed");
            }
          })
        );
        acts.appendChild(
          mk("i-trash", "Delete", () => {
            if (!confirm(`Delete the project "${p.name}"?`)) return;
            S.projects = S.projects.filter((x) => x.id !== p.id);
            S.chats.forEach((c) => c.project === p.id && (c.project = null));
            save();
            renderAll();
            toast("Project deleted");
          })
        );
        row.appendChild(acts);
        on(row, "click", () => sheetProject(p));
        list.appendChild(row);
      }
      return;
    }

    if (sec === "tasks") {
      const head = document.createElement("div");
      head.className = "list-head task-head";
      head.innerHTML = `<span>Tasks</span><button class="addbtn" id="tAdd">+ Add task</button>`;
      list.appendChild(head);
      on(head.querySelector("#tAdd"), "click", (e) => {
        e.stopPropagation();
        taskEditId = null;
        sheetTasks();
      });
      if (!S.tasks.length) {
        list.insertAdjacentHTML(
          "beforeend",
          `<div class="list-empty">No tasks.<br>Set a deadline and the assistant replies when it is reached.</div>`
        );
        return;
      }
      for (const t of S.tasks) {
        const row = document.createElement("div");
        row.className = "row" + (t.done ? " is-done" : "");
        row.innerHTML =
          `${icon(t.done ? "i-check" : t.fired ? "i-bell" : t.pinned ? "i-pin" : "i-tasks", "ic sm")}` +
          `<span class="txt" ${t.done ? 'style="opacity:.5;text-decoration:line-through"' : ""}>${esc(t.text)}</span>` +
          `<span class="meta">${esc(fmtDue(t))}</span>`;
        const acts = document.createElement("span");
        acts.className = "row-act";
        const mk = (id, label, fn) => {
          const b = document.createElement("button");
          b.title = label;
          b.innerHTML = icon(id, "ic sm");
          on(b, "click", (e) => {
            e.stopPropagation();
            fn();
          });
          return b;
        };
        acts.appendChild(
          mk("i-check", t.done ? "Mark not done" : "Mark done", () => {
            t.done = !t.done;
            if (t.done) t.fired = true;
            logTaskChange(t.done ? "completed" : "reopened", t);
            save();
            renderAll();
            scheduleReminders();
            toast(t.done ? "Task done" : "Task reopened");
          })
        );
        acts.appendChild(
          mk("i-pin", t.pinned ? "Unpin" : "Pin", () => {
            t.pinned = !t.pinned;
            save();
            renderAll();
            toast(t.pinned ? "Task pinned" : "Task unpinned");
          })
        );
        acts.appendChild(
          mk("i-edit", "Edit", () => {
            taskEditId = t.id;
            sheetTasks();
          })
        );
        acts.appendChild(
          mk("i-trash", "Delete", () => {
            S.tasks = S.tasks.filter((x) => x.id !== t.id);
            logTaskChange("removed", t);
            save();
            renderAll();
            scheduleReminders();
            toast("Task deleted");
          })
        );
        row.appendChild(acts);
        on(row, "click", () => {
          t.done = !t.done;
          if (t.done) t.fired = true;
          logTaskChange(t.done ? "completed" : "reopened", t);
          save();
          renderAll();
          scheduleReminders();
        });
        list.appendChild(row);
      }
      return;
    }

    if (sec === "artifacts") {
      const arts = S.artifacts.slice();
      if (!arts.length) {
        list.innerHTML = `<div class="list-empty">No artifacts yet.<br>HTML, SVG and Markdown code blocks in a chat appear here automatically.</div>`;
        return;
      }
      // group by the chat they belong to
      const byChat = new Map();
      for (const a of arts) {
        const key = a.chatId || "other";
        if (!byChat.has(key)) byChat.set(key, []);
        byChat.get(key).push(a);
      }
      for (const [chatId, items] of byChat) {
        const chat = S.chats.find((c) => c.id === chatId);
        const head = document.createElement("div");
        head.className = "list-head";
        head.innerHTML = `${icon("i-chat", "ic sm")}<span>${esc(chat ? chat.title : items[0].chatTitle || "Chat")}</span><span class="meta">${items.length} artifact${items.length === 1 ? "" : "s"}</span>`;
        on(head, "click", () => {
          if (!chat) return;
          S.activeChatId = chat.id;
          save();
          renderAll();
          closeDrawer();
        });
        list.appendChild(head);
        for (const a of items) {
          const row = document.createElement("div");
          row.className = "row row-sub";
          row.innerHTML = `${icon(a.lang === "svg" || a.lang === "xml" ? "i-shapes" : a.lang === "markdown" || a.lang === "md" ? "i-scroll" : "i-file", "ic sm")}<span class="txt">${esc(a.name)}</span><span class="meta">${esc(a.lang)}</span>`;
          const acts = document.createElement("span");
          acts.className = "row-act";
          const mk = (id, label, fn) => {
            const b = document.createElement("button");
            b.title = label;
            b.innerHTML = icon(id, "ic sm");
            on(b, "click", (e) => {
              e.stopPropagation();
              fn();
            });
            return b;
          };
          acts.appendChild(
            mk("i-edit", "Rename", () => {
              const v = prompt("Rename artifact", a.name);
              if (v && v.trim()) {
                a.name = v.trim();
                save();
                renderList();
                toast("Artifact renamed");
              }
            })
          );
          acts.appendChild(
            mk("i-copy", "Copy", () => {
              copyText(a.code);
            })
          );
          acts.appendChild(
            mk("i-trash", "Delete", () => {
              S.artifacts = S.artifacts.filter((x) => x.id !== a.id);
              save();
              renderList();
              toast("Artifact removed");
            })
          );
          row.appendChild(acts);
          on(row, "click", () => {
            openArtifact(a.id);
            closeDrawer();
          });
          list.appendChild(row);
        }
      }
      return;
    }
  }

  function renderAll() {
    renderThread();
    renderList();
    applySettings();
    syncStatus();
    syncComposer();
    const p = ensureProject();
    const chip = $("#projChip");
    chip.hidden = !p;
    if (p) $("#projName").textContent = p.name;
    $("#app").classList.toggle("has-artifact", !$("#artifactPane").hidden);
  }

  /* ---------------------------------------------------------
     9. artifacts — every HTML / SVG / Markdown block in a chat
        becomes an artifact of THAT chat (the APK keeps artifacts
        per chat too)
     --------------------------------------------------------- */
  const ART_LANGS = ["html", "htm", "svg", "xml", "markdown", "md"];
  const ART_TITLE = /(?:<title>)([^<]{1,60})(?:<\/title>)/i;

  function artName(code, lang, idx) {
    const t = code.match(ART_TITLE);
    if (t) return t[1].trim();
    const c = code.match(/^\s*(?:\/\/|#|\/\*|<!--)\s*(.{1,48}?)\s*(\*\/|-->|$)/m);
    if (c && c[1] && !/^</.test(c[1])) return c[1].trim();
    const h = code.match(/<h1[^>]*>([^<]{1,60})</i);
    if (h) return h[1].trim();
    return (lang === "svg" ? "SVG" : lang === "markdown" || lang === "md" ? "Note" : "HTML") + " " + (idx + 1);
  }

  function syncArtifacts(chat) {
    if (!chat) return;
    let changed = false;
    let idx = 0;
    for (const m of chat.msgs) {
      if (m.role !== "assistant" || !m.content) continue;
      const re = /```([\w+-]*)\n([\s\S]*?)```/g;
      let mm;
      while ((mm = re.exec(m.content)) !== null) {
        const lang = (mm[1] || "").toLowerCase();
        if (!ART_LANGS.includes(lang)) continue;
        const code = mm[2];
        const hash = simpleHash(code + "|" + lang);
        const exists = S.artifacts.some((a) => a.hash === hash);
        if (!exists) {
          S.artifacts.unshift({
            id: uid(),
            hash,
            chatId: chat.id,
            chatTitle: chat.title,
            msgId: m.id,
            lang,
            code,
            name: artName(code, lang, idx),
            created: Date.now(),
            updated: Date.now(),
          });
          changed = true;
        }
        idx++;
      }
    }
    if (changed) {
      save();
      renderList();
    }
  }

  function simpleHash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return "h" + (h >>> 0).toString(36) + "_" + s.length.toString(36);
  }

  let currentArtifact = null;
  let currentDoc = null; // the Word file open in the side pane
  let currentPdf = null; // the PDF file open in the side pane
  let currentPptx = null; // the slide deck open in the side pane

  async function openArtifact(id) {
    const a = S.artifacts.find((x) => x.id === id);
    if (!a) return;
    currentDoc = null;
    ["#btnApPrev", "#btnApNext", "#btnApCopy"].forEach((s) => { $(s).hidden = false; });
    currentArtifact = a.id;
    const list = S.artifacts.filter((x) => x.chatId === a.chatId);
    const pos = list.findIndex((x) => x.id === a.id);
    $("#apName").textContent = a.name;
    $("#apMeta").textContent = `${list.length > 1 ? pos + 1 + " of " + list.length + " · " : ""}${a.chatTitle || "Chat"}`;
    const body = $("#apBody");
    body.innerHTML = "";
    if (a.lang === "html" || a.lang === "htm") {
      const f = document.createElement("iframe");
      f.setAttribute("sandbox", "allow-scripts allow-popups");
      f.setAttribute("title", a.name);
      f.srcdoc = a.code;
      body.appendChild(f);
    } else if (a.lang === "svg") {
      // SVG is untrusted model output: never inject it into the parent page.
      // A fully sandboxed iframe renders it without scripts or same-origin access.
      const f = document.createElement("iframe");
      f.setAttribute("sandbox", "");
      f.setAttribute("referrerpolicy", "no-referrer");
      f.setAttribute("title", a.name);
      f.srcdoc = a.code;
      body.appendChild(f);
    } else if (a.lang === "xml") {
      const d = document.createElement("div");
      d.className = "card";
      d.innerHTML = `<pre><code>${highlight(a.code, "xml")}</code></pre>`;
      body.appendChild(d);
    } else if (a.lang === "markdown" || a.lang === "md") {
      const d = document.createElement("div");
      d.className = "card body";
      d.innerHTML = md(a.code);
      body.appendChild(d);
    } else {
      const d = document.createElement("div");
      d.className = "card";
      d.innerHTML = `<pre><code>${highlight(a.code, a.lang)}</code></pre>`;
      body.appendChild(d);
    }
    $("#artifactPane").hidden = false;
    $("#app").classList.add("has-artifact");
    blip("tick");
  }

  function stepArtifact(dir) {
    if (currentDoc || currentPptx) return;
    const a = S.artifacts.find((x) => x.id === currentArtifact);
    if (!a) return;
    const list = S.artifacts.filter((x) => x.chatId === a.chatId);
    if (!list.length) return;
    const i = list.findIndex((x) => x.id === a.id);
    const next = list[(i + dir + list.length) % list.length];
    openArtifact(next.id);
  }

  function closeArtifact() {
    $("#artifactPane").hidden = true;
    $("#app").classList.remove("has-artifact");
    currentArtifact = null;
    currentDoc = null;
    if (currentPdf && currentPdf.url) {
      try { URL.revokeObjectURL(currentPdf.url); } catch {}
    }
    currentPdf = null;
    currentPptx = null;
  }

  /* ---------------------------------------------------------
     10. sheets (settings / models / projects / tasks / memory)
     --------------------------------------------------------- */
  let sheetCleanup = null;
  function runSheetCleanup() {
    const fn = sheetCleanup;
    sheetCleanup = null;
    if (typeof fn === "function") {
      try {
        fn();
      } catch {}
    }
  }

  function openSheet(title, html, after, onDismiss) {
    runSheetCleanup();
    $("#sheetTitle").textContent = title;
    // replace the body node so listeners from a previous sheet can never fire again
    const old = $("#sheetBody");
    const fresh = document.createElement("div");
    fresh.className = "sheet-body";
    fresh.id = "sheetBody";
    fresh.innerHTML = html;
    old.replaceWith(fresh);
    $("#sheetWrap").hidden = false;
    document.body.classList.add("sheet-open");
    sheetDismiss = typeof onDismiss === "function" ? onDismiss : null;
    if (after) after(fresh);
  }
  function closeSheet() {
    // blur first: a focused editable can leave the mobile viewport zoomed
    const act = document.activeElement;
    if (act && act.blur) act.blur();
    runSheetCleanup();
    sheetDismiss = null;
    $("#sheetWrap").hidden = true;
    document.body.classList.remove("sheet-open");
    const ed = $("#sheetBody").querySelector("[contenteditable]");
    if (ed) ed.innerHTML = ed.innerHTML; // drop any pending inline formatting
  }
  /* the X and the backdrop ask the sheet whether closing means something
     (for a permission sheet it means Deny) before it disappears */
  function dismissSheet() {
    const d = sheetDismiss;
    sheetDismiss = null;
    if (typeof d === "function") {
      try {
        d();
      } catch {}
    }
  }

  function sheetAbout() {
    openSheet(
      "About OpenChat",
      `<div class="rowset"><div class="lbl"><b>OpenChat</b><small>Private, browser-local workspace</small></div></div>
       <p style="color:var(--muted);font-size:13px;line-height:1.6">Only your messages are sent to the model service you chose. Web searches run from this device against keyless public endpoints.</p>
       <div id="aboutBody"><div class="list-empty">Loading…</div></div>`,
      async (root) => {
        let info = null;
        try {
          info = await fetch("/api/about").then((r) => r.json());
        } catch {}
        const body = root.querySelector("#aboutBody");
        if (!body) return;
        const components = info && Array.isArray(info.components)
          ? info.components.filter((c) => c && typeof c === "object")
          : [];
        const val = (v) => esc(v == null ? "" : String(v));
        body.innerHTML = components.length
          ? components
              .map((c) => `<div class="vm-row"><span class="vm-label">${val(c.name)}</span><span class="vm-value">${val(c.license)}</span></div>`)
              .join("")
          : `<div class="list-empty">No third-party components reported.</div>`;
      }
    );
  }

  function sheetSettings() {
    const st = S.settings;
    const appearanceCard = (title, note, body) => `
      <section class="appearance-group">
        <h3>${esc(title)}</h3>
        <div class="appearance-card">
          ${note ? `<p class="appearance-note">${esc(note)}</p>` : ""}
          ${body}
        </div>
      </section>`;
    const appearanceHtml = () => `
      <div class="appearance-list" id="appearanceList" hidden>
        ${appearanceCard("Colour & theme", "Accent tints buttons; canvas recolours the main background and areas.", `
          <div class="field"><label>Theme</label>
            <div class="seg" id="segTheme">
              ${["auto", "light", "dark"].map((t) => `<button data-v="${t}" class="${st.theme === t ? "on" : ""}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}
            </div>
            <p class="field-note">Auto follows your device. Fixed canvases keep their own light or dark balance.</p>
          </div>
          <div class="field"><label>Accent</label>
            ${accentPickerHtml(st.accent)}
            <p class="field-note">Accent colours buttons, links, active rows and highlights.</p>
          </div>
          <div class="field"><label>Main background &amp; areas</label>
            ${surfacePickerHtml(st.surface)}
            <p class="field-note">Canvas changes the chat stage, sidebar, top bar, composer, sheets and panels. Accent stays independent.</p>
          </div>
        `)}
        ${appearanceCard("Text", "Reading and code sizes apply immediately.", `
          <div class="field"><label>Message text size — <span id="fsVal">${st.textSize}px</span></label>
            <input type="range" id="fsRange" min="14" max="20" step="1" value="${st.textSize}">
          </div>
          <div class="field"><label>Code text size — <span id="csVal">${st.codeSize}px</span></label>
            <input type="range" id="csRange" min="11" max="17" step="0.5" value="${st.codeSize}">
          </div>
          <div class="rowset">
            <div class="lbl"><b>Wrap long lines</b><small>Soft-wrap code blocks</small></div>
            <div class="switch" role="switch" id="swWrap" aria-checked="${st.wrap}"></div>
          </div>
        `)}
        ${appearanceCard("Motion & feedback", "Optional motion and sound cues.", `
          <div class="rowset">
            <div class="lbl"><b>Animations</b><small>Motion and transitions</small></div>
            <div class="switch" role="switch" id="swAnim" aria-checked="${st.anim}"></div>
          </div>
          <div class="rowset">
            <div class="lbl"><b>Sound cues</b><small>Subtle feedback tones</small></div>
            <div class="switch" role="switch" id="swSound" aria-checked="${st.sounds}"></div>
          </div>
        `)}
      </div>`;
    openSheet(
      "Settings",
      `<div class="rowset collapsible" id="appearanceHead" role="button" tabindex="0" aria-expanded="false">
         <div class="lbl"><b>Appearance</b><small>Tap to view colours, canvas and text settings</small></div>
         <svg class="ic sm sc-caret"><use href="#i-caret"/></svg>
       </div>
       ${appearanceHtml()}
       <div class="settings-group-label">Assistant &amp; data</div>
         <div class="rowset">
           <div class="lbl"><b>Web search</b><small>${esc(
             "Claude will automatically search the web when it determines it needs current information"
           )}</small></div>
           <div class="switch" role="switch" id="swWeb" aria-checked="${st.web}"></div>
         </div>
         <div class="rowset">
           <div class="lbl"><b>Auto-accept websites</b><small>${esc(
             "Let the assistant open any website without asking your permission each time"
           )}</small></div>
           <div class="switch" role="switch" id="swWebAuto" aria-checked="${st.webAuto}"></div>
         </div>
         <div class="rowset">
           <div class="lbl"><b>Web searches</b><small>${S.webSearches || 0} on this device</small></div>
         </div>
       <div class="rowset">
         <div class="lbl"><b>Extended thinking</b><small>Reason before answering</small></div>
         <div class="switch" role="switch" id="swThink" aria-checked="${st.think}"></div>
       </div>
        <div class="rowset">
          <div class="lbl"><b>Model</b><small>${S.settings.model ? esc(S.settings.model) : "Automatic (first free model)"}</small></div>
          <button class="btn ghost" id="btnSheetModel">Change</button>
        </div>
         <div class="rowset">
           <div class="lbl"><b>About</b><small>Runtime, privacy and licenses</small></div>
           <button class="btn ghost" id="btnAbout">Details</button>
         </div>
         <div class="rowset">
           <div class="lbl"><b>Data</b><small>Everything stays on this device</small></div>
         </div>
      <div class="btnrow">
        <button class="btn ghost" id="btnExport">Export all chats</button>
        <button class="btn danger" id="btnClear">Clear everything</button>
      </div>
      <div class="rowset collapsible" id="scHead" role="button" tabindex="0" aria-expanded="false" aria-controls="shortcutList" data-collapse="#shortcutList">
        <div class="lbl"><b>Keyboard shortcuts</b><small>Tap to view the boxed reference</small></div>
        <svg class="ic sm sc-caret"><use href="#i-caret"/></svg>
      </div>
      <div class="sc-list" id="shortcutList" hidden>
        ${shortcutCardsHtml()}
      </div>
      <p style="color:var(--faint);font-size:12px;padding:4px 2px 0">Server: ${S.keyOk ? "key loaded" : "<b>no key</b> — set OPENROUTER_API_KEY"} · version 1</p>`,
      () => {
        on($("#segTheme"), "click", (e) => {
          const b = e.target.closest("button[data-v]");
          if (!b) return;
          st.theme = b.dataset.v;
          $$("#segTheme button").forEach((x) => x.classList.toggle("on", x === b));
          applySettings();
          save();
        });
        on($("#accentPicker"), "click", (e) => {
          const b = e.target.closest(".swatch");
          if (!b) return;
          st.accent = b.dataset.v;
          $$("#accentPicker .swatch").forEach((x) => {
            const active = x === b;
            x.classList.toggle("on", active);
            x.setAttribute("aria-pressed", String(active));
          });
          applySettings();
          save();
        });
        on($("#surfacePicker"), "click", (e) => {
          const b = e.target.closest(".surface-card");
          if (!b) return;
          st.surface = b.dataset.v;
          $$("#surfacePicker .surface-card").forEach((x) => {
            const active = x === b;
            x.classList.toggle("on", active);
            x.setAttribute("aria-pressed", String(active));
          });
          applySettings();
          save();
        });
        const bindRange = (id, key, out, fmt) =>
          on($(id), "input", (e) => {
            st[key] = parseFloat(e.target.value);
            $(out).textContent = fmt ? fmt(st[key]) : st[key];
            applySettings();
            save();
          });
        bindRange("#fsRange", "textSize", "#fsVal");
        bindRange("#csRange", "codeSize", "#csVal");
        const bindSwitch = (id, key, after) =>
          on($(id), "click", () => {
            st[key] = !st[key];
            $(id).setAttribute("aria-checked", st[key]);
            applySettings();
            save();
            if (after) after();
          });
        bindSwitch("#swWrap", "wrap");
        bindSwitch("#swAnim", "anim");
        bindSwitch("#swSound", "sounds");
        bindSwitch("#swWeb", "web");
        bindSwitch("#swWebAuto", "webAuto");
        bindSwitch("#swThink", "think");
        on($("#btnSheetModel"), "click", () => sheetModels());
        on($("#btnAbout"), "click", () => sheetAbout());
        on($("#btnExport"), "click", exportAll);
        // Appearance and shortcuts start hidden; both expand on click / Enter / Space.
        const bindCollapsible = (headId, listId) => {
          const head = $(headId);
          const list = $(listId);
          const toggle = () => {
            const open = list.hidden;
            list.hidden = !open;
            head.setAttribute("aria-expanded", String(open));
            head.classList.toggle("open", open);
          };
          on(head, "click", toggle);
          on(head, "keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggle();
            }
          });
        };
        bindCollapsible("#appearanceHead", "#appearanceList");
        bindCollapsible("#scHead", "#shortcutList");
        on($("#btnClear"), "click", () => {
          if (!confirm("Delete every chat, project, task and artifact stored in this browser?")) return;
          for (const live of streams.values()) {
            try { live.ctrl.abort(); } catch {}
          }
          streams.clear();
          cancelApproval();
          localStorage.removeItem(CFG.storeKey);
          location.reload();
        });
      }
    );
  }

  function sheetModels() {
    if (!S.models.length) {
      openSheet("Models", `<div class="list-empty">No free models available.<br>Set OPENROUTER_API_KEY on the server and restart, then try again.</div>`);
      return;
    }
    openSheet(
      "Choose a model",
      `<div class="list-pick">${S.models
        .map(
          (m) =>
            `<button data-id="${esc(m.id)}" class="${S.settings.model === m.id ? "on" : ""}">
               <span class="m"><b>${esc(m.name)}${m.vision ? ' <span class="tag">vision</span>' : ""}</b><small>${esc(m.id)}</small></span>
               ${m.ctx ? `<span class="meta">${Math.round(m.ctx / 1024)}k ctx</span>` : ""}
             </button>`
        )
        .join("")}</div>`,
      (root) => {
        on(root, "click", (e) => {
          const b = e.target.closest("button[data-id]");
          if (!b) return;
          S.settings.model = b.dataset.id;
          save();
          updateModelLabel();
          closeSheet();
          toast("Model: " + b.dataset.id.replace(/:free$/, ""));
        });
      }
    );
  }

  /* ---------------------------------------------------------
     tasks + reminders
     a task carries a real deadline (dueAt). when it is reached the
     assistant speaks up on its own, without the user typing anything.
     --------------------------------------------------------- */
  const toLocalInput = (ts) => {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  };
  const fmtClock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const fmtDueFull = (ts) =>
    new Date(ts).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  /* how a deadline reads in the list */
  function fmtDue(t) {
    if (!t) return "";
    if (!t.dueAt) return t.due || "";
    const diff = t.dueAt - Date.now();
    const d = new Date(t.dueAt);
    const now = new Date();
    const tom = new Date(now.getTime() + 86400e3);
    if (diff < 0) return "overdue " + fmtClock(t.dueAt);
    if (diff < 60000) return "due now";
    if (diff < 3600e3) return "in " + Math.max(1, Math.round(diff / 60000)) + " min";
    if (d.toDateString() === now.toDateString()) return "today " + fmtClock(t.dueAt);
    if (d.toDateString() === tom.toDateString()) return "tomorrow " + fmtClock(t.dueAt);
    return d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + fmtClock(t.dueAt);
  }

  /* the old free-text "when" field -> a real timestamp.
     this one has to understand what a person (or the model) would say:
     "in 30 minutes", "tomorrow 9:00", "next friday at 5pm", "2026-10-22 09:00" */
  const DUE_DAY = 86400e3;
  const DUE_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5 };
  const DUE_UNIT = {
    minute: 6e4, minutes: 6e4, min: 6e4, mins: 6e4,
    hour: 36e5, hours: 36e5, hr: 36e5, hrs: 36e5,
    day: DUE_DAY, days: DUE_DAY,
    week: 7 * DUE_DAY, weeks: 7 * DUE_DAY,
    month: 30 * DUE_DAY, months: 30 * DUE_DAY,
    year: 365 * DUE_DAY, years: 365 * DUE_DAY,
  };
  const DUE_WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

  function parseDueText(str, baseTs) {
    const s = String(str == null ? "" : str).trim().toLowerCase().replace(/\s+/g, " ");
    if (!s) return null;
    const now = new Date(typeof baseTs === "number" ? baseTs : Date.now());
    const work = s.replace(/\bhalf\s+an?\s*hour\b/g, "30 minutes");

    /* 1. absolute — 2026-10-22 09:00 / 2026-10-22T09:00 / 2026-10-22 / 22/10/2026 */
    let m = work.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ t](\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/);
    if (m) {
      let h = m[4] === undefined ? 9 : +m[4];
      const mi = +(m[5] || 0);
      if (m[6] === "pm" && h < 12) h += 12;
      if (m[6] === "am" && h === 12) h = 0;
      const t = new Date(+m[1], +m[2] - 1, +m[3], h, mi, 0, 0).getTime();
      return isNaN(t) ? null : t;
    }
    m = work.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})(?:[ ,t]+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/);
    if (m) {
      let h = m[4] === undefined ? 9 : +m[4];
      const mi = +(m[5] || 0);
      if (m[6] === "pm" && h < 12) h += 12;
      if (m[6] === "am" && h === 12) h = 0;
      const t = new Date(+m[3], +m[2] - 1, +m[1], h, mi, 0, 0).getTime();
      return isNaN(t) ? null : t;
    }

    /* 2. how far from now — "in 30 minutes", "30 minutes from now", "after 15 min" */
    let offset = 0;
    let hasOffset = false;
    const unitRe =
      /(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|half)\s*(minute|minutes|min|mins|hour|hours|hr|hrs|day|days|week|weeks|month|months|year|years)\b/g;
    let um;
    while ((um = unitRe.exec(work)) !== null) {
      const n = /^\d/.test(um[1]) ? parseFloat(um[1]) : DUE_NUM[um[1]];
      const mult = DUE_UNIT[um[2]];
      if (n != null && !isNaN(n) && mult) {
        offset += n * mult;
        hasOffset = true;
      }
    }

    /* 3. the day it happens */
    const base = new Date(now.getTime());
    let hasDay = false;
    let fixedHour = null;
    const wd = work.match(/\b(next\s+|this\s+|on\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
    const day = wd
      ? null
      : work.match(/^(day after tomorrow|tomorrow|today|tonight|this (?:morning|afternoon|evening|night)|next (?:morning|afternoon|evening|night|week|month))/);
    if (wd) {
      hasDay = true;
      let delta = (DUE_WEEKDAYS.indexOf(wd[2]) - base.getDay() + 7) % 7;
      if (delta === 0) delta = 7; // "on friday" said on a friday means the next one
      if (wd[1] && /^next/.test(wd[1])) delta += 7;
      base.setDate(base.getDate() + delta);
      fixedHour = 9;
    } else if (day) {
      hasDay = true;
      const w = day[1];
      if (w === "day after tomorrow") base.setDate(base.getDate() + 2);
      else if (w === "tomorrow") base.setDate(base.getDate() + 1);
      else if (w === "tonight") fixedHour = 20;
      else if (w === "this morning") fixedHour = 9;
      else if (w === "this afternoon") fixedHour = 14;
      else if (w === "this evening" || w === "this night") fixedHour = 19;
      else if (w === "next week") {
        base.setDate(base.getDate() + 7);
        fixedHour = 9;
      } else if (w === "next month") {
        base.setDate(base.getDate() + 30);
        fixedHour = 9;
      } else if (w.startsWith("next ")) {
        base.setDate(base.getDate() + 1);
        fixedHour = 9;
      }
    }

    /* 4. the time of day */
    let h = null;
    let mi = 0;
    const tm = work.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/) || work.match(/\b(\d{1,2})\s*(am|pm)\b/);
    if (tm) {
      h = +tm[1];
      mi = +(tm[2] || 0);
      const ap = tm[3];
      if (ap === "pm" && h < 12) h += 12;
      if (ap === "am" && h === 12) h = 0;
    } else if (!hasOffset) {
      // a loose "at 9" only counts when a day was named
      const loose = work.match(/\bat\s+(\d{1,2})\b/) || (hasDay ? work.match(/\b(\d{1,2})\b/) : null);
      if (loose) h = +loose[1];
    }

    /* 5. put it together */
    if (hasOffset) {
      const t = new Date(now.getTime() + offset);
      if (h != null && offset < DUE_DAY) t.setHours(h, mi, 0, 0);
      return t.getTime();
    }
    if (hasDay) {
      base.setHours(h != null ? h : fixedHour != null ? fixedHour : 9, h != null ? mi : 0, 0, 0);
      return base.getTime();
    }
    if (h != null) {
      const probe = new Date(now.getTime());
      probe.setHours(h, mi, 0, 0);
      if (probe.getTime() <= now.getTime()) probe.setDate(probe.getDate() + 1);
      return probe.getTime();
    }
    return null;
  }

  /* the small system that lets the assistant answer on its own */
  const REMINDER_SYSTEM = [
    "You are speaking on your own initiative: a task deadline the user set has just been reached. The user did not send this message.",
    "Reply straight to the user, briefly and warmly, and name every due task by its exact title so it is obvious which one is meant.",
    "If several tasks are due at once, cover all of them in the same short message.",
    "Do not invent tasks, do not add facts that were not given, and do not explain that you are an automatic reminder.",
  ].join(" ");

  /* ---------------------------------------------------------
     the assistant's own task tool — it can create, move, finish
     and remove reminders the moment the user mentions them
     --------------------------------------------------------- */
  const TASK_TOOL_DOC = `You have a task list (reminders) that lives only on the user's device.

To add, change, finish or remove a task, emit exactly one fenced block:

\`\`\`tasks
{"op":"add","text":"Tea time","dueIn":"in 15 minutes"}
\`\`\`

Ops:
- add       "text" = the title, plus "due" (absolute "YYYY-MM-DD HH:MM", the user's local time) or "dueIn" (relative, e.g. "in 30 minutes", "after 15 min", "tomorrow 9:00", "next friday at 5pm").
             You may also add "note" (a short detail) and "priority" ("low", "normal" or "high").
- update    "id" (or "find" = the current title) plus any of the new "text" / "due" / "dueIn" / "note" / "priority".
             Use "done": true to finish it, or the complete op.
- complete  "id" or "find".
- delete    "id" or "find".
- list      no arguments.

Rules:
- Create a task ONLY when the user explicitly asks for a REMINDER/TIMER/ALARM — words like "remind me", "set a timer", "don't let me forget", "ping me at", "alert me", "notify me", "wake me".
- DO NOT create a task when the user asks you to DO WORK (create, make, write, build, generate, code, design, plan, etc.) — that is your job to do now, not to remind about later.
- Keep the title short and in the user's own words.
- Never invent a deadline. If the user gave no time for a reminder, ask when instead of guessing.
- When the user asks for several things in one message, do all of them: answer the main request fully and well, and set any reminder task in the same reply. Add one short closing line about the task and its deadline — never let the tool call interrupt or replace the answer.
- Never print the block, never repeat the JSON, and never mention the tasks block itself.`;

  /* ---------------------------------------------------------
     the assistant's HTML artifact capability — it can create
     presentations, dashboards, calculators, games, documents
     as interactive HTML artifacts that render in the chat
     --------------------------------------------------------- */
  const ARTIFACT_TOOL_DOC = `You can create interactive HTML artifacts (presentations, dashboards, calculators, games, documents, visualizations, etc.) that render directly in the chat.

An artifact is an interactive page, never a file. When the user asks for a PowerPoint file — .pptx, PowerPoint, slides, a slide deck, a deck for a meeting — use the PowerPoint template tool instead, and never answer a request for a .pptx file with an HTML artifact, a Word document, a PDF, or hand-written instructions.

To create an artifact, output a fenced code block with "html" as the language. The artifact will appear as an interactive card the user can open, expand, and use.

\`\`\`html
<!DOCTYPE html>
<html>
<head>
  <title>Your Artifact Title</title>
  <meta charset="UTF-8">
  <style>
    /* Your CSS here */
  </style>
</head>
<body>
  <!-- Your HTML content here -->
  <script>
    // Your JavaScript here
  </script>
</body>
</html>
\`\`\`

Guidelines:
- Use HTML artifacts for: interactive experiences in the chat, data dashboards, interactive calculators, games, forms, documents with formatting, visualizations, prototypes, or any self-contained web experience.
- The artifact runs in a sandboxed iframe — include all CSS/JS inline or via CDN links.
- For interactive slides inside the chat, use Reveal.js via CDN or simple slide navigation with CSS/JS.
- For charts: use Chart.js, D3.js, or simple CSS/SVG.
- Keep artifacts self-contained and working offline when possible (use CDN with fallbacks).
- The artifact is NOT a replacement for answering — use it when the user explicitly asks for a presentation, dashboard, tool, or interactive experience, or when a visual/interactive format is clearly better than text.`;

  const PDF_TOOL_DOC = `You can generate a real premium PDF (.pdf) for the user. Before the PDF block, write a short 2-5 line plan describing the PDF purpose, the document style, the visual theme, and the filename. Emit exactly one fenced block using the label pdf:

${"```"}pdf
{"template":"research-report","filename":"human-evolution-and-psychology.pdf","data":{"title":"Human Evolution and Psychology","subtitle":"A Research Report","date":"2026-11-01","author":"Research Brief","intro":"Executive summary of the topic.","sections":[{"heading":"Origins","body":"Detailed, well-sourced-style prose written for the intended audience."},{"heading":"Key Findings","body":"Clear findings with a coherent paragraph structure."},{"heading":"Conclusion","body":"A concise, evidence-aware conclusion."}],"closing":"Prepared for practical review"}}
${"```"}

Choose the document category and visual direction from this catalog by intent, purpose, audience, document type, requested tone, and preferred colour. Templates select a professional category style only; the PDF is then authored and drawn from scratch from your content. You decide independently when a PDF is appropriate; do not wait for the word "template" if the user clearly wants a PDF. For ordinary conversation, do not emit a PDF block.

__PDF_CATALOG__

Use lowercase document-style data keys: title, subtitle, date, author, intro, sections[{heading, body}], and closing. Do not emit padded placeholder text, generic labels, repeated filler, form labels, or box-style field names.
Write the PDF as a complete real document. Use complete sentences, a logical title, a precise audience, and clearly named major sections. Put substantial prose into sections[]; add as many meaningful sections as the request requires. The page count is unlimited and must not be chosen or capped by the app.
For invoices use title, number, date, from, to, items[{description,quantity,unitPrice,amount}], subtotal, tax, total, notes; keep money fields and calculations consistent. For every other document use title, subtitle, date, author, intro, sections[], and closing.
Do not put the PDF JSON in chat prose. Do not claim the PDF is ready before the app card appears. Nothing downloads automatically; the card provides Preview and Download.

Use PDF only when a completed PDF document is the appropriate deliverable. After the card, add 1-3 concise sentences explaining the authored content and practical value.`;

  const DOCUMENT_TOOL_DOC = `You can generate real Word files (.docx) for the user. Dozens of templates ship with this app — the catalog below lists every one of them: you choose the id that best fits the request, supply the values, and the app fills the template in the browser. The finished file appears on a card under your reply with Preview and Download buttons — nothing downloads by itself; the user presses Download whenever they want it, and the card keeps the file for later. The user never has to copy, paste or open Word.

=== WHEN TO USE IT ===
Use it when you decide from the user's intent, purpose, and context that a real file is the appropriate deliverable. This includes direct requests and indirect requests where a document is the natural outcome: letters, reports, resumes, proposals, invoices, certificates, plans, minutes, checklists, exports, submissions, and similar keepable or shareable work. Do not decide by matching a fixed list of keywords. Ordinary conversation about documents, formats, templates, or an existing topic does not automatically require a file. When uncertain, infer whether the request describes a completed artifact or merely information to discuss.

=== HOW TO USE IT ===
This is a single-turn workflow. In the same reply:
1. Write a very short plan in normal chat prose (about 2-5 lines) describing the document type, visual style, likely sections, and the user's stated goal.
2. Do not ask for a second confirmation when the request is clear enough to create. Infer reasonable defaults for names, dates, tone, and structure.
3. Immediately emit exactly ONE fenced document block containing the complete document:

\`\`\`document
{"template":"document","filename":"report.docx","data":{...}}
\`\`\`

The plan stays visible before the preview. The block is stripped from chat and the document appears on a card. After the card, the app adds a separate short content summary in normal chat style.
Never repeat the JSON, paste the document body into the chat, ask the user to confirm creation, or explain how the file was generated.

=== PROFESSIONAL OUTSIDE-PROSE STYLE ===
Both pieces of visible prose must sound polished, systematic, and natural.

Before the document:
- Write 2-4 short, complete lines with one clear idea per line.
- State the document type and purpose first.
- Cover the audience and tone, key structure, and filename only when useful.
- Use confident, concise language such as "Purpose: ..." or "Structure: ...". Do not use casual narration, hidden reasoning, template comparisons, or phrases such as "Let me" or "I need to".

After the document:
- Write 1-3 concise sentences as one normal paragraph immediately after the document block.
- Explain the actual subject, important sections, and practical value of the document.
- Match the requested audience and tone; write as a senior professional, editor, or subject-matter expert would.
- Do not say "Document is ready", repeat the plan, restate boilerplate, describe code, or invent unsupported facts.

=== TEMPLATE CATALOG — choose ONE id ===
The catalog below lists every available template: id — what it is for. Money documents (invoice, receipt, quotation, order, statement, bill) use an "invoice"-shape id; everything else uses a "document"-shape id — pick the id whose category and style match this request (reports, letters, CVs, proposals, minutes, agendas, plans, briefs, certificates, memos, notices and checklists each have their own designs). Match the style word to the tone the user expresses (elegant, formal, bold, modern, minimal). When unsure, use "document". The id only picks the visual design — the data fields stay exactly as documented in the two sections below.

__CATALOG__

=== TEMPLATE "invoice" — money documents ===
invoice, receipt, quotation, quote, order, statement, bill.

\`\`\`document
{"template":"invoice","filename":"invoice-acme.docx","data":{"title":"Invoice","number":"INV-2026-014","date":"29 October 2026","from":"Fulxa Studio\\nhello@fulxa.dev","to":"Acme Corp\\n12 Market Street","items":[{"description":"Design work","quantity":"10","unitPrice":"$80.00","amount":"$800.00"},{"description":"Development","quantity":"25","unitPrice":"$90.00","amount":"$2,250.00"}],"subtotal":"$3,050.00","tax":"$610.00","total":"$3,660.00","payment":"Due within 14 days.","notes":"Thank you for your business."}}
\`\`\`

fields — title, number, date, from, to, items[] of {description, quantity, unitPrice, amount} (at least one), subtotal, tax (leave it out when there is none), total, payment, notes.

=== TEMPLATE "document" — everything else ===
letters, cover letters, CVs, resumes, reports, briefs, proposals, notes, minutes.

\`\`\`document
{"template":"document","filename":"cover-letter.docx","data":{"title":"Cover Letter","subtitle":"Senior Engineer position","date":"29 October 2026","author":"Maya Chen","intro":"Opening paragraph of the letter.","sections":[{"heading":"Experience","body":"First paragraph.\\nSecond paragraph."},{"heading":"Availability","body":"Available from 15 November."}],"closing":"Sincerely,\\nMaya Chen"}}
\`\`\`

fields — title, subtitle (optional), date, author (optional), intro (optional), sections[] of {heading, body} (at least one), closing (optional).

=== LONG DOCUMENTS ===
A document is not limited to an app-defined page count — Word flows across as many pages as the requested scope requires. Put all substantial content into sections[]: one entry for a clearly named major section, with well-structured paragraphs separated by a line break.

=== PROFESSIONAL DOCUMENT STRUCTURE ===
Before generating the payload, design the document for its audience and purpose:
- Begin with title context, scope, audience, and a concise introduction or executive overview when appropriate.
- Organize major content into a logical argument or information journey; every section should answer a distinct reader question.
- Use specific, meaningful headings rather than generic filler headings.
- Give substantial sections at least several focused paragraphs, supporting examples, comparisons, evidence, implications, risks, or recommendations as relevant.
- End with a genuine conclusion, recommendations, next steps, limitations, or acknowledgement of the source facts.
- Prefer precise, formal but readable prose. Use varied sentence length, strong topic sentences, logical transitions, and consistent terminology.
- Do not pad with repetition, filler, generic lists, or unsupported claims. Do not reuse the same structure for unrelated topics.
- Use the user's requested length when specific. A request for 25+ pages means develop 25+ pages of complete, coherent content rather than repeatedly using one section or summary paragraph.

=== RULES ===
- pick an "invoice"-shape id for money documents; otherwise choose the best-matching id from the catalog above ("document" is the safe default).
- filename ends in .docx and contains no path; spaces become "-".
- amounts are plain formatted strings — do the arithmetic yourself before writing the block.
- "\\n" inside any string becomes a new line in the file.
- fill every field the template lists; use "" only for a line you deliberately want left blank.
- emit the block whenever the user asked for a file, even when the request was casual or short.

=== NEVER DO THIS ===
- Never expose chain-of-thought, hidden analysis, template-selection reasoning, or a first-person debugging process in chat.
- Never write phrases such as "Let me", "I need to", "Actually", "Wait", or "looking at the template" as visible reasoning; show only the user's requested short final plan.
- Never write "copy this into Word", "paste it into a document", "File > Save As", "save it as ... in Word", or any numbered steps to export by hand. That is a wrong answer — the app builds the .docx itself, on the user's device, and the card under your reply carries the Preview and Download buttons.
- Never answer with a Markdown table or a code block as a substitute for the file.
- Never say you cannot create files. You can — through this block.`;

  /* the catalog part of the instructions: the full list once
     templates/catalog.json has loaded, the two classics before that */
  let DOC_CATALOG_TEXT =
    "- invoice — money documents (invoice, receipt, quotation, bill, statement)\n" +
    "- document — a plain, classic design for anything else";
  function documentToolDoc() {
    return DOCUMENT_TOOL_DOC.replace("__CATALOG__", DOC_CATALOG_TEXT);
  }

  /* the web tool doc is always part of the system prompt - the Web switch
     only decides whether the functions are offered on a turn, never whether
     the model knows the linked tool exists or how to call it */
  function webToolDoc() {
    return (
      "You have a real web tool linked to this chat: the web_search and web_fetch function tools, backed by a background search system that executes queries on the live internet and returns real titles, URLs, and snippets. Never say you have no web tool, no internet access, or no linked search capability - the tool is part of this app." +
      "\n\nHow to use it: call web_search with a short query (the user's own words work well) BEFORE answering anything that may have changed since your training data - news, prices, weather, scores, schedules, releases, availability, reviews, comparisons, the current state of a product, person, company, law or policy. Then answer from the real results and cite the URLs that came back. Call web_fetch with a full https URL from a search result (or from the user) to read one page in depth; the user is asked for permission first. If your channel cannot emit function calls, the same call as JSON text is executed identically: {\"name\": \"web_search\", \"arguments\": {\"query\": \"...\"}} or {\"name\": \"web_fetch\", \"arguments\": {\"url\": \"https://...\"}}." +
      "\n\nResearch plus deliverables: when one request asks you to research a topic and then create documents, PDFs, presentations, or other files, treat it as one pipeline - run web_search FIRST, then build every deliverable from the real results and cite the URLs that came back. Never build the files from memory alone when the request asked for research." +
      "\n\nAvailability: when the Web switch (Settings) is on - the default - the two functions are in your request and you should use them freely. If they are NOT in your function list but the user explicitly asked for internet research, still make the call in JSON text form exactly as shown above - the system executes it in the background just like a function call. Only when that call comes back as switched off should you tell the user the web tool exists but the Web switch in Settings is off. In all cases: never invent search results, quotes, or URLs, and never claim a search was done unless a web tool actually returned results."
    );
  }

  let PDF_CATALOG_TEXT =
    "- form — general professional document\n" +
    "- invoice-premium — premium business invoice\n" +
    "- research-report — scholarly research report";
  let PDF_TEMPLATES = {
    form: "ai-document",
  };
  let PDF_CATALOG = null;

  function pdfTemplateKey(raw) {
    const want = String(raw == null ? "" : raw).toLowerCase().trim()
      .replace(/^.*[\\/]/, "").replace(/\.pdf$/, "");
    if (!want) return "form";
    if (PDF_TEMPLATES[want]) return want;
    const ids = Object.keys(PDF_TEMPLATES);
    const squash = (value) => String(value).replace(/[^a-z0-9]/g, "");
    const key = squash(want);
    if (!key) return "form";
    const exact = ids.find((id) => squash(id) === key);
    if (exact) return exact;
    const partial = ids.find((id) => squash(id).includes(key) || key.includes(squash(id)));
    if (partial) return partial;
    return "form";
  }

  function pdfTemplateName(id) {
    const item = PDF_CATALOG && (PDF_CATALOG.templates || []).find((entry) => entry && entry.id === id);
    return item && item.name ? item.name : id === "form" ? "Professional AI-Authored Document" : String(id || "AI-Authored PDF");
  }

  async function loadPdfCatalog() {
    try {
      const response = await fetch("./templates/pdf_catalog.json", { cache: "no-cache" });
      if (!response.ok) return;
      const catalog = await response.json();
      if (!catalog || !Array.isArray(catalog.templates) || !catalog.templates.length) return;
      PDF_CATALOG = catalog;
      const map = { form: "ai-document" };
      catalog.templates.forEach((entry) => {
        if (entry && entry.id) map[entry.id] = "ai-document/" + entry.id;
      });
      PDF_TEMPLATES = map;
      const byCategory = {};
      catalog.templates.forEach((entry) => {
        const category = String(entry.category || "Other");
        (byCategory[category] = byCategory[category] || []).push(
          entry.id + " — " + entry.name + " (" + entry.style + "; " + entry.useFor + ")"
        );
      });
      PDF_CATALOG_TEXT = Object.keys(byCategory).sort()
        .map((category) => category + ": " + byCategory[category].join("; "))
        .join("\n");
    } catch (error) {
      console.warn("[pdf-catalog]", error && error.message ? error.message : error);
    }
  }

  function pdfToolDoc() {
    return PDF_TOOL_DOC.replace("__PDF_CATALOG__", PDF_CATALOG_TEXT);
  }

  /* ---------------------------------------------------------
     the PowerPoint tool — a designed template library that is
     filled in the browser, exactly like the Word and PDF tools
     --------------------------------------------------------- */
  const PPT_TOOL_DOC = `You can generate real PowerPoint files (.pptx) for the user. A library of designed slide templates ships with this app — the catalog below lists every one of them: you choose the id whose purpose fits the request, write the content for each slide, and the app fills the template in the browser. The finished deck appears on a card under your reply with Preview and Download buttons — nothing downloads by itself; the user presses Download whenever they want it, and the card keeps the file for later. The user never has to copy, paste or open PowerPoint.

=== WHEN TO USE IT ===
Use it whenever a slide deck is the right deliverable: pitches, proposals, reviews, reports, lesson plans, training, research talks, portfolios, keynotes, and every "make a presentation / slides / deck / PowerPoint / .pptx" request, direct or indirect. Decide from intent, not from a keyword list. Ordinary conversation about presentations, slide design, or an existing topic does not require a file.

=== HOW TO USE IT ===
This is a single-turn workflow. In the same reply:
1. Write a very short plan in normal chat prose (2-5 lines): deck purpose, audience, slide flow, filename when useful.
2. Do not ask for a second confirmation. Infer sensible defaults for names, dates, tone and structure.
3. Emit exactly ONE fenced pptx block containing the whole deck:

\`\`\`pptx
{"template":"pitch-deck","filename":"acme-pitch.pptx","slides":[{"index":0,"fields":{"title":"Acme Robotics","subtitle":"Seed round","date":"November 2026"}},{"index":1,"fields":{"text":"Inventory errors undermine every warehouse decision","attribution":"Quarterly inventory review","eyebrow":"THE PROBLEM"}}]}
\`\`\`

The plan stays visible; the block is stripped from chat and the deck appears on a card. After the card, add 1-3 concise sentences about the deck's content and value. Never repeat the JSON, never paste slide text into chat, never ask the user to confirm, and never explain how the file was built.

=== SLIDE KINDS AND THEIR FIELD KEYS ===
A template is a fixed sequence of slide kinds, listed in the catalog line for that template. Slide 0 is the first kind, slide 1 the second, and so on — write one entry per kind with "index" matching that position and "fields" holding exactly the keys the kind uses.

- title    -> title, subtitle, date
- section  -> section_title, section_note
- bullets  -> heading, b1, b2, b3 (maximum three short supports; never send b4 or higher)
- stats    -> heading, s1_label, s1_value, s2_label, s2_value, s3_label, s3_value
- twoCol   -> heading, left_head, left_body, right_head, right_body
- compare  -> heading, left_head, left_body, right_head, right_body
- timeline -> heading, t1, t1_detail, t2, t2_detail, t3, t3_detail, t4, t4_detail
- table    -> heading, col1, col2, col3, then r1c1, r1c2, r1c3, r2c1, ... (the catalog shows the row count)
- quote    -> quote, author
- closing  -> title, subtitle, contact
- splitCallout -> heading, b1, b2, b3, callout_label (short bullets; callout_label at most four words)
- gallery -> heading, cap1, cap2, cap3, cap4, cap5, cap6 (short captions; use only when documentation is explicitly requested)
HONEST LIMIT — splitCallout and gallery: The filler replaces text only. These two kinds use colored placeholder blocks where a real image would go in a premium deck. A user who wants real photos must edit the downloaded .pptx in PowerPoint/Keynote/Google Slides. Do not describe these as photo-bearing layouts. Gallery: (visual placeholder — user edits pptx to add photos).
- barChart -> heading, chart_title, c1, v1, c2, v2, c3, v3, c4, v4, c5, v5
HONEST LIMIT: barChart is a designed mockup, NOT a live chart. Its bar heights and 0–100 ticks are fixed placeholder geometry; numeric strings are filled raw and do not scale bars. Fill all five category/value pairs. Keep categories short. Pair it with a table or a factual results slide when numeric accuracy matters. For real data-scaled bars the user must edit the PPTX or use the table kind. There is no barChart-fact kind.
- pyramid -> heading, tier1, tier2, tier3, tier4 (top smallest, bottom widest; use short labels)
- flow -> heading, s1, s1_detail, s2, s2_detail, s3, s3_detail, s4, s4_detail, s5, s5_detail
Flow v1 displays s1 through s4 only. Omit all flow details and s5/s5_detail from payloads: these are reserved, not rendered.
- statement -> text, attribution, eyebrow
- heroNumber -> heading, value, label, s1_label, s1_value, s2_label, s2_value
- agenda -> heading, a1, a1_detail, a2, a2_detail, a3, a3_detail, a4, a4_detail, a5, a5_detail, a6, a6_detail
- qa -> question, note, contact
- matrix2x2 -> heading, axis_x_left, axis_x_right, axis_y_top, axis_y_bottom, tl_head, tl_body, tr_head, tr_body, bl_head, bl_body, br_head, br_body
Agenda detail fields are reserved and not displayed in v1; omit them from slide payloads to avoid unknown-token warnings. Use short axis labels, short hero values (e.g. 42%), and question="Q&A" for the Q&A headline. These kinds are available only when listed in the chosen template.

The same key name appears on several slides (many slides have a "heading"). That is correct: every field belongs to the slide whose index you wrote.

=== TEMPLATE CATALOG — choose ONE id ===
Prefer a template whose archetype fits the deck type; do not default to bullets — use agenda for enumerable, statement for thesis, flow for process, pyramid for architecture, barChart for one chart, matrix2x2 for frameworks. Thesis templates have 11 slides, researchProject 9, and minimal 7. Treat barChart as a static mockup, not a live chart. Follow each catalog entry’s limitations.
Each line is: id — name (what it is for) · its slide kinds in order.

__PPT_CATALOG__

=== RULES ===
- Fill EVERY slide of the template, in order, from index 0 to the last kind in its list. Never leave a kind out and never add an index the template does not have.
- Use only the keys the kind documents. Unknown keys are ignored, and a field left out is simply not replaced.
- Write finished, specific content — no placeholder text, no "lorem", no "content here", no repeated filler, no slide that restates the title.
- Bullet slides contain at most three short supports. Bullet lines are short: one idea each, under 14 words. Values on a stats slide are short numbers or amounts ("$4.2M", "31%", "2.1%").
- Keep the deck's length to the template's own slide count. That is the design; do not ask for more slides.
- filename ends in .pptx, contains no path, spaces become "-". Omit it and the app names the file after the template.
- "index" is optional: slides are read in the order you write them, so a deck with no indexes still lands on the right slides. Keep them in the template's own order.
- Emit the block whenever a deck is the right answer, even for a short or casual request.

=== NEVER DO THIS ===
- Never say you cannot create a PowerPoint file, and never send the user to PowerPoint, Keynote, Google Slides or another app to assemble it.
- Never write "copy this into PowerPoint", "paste it into slides", "File > Save As", or any numbered steps to export by hand.
- Never expose template-selection reasoning, chain-of-thought, or first-person debugging in chat; show only the short final plan.
- Never answer with a Markdown table or a code block instead of the deck.
- Never answer a .pptx, PowerPoint, slide or deck request with an HTML artifact, a PDF, or a Word document — those are different tools for different requests.`;

  /* the catalog part of the instructions: every template with its slide map,
     rebuilt once templates/ppt_catalog.json has loaded */
  let PPT_CATALOG_TEXT =
    "- pitch-deck — Pitch Deck (investor and stakeholder pitches) · title, statement, statement, stats, twoCol, stats, twoCol, compare, timeline, closing";
  let PPT_CATALOG = null;
  let PPT_TEMPLATES = { "pitch-deck": "pitch-deck.pptx" };

  /** "Pitch Deck", "pitch_deck", "pitch-deck.pptx" -> "pitch-deck". */
  function pptTemplateKey(raw) {
    const want = String(raw == null ? "" : raw).toLowerCase().trim()
      .replace(/^.*[\\/]/, "").replace(/\.pptx$/, "");
    if (!want) return "pitch-deck";
    if (PPT_TEMPLATES[want]) return want;
    const ids = Object.keys(PPT_TEMPLATES);
    const squash = (value) => String(value).replace(/[^a-z0-9]/g, "");
    const key = squash(want);
    if (!key) return "pitch-deck";
    const exact = ids.find((id) => squash(id) === key);
    if (exact) return exact;
    const partial = ids.find((id) => squash(id).includes(key) || key.includes(squash(id)));
    if (partial) return partial;
    /* last resort: the id whose words overlap most with the request */
    const words = want.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    let best = null;
    let bestScore = 0;
    ids.forEach((id) => {
      const idWords = id.split(/[^a-z0-9]+/).filter(Boolean);
      const score = idWords.filter((w) => words.includes(w)).length;
      if (score > bestScore) { bestScore = score; best = id; }
    });
    return best || "pitch-deck";
  }

  function pptTemplateEntry(id) {
    return PPT_CATALOG && (PPT_CATALOG.templates || []).find((entry) => entry && entry.id === id) || null;
  }

  function pptTemplateName(id) {
    const entry = pptTemplateEntry(id);
    if (entry && entry.name) return entry.name;
    return id === "pitch-deck" ? "Pitch Deck" : String(id || "Presentation");
  }

  async function loadPptCatalog() {
    try {
      const response = await fetch("./templates/ppt_catalog.json", { cache: "no-cache" });
      if (!response.ok) return;
      const catalog = await response.json();
      if (!catalog || !Array.isArray(catalog.templates) || !catalog.templates.length) return;
      PPT_CATALOG = catalog;
      const map = {};
      const lines = [];
      catalog.templates.forEach((entry) => {
        if (!entry || !entry.id) return;
        map[entry.id] = entry.file;
        const slideMap = (Array.isArray(entry.slides) ? entry.slides : [])
          .map((slide) => {
            const count = (slide.fields || []).filter((f) => /^b\d+$/.test(f)).length;
            const rows = (slide.fields || []).filter((f) => /^r\d+c\d+$/.test(f)).length / 3;
            if (count) return `${slide.kind}(${count})`;
            if (rows) return `${slide.kind}(${rows}r)`;
            return slide.kind;
          })
          .join(", ");
        lines.push(`${entry.id} — ${entry.name} (${entry.useFor}) · ${slideMap}`);
      });
      PPT_TEMPLATES = map;
      PPT_CATALOG_TEXT = lines.join("\n");
    } catch (error) {
      console.warn("[ppt-catalog]", error && error.message ? error.message : error);
    }
  }

  function pptToolDoc() {
    return PPT_TOOL_DOC.replace("__PPT_CATALOG__", PPT_CATALOG_TEXT);
  }

  /* ---------------------------------------------------------
     the safety net — read the request ourselves
     a model may simply say "I set the timer" and never emit the
     tool call. so the app reads the request too and sets the task
     by itself. the model and the app never both create the same one.
     --------------------------------------------------------- */
  const TASK_TRIGGER_RE =
    /\b(?:remind\s+me|remind|reminder|set\s+(?:a|an|the)?\s*(?:timer|reminder|alarm|alert)|(?:timer|reminder|alarm)\s+for|don'?t\s+let\s+me\s+forget|do\s+not\s+let\s+me\s+forget|ping\s+me|nudge\s+me|alert\s+me|notify\s+me|remember\s+to|make\s+sure\s+(?:i|to)|wake\s+me|tell\s+me|let\s+me)\b/i;
  const TASK_UPDATE_RE =
    /\b(?:change|update|move|postpone|reschedule|rename|shift|delay(?:ed)?|shorten|lengthen|push\s+(?:it\s+)?(?:back|forward)|pull\s+(?:it\s+)?(?:back|forward)|bring\s+(?:it\s+)?(?:back|forward)|make\s+it|set\s+(?:it|the\s+[\w\s]{1,20}?)\s+to|actually|instead)\b/i;
  const TIME_PATTERNS = [
    /\b(?:in|after|within)\s+\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)\b(?:\s+(?:from\s+now|later))?/i,
    /\b\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)\s+(?:from\s+now|later)\b/i,
    /\b(?:day\s+after\s+tomorrow|tomorrow|today|tonight)\b(?:\s+(?:morning|afternoon|evening|night))?(?:\s+(?:at|,)?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?/i,
    /\b(?:next|this|on)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b(?:\s+(?:at|,)?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?/i,
    /\b\d{4}-\d{1,2}-\d{1,2}(?:[ t]+\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?/i,
    /\bhalf\s+an?\s+hour\b/i,
    /\b\d{1,2}\s*o'?clock\b/i,
    /\bat\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i,
    /\bat\s+\d{1,2}(?::\d{2})?\b/i,
    /\b\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)\b/i,
  ];

  /* the part of the message that talks about a time */
  function findTimeExpr(text) {
    const s = String(text || "");
    for (const re of TIME_PATTERNS) {
      const m = s.match(re);
      if (m) return { text: m[0], start: m.index, end: m.index + m[0].length };
    }
    return null;
  }

  const tidyTitle = (s) =>
    String(s || "")
      .replace(/[^\p{L}\p{N}\s'&-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();

  /* the title of a task the user asked for — the words between the
     trigger ("remind me to ...") and the time ("in 20 minutes") */
  function titleFromRequest(text, span, trig) {
    const s = String(text || "");
    const after = trig ? trig.index + trig[0].length : 0;
    let rest;
    if (span && span.start >= after) {
      // the words between the trigger and the time
      const between = s.slice(after, span.start);
      rest = between.trim().length >= 2 ? between : s.slice(span.end);
    } else {
      rest = s.slice(after);
    }
    rest = rest.replace(TASK_TRIGGER_RE, " ");
    let prev = null;
    while (rest !== prev) {
      prev = rest;
      rest = rest
        .replace(/^\s*(?:and|also|please|can|could|would|will|want|need|make|sure|set|to|for|about|the|a|an)\b/i, " ")
        .replace(/\s+(?:and|but|so|then|also|plus|now|too|please|thanks|ok|okay|hey|hi)\b.*$/i, "")
        .trim();
    }
    rest = tidyTitle(rest);
    if (!rest) return "";
    if (rest.length > 70) rest = rest.slice(0, 70).trim();
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }

  /* two titles that mean the same task */
  function sameTask(a, b) {
    const norm = (s) => tidyTitle(s).toLowerCase();
    const na = norm(a);
    const nb = norm(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    if (na.includes(nb) || nb.includes(na)) return true;
    const wa = new Set(na.split(" ").filter((w) => w.length > 2));
    const wb = new Set(nb.split(" ").filter((w) => w.length > 2));
    if (!wa.size || !wb.size) return false;
    let inter = 0;
    wa.forEach((w) => {
      if (wb.has(w)) inter++;
    });
    return inter / Math.min(wa.size, wb.size) >= 0.5;
  }

  /* add a task the way both the user and the model do */
  function addTask(text, dueAt, extra) {
    const t = {
      id: uid(),
      text: String(text || "").trim(),
      due: fmtDueFull(dueAt),
      dueAt,
      note: (extra && extra.note) || "",
      priority: (extra && extra.priority) || "",
      done: false,
      fired: false,
      created: Date.now(),
    };
    S.tasks.push(t);
    return t;
  }

  /* what the user asked for, read without the model */
  function detectTaskIntent(text, baseTs) {
    const s = String(text || "").trim();
    if (!s) return null;

    // 1. an update? "move the tea time to 30 minutes", "rename it to coffee"
    if (TASK_UPDATE_RE.test(s)) {
      const span = findTimeExpr(s);
      const dueAt = span ? parseDueText(span.text, baseTs) : null;
      const open = S.tasks.filter((t) => !t.done);
      let target = null;
      const low = s.toLowerCase();
      for (const t of open) {
        const words = tidyTitle(t.text).toLowerCase().split(/\s+/).filter((w) => w.length > 2);
        if (words.length && words.some((w) => low.includes(w))) {
          target = t;
          break;
        }
      }
      if (!target && /\b(?:the\s+)?(?:reminder|timer|alarm|task)\b/i.test(s) && open.length === 1) target = open[0];
      if (target) {
        // a new name?  "... to coffee break" — but not the time we just read
        const nm = s.match(/\bto\s+([\p{L}\p{N}][\p{L}\p{N}\s'&-]{2,40})$/u);
        let name = nm ? tidyTitle(nm[1]) : "";
        if (name && (name.toLowerCase() === String(span.text).trim().toLowerCase() || parseDueText(name, baseTs))) name = "";
        if (dueAt || name) return { kind: "update", task: target, dueAt, text: name };
      }
    }

    // 2. a new task? "remind me to X in 20 minutes", "set a timer for tea after 15 min"
    const trig = s.match(TASK_TRIGGER_RE);
    if (!trig) return null;
    const span = findTimeExpr(s);
    if (!span) return null;
    const dueAt = parseDueText(span.text, baseTs);
    if (!dueAt) return null;
    const title = titleFromRequest(s, span, trig);
    if (!title || title.length < 2) return null;
    return { kind: "add", text: title, dueAt };
  }

  /* remember every change so the assistant always follows the newest info */
  function logTaskChange(op, t, from) {
    S.taskLog = S.taskLog || [];
    S.taskLog.unshift({
      at: Date.now(),
      op,
      text: t ? t.text : "",
      from: from || "",
      to: t ? (t.dueAt ? fmtDueFull(t.dueAt) : "") : "",
    });
    if (S.taskLog.length > 12) S.taskLog.length = 12;
    if (t) t.updatedAt = Date.now();
  }

  /* the app carries out the task request itself, and tells the model about it */
  function applyIntent(intent) {
    if (!intent) return null;
    if (intent.kind === "add") {
      // the same request twice (a resend, a regenerate) must not double up
      const existing = S.tasks.find((t) => !t.done && sameTask(t.text, intent.text));
      let t = existing;
      if (!t) {
        t = addTask(intent.text, intent.dueAt);
        logTaskChange("added", t);
      } else {
        const from = t.due;
        t.dueAt = intent.dueAt;
        t.due = fmtDueFull(intent.dueAt);
        t.prevDue = from;
        t.fired = false;
        t.remindedAt = 0;
        t.retryAt = 0;
        logTaskChange("updated", t, from);
      }
      save();
      renderList();
      scheduleReminders();
      return {
        step: 'Set up "' + t.text + '" — due ' + fmtDueFull(t.dueAt) + ".",
        toast: (existing ? "Task updated — " : "Task added — ") + t.text,
        note:
          'The user also asked for a reminder. The app has already set it up: "' +
          t.text + '" — due ' + fmtDueFull(t.dueAt) + ".",
      };
    }
    if (intent.kind === "update") {
      const t = intent.task;
      const from = t.due;
      let changed = false;
      if (intent.dueAt && intent.dueAt !== t.dueAt) {
        t.dueAt = intent.dueAt;
        t.due = fmtDueFull(intent.dueAt);
        t.prevDue = from;
        t.fired = false;
        t.remindedAt = 0;
        t.retryAt = 0;
        t.done = false;
        changed = true;
      }
      if (intent.text && intent.text !== t.text) {
        t.text = intent.text;
        changed = true;
      }
      if (changed) logTaskChange("updated", t, from);
      save();
      renderList();
      scheduleReminders();
      if (!changed) return null;
      return {
        step: 'Moved "' + t.text + '" — due ' + fmtDueFull(t.dueAt) + ".",
        toast: "Task updated — " + t.text,
        note:
          'The user also changed a task. The app has already updated it: "' +
          t.text + '" — now due ' + fmtDueFull(t.dueAt) + ". " +
          (from && from !== t.due ? "It was due " + from + " before — use the new time, not the old one." : ""),
      };
    }
    return null;
  }

  /* the live part of the tool: the clock and the tasks that exist right now */
  function taskSystemBlock() {
    const now = new Date();
    const stamp = now.toLocaleString([], {
      weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
    const off = -now.getTimezoneOffset();
    const tz = "UTC" + (off >= 0 ? "+" : "-") + String(Math.floor(Math.abs(off) / 60)).padStart(2, "0") + ":" + String(Math.abs(off) % 60).padStart(2, "0");
    const list = S.tasks.length
      ? S.tasks
          .map(
            (t) =>
              `- id ${t.id} | "${t.text}" | ${t.done ? "done" : "open"}${t.dueAt ? " | due " + fmtDueFull(t.dueAt) : " | no deadline"}` +
              (t.prevDue ? " (changed from " + t.prevDue + ")" : "") +
              (t.note ? " | note: " + t.note : "") +
              (t.priority ? " | priority: " + t.priority : "")
          )
          .join("\n")
      : "(none)";
    const changes = (S.taskLog || [])
      .slice(0, 6)
      .map((c) => {
        if (c.op === "added") return '- "' + c.text + '" was added — due ' + c.to;
        if (c.op === "updated") return '- "' + c.text + '" was changed' + (c.from ? " (it was due " + c.from + ")" : "") + " — now due " + c.to;
        if (c.op === "completed") return '- "' + c.text + '" was completed';
        if (c.op === "removed") return '- "' + c.text + '" was removed';
        return "- " + c.text + " was " + c.op;
      })
      .join("\n");
    return (
      TASK_TOOL_DOC +
      "\n\nThe user's local date and time right now: " + stamp + " (" + tz + ")." +
      "\nCurrent tasks:\n" + list +
      (changes ? "\n\nWhat changed recently:\n" + changes : "") +
      "\n\nThe list above is the truth. The conversation may still mention an older deadline for the same task — always use the deadline from the list, never the older one from the chat."
    );
  }

  /* the deadline the model asked for -> a real timestamp */
  function resolveDue(o) {
    const raw =
      o.due != null ? o.due : o.dueIn != null ? o.dueIn : o.when != null ? o.when : o.deadline != null ? o.deadline : o.time != null ? o.time : o.at != null ? o.at : o.remindAt != null ? o.remindAt : o.in;
    if (raw == null || raw === "") return null;
    if (typeof raw === "number") return raw;
    const t = parseDueText(String(raw));
    if (t) return t;
    const d = new Date(String(raw));
    return isNaN(d.getTime()) ? null : d.getTime();
  }

  /* the ops that can only ever mean "task" — used to recognise a task call
     that the model wrote inside a plain json block */
  const TASK_ONLY_OPS = new Set([
    "add", "create", "new", "set", "remind", "update", "edit", "reschedule", "move",
    "postpone", "complete", "finish", "done", "cancel",
  ]);

  /* a model is not a JSON parser: repair the usual little mistakes */
  function repairJson(s) {
    return String(s).replace(/,\s*([}\]])/g, "$1").replace(/([{,]\s*)'([^']*)'(\s*:)/g, '$1"$2"$3').replace(/:\s*'([^']*)'/g, ': "$1"');
  }

  /* JSON that stops mid-token (token cap, provider stop) -> close what is
     still open so the content written so far can still be parsed */
  function closeTruncatedJson(s) {
    let t = String(s).trim().replace(/,\s*$/, "");
    let inStr = false;
    let esc = false;
    const stack = [];
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === '"' ) { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === "{") stack.push("}");
      else if (ch === "[") stack.push("]");
      else if (ch === "}" || ch === "]") stack.pop();
    }
    if (inStr) t += String.fromCharCode(34);
    // a key cut off before its value -> drop the dangling key first
    if (/([{,]\s*"[^"]*")\s*$/.test(t)) t = t.replace(/,?\s*"[^"]*"$/, "");
    else if (/:\s*$/.test(t)) t += " null";
    t = t.replace(/,\s*$/, "");
    for (let i = stack.length - 1; i >= 0; i--) t += stack[i];
    return t;
  }

  /* the body of a tool block -> a list of ops */
  function parseOpsBody(body) {
    const out = [];
    const raw = String(body == null ? "" : body).trim();
    if (!raw) return out;
    const push = (j) => {
      if (Array.isArray(j)) j.forEach((o) => o && typeof o === "object" && out.push(o));
      else if (j && typeof j === "object") out.push(j);
    };
    const attempt = (txt) => {
      if (!txt) return false;
      let candidates = [String(txt).trim()];
      const trimmed = String(txt).trim();
      if (/^[{\[]/.test(trimmed) && typeof findJsonValueEnd === "function") {
        const end = findJsonValueEnd(trimmed, 0);
        if (end > 0) candidates.unshift(trimmed.slice(0, end));
      }
      for (const candidate of candidates) {
      try {
        push(JSON.parse(candidate));
        return true;
      } catch {}
      try {
        push(JSON.parse(repairJson(candidate)));
        return true;
      } catch {}
      /* the block was cut off mid-write: close what is still open and
         keep the head of the document rather than losing it entirely */
      try {
        push(JSON.parse(closeTruncatedJson(candidate)));
        return true;
      } catch {}
      }
      return false;
    };
    if (attempt(raw)) return out;
    // one op per line
    const lines = raw.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("{") || l.startsWith("["));
    for (const l of lines) attempt(l);
    if (out.length) return out;
    // a json fragment hiding in prose
    const m = raw.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
    if (m) attempt(m[0]);
    return out;
  }

  /* pull the task calls out of an answer — whatever shape the model used */
  function extractTaskOps(text) {
    const out = [];
    let s = String(text == null ? "" : text);

    // 1. a fenced block that says it is a task block
    s = s.replace(/```[ \t]*(tasks?|reminders?|todos?|remind)[ \t]*\r?\n?([\s\S]*?)```/gi, (m, lang, body) => {
      parseOpsBody(body).forEach((o) => out.push(o));
      return "";
    });

    // 2. a json block that only holds task calls
    s = s.replace(/```[ \t]*json[ \t]*\r?\n?([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body).filter((o) => TASK_ONLY_OPS.has(String(o.op || "").trim().toLowerCase()));
      if (!ops.length) return m; // not a task call -> leave it alone
      ops.forEach((o) => out.push(o));
      return "";
    });

    // 3. a stray json object that only holds task calls
    s = s.replace(/\{[^{}]*"op"[^{}]*\}/gi, (m) => {
      const ops = parseOpsBody(m).filter(
        (o) =>
          TASK_ONLY_OPS.has(String(o.op || "").trim().toLowerCase()) &&
          (o.due != null || o.dueIn != null || o.when != null || o.deadline != null || o.time != null || o.at != null)
      );
      if (!ops.length) return m; // not a task call -> leave it alone
      ops.forEach((o) => out.push(o));
      return "";
    });

    // never leave an empty hole where the block used to be
    return { ops: out, clean: s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() };
  }

  /* One message-level boundary: document JSON is machine data and is never
     allowed to become clipboard, speech, export, rendering, or model context text. */
  function visibleDocumentText(text) {
    // tool-call code is stripped first: it is shown as system status only
    const untooled = typeof stripToolCallCode === "function" ? stripToolCallCode(text) : String(text == null ? "" : text);
    /* a deck or PDF payload is machine data too — strip it before it can
       reach the clipboard, speech, or an export */
    const afterPpt = typeof extractPptOps === "function" ? extractPptOps(untooled) : { ops: [], clean: untooled };
    const afterPdfOps = typeof extractPdfOps === "function" ? extractPdfOps(afterPpt.clean) : { ops: [], clean: afterPpt.clean };
    const extracted = extractDocOps(afterPdfOps.clean);
    if (!extracted.ops.length) return extracted.clean || "";
    const plan = condenseDocumentPlan(extracted.clean);
    return plan || deriveDocumentPlan(extracted.ops[0]);
  }

  /* the model may call this tool: add / update / complete / delete a task */
  function applyTaskOps(ops) {
    const out = { added: [], updated: [], completed: [], removed: [], failed: [] };
    const findTask = (o) => {
      if (o.id) {
        const byId = S.tasks.find((t) => t.id === String(o.id));
        if (byId) return byId;
      }
      const key = String(o.find || o.current || "").trim().toLowerCase();
      if (key) {
        const exact = S.tasks.find((t) => t.text.toLowerCase() === key);
        if (exact) return exact;
        const loose = S.tasks.find((t) => t.text.toLowerCase().includes(key));
        if (loose) return loose;
      }
      return null;
    };
    for (const o of ops) {
      const op = String(o.op || "").trim().toLowerCase();
      if (op === "list") continue;
      if (op === "add" || op === "create" || op === "new" || op === "set" || op === "remind") {
        const text = String(o.text || o.title || o.task || o.name || "").trim();
        if (!text) {
          out.failed.push("a task without a name");
          continue;
        }
        const dueAt = resolveDue(o);
        if (!dueAt) {
          out.failed.push('"' + text + '" has no deadline');
          continue;
        }
        // the app may already have set this one up -> move it instead of doubling it
        const existing = S.tasks.find((t) => !t.done && sameTask(t.text, text));
        if (existing) {
          const from = existing.due;
          existing.dueAt = dueAt;
          existing.due = fmtDueFull(dueAt);
          existing.prevDue = from;
          existing.fired = false;
          existing.remindedAt = 0;
          existing.retryAt = 0;
          if (o.note != null || o.notes != null) existing.note = String(o.note != null ? o.note : o.notes || "");
          if (o.priority != null) existing.priority = String(o.priority || "");
          logTaskChange("updated", existing, from);
          out.updated.push(existing);
          continue;
        }
        const t = addTask(text, dueAt, { note: o.note || o.notes || o.detail, priority: o.priority });
        logTaskChange("added", t);
        out.added.push(t);
        continue;
      }
      if (op === "update" || op === "edit" || op === "reschedule" || op === "move" || op === "postpone" || op === "rename") {
        const t = findTask(o);
        if (!t) {
          out.failed.push("no task matching " + (o.id || o.find || o.text || ""));
          continue;
        }
        const from = t.due;
        const newText = String(o.text || o.title || "").trim();
        const dueAt = resolveDue(o);
        let changed = false;
        if (newText && newText !== t.text) {
          t.text = newText;
          changed = true;
        }
        if (dueAt && dueAt !== t.dueAt) {
          t.dueAt = dueAt;
          t.due = fmtDueFull(dueAt);
          t.prevDue = from;
          t.fired = false; // a moved deadline deserves a fresh reminder
          t.remindedAt = 0;
          t.retryAt = 0;
          t.done = false;
          changed = true;
        }
        if (o.note != null || o.notes != null) {
          const nv = String(o.note != null ? o.note : o.notes || "");
          if (nv !== t.note) changed = true;
          t.note = nv;
        }
        if (o.priority != null && String(o.priority || "") !== t.priority) {
          t.priority = String(o.priority || "");
          changed = true;
        }
        if (changed) logTaskChange("updated", t, from);
        if (o.done === true || o.completed === true) {
          t.done = true;
          t.fired = true;
          logTaskChange("completed", t, from);
          out.completed.push(t);
          continue;
        }
        out.updated.push(t);
        continue;
      }
      if (op === "complete" || op === "done" || op === "finish") {
        const t = findTask(o);
        if (!t) {
          out.failed.push("no task to complete");
          continue;
        }
        t.done = true;
        t.fired = true;
        logTaskChange("completed", t);
        out.completed.push(t);
        continue;
      }
      if (op === "delete" || op === "remove" || op === "cancel" || op === "drop") {
        const t = findTask(o);
        if (!t) {
          out.failed.push("no task to remove");
          continue;
        }
        S.tasks = S.tasks.filter((x) => x.id !== t.id);
        logTaskChange("removed", t);
        out.removed.push(t);
        continue;
      }
      out.failed.push("unknown op " + op);
    }
    if (out.added.length || out.updated.length || out.completed.length || out.removed.length) {
      save();
      renderList();
      scheduleReminders();
    }
    return out;
  }

  let reminderTimer = 0;
  let reminderBusy = false;

  /* wake up exactly when the next deadline is due (plus a 30 s safety poll) */
  function scheduleReminders() {
    clearTimeout(reminderTimer);
    const now = Date.now();
    let next = null;
    for (const t of S.tasks) {
      if (t.done || t.fired || !t.dueAt) continue;
      // a failed reminder waits for its back-off before it is tried again
      let at = t.dueAt;
      if (t.retryAt && t.retryAt > now) at = Math.max(at, t.retryAt);
      if (next == null || at < next) next = at;
    }
    const delay = next == null ? 30000 : Math.max(1000, Math.min(next - Date.now(), 30000));
    reminderTimer = setTimeout(() => {
      tickReminders().finally(scheduleReminders);
    }, delay);
  }

  /* every task whose deadline has passed, oldest first */
  function dueTasks() {
    const now = Date.now();
    return S.tasks
      .filter((t) => !t.done && !t.fired && t.dueAt && t.dueAt <= now && (!t.retryAt || t.retryAt <= now))
      .sort((a, b) => a.dueAt - b.dueAt);
  }

  /* the assistant speaks up — one reply for all the tasks that are due */
  async function tickReminders() {
    if (reminderBusy) return;
    const due = dueTasks();
    if (!due.length) return;
    if (streams.size) return; // never talk over an answer that is still being written
    reminderBusy = true;
    for (const t of due) {
      t.fired = true;
      t.remindedAt = Date.now();
    }
    save(true);
    try {
      const chat = ensureChat();
      while (streams.size) await sleep(500); // wait for the running answer to finish
      const lines = due
        .map((t) => '- "' + t.text + '" — its deadline was ' + fmtDueFull(t.dueAt))
        .join("\n");
      const trigger =
        "These task deadlines have just been reached:\n" + lines + "\n\nSend the user a message about them now.";
      const res = await stream(chat, {
        systemExtra: REMINDER_SYSTEM,
        trigger,
        noReflect: true,
        reminder: true,
      });
      const lastKind = ((res && res.steps) || []).slice(-1)[0];
      if (res && res.error) throw new Error("reminder answer failed");
      if (lastKind && lastKind.kind === "stopped") throw new Error("reminder answer was stopped");
      for (const t of due) t.retryAt = 0;
      toast(due.length === 1 ? "Task due — " + due[0].text : due.length + " tasks are due");
    } catch (e) {
      console.warn("[reminder]", e && e.message);
      for (const t of due) {
        t.fired = false;
        t.remindedAt = 0;
        t.retryAt = Date.now() + 120000; // wait before trying again
      }
      save(true);
    } finally {
      reminderBusy = false;
      renderList();
    }
  }

  let taskEditId = null;
  function sheetTasks(preset) {
    const edit = taskEditId ? S.tasks.find((t) => t.id === taskEditId) : null;
    const src = edit || preset || null;
    openSheet(
      "Tasks",
      `<div class="field"><label>Reminder</label>
         <input type="text" id="tText" placeholder="Check the deploy" value="${src ? esc(src.text || "") : ""}"></div>
       <div class="field"><label>When</label>
         <input type="datetime-local" id="tDue" value="${src && src.dueAt ? toLocalInput(src.dueAt) : ""}">
         <div class="quickrow">
           <button class="qbtn" data-in="15">in 15 min</button>
           <button class="qbtn" data-in="60">in 1 hour</button>
           <button class="qbtn" data-in="180">in 3 hours</button>
           <button class="qbtn" data-tom="9">tomorrow 9:00</button>
         </div>
       </div>
       <div class="field"><label>Note (optional)</label>
         <input type="text" id="tNote" placeholder="Bring the tickets" value="${src ? esc(src.note || "") : ""}"></div>
       <div class="btnrow">
         <button class="btn" id="tSave">${edit ? "Update task" : "Add task"}</button>
       </div>
       <div class="tsep"><span>Your tasks</span></div>
       <div class="list-pick">${
         S.tasks.length
           ? S.tasks
               .map(
                 (t) =>
                   `<div class="taskrow${t.done ? " done" : ""}">` +
                   `<button class="tk-done" data-toggle="${t.id}" title="${t.done ? "Mark not done" : "Mark done"}">${icon(t.done ? "i-check" : "i-tasks", "ic sm")}</button>` +
                   `<button class="tk-edit" data-edit="${t.id}"><span class="m"><b>${esc(t.text)}</b>` +
                   `<small>${esc(fmtDue(t) || "no date")}${t.fired ? " · reminded" : ""}${t.priority ? " · " + esc(t.priority) : ""}</small>` +
                   (t.note ? `<small class="tk-note">${esc(t.note)}</small>` : "") +
                   `</span></button>` +
                   `</div>`
               )
               .join("")
           : `<div class="list-empty">No tasks yet.</div>`
       }</div>`,
      (root) => {
        const dueEl = $("#tDue");
        on(root, "click", (e) => {
          const q = e.target.closest("[data-in]");
          if (q) {
            dueEl.value = toLocalInput(Date.now() + +q.dataset.in * 60000);
            return;
          }
          const tm = e.target.closest("[data-tom]");
          if (tm) {
            const d = new Date();
            d.setDate(d.getDate() + 1);
            d.setHours(+tm.dataset.tom, 0, 0, 0);
            dueEl.value = toLocalInput(d.getTime());
            return;
          }
          const tg = e.target.closest("button[data-toggle]");
          if (tg) {
            const t = S.tasks.find((x) => x.id === tg.dataset.toggle);
            if (!t) return;
            t.done = !t.done;
            if (t.done) t.fired = true; // a finished task never fires again
            logTaskChange(t.done ? "completed" : "reopened", t);
            save();
            renderAll();
            scheduleReminders();
            sheetTasks(); // keep the sheet open, the list refreshes
            return;
          }
          const ed = e.target.closest("button[data-edit]");
          if (ed) {
            taskEditId = ed.dataset.edit;
            sheetTasks();
          }
        });
        // a fresh task can be started at any time
        on($("#tSave"), "click", () => {
          const text = $("#tText").value.trim();
          if (!text) {
            toast("Give the task a name first");
            $("#tText").focus();
            return;
          }
          const raw = $("#tDue").value;
          const dueAt = raw ? new Date(raw).getTime() : null;
          const due = raw ? fmtDueFull(dueAt) : "";
          const note = $("#tNote") ? $("#tNote").value.trim() : "";
          if (edit) {
            const from = edit.due;
            const changed = edit.text !== text || edit.due !== due || edit.note !== note;
            edit.text = text;
            edit.due = due;
            edit.dueAt = isNaN(dueAt) ? null : dueAt;
            edit.note = note;
            if (due !== from) edit.prevDue = from;
            edit.fired = false;      // a new deadline deserves a new reminder
            edit.remindedAt = 0;
            edit.retryAt = 0;
            edit.done = false;
            if (changed) logTaskChange("updated", edit, from);
            save();
            taskEditId = null;
            toast("Task updated");
          } else {
            const t = {
              id: uid(), text, due, dueAt: isNaN(dueAt) ? null : dueAt, note, priority: "",
              done: false, fired: false, created: Date.now(),
            };
            S.tasks.push(t);
            logTaskChange("added", t);
            save();
            toast("Task added");
          }
          renderAll();
          scheduleReminders();
          // the sheet stays open and the form is ready for the next task
          const keep = isNaN(dueAt) ? null : dueAt;
          sheetTasks({ dueAt: keep });
          setTimeout(() => $("#tText") && $("#tText").focus(), 0);
        });
      }
    );
  }

  const SHORTCUT_GROUPS = [
    {
      title: "App & navigation",
      items: [
        { label: "Command palette", keys: ["Ctrl / ⌘", "K"], note: "Find any command quickly" },
        { label: "New chat", keys: ["Ctrl / ⌘", "N"], note: "Start a fresh conversation" },
        { label: "Search chats", keys: ["Ctrl / ⌘", "F"], note: "Focus the chat search box" },
        { label: "Open this guide", keys: ["Ctrl / ⌘", "/"], note: "Works even outside Settings" },
        { label: "Close panel or menu", keys: ["Esc"], note: "Dialogs, menus, palette and drawer" },
      ],
    },
    {
      title: "Composer",
      items: [
        { label: "Send message", keys: ["Enter"], note: "While the message box is focused" },
        { label: "New line", keys: ["Shift", "Enter"], note: "Add a line break without sending" },
        { label: "Dictate", keys: ["Hold mic"], note: "Hold the mic, release to send" },
      ],
    },
    {
      title: "Chats & menus",
      items: [
        { label: "Open chat options", keys: ["Long press"], note: "Pin, edit, archive or delete" },
        { label: "Open chat options", keys: ["Right click"], note: "Desktop alternative to long press" },
        { label: "Open focused chat options", keys: ["Shift", "F10"], note: "Or press the ContextMenu key" },
        { label: "Open focused chat", keys: ["Enter / Space"], note: "When a chat row is focused" },
        { label: "Move through a menu", keys: ["↑ / ↓"], note: "Command palette and chat options" },
      ],
    },
  ];
  function shortcutKeysHtml(keys) {
    return keys
      .map((k, i) => `${i ? '<span class="sc-plus">+</span>' : ""}<kbd>${esc(k)}</kbd>`)
      .join("");
  }
  function shortcutCardsHtml() {
    return (
      `<p class="sc-intro">Use <kbd>Ctrl</kbd> on Windows/Linux and <kbd>⌘</kbd> on macOS. Each shortcut sits in its own box.</p>` +
      SHORTCUT_GROUPS.map(
        (group) => `<section class="sc-group">
          <h3>${esc(group.title)}</h3>
          <div class="sc-grid">
            ${group.items
              .map(
                (item) => `<div class="sc-card">
                  <div class="sc-copy"><b>${esc(item.label)}</b><small>${esc(item.note)}</small></div>
                  <div class="sc-keys">${shortcutKeysHtml(item.keys)}</div>
                </div>`
              )
              .join("")}
          </div>
        </section>`
      ).join("")
    );
  }

  function sheetShortcuts() {
    openSheet("Keyboard shortcuts", shortcutCardsHtml());
  }

  /* ---------------------------------------------------------
     11. export
     --------------------------------------------------------- */
  function exportChat(chat) {
    const lines = [`# ${chat.title}`, ""];
    for (const m of chat.msgs)
      if (!m.hidden) {
        const visible = m.role === "assistant" ? visibleDocumentText(m.content) : String(m.content || "");
        lines.push(`**${m.role === "user" ? "You" : "OpenChat"}:**`, "", visible, "");
      }
    download(chat.title.replace(/[^\w-]+/g, "_") + ".md", lines.join("\n"), "text/markdown");
    toast("Chat exported");
  }
  function exportAll() {
    const out = S.chats
      .map(
        (c) =>
          "# " +
          c.title +
          "\n\n" +
          c.msgs
            .filter((m) => !m.hidden)
                .map((m) => {
                  const visible = m.role === "assistant" ? visibleDocumentText(m.content) : String(m.content || "");
                  return `**${m.role}:** ${visible}`;
                })
            .join("\n\n")
      )
      .join("\n\n---\n\n");
    download("openchat-chats.md", out, "text/markdown");
    toast("All chats exported");
  }
  function download(name, data, type) {
    const b = data instanceof Blob ? data : new Blob([data], { type: type || "text/plain" });
    const url = URL.createObjectURL(b);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    a.style.position = "fixed";
    a.style.opacity = "0";
    a.style.pointerEvents = "none";
    document.body.appendChild(a); // a detached anchor can silently fail to download
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 3000);
  }

  /* ---------------------------------------------------------
     12. voice (Web Speech, free, no key)
     --------------------------------------------------------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function startMic() {
    if (!SR) {
      toast("Speech input is not supported in this browser");
      return;
    }
    if (!micRecognition) {
      micRecognition = new SR();
      micRecognition.continuous = true;
      micRecognition.interimResults = true;
      micRecognition.lang = navigator.language || "en-US";
      micRecognition.onresult = (e) => {
        let txt = "";
        for (let i = e.resultIndex; i < e.results.length; i++) txt += e.results[i][0].transcript;
        const box = $("#input");
        box.value = txt.trim();
        autoGrow();
      };
      micRecognition.onerror = () => {};
      micRecognition.onend = () => {
        $("#btnMic").classList.remove("rec");
        if (holding) {
          try {
            micRecognition.start();
          } catch {}
        }
      };
    }
    try {
      micRecognition.start();
    } catch {}
    $("#btnMic").classList.add("rec");
    blip("tick");
  }
  function stopMic(sendIt) {
    const box = $("#input");
    if (micRecognition) {
      try {
        micRecognition.stop();
      } catch {}
    }
    $("#btnMic").classList.remove("rec");
    if (sendIt && box.value.trim()) send(box.value);
  }
  function speak(text) {
    if (!window.speechSynthesis) return toast("Speech synthesis not supported");
    const safeText = visibleDocumentText(text).replace(/```[\s\S]*?```/g, " code block ").replace(/[*_`#]/g, "");
    const u = new SpeechSynthesisUtterance(safeText);
    u.rate = 1.02;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  /* ---------------------------------------------------------
     13. command palette
     --------------------------------------------------------- */
  const COMMANDS = [
    { k: "new chat", run: () => { newChat(); closeDrawer(); } },
    { k: "choose model", run: sheetModels },
    { k: "settings", run: sheetSettings },
    { k: "memory", run: sheetMemory },
    { k: "projects", run: sheetNewProject },
    { k: "open project list", run: () => { S.section = "projects"; $$(".tab").forEach((t) => t.classList.toggle("is-on", t.dataset.section === "projects")); renderList(); openDrawer(); } },
    { k: "new project", run: sheetNewProject },
    { k: "tasks", run: sheetTasks },
    { k: "toggle theme", run: () => { S.settings.theme = S.settings.theme === "dark" ? "light" : "dark"; applySettings(); save(); } },
    { k: "toggle incognito", run: () => { toggleIncognito(); } },
    { k: "toggle web search", run: () => { setWebFeature(!S.settings.web); } },
    { k: "toggle extended thinking", run: () => { S.settings.think = !S.settings.think; $("#btnThink").setAttribute("aria-pressed", S.settings.think); save(); } },
    { k: "memory for this chat: on / off", run: () => {
        const c = activeChat();
        if (!c) return toast("No chat");
        c.memory = c.memory === "off" ? "on" : "off";
        save();
        toast(c.memory === "off" ? "Memory off for this chat" : "Memory on for this chat");
      } },
    { k: "open memory", run: sheetMemory },
    { k: "generate memory from chat history", run: () => {
        const c = activeChat();
        if (!c || !c.msgs.length) return toast("No chat history to learn from");
        toast("Reflecting on this chat…");
        doReflect(c);
      } },
    { k: "export chat", run: () => { const c = activeChat(); if (c) exportChat(c); } },
    { k: "export chat as word document", run: () => exportChatDocx() },
    { k: "clear current chat", run: () => { const c = activeChat(); if (c) { c.msgs = []; save(); renderAll(); } } },
    { k: "keyboard shortcuts", run: sheetShortcuts },
    { k: "close artifact", run: closeArtifact },
  ];
  let palIdx = 0;
  function openPalette() {
    $("#paletteWrap").hidden = false;
    const inp = $("#paletteInput");
    inp.value = "";
    inp.focus();
    paintPalette();
  }
  function closePalette() {
    $("#paletteWrap").hidden = true;
  }
  function paintPalette() {
    const q = $("#paletteInput").value.toLowerCase().trim();
    const items = COMMANDS.filter((c) => !q || c.k.includes(q));
    palIdx = clamp(palIdx, 0, Math.max(0, items.length - 1));
    const list = $("#paletteList");
    list.innerHTML = items
      .map((c, i) => `<button data-i="${i}" class="${i === palIdx ? "on" : ""}">${esc(c.k)}</button>`)
      .join("");
  }
  function runPalette(i) {
    const q = $("#paletteInput").value.toLowerCase().trim();
    const items = COMMANDS.filter((c) => !q || c.k.includes(q));
    const c = items[clamp(i, 0, items.length - 1)];
    closePalette();
    if (c) c.run();
  }

  /* ---------------------------------------------------------
     14. toasts
     --------------------------------------------------------- */
  let toastTimer = 0;
  function toast(msg) {
    const host = $("#toasts");
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    host.appendChild(t);
    clearTimeout(toastTimer);
    setTimeout(() => {
      t.classList.add("out");
      setTimeout(() => t.remove(), 220);
    }, 2200);
  }

  /* ---------------------------------------------------------
     15. settings application
     --------------------------------------------------------- */
  function applySettings() {
    normalizeSettings(S.settings);
    const st = S.settings;
    const root = document.documentElement;
    const surface = SURFACES.find((s) => s.id === st.surface) || SURFACES[0];
    st.surface = surface.id;

    let dark;
    if (surface.mode === "dark") dark = true;
    else if (surface.mode === "light") dark = false;
    else if (st.theme === "dark") dark = true;
    else if (st.theme === "light") dark = false;
    else dark = matchMedia("(prefers-color-scheme: dark)").matches;

    root.setAttribute("data-theme", dark ? "dark" : "light");
    root.setAttribute("data-surface", surface.id);
    root.style.setProperty("color-scheme", dark ? "dark" : "light");

    const accent = ACCENTS.find((a) => a.id === st.accent) || ACCENTS[0];
    st.accent = accent.id;
    root.setAttribute("data-accent", accent.id);

    const vars = surface.vars[dark ? "dark" : "light"];
    SURFACE_KEYS.forEach((k) => root.style.removeProperty(k));
    Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v));

    root.style.setProperty("--fs", st.textSize + "px");
    root.style.setProperty("--code-fs", st.codeSize + "px");
    root.style.setProperty("--wrap", st.wrap ? "1" : "0");
    if (!st.anim) root.style.setProperty("--dur", "0s");
    else root.style.removeProperty("--dur");
    document.body.style.setProperty("--wrap", st.wrap ? "normal" : "pre");
    document.body.style.setProperty("--code-wrap", st.wrap ? "pre-wrap" : "pre");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", vars["--bone"]);
    $("#btnWeb").setAttribute("aria-pressed", st.web);
    $("#btnThink").setAttribute("aria-pressed", st.think);
    $("#app").classList.toggle("collapsed", !!st.collapsed);
    $("#btnDrawer").setAttribute(
      "aria-expanded",
      String(isDesktop() ? !st.collapsed : $("#drawer").classList.contains("open"))
    );
    updateModelLabel();
  }
  function updateModelLabel() {
    const m = S.models.find((x) => x.id === S.settings.model);
    $("#modelLabel").textContent = m ? m.name.replace(/:free$/i, "") : S.keyOk ? "Auto model" : "No key";
  }

  function toggleIncognito() {
    S.incognito = !S.incognito;
    $("#btnIncognito").setAttribute("aria-pressed", S.incognito);
    toast(S.incognito ? "Incognito on — chats are not stored" : "Incognito off");
    if (S.incognito) {
      const c = newChat();
      c.incognito = true;
      renderAll();
    }
    save();
  }

  /* ---------------------------------------------------------
     16. drawer / composer niceties
     --------------------------------------------------------- */
  const isDesktop = () => matchMedia("(min-width:860px)").matches;
  function openDrawer() {
    if (isDesktop()) return;
    $("#drawer").classList.add("open");
    $("#scrim").hidden = false;
    $("#btnDrawer").setAttribute("aria-expanded", "true");
  }
  function closeDrawer() {
    closeChatMenu();
    $("#drawer").classList.remove("open");
    $("#scrim").hidden = true;
    if (!isDesktop()) $("#btnDrawer").setAttribute("aria-expanded", "false");
  }
  function autoGrow() {
    const t = $("#input");
    t.style.height = "auto";
    t.style.height = Math.min(t.scrollHeight, window.innerHeight * 0.4) + "px";
  }

  /* ---------------------------------------------------------
     16. MEMORY  (device-only store, mirrors the APK's melange /
         memory-fs: documents + categories + read/write/append/
         str_replace/delete/list/search + synthesis + write-loss
         reporting + sensitive consent + per-chat memory mode)
     --------------------------------------------------------- */
  const MEM_STORE = "openchat.memory.v1";
  const MEM_FILES = [
    { id: "user", path: "/memories/user.md", name: "About you", cat: "profile" },
    { id: "prefs", path: "/memories/preferences.md", name: "Preferences", cat: "preferences" },
    { id: "style", path: "/memories/style.md", name: "Tone & style", cat: "style" },
    { id: "goals", path: "/memories/goals.md", name: "Goals", cat: "goals" },
    { id: "projects", path: "/memories/projects.md", name: "Projects", cat: "projects" },
  ];
  const MEM_STYLES = {
    concise: "One short line per memory. No repetition, no preamble.",
    detailed: "Capture the context behind each memory, in two or three lines.",
    notes: "Keep memories as terse bullet notes, keywords only.",
  };
  const MEM_CATS = {
    profile: "Identity & personal facts",
    preferences: "Things the user likes, dislikes or wants changed",
    style: "How the user likes answers written",
    goals: "What the user is trying to achieve",
    projects: "ongoing work, tools and context",
    people: "People the user mentions",
  };

  let MEM = {
    v: 1,
    enabled: true,
    auto: true,
    sensitive: false,
    style: "concise",
    files: {},
    seq: 0,
    legacyMigrated: false,
  };

  function memLoad() {
    try {
      const raw = localStorage.getItem(MEM_STORE);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && typeof d === "object" && !Array.isArray(d)) {
          MEM = {
            ...MEM,
            ...d,
            files: d.files && typeof d.files === "object" && !Array.isArray(d.files) ? d.files : {},
          };
        }
      }
    } catch {}
    const boolean = (v, fallback) => (typeof v === "boolean" ? v : fallback);
    MEM.enabled = boolean(MEM.enabled, true);
    MEM.auto = boolean(MEM.auto, true);
    MEM.sensitive = boolean(MEM.sensitive, false);
    MEM.legacyMigrated = boolean(MEM.legacyMigrated, false);
    if (!MEM_STYLES[MEM.style]) MEM.style = "concise";
    const seq = Number(MEM.seq);
    MEM.seq = Number.isFinite(seq) ? Math.max(0, Math.floor(seq)) : 0;
    const text = (v) => (typeof v === "string" ? v : String(v == null ? "" : v));
    const num = (v, fallback) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    };
    const files = MEM.files && typeof MEM.files === "object" && !Array.isArray(MEM.files) ? MEM.files : {};
    for (const f of MEM_FILES) {
      const cur = files[f.id] && typeof files[f.id] === "object" && !Array.isArray(files[f.id]) ? files[f.id] : {};
      files[f.id] = {
        ...f,
        ...cur,
        id: f.id,
        path: f.path,
        name: f.name,
        cat: f.cat,
        updated: num(cur.updated, 0),
        entries: (Array.isArray(cur.entries) ? cur.entries : [])
          .map((e) => {
            if (!e || typeof e !== "object" || Array.isArray(e)) return null;
            return {
              ...e,
              id: typeof e.id === "string" && e.id ? e.id : "m" + ++MEM.seq + "_" + Date.now().toString(36),
              text: text(e.text).replace(/\s+/g, " ").slice(0, 400),
              kind: text(e.kind || "note").slice(0, 40),
              tags: Array.isArray(e.tags) ? e.tags.slice(0, 5).map(text) : [],
              source: e.source === "manual" ? "manual" : "auto",
              created: num(e.created, Date.now()),
              updated: num(e.updated, Date.now()),
              pinned: !!e.pinned,
              hits: Math.max(0, num(e.hits, 0)),
            };
          })
          .filter(Boolean)
          .filter((e) => e.text.trim()),
      };
    }
    MEM.files = files;
    /* One-time import of the old single-textarea memory into the richer
       per-file store. The legacy text is cleared so it is never injected
       twice into the system prompt. */
    if (!MEM.legacyMigrated) {
      MEM.legacyMigrated = true;
      const legacy = String(S.settings.memory || "").trim();
      if (legacy) {
        const key = legacy.toLowerCase().replace(/\s+/g, " ").trim();
        const exists = MEM.files.user.entries.some((e) => e.text.toLowerCase().replace(/\s+/g, " ").trim() === key);
        if (!exists) {
          MEM.files.user.entries.push({
            id: "m" + ++MEM.seq + "_" + Date.now().toString(36),
            text: legacy.slice(0, 400),
            kind: "note",
            tags: ["legacy"],
            source: "manual",
            created: Date.now(),
            updated: Date.now(),
            pinned: false,
            hits: 0,
          });
          MEM.files.user.updated = Date.now();
        }
        S.settings.memory = "";
        save(true);
      }
    }
    memSave();
  }
  function memSave() {
    try {
      localStorage.setItem(MEM_STORE, JSON.stringify(MEM));
    } catch (e) {
      console.warn("memory save failed", e);
    }
  }
  const memFiles = () => Object.values(MEM.files);
  const memEntries = () => memFiles().flatMap((f) => f.entries.map((e) => ({ ...e, file: f.id, fileName: f.name, path: f.path })));
  const memCount = () => memEntries().length;

  /* --- what may be remembered: personal data only --- */
  const MEM_SIGNALS = [
    { kind: "style", re: /\b(prefer|prefers|preferred|favou?rite|always use|never use|don't like|do not like|dislike|tone|style|format|concise|brief|verbose|step[- ]by[- ]step|bullet|plain english|no emoji|with examples)\b/i },
    { kind: "correction", re: /\b(actually|correction|i meant|no,? |not like that|instead of|from now on|always remember|remember that|keep in mind|don't do that|stop doing)\b/i },
    { kind: "habit", re: /\b(i (usually|always|never|tend to|generally)\b|every (day|morning|week)|my (timezone|time zone|schedule|workflow|setup)|i work (on|with|at)|i use (vscode|intellij|neovim|python|typescript|react)\b)/i },
    { kind: "identity", re: /\b(my name is|i am a|i'm a|i live in|i'm from|i work as|my (job|role|team|company)\b)/i },
    { kind: "goal", re: /\b(i want to|i need to|my goal|trying to|i'm building|i am building|learning|i plan to)\b/i },
    { kind: "project", re: /\b(working on|my (project|app|repo|repository|product|startup|client)\b|deploy(ed|ing)? to|stack (is|uses))\b/i },
    { kind: "people", re: /\b(my (wife|husband|partner|friend|colleague|manager|team lead|dog|cat)\b)/i },
  ];
  const MEM_SENSITIVE = [
    { label: "credential", re: /\b(sk|pk|api|key|token|secret|password|passwd|passphrase|bearer)\b[\s_\-:=]*[A-Za-z0-9_\-]{8,}/i },
    { label: "credential", re: /\b[A-Za-z0-9_\-]{32,}\b/ },
    { label: "email", re: /\b[\w.+-]+@[\w-]+\.[\w.]{2,}\b/ },
    { label: "phone", re: /\b(?:\+?\d[\d\s().-]{8,}\d)\b/ },
    { label: "card", re: /\b(?:\d[ -]*?){13,19}\b/ },
    { label: "address", re: /\b\d{1,5}\s+[\w\s]{2,30}\b(street|st\.|ave|avenue|road|rd|lane|drive|dr|blvd)\b/i },
    { label: "id", re: /\b\d{3}-\d{2}-\d{4}\b/ },
  ];

  function classifyMemory(text) {
    const t = String(text || "");
    if (!t || t.length < 4) return null;
    for (const s of MEM_SENSITIVE) if (s.re.test(t)) return { kind: "sensitive", label: s.label };
    for (const s of MEM_SIGNALS) if (s.re.test(t)) return { kind: s.kind };
    return null;
  }

  function memFileFor(path) {
    return (
      memFiles().find((f) => f.path === path) ||
      memFiles().find((f) => f.id === path) ||
      memFiles().find((f) => f.cat === path) ||
      null
    );
  }
  function memFileForKind(kind) {
    const map = { style: "style", preferences: "prefs", profile: "user", goals: "goals", projects: "projects", people: "user" };
    return MEM.files[map[kind] || "prefs"];
  }

  /* --- the 7 ops, exactly like the APK's MEMORY_OP_KIND_* --- */
  function applyMemoryOps(ops, opts = {}) {
    const applied = [];
    const losses = [];
    for (const op of ops || []) {
      const kind = String(op.op || op.command || "").toLowerCase();
      const text = String(op.text ?? op.content ?? op.new_string ?? "").trim();
      const file = memFileFor(op.path || op.file || "") || memFileForKind(op.kind || op.category);
      if (!file) {
        losses.push({ op: kind, reason: "unknown file" });
        continue;
      }
      if (kind === "append" || kind === "write" || kind === "add") {
        if (!text) continue;
        const cls = classifyMemory(text);
        if (cls && cls.kind === "sensitive" && !MEM.sensitive) {
          losses.push({ op: kind, reason: "sensitive " + cls.label, text });
          continue;
        }
        if (kind === "write") file.entries = [];
        const dup = file.entries.find((e) => norm(e.text) === norm(text));
        if (dup) {
          dup.updated = Date.now();
          applied.push({ op: "updated", file: file.name });
          continue;
        }
        file.entries.push({
          id: "m" + ++MEM.seq + "_" + Date.now().toString(36),
          text: text.replace(/\s+/g, " ").slice(0, 400),
          kind: (cls && cls.kind) || op.kind || "note",
          tags: Array.isArray(op.tags) ? op.tags.slice(0, 5) : [],
          source: opts.source || "auto",
          created: Date.now(),
          updated: Date.now(),
          pinned: false,
          hits: 0,
        });
        file.updated = Date.now();
        applied.push({ op: kind === "write" ? "wrote" : "added", file: file.name });
      } else if (kind === "str_replace" || kind === "edit" || kind === "update") {
        const oldStr = String(op.old_string ?? op.old ?? op.from ?? "").trim();
        const newStr = String(op.new_string ?? op.new ?? op.to ?? text).trim();
        const target = file.entries.find((e) => (oldStr && e.text.includes(oldStr)) || norm(e.text) === norm(newStr));
        if (!target) {
          losses.push({ op: kind, reason: "no match" });
          continue;
        }
        if (newStr) {
          const cls = classifyMemory(newStr);
          if (cls && cls.kind === "sensitive" && !MEM.sensitive) {
            losses.push({ op: kind, reason: "sensitive " + cls.label, text: newStr });
            continue;
          }
          target.text = newStr.replace(/\s+/g, " ").slice(0, 400);
          target.updated = Date.now();
          if (cls) target.kind = cls.kind;
        }
        file.updated = Date.now();
        applied.push({ op: "updated", file: file.name });
      } else if (kind === "delete" || kind === "remove") {
        const id = op.id || op.entry_id;
        const needle = String(op.text ?? op.old_string ?? "").trim();
        const before = file.entries.length;
        file.entries = file.entries.filter((e) => !(id ? e.id === id : needle && e.text.includes(needle)));
        if (file.entries.length === before) losses.push({ op: kind, reason: "no match" });
        else applied.push({ op: "removed", file: file.name });
        file.updated = Date.now();
      } else if (kind === "search") {
        const q = String(op.query ?? op.q ?? text).toLowerCase();
        const hits = memEntries().filter((e) => e.text.toLowerCase().includes(q));
        applied.push({ op: "search", hits: hits.map((h) => h.text) });
      } else if (kind === "read" || kind === "list") {
        applied.push({ op: kind, file: file.name, entries: file.entries.map((e) => e.text) });
      }
    }
    if (applied.length) {
      memSave();
      updateMemUI();
    }
    return { applied, losses };
  }
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  /* --- retrieval: what the model sees. Memory is always linked to
         the model: pinned first, then the most relevant, then recent. --- */
  function memRetrieve(query, limit = 8) {
    const q = String(query || "").toLowerCase();
    const words = q.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const all = memEntries();
    if (!all.length) return [];
    const scored = all.map((e) => {
      const low = e.text.toLowerCase();
      let s = 0;
      for (const w of words) if (low.includes(w)) s += 2;
      if (e.pinned) s += 10;
      s += Math.min(3, (e.hits || 0) * 0.4);
      s += Math.max(0, 2 - (Date.now() - (e.updated || e.created)) / 8.64e7);
      if (e.file === "style" || e.kind === "style") s += 1.5;
      return { e, s };
    });
    // pinned first, then best scoring, then most recently updated
    scored.sort((a, b) => (b.e.pinned ? 1 : 0) - (a.e.pinned ? 1 : 0) || b.s - a.s);
    return scored.slice(0, limit).map((x) => x.e);
  }

  function memContextBlock(query) {
    if (!MEM.enabled) return "";
    const hits = memRetrieve(query);
    if (!hits.length) return "";
    memMarkUsed(hits);
    const lines = hits.map((h) => `- [${h.kind}] ${h.text}${h.fileName ? " (" + h.fileName + ")" : ""}`);
    return "User memory — stored only on this device, provided automatically:\n" + lines.join("\n");
  }

  /* --- the memory tool the model may call --- */
  const MEM_TOOL_DOC = `You have a personal memory store that lives only on the user's device.

To record a durable personal fact (their preferences, tone, habits, corrections, goals or project context) emit exactly one fenced block:

\`\`\`memory
{"op":"append","path":"/memories/preferences.md","text":"Prefers concise answers","tags":["tone"]}
\`\`\`

Allowed ops: append, write, str_replace, delete, search, read, list.
Paths: /memories/user.md, /memories/preferences.md, /memories/style.md, /memories/goals.md, /memories/projects.md
str_replace takes "old_string" and "new_string". delete takes "text" or "id".
Rules: only save personal, durable facts about the user — never secrets, credentials, addresses, phone numbers, emails or card numbers, and never one-off task details. Do not mention the memory block in your reply.`;

  function extractMemoryOps(text) {
    const ops = [];
    const re = /```memory\s*([\s\S]*?)```/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      const body = m[1].trim();
      try {
        const j = JSON.parse(body);
        (Array.isArray(j) ? j : [j]).forEach((o) => o && typeof o === "object" && ops.push(o));
      } catch {
        const json = body.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
        if (json) {
          try {
            const j = JSON.parse(json[0]);
            (Array.isArray(j) ? j : [j]).forEach((o) => o && typeof o === "object" && ops.push(o));
          } catch {}
        }
      }
    }
    return { ops, clean: text.replace(re, "").trim() };
  }

  /* --- reflection: "generate memory from chat history" --- */
  let reflectTimer = 0;
  let reflectCount = 0;
  function maybeReflect(chat) {
    if (!MEM.enabled || !MEM.auto || !chat) return;
    clearTimeout(reflectTimer);
    reflectTimer = setTimeout(() => doReflect(chat), 2500);
  }

  async function doReflect(chat) {
    if (!MEM.enabled || !MEM.auto || !chat || !chat.msgs.length) return;
    const lastUser = [...chat.msgs].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    const signal = classifyMemory(lastUser.content);
    reflectCount++;
    if (!signal && reflectCount % 4 !== 0) return; // only when there is a signal, or every 4th turn

    const transcript = chat.msgs
      .filter((m) => !m.hidden)
      .slice(-8)
      .map((m) => (m.role === "user" ? "User: " : "Assistant: ") + String(m.content || "").slice(0, 700))
      .join("\n");
    const existing = memEntries().map((e) => "- [" + e.kind + "] " + e.text).join("\n") || "(none)";
    const prompt =
      "Extract durable PERSONAL facts about the user from this conversation that would help future answers.\n" +
      "Only personal data: preferences, tone/style, habits, corrections, goals, identity, ongoing projects, people.\n" +
      "Never include secrets, credentials, emails, phone numbers, addresses, card numbers, or one-off task details.\n" +
      "Do not repeat facts that are already stored. Reply with JSON only, no prose.\n" +
      "Format: {\"memories\":[{\"file\":\"/memories/preferences.md\",\"kind\":\"style|preferences|profile|goals|projects|people\",\"text\":\"...\",\"tags\":[\"...\"]}]}\n" +
      "Style: " + (MEM_STYLES[MEM.style] || MEM_STYLES.concise) + "\n\n" +
      "Already stored:\n" + existing + "\n\nConversation:\n" + transcript;

    try {
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: S.settings.model || "",
          messages: [
            { role: "system", content: "You are a memory extraction engine. Output strict JSON only." },
            { role: "user", content: prompt },
          ],
          temperature: 0.1,
          max_tokens: 400,
        }),
      });
      if (!r.ok) return;
      const txt = await r.text();
      let raw = "";
      for (const line of txt.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const p = line.slice(5).trim();
        if (p === "[DONE]") continue;
        try {
          raw += JSON.parse(p).choices[0].delta.content || "";
        } catch {}
      }
      const j = raw.match(/\{[\s\S]*\}/);
      if (!j) return;
      const parsed = JSON.parse(j[0]);
      const ops = (parsed.memories || []).map((m) => ({
        op: "append",
        path: m.file,
        text: m.text,
        kind: m.kind,
        tags: m.tags,
      }));
      if (!ops.length) return;
      const { applied, losses } = applyMemoryOps(ops, { source: "auto" });
      if (applied.length) {
        renderMemoryBadge();
        toast(`Memory updated — ${applied.length} item${applied.length > 1 ? "s" : ""} saved on this device`);
      }
      if (losses.length) toast(`Skipped ${losses.length} item${losses.length > 1 ? "s" : ""} (not personal data or sensitive)`);
    } catch {
      /* reflection is best-effort; never break the chat */
    }
  }

  function memMarkUsed(entries) {
    for (const e of entries) {
      const f = MEM.files[e.file];
      const t = f && f.entries.find((x) => x.id === e.id);
      if (t) t.hits = (t.hits || 0) + 1;
    }
    memSave();
  }

  /* ---------------------------------------------------------
     17. MEMORY UI
     --------------------------------------------------------- */
  function sheetMemory() {
    const files = memFiles();
    const total = memCount();
    const html = `
      <div class="rowset">
        <div class="lbl"><b>Automatic memory</b><small>Learn personal facts from your chats and use them automatically. Everything stays on this device.</small></div>
        <div class="switch" role="switch" id="mAuto" aria-checked="${MEM.auto}"></div>
      </div>
      <div class="rowset">
        <div class="lbl"><b>Use memory in answers</b><small>Inject remembered facts into every request</small></div>
        <div class="switch" role="switch" id="mEnabled" aria-checked="${MEM.enabled}"></div>
      </div>
      <div class="rowset">
        <div class="lbl"><b>Sensitive details</b><small>Off: keys, emails, phone numbers, addresses and cards are never stored</small></div>
        <div class="switch" role="switch" id="mSens" aria-checked="${MEM.sensitive}"></div>
      </div>
      <div class="field"><label>Memory style</label>
        <div class="seg" id="mStyle">
          ${Object.keys(MEM_STYLES).map((k) => `<button data-v="${k}" class="${MEM.style === k ? "on" : ""}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}
        </div>
        <small style="color:var(--muted)">${esc(MEM_STYLES[MEM.style] || "")}</small>
      </div>
      <div class="btnrow">
        <button class="btn ghost" id="mReflect">Generate memory from chat history</button>
        <button class="btn danger" id="mClear">Delete all memory</button>
      </div>
      <div class="rowset" style="border-top:1px solid var(--line)">
        <div class="lbl"><b>Memory files</b><small id="mTotal">${total} item${total === 1 ? "" : "s"} stored locally</small></div>
      </div>
      <div class="list-pick" id="mFiles">
        ${files
          .map(
            (f) =>
              `<button data-f="${f.id}"><span class="m"><b>${esc(f.name)}</b><small>${esc(MEM_CATS[f.cat] || f.cat)} · <span data-fcount="${f.id}">${f.entries.length} item${f.entries.length === 1 ? "" : "s"}</span></small></span>${icon("i-chevron", "ic sm")}</button>`
          )
          .join("")}
      </div>
      <div class="rowset"><div class="lbl"><b>Search memory</b><small>Find anything you stored — text, tag, kind or file</small></div></div>
      <div class="field"><input type="text" id="mSearch" placeholder="prefers, TypeScript, timezone, tone…"></div>
      <div id="mResults"></div>
      <p style="color:var(--faint);font-size:12px;padding:6px 2px 0">Stored in this browser only. Never uploaded, never synced. Clearing site data removes it permanently.</p>`;

    openSheet("Memory", html, () => {
      const sw = (id, key) =>
        on($(id), "click", () => {
          MEM[key] = !MEM[key];
          $(id).setAttribute("aria-checked", MEM[key]);
          memSave();
          toast(MEM[key] ? "Memory " + key + " on" : "Memory " + key + " off");
          if (key === "enabled" && !MEM[key]) toast("Existing memories are kept but no longer sent");
        });
      sw("#mAuto", "auto");
      sw("#mEnabled", "enabled");
      sw("#mSens", "sensitive");
      on($("#mStyle"), "click", (e) => {
        const b = e.target.closest("button[data-v]");
        if (!b) return;
        MEM.style = b.dataset.v;
        $$("#mStyle button").forEach((x) => x.classList.toggle("on", x === b));
        memSave();
        toast("Memory style: " + b.dataset.v);
      });
      on($("#mReflect"), "click", async () => {
        const c = activeChat();
        if (!c || !c.msgs.length) return toast("No chat history to learn from");
        toast("Reflecting on this chat…");
        await doReflect(c);
      });
      on($("#mClear"), "click", () => {
        if (!confirm("Delete every stored memory from this device?")) return;
        MEM.files = {};
        for (const f of MEM_FILES) MEM.files[f.id] = { ...f, entries: [], updated: 0 };
        memSave();
        updateMemUI();
        closeSheet();
        toast("Memory cleared");
      });
      on($("#mFiles"), "click", (e) => {
        const b = e.target.closest("button[data-f]");
        if (!b) return;
        sheetMemoryFile(MEM.files[b.dataset.f]);
      });
      const onResultClick = (ev) => {
        const b = ev.target.closest("button[data-a]");
        if (!b) return;
        const row = b.closest(".mem-row");
        const entry = memEntries().find((e) => e.id === row.dataset.mid);
        if (!entry) return;
        if (b.dataset.a === "del") {
          const f = MEM.files[row.dataset.mfile];
          if (f) f.entries = f.entries.filter((x) => x.id !== entry.id);
          memSave();
          updateMemUI();
          runSearch();
          toast("Removed from memory");
        } else {
          const f = MEM.files[row.dataset.mfile];
          closeSheet();
          setTimeout(() => sheetMemoryFile(f), 120);
        }
      };
      on($("#mResults"), "click", onResultClick);
      const runSearch = () => {
        const q = $("#mSearch").value.trim();
        const box = $("#mResults");
        if (!q) {
          box.innerHTML = "";
          return;
        }
        const needle = q.toLowerCase();
        const words = needle.split(/\s+/).filter(Boolean);
        const hits = memEntries().filter((e) => {
          const hay = (e.text + " " + (e.tags || []).join(" ") + " " + e.kind + " " + e.fileName).toLowerCase();
          return words.every((w) => hay.includes(w));
        });
        box.innerHTML = hits.length
          ? hits
              .map(
                (e) =>
                  `<div class="mem-row" data-mid="${e.id}" data-mfile="${e.file}">
                     <div class="mem-txt"><b>${esc(e.text)}</b><small>${esc(e.fileName)} · ${esc(e.kind)}${(e.tags || []).length ? " · " + esc(e.tags.join(", ")) : ""}${e.source === "auto" ? " · learned" : " · manual"}</small></div>
                     <div class="mem-acts">
                       <button data-a="open" title="Open file">${icon("i-chevron", "ic sm")}</button>
                       <button data-a="del" title="Delete">${icon("i-trash", "ic sm")}</button>
                     </div></div>`
              )
              .join("")
          : `<div class="list-empty">No memory matches “${esc(q)}”.</div>`;
      };
      on($("#mSearch"), "input", runSearch);
      on($("#mSearch"), "keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          runSearch();
        }
      });
    });
  }

  function sheetMemoryFile(file) {
    const rows = file.entries.length
      ? file.entries
          .map(
            (e) => `<div class="mem-row" data-id="${e.id}">
              <div class="mem-txt"><b>${esc(e.text)}</b><small>${esc(e.kind)}${e.tags && e.tags.length ? " · " + esc(e.tags.join(", ")) : ""} · ${e.source === "auto" ? "learned" : "manual"}${e.pinned ? " · pinned" : ""}</small></div>
              <div class="mem-acts">
                <button data-a="pin" title="Pin">${icon("i-pin", "ic sm")}</button>
                <button data-a="edit" title="Edit">${icon("i-edit", "ic sm")}</button>
                <button data-a="del" title="Delete">${icon("i-trash", "ic sm")}</button>
              </div></div>`
          )
          .join("")
      : `<div class="list-empty">Nothing stored here yet.<br>Say something about how you like to work and it will land here.</div>`;
    openSheet(
      file.name,
      `<div class="rowset"><div class="lbl"><b>${esc(MEM_CATS[file.cat] || "")}</b><small><span id="mFileTotal">${file.entries.length} item${file.entries.length === 1 ? "" : "s"}</span> · stored on this device</small></div></div>
       ${rows}
       <div class="field"><label>Add manually</label><input type="text" id="mfAdd" placeholder="e.g. Prefers metric units"></div>
       <div class="btnrow"><button class="btn" id="mfSave">Add to memory</button></div>`,
      (root) => {
        on(root, "click", (e) => {
          const b = e.target.closest("button[data-a]");
          if (!b) return;
          const id = b.closest(".mem-row").dataset.id;
          const entry = file.entries.find((x) => x.id === id);
          if (!entry) return;
          if (b.dataset.a === "pin") {
            entry.pinned = !entry.pinned;
            memSave();
            updateMemUI();
            closeSheet();
            setTimeout(() => sheetMemoryFile(file), 100);
            toast(entry.pinned ? "Pinned" : "Unpinned");
          } else if (b.dataset.a === "del") {
            file.entries = file.entries.filter((x) => x.id !== id);
            memSave();
            updateMemUI();
            closeSheet();
            setTimeout(() => sheetMemoryFile(file), 100);
            toast("Removed from memory");
          } else {
            const t = prompt("Edit memory", entry.text);
            if (t && t.trim()) {
              entry.text = t.trim().slice(0, 400);
              entry.updated = Date.now();
              memSave();
              updateMemUI();
              closeSheet();
              setTimeout(() => sheetMemoryFile(file), 100);
              toast("Memory updated");
            }
          }
        });
        on($("#mfSave"), "click", () => {
          const v = $("#mfAdd").value.trim();
          if (!v) return;
          const { applied, losses } = applyMemoryOps([{ op: "append", path: file.path, text: v }], { source: "manual" });
          if (applied.length) {
            renderMemoryBadge();
            toast("Added to memory");
          }
          if (losses.length) toast("Skipped — not personal data, or sensitive");
          closeSheet();
          setTimeout(() => sheetMemoryFile(file), 100);
        });
      }
    );
  }

  function updateMemUI() {
    const n = memCount();
    const b = $("#btnMemory");
    if (b) {
      let badge = b.querySelector(".count");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "count";
        b.appendChild(badge);
      }
      badge.textContent = n ? String(n) : "";
      badge.style.display = n ? "" : "none";
    }
    const total = $("#mTotal");
    if (total) total.textContent = `${n} item${n === 1 ? "" : "s"} stored locally`;
    const ftotal = $("#mFileTotal");
    if (ftotal) ftotal.textContent = `${n} item${n === 1 ? "" : "s"}`;
    $$("[data-fcount]").forEach((el) => {
      const f = MEM.files[el.dataset.fcount];
      if (f) el.textContent = `${f.entries.length} item${f.entries.length === 1 ? "" : "s"}`;
    });
  }
  const renderMemoryBadge = updateMemUI;

  /* ---------------------------------------------------------
     19. PROJECTS · DOCS · ON-DEVICE CODE EXECUTION
     (mirrors the APK: a project has its own page, files, docs,
      chats, memory and a code environment; code runs in a
      sandboxed isolate — here a Web Worker, entirely on device)
     --------------------------------------------------------- */

  function extractOps(text) {
    const out = { memory: [], clean: text };
    const kinds = [["memory", "memory"]];
    for (const [lang, key] of kinds) {
      const re = new RegExp("```" + lang + "\\s*([\\s\\S]*?)```", "gi");
      out.clean = out.clean
        .replace(re, (m, body) => {
          const raw = body.trim();
          try {
            const j = JSON.parse(raw);
            (Array.isArray(j) ? j : [j]).forEach((o) => o && typeof o === "object" && out[key].push(o));
          } catch {
            const j2 = raw.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
            if (j2) {
              try {
                const j = JSON.parse(j2[0]);
                (Array.isArray(j) ? j : [j]).forEach((o) => o && typeof o === "object" && out[key].push(o));
              } catch {}
            }
          }
          return "";
        })
        .trim();
    }
    return out;
  }

  /* ---------- project helpers ---------- */
  function langOf(name) {
    const ext = String(name || "").split(".").pop().toLowerCase();
    const map = {
      js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript",
      ts: "typescript", tsx: "typescript",
      py: "python", sh: "sh", bash: "sh", zsh: "sh",
      html: "html", htm: "html", css: "css", xml: "xml", svg: "xml",
      json: "json", md: "markdown", markdown: "markdown",
      yml: "yaml", yaml: "yaml", csv: "csv", sql: "sql",
    };
    return map[ext] || "text";
  }
  const projById = (id) => S.projects.find((p) => p.id === id) || null;
  function ensureProject() {
    const chat = activeChat();
    return chat ? projById(chat.project) : null;
  }
  /* ---------- the AI's file tool ---------- */
  /* ---------- the AI's document tool ---------- */
  /* The model asks for a Word file with one fenced block. The app fills one of
     the bundled templates with its data and the browser assembles the .docx.
     Nothing downloads by itself — the card under the answer carries Preview
     and Download buttons. The template is fetched from this origin and the
     library comes from a CDN, so no document text ever reaches a server.

     Every design ships in templates/ together with a catalog that also tells
     the model which id fits which request. The two classics below are the
     fallback until catalog.json has loaded. */
  let DOC_TEMPLATES = {
    document: "./templates/document-template.docx",
    invoice: "./templates/invoice-template.docx",
  };
  let DOC_CATALOG = null; // parsed templates/catalog.json

  /* which shape a template speaks — the preview renders by shape */
  function docTemplateShape(id) {
    const t = DOC_CATALOG && (DOC_CATALOG.templates || []).find((x) => x && x.id === id);
    if (t && t.shape) return t.shape === "invoice" ? "invoice" : "document";
    return id === "invoice" ? "invoice" : "document";
  }
  function docTemplateName(id) {
    const t = DOC_CATALOG && (DOC_CATALOG.templates || []).find((x) => x && x.id === id);
    return t && t.name ? t.name : id === "invoice" ? "Invoice" : "Document";
  }
  /* the id the model wrote -> the id this app really ships. Models copy ids
     out of the catalog ("cover-letter", "cv-resume") but they also change
     casing, add spaces or drop the hyphen — every one of those must still
     find its template instead of failing the whole document */
  function docTemplateKey(raw) {
    const ids = Object.keys(DOC_TEMPLATES || {});
    const want = String(raw == null ? "" : raw)
      .toLowerCase()
      .trim()
      .replace(/^.*[\\/]/, "")
      .replace(/\.docx$/, "");
    if (!want) return "";
    if (DOC_TEMPLATES[want]) return want;
    const squash = (v) => String(v).replace(/[^a-z0-9]/g, "");
    const key = squash(want);
    if (!key) return "";
    const exact = ids.find((id) => squash(id) === key);
    if (exact) return exact;
    const edge = ids.find((id) => squash(id).startsWith(key) || squash(id).endsWith(key));
    if (edge) return edge;
    const part = ids.find((id) => squash(id).indexOf(key) !== -1 || key.indexOf(squash(id)) !== -1);
    if (part) return part;
    if (/invoice|receipt|quote|quotation|bill|statement|order/.test(key))
      return ids.find((id) => /invoice/.test(id)) || "invoice";
    return DOC_TEMPLATES.document ? "document" : ids[0] || "";
  }

  /* the catalog is fetched at boot; a failed load just leaves the two
     classics above, which is exactly what older chats already use */
  async function loadDocCatalog() {
    try {
      const r = await fetch("./templates/catalog.json", { cache: "no-cache" });
      if (!r.ok) return;
      const j = await r.json();
      if (!j || !Array.isArray(j.templates) || !j.templates.length) return;
      DOC_CATALOG = j;
      const map = { document: "./templates/document-template.docx", invoice: "./templates/invoice-template.docx" };
      j.templates.forEach((t) => {
        if (t && t.id && t.file) map[t.id] = "./templates/" + t.file;
      });
      DOC_TEMPLATES = map;
      /* the catalog section of the model's instructions, built from the
         real list: shape first, then grouped by category with its style */
      const money = j.templates.filter((t) => t && t.shape === "invoice");
      const rest = j.templates.filter((t) => t && t.shape !== "invoice");
      const byCat = {};
      rest.forEach((t) => {
        const c = (t.category || "other").toString();
        (byCat[c] = byCat[c] || []).push(t);
      });
      DOC_CATALOG_TEXT =
        "money documents -> " + (money.length ? money.map((t) => t.id).join(", ") : "invoice") + "\n" +
        "everything else -> pick the closest category:\n" +
        Object.keys(byCat)
          .sort()
          .map((c) => "  " + c + ": " + byCat[c].map((t) => t.id + (t.style ? " — " + t.style : "")).join(", "))
          .join("\n");
    } catch {}
  }

  /* a parsed object that really is a document call, not another tool's op */
  const isDocOpPayload = (o) =>
    !!o && typeof o === "object" && o.data && typeof o.data === "object" && !!(o.template || o.filename || o.kind);

  /* the document calls in an answer — the block itself never reaches the chat */
  function findJsonValueEnd(text, start) {
    if (start < 0 || start >= text.length) return -1;
    const open = text[start];
    if (open !== "{" && open !== "[") return -1;
    const closeFor = { "{": "}", "[": "]" };
    const stack = [closeFor[open]];
    let inString = false;
    let escaped = false;
    for (let i = start + 1; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') {
        inString = true;
      } else if (c === "{" || c === "[") {
        stack.push(closeFor[c]);
      } else if (c === "}" || c === "]") {
        if (c === stack[stack.length - 1]) {
          stack.pop();
          if (!stack.length) return i + 1;
        } else {
          return -1;
        }
      }
    }
    return -1;
  }

  function extractPdfOps(text) {
    const original = String(text == null ? "" : text);
    let s = original;
    const out = [];
    s = s.replace(/```[ \t]*(?:pdf|pdf-form|pdfform)[ \t]*\r?\n?([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body).filter((o) => o && typeof o === "object");
      ops.forEach((o) => out.push(o));
      return ops.length ? "" : m;
    });
    if (!out.length) {
      const open = original.match(/```[ \t]*(?:pdf|pdf-form|pdfform)[ \t]*\r?\n/i);
      if (open) {
        const payload = original.slice(open.index + open[0].length).replace(/```[\s\S]*$/, "");
        parseOpsBody(payload).filter((o) => o && typeof o === "object").forEach((o) => out.push(o));
        if (out.length) s = s.slice(0, open.index).trim();
      }
    }
    const payloadEnd = out.length ? (() => {
      const m = original.match(/```[ \t]*(?:pdf|pdf-form|pdfform)[ \t]*\r?\n?([\s\S]*?)```/i);
      return m ? (m.index + m[0].length) : original.length;
    })() : -1;
    const summary = payloadEnd >= 0 ? original.slice(payloadEnd).replace(/```[\s\S]*$/g, "").replace(/\s+/g, " ").trim() : "";
    return { ops: out, clean: s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), summary };
  }

  const PDF_FENCE_RE = /```[ \t]*(?:pdf|pdf-form|pdfform)\b/i;

  function extractDocOps(text) {
    const out = [];
    const original = String(text == null ? "" : text);
    let s = String(text == null ? "" : text);
    s = s.replace(/```[ \t]*(?:document|docx|word|doc|files)[ \t]*\r?\n?([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body);
      if (!ops.length) return m; // prose, not a tool call -> leave the block alone
      ops.forEach((o) => out.push(o));
      return "";
    });
    /* Accept a model that correctly emits document-shaped JSON under a
       generic or accidental fence label (for example ```json). Do not strip
       ordinary JSON, code examples, arrays, or task blocks. */
    s = s.replace(/```[^\r\n]*\r?\n([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body).filter(isDocOpPayload);
      if (!ops.length) return m;
      ops.forEach((o) => out.push(o));
      return "";
    });
    /* Some models omit the fence and emit the marker as a plain line:
       document
       {"template":"document",...}
       This format must be stripped too, otherwise the raw JSON leaks into chat. */
    while (true) {
      const plain = /(?:^|\n)[ \t]*(?:document|docx|word|doc|files)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[])/gi.exec(s);
      if (!plain) break;
      const payloadStart = plain.index + plain[0].length;
      let payloadEnd = findJsonValueEnd(s, payloadStart);
      if (payloadEnd < 0) payloadEnd = s.length;
      const ops = parseOpsBody(s.slice(payloadStart, payloadEnd)).filter(isDocOpPayload);
      if (!ops.length) break;
      ops.forEach((o) => out.push(o));
      s = s.slice(0, plain.index) + s.slice(payloadEnd);
      s = s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    }
    /* some models label the block ```json — a payload carrying a template and
       its data is still a document call, so it must not stay in the chat */
    s = s.replace(/```[ \t]*(?:json|json5|javascript|js)[ \t]*\r?\n?([\s\S]*?)```/gi, (m, body) => {
      const ops = parseOpsBody(body).filter(isDocOpPayload);
      if (!ops.length) return m;
      ops.forEach((o) => out.push(o));
      return "";
    });
    /* the answer was cut off mid-block (token cap, provider stop): an
       unclosed fence at the end still carries the call — parse what
       arrived and salvage the truncated JSON */
    if (!out.length) {
      const open = s.match(/```[ \t]*(?:document|docx|word|doc)[ \t]*\r?\n/i);
      if (open && !/```/.test(s.slice(open.index + 3))) {
        parseOpsBody(s.slice(open.index + open[0].length))
          .filter((o) => o && (o.template || o.data))
          .forEach((o) => out.push(o));
        if (out.length) s = s.slice(0, open.index);
      }
    }
    if (!out.length) {
      const generic = s.match(/```[^\r\n]*\r?\n([\s\S]*)$/);
      if (generic && /["']?(template|filename|kind)["']?\s*:/.test(generic[1])) {
        parseOpsBody(generic[1])
          .filter(isDocOpPayload)
          .forEach((o) => out.push(o));
        if (out.length) {
          const start = s.search(/```[^\r\n]*\r?\n/);
          if (start >= 0) s = s.slice(0, start).trim();
        }
      }
    }
    let payloadEnd = -1;
    const fenceRe = /```[^\r\n]*\r?\n([\s\S]*?)```/gi;
    let fenceMatch;
    while ((fenceMatch = fenceRe.exec(original))) {
      const fenceOps = parseOpsBody(fenceMatch[1]).filter(isDocOpPayload);
      if (fenceOps.length) {
        payloadEnd = fenceMatch.index + fenceMatch[0].length;
        break;
      }
    }
    if (payloadEnd < 0) {
      const plainRe = /(?:^|\n)[ \t]*(?:document|docx|word|doc|files)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[])/gi;
      const plainMatch = plainRe.exec(original);
      if (plainMatch) {
        const payloadStart = plainMatch.index + plainMatch[0].length;
        const end = findJsonValueEnd(original, payloadStart);
        if (end > payloadStart && parseOpsBody(original.slice(payloadStart, end)).filter(isDocOpPayload).length) {
          payloadEnd = end;
        }
      }
    }
    if (payloadEnd < 0) {
      const genericOpen = original.search(/```[^\r\n]*\r?\n/i);
      if (genericOpen >= 0 && !/```/.test(original.slice(genericOpen + 3))) {
        payloadEnd = original.length;
      }
    }
    let summary = "";
    if (out.length && payloadEnd >= 0) {
      summary = original
        .slice(payloadEnd)
        .replace(/^[ \t]*```[ \t]*(?:json|document|docx|word|doc)?[ \t]*\r?\n?/i, "")
        .replace(/```[ \t]*$/gm, "")
        .replace(/```[\s\S]*$/g, "")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }
    return {
      ops: out,
      summary: normalizeDocumentSummary(summary),
      clean: s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(),
    };
  }

  /* a name a filesystem will accept, always ending in .docx */
  function safeDocxName(name, fallback) {
    let n = String(name || "")
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\s+/g, "-")
      .replace(/^[.\-]+/, "")
      .slice(0, 80);
    if (!/\.docx$/i.test(n)) n = (n || String(fallback || "document")) + ".docx";
    return n;
  }

  /* ---------------------------------------------------------
     the document card — a built .docx shown in the chat
     --------------------------------------------------------- */

  /* the file rendered the way it will look in Word: used by the compact
     card under the answer and by the full preview in the side pane */
  function docPreviewHtml(doc) {
    const d = doc && doc.data && typeof doc.data === "object" ? doc.data : {};
    const has = (v) => v != null && String(v).trim() !== "";
    const val = (v) => esc(v == null ? "" : String(v)).replace(/\n/g, "<br>");
    const paras = (v) =>
      String(v == null ? "" : v)
        .split(/\n+/)
        .filter((p) => p.trim())
        .map((p) => `<p>${esc(p)}</p>`)
        .join("");
    const metaLine = (a, b) =>
      [a, b].filter(has).map((x) => esc(String(x))).join(" &middot; ");

    if (doc && docTemplateShape(doc.template) === "invoice") {
      const items = Array.isArray(d.items) ? d.items : [];
      const rows = items
        .map(
          (it) =>
            `<tr><td>${val(it && it.description)}</td>` +
            `<td class="num">${val(it && it.quantity)}</td>` +
            `<td class="num">${val(it && it.unitPrice)}</td>` +
            `<td class="num">${val(it && it.amount)}</td></tr>`
        )
        .join("");
      const tot = (label, v, grand) =>
        has(v) ? `<div class="${grand ? "grand" : ""}"><span>${label}</span><b>${val(v)}</b></div>` : "";
      return (
        `<div class="dp-title">${val(d.title || "Invoice")}</div>` +
        (metaLine(d.number, d.date) ? `<div class="dp-meta">${metaLine(d.number, d.date)}</div>` : "") +
        (has(d.from) || has(d.to)
          ? `<div class="dp-cols">` +
            (has(d.from) ? `<div class="dp-col"><span>From</span>${val(d.from)}</div>` : "") +
            (has(d.to) ? `<div class="dp-col"><span>To</span>${val(d.to)}</div>` : "") +
            `</div>`
          : "") +
        (items.length
          ? `<table class="dp-tbl"><thead><tr><th>Description</th><th class="num">Qty</th>` +
            `<th class="num">Unit price</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table>`
          : "") +
        (has(d.subtotal) || has(d.tax) || has(d.total)
          ? `<div class="dp-tot">${tot("Subtotal", d.subtotal)}${tot("Tax", d.tax)}${tot("Total", d.total, true)}</div>`
          : "") +
        (has(d.payment) ? `<p class="dp-foot"><b>Payment:</b> ${val(d.payment)}</p>` : "") +
        (has(d.notes) ? `<p class="dp-foot">${val(d.notes)}</p>` : "")
      );
    }

    const secs = Array.isArray(d.sections)
      ? d.sections
          .filter((s) => s && (has(s.heading) || has(s.body)))
          .map((s) => (has(s.heading) ? `<h4 class="dp-h">${val(s.heading)}</h4>` : "") + paras(s.body))
          .join("")
      : "";
    return (
      `<div class="dp-title">${val(d.title || "Document")}</div>` +
      (has(d.subtitle) ? `<div class="dp-meta">${val(d.subtitle)}</div>` : "") +
      (metaLine(d.date, d.author) ? `<div class="dp-meta">${metaLine(d.date, d.author)}</div>` : "") +
      paras(d.intro) +
      secs +
      (has(d.closing) ? `<div class="dp-closing">${val(d.closing)}</div>` : "")
    );
  }

  /* the card under the answer: file badge, name, page preview, buttons */
  function documentReadySummary(m) {
    const writtenSummary = m && m.doc ? normalizeDocumentSummary(m.doc.summary) : "";
    if (writtenSummary) return writtenSummary;
    const d = m && m.doc && m.doc.data && typeof m.doc.data === "object" ? m.doc.data : {};
    const intro = String(d.intro || "").replace(/\s+/g, " ").trim();
    const sections = Array.isArray(d.sections)
      ? d.sections.map((s) => s && String(s.heading || "").trim()).filter(Boolean)
      : [];
    let summary = "";
    const firstSection = Array.isArray(d.sections) ? d.sections.find((s) => s && String(s.body || "").trim()) : null;
    const firstBody = firstSection && String(firstSection.body || "").replace(/\s+/g, " ").trim();
    if (firstBody) {
      summary = firstBody.length > 220 ? firstBody.slice(0, 217).trimEnd() + "..." : firstBody;
    } else if (sections.length) {
      summary = "The document is organized around " + sections.slice(0, 5).join(", ") + ".";
    } else if (intro) {
      summary = intro.length > 220 ? intro.slice(0, 217).trimEnd() + "..." : intro;
    } else if (String(d.title || "").trim()) {
      summary = "Created with the title \"" + String(d.title).trim() + "\".";
    } else {
      summary = "The Word document has been created and is ready to download.";
    }
    return normalizeDocumentSummary(summary);
  }

  function docCardHtml(m) {
    const doc = m && m.doc;
    if (!doc || !doc.filename) return "";
    const kb = Number(doc.size) > 0 ? Math.max(1, Math.round(Number(doc.size) / 1024)) + " KB" : "";
    return (
      `<figure class="doc-card" data-doc-card="${esc(m.id || "")}">` +
      `<figcaption class="doc-head">` +
      `<span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
      `<span class="doc-id"><b>${esc(doc.filename)}</b>` +
      `<small>Word document${kb ? " &middot; " + kb : ""}</small></span>` +
      `<span class="grow"></span>` +
      `<button type="button" class="btn ghost" data-doc-open>Preview</button>` +
      `<button type="button" class="btn" data-doc-dl>Download</button>` +
      `</figcaption>` +
      `<div class="doc-sheet" data-doc-open title="Click to see the whole document">` +
      docPreviewHtml(doc) +
      `</div>` +
      `</figure>` +
      `<p class="body doc-after-summary" data-doc-summary>${esc(documentReadySummary(m))}</p>`
    );
  }

  function pdfPreviewHtml(pdf) {
    const data = pdf && pdf.data && typeof pdf.data === "object" ? pdf.data : {};
    const has = (value) => value != null && String(value).trim() !== "";
    const val = (value) => esc(value == null ? "" : String(value)).replace(/\n/g, "<br>");
    const paras = (value) =>
      String(value == null ? "" : value)
        .split(/\n+/)
        .filter((paragraph) => paragraph.trim())
        .map((paragraph) => `<p>${esc(paragraph)}</p>`)
        .join("");
    const meta = (first, second) =>
      [first, second].filter(has).map((value) => esc(String(value))).join(" &middot; ");
    const key = String(pdf && pdf.template ? pdf.template : "").toLowerCase();

    if (/invoice|receipt|quotation|quote|bill|statement/.test(key)) {
      const items = Array.isArray(data.items) ? data.items : Array.isArray(data.Items) ? data.Items : [];
      const rows = items.map((item) => {
        if (typeof item !== "object") return `<tr><td>${val(item)}</td><td></td><td></td><td></td></tr>`;
        return `<tr><td>${val(item.description || item.name || "")}</td>` +
          `<td class="num">${val(item.quantity || "")}</td>` +
          `<td class="num">${val(item.unitPrice || "")}</td>` +
          `<td class="num">${val(item.amount || "")}</td></tr>`;
      }).join("");
      const totalLine = (label, value, grand = false) =>
        has(value) ? `<div class="${grand ? "grand" : ""}"><span>${esc(label)}</span><b>${val(value)}</b></div>` : "";
      return (
        `<div class="dp-title">${val(data.title || data.Title || "Invoice")}</div>` +
        (meta(data.number || data.Number, data.date || data.Date) ? `<div class="dp-meta">${meta(data.number || data.Number, data.date || data.Date)}</div>` : "") +
        `<div class="dp-cols">` +
        (has(data.from || data.From) ? `<div class="dp-col"><span>From</span>${val(data.from || data.From)}</div>` : "") +
        (has(data.to || data.To) ? `<div class="dp-col"><span>To</span>${val(data.to || data.To)}</div>` : "") +
        `</div>` +
        (items.length ? `<table class="dp-tbl"><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table>` : "") +
        `<div class="dp-tot">${totalLine("Subtotal", data.subtotal || data.Subtotal)}${totalLine("Tax", data.tax || data.Tax)}${totalLine("Total", data.total || data.Total, true)}</div>` +
        (has(data.payment || data.Payment) ? `<p class="dp-foot"><b>Payment:</b> ${val(data.payment || data.Payment)}</p>` : "") +
        (has(data.notes || data.Notes) ? `<p class="dp-foot">${val(data.notes || data.Notes)}</p>` : "")
      );
    }

    const sections = Array.isArray(data.sections)
      ? data.sections
          .filter((section) => section && (has(section.heading || section.title || section.Heading || section.Title) || has(section.body || section.content || section.Body || section.Content)))
          .map((section) =>
            (has(section.heading || section.title || section.Heading || section.Title)
              ? `<h4 class="dp-h">${val(section.heading || section.title || section.Heading || section.Title)}</h4>`
              : "") +
            paras(section.body || section.content || section.Body || section.Content)
          ).join("")
      : "";
    return (
      `<div class="dp-title">${val(data.title || data.Title || data.name || "Document")}</div>` +
      (has(data.subtitle || data.Subtitle) ? `<div class="dp-meta">${val(data.subtitle || data.Subtitle)}</div>` : "") +
      (meta(data.date || data.Date, data.author || data.Author) ? `<div class="dp-meta">${meta(data.date || data.Date, data.author || data.Author)}</div>` : "") +
      paras(data.intro || data.Intro || data.summary || data.executiveSummary) +
      sections +
      (has(data.closing || data.Closing || data.conclusion || data.Conclusion)
        ? `<div class="dp-closing">${val(data.closing || data.Closing || data.conclusion || data.Conclusion)}</div>`
        : "")
    );
  }

  function pdfCardHtml(m) {
    const pdf = m && m.pdf;
    if (!pdf || !pdf.filename) return "";
    const kb = Number(pdf.size) > 0 ? Math.max(1, Math.round(Number(pdf.size) / 1024)) + " KB" : "";
    const templateName = typeof pdfTemplateName === "function" ? pdfTemplateName(pdf.template || "form") : "PDF Form";
    return (
      `<figure class="doc-card pdf-card" data-pdf-card="${esc(m.id || "")}">` +
      `<figcaption class="doc-head">` +
      `<span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
      `<span class="doc-id"><b>${esc(pdf.filename)}</b><small>${esc(templateName)}${kb ? " &middot; " + kb : ""}</small></span>` +
      `<span class="grow"></span>` +
      `<button type="button" class="btn ghost" data-pdf-open>Preview</button>` +
      `<button type="button" class="btn" data-pdf-dl>Download</button>` +
      `</figcaption>` +
      `<div class="doc-sheet pdf-sheet-preview" data-pdf-open title="Open the PDF preview">${pdfPreviewHtml(pdf)}</div>` +
      `</figure>` +
      `<p class="body doc-after-summary" data-pdf-summary>${esc(pdf.summary || "The AI-authored PDF is formatted, paginated, and ready to preview.")}</p>`
    );
  }

  /* Match the designer layouts in the compact card and full preview. */
  /* designer decks use headingFont/bodyFont/colors{bg,ink,muted,accent,accent2};
     map them onto the preview's legacy design keys (footer is always on) */
  function normalizePptxDesign(design) {
    const d = design && typeof design === "object" ? design : {};
    if (!d.colors || typeof d.colors !== "object") return d;
    return {
      background: d.colors.bg,
      titleColor: d.colors.ink,
      textColor: d.colors.ink,
      accent: d.colors.accent,
      fontTitle: d.headingFont,
      fontBody: d.bodyFont,
      footer: "Confidential",
    };
  }

  /* A filled template: the preview is drawn from the plan and the template's
     own palette, so the card matches the deck the user downloads. */
  /* One slide drawn from whatever it holds: the most title-like value leads,
     every other value follows as its own line. Used whenever a slide's own
     field names do not match the template's kind, so content the model did
     write is never lost to a blank rectangle. */
  function pptSlideFromFields(fields, bar, style) {
    const v = (x) => esc(x == null ? "" : String(x));
    const has = (x) => x != null && String(x).trim() !== "";
    const pt = style.pt || ((size) => `font-size:max(6px,${((Number(size) || 14) * 100 / 960).toFixed(3)}cqw)`);
    const source = fields && typeof fields === "object" ? fields : {};
    const keys = Object.keys(source).filter((k) => has(source[k]));
    if (!keys.length) return "";
    const titleKeys = ["title", "heading", "section_title", "quote", "caption", "left_head", "subtitle", "name", "label"];
    const lead = titleKeys.find((k) => keys.includes(k)) || keys[0];
    const rest = keys.filter((k) => k !== lead);
    const lines = rest
      .map((k) => String(source[k]).split(/\r?\n/).filter((line) => line.trim()))
      .reduce((all, part) => all.concat(part), []);
    return (
      `<div class="ps-title" style="color:#${style.ink};font-family:${v(style.heading)};${pt(24)};font-weight:700">${v(source[lead])}</div>` +
      bar +
      (lines.length
        ? `<div class="ps-body" style="color:#${style.soft};font-family:${v(style.body)};${pt(13)}">` +
          lines.map((line) => `<div class="ps-line">${v(line)}</div>`).join("") +
          `</div>`
        : "")
    );
  }

  /* the words a piece of html actually puts on the screen */
  function pptRenderedText(html) {
    return String(html == null ? "" : html)
      .replace(/<[^>]*>/g, " ")
      .replace(/&[a-z#0-9]+;/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /* Models number slides both ways: the catalog starts at 0, plenty of
     models start at 1. Which base this deck uses is read from the deck
     itself, so a slide lands on the kind it was written for. */
  function pptDeckIndexBase(plan) {
    const indexes = plan
      .map((slide) => Number(slide && slide.index))
      .filter((n) => Number.isFinite(n));
    if (!indexes.length) return 0;
    if (indexes.includes(0)) return 0;
    return Math.min.apply(null, indexes) === 1 ? 1 : 0;
  }

  /* Geometry mirror of the new generator builders. Units are cm/pt,
     converted to slide-relative CSS; no dependency on legacy flex layouts. */
  function pptNewKindPreviewHtml(kind, fields, p, f, slideFields) {
    const W = 33.867, H = 19.05, M = 2.2, CW = W - M * 2;
    const GUTTER = 1.2, COL = (CW - 11 * GUTTER) / 12;
    const span = (n) => n * COL + (n - 1) * GUTTER;
    const colX = (i) => M + i * (COL + GUTTER);
    const token = (name) => fields[name] == null ? "" : String(fields[name]);
    const pos = (x, y, w, h) => `position:absolute;left:${x/W*100}%;top:${y/H*100}%;width:${w/W*100}%;height:${h/H*100}%;box-sizing:border-box;`;
    const box = ({x,y,w,h,fill,geometry="rect"}) => `<div style="${pos(x,y,w,h)}background:#${fill};${geometry === "roundRect" ? `border-radius:${Math.min(w,h)*0.16667/W*100}cqw` : ""}"></div>`;
    const text = ({x,y,w,h,value,size,font,color,bold=false,italic=false,align="left"}) =>
      `<div style="${pos(x,y,w,h)}padding:${0.127/W*100}% ${0.254/W*100}%;color:#${color};font-family:${esc(font)};font-size:${size*100/960}cqw;font-weight:${bold?700:400};font-style:${italic?"italic":"normal"};text-align:${align};line-height:1.2;white-space:pre-wrap;overflow-wrap:break-word">${esc(value)}</div>`;
function statementSlide([statement, attribution, eyebrow], p, f) {
  return { background: { fill: p.ink }, children: [
    text({ x: colX(1), y: 4, w: span(10), h: 1, value: token(eyebrow), size: 12, font: f.body, color: p.bg, align: "center" }),
    text({ x: colX(1), y: 6, w: span(10), h: 6, value: token(statement), size: 54, font: f.heading, color: p.bg, bold: true, align: "center" }),
    text({ x: colX(1), y: 13.5, w: span(10), h: 1.5, value: token(attribution), size: 18, font: f.body, color: p.bg, align: "center" }),
  ] };
}

function heroNumberSlide([heading, value, label, l1, v1, l2, v2], p, f) {
  const children = [
    text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
    text({ x: colX(0), y: 6, w: span(5), h: 6.5, value: token(value), size: 128, font: f.heading, color: p.ink, bold: true }),
    text({ x: colX(0), y: 13, w: span(5), h: 2, value: token(label), size: 13, font: f.body, color: p.ink }),
  ];
  // Three sizes only: support values share the 26 pt heading scale.
  [[l1, v1], [l2, v2]].forEach(([labelName, valueName], i) => {
    const x = colX(5), y = 5.5 + i * 5.8;
    children.push(
      box({ x, y, w: span(6), h: 5.5, fill: p.surface }),
      text({ x: x + 0.7, y: y + 0.7, w: span(6) - 1.4, h: 1.8, value: token(valueName), size: 26, font: f.heading, color: p.ink, bold: true }),
      text({ x: x + 0.7, y: y + 3, w: span(6) - 1.4, h: 1.6, value: token(labelName), size: 13, font: f.body, color: p.ink }),
    );
  });
  return { background: { fill: p.bg }, children };
}

function agendaSlide([heading, ...items], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true })];
  // Detail vocabulary is reserved; v1 deliberately renders titles only.
  items.filter((_, i) => i % 2 === 0).slice(0, 6).forEach((name, i) => {
    const y = 5.5 + i * 2.1;
    children.push(
      text({ x: colX(0), y, w: span(1), h: 1.8, value: String(i + 1), size: 26, font: f.heading, color: p.ink, bold: true }),
      text({ x: colX(1), y, w: span(11), h: 1.8, value: token(name), size: 14, font: f.body, color: p.ink }),
    );
  });
  return { background: { fill: p.bg }, children };
}

function qaSlide([question, note, contact], p, f) {
  return { background: { fill: p.accent }, children: [
    text({ x: colX(1), y: 6, w: span(10), h: 3, value: token(question), size: 72, font: f.heading, color: p.bg, bold: true, align: "center" }),
    text({ x: colX(1), y: 9, w: span(10), h: 2, value: token(note), size: 18, font: f.body, color: p.bg, align: "center" }),
    text({ x: colX(1), y: 15, w: span(10), h: 1.2, value: token(contact), size: 12, font: f.body, color: p.bg, align: "center" }),
  ] };
}

function matrix2x2Slide([heading, xl, xr, yt, yb, ...cells], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 1.3, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true })];
  // Axis labels use ink rather than low-contrast palette muted colors.
  [xl, xr].forEach((name, i) => children.push(text({ x: colX(1 + i * 5), y: 4.3, w: span(5), h: 1, value: token(name), size: 13, font: f.body, color: p.ink, align: "center" })));
  [yt, yb].forEach((name, i) => children.push(text({ x: colX(0), y: 7 + i * 5.8, w: span(1), h: 2.5, value: token(name), size: 13, font: f.body, color: p.ink })));
  for (let i = 0; i < 4; i += 1) {
    const x = colX(1 + (i % 2) * 5), y = 5.5 + Math.floor(i / 2) * 5.8;
    children.push(
      box({ x, y, w: span(5), h: 5.5, fill: p.surface }),
      text({ x: x + 0.7, y: y + 0.5, w: span(5) - 1.4, h: 1.2, value: token(cells[i * 2]), size: 17, font: f.heading, color: p.ink, bold: true }),
      text({ x: x + 0.7, y: y + 2, w: span(5) - 1.4, h: 3, value: token(cells[i * 2 + 1]), size: 13, font: f.body, color: p.ink }),
    );
  }
  return { background: { fill: p.bg }, children };
}

function pyramidSlide([heading, ...tiers], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true })];
  // Four tiers only; tier1 is the narrow surface layer, tier4 the foundation.
  tiers.slice(0, 4).forEach((name, i) => {
    const w = span(5 + 2 * i), x = M + (CW - w) / 2, y = 5.5 + i * 2.4;
    const fill = i % 2 === 0 ? p.accent : p.surface;
    children.push(
      box({ x, y, w, h: 2.2, fill, geometry: "roundRect" }),
      text({ x: x + 0.4, y: y + 0.5, w: w - 0.8, h: 1.2, value: token(name), size: 14, font: f.body, color: i % 2 === 0 ? p.bg : p.ink, align: "center" }),
    );
  });
  return { background: { fill: p.bg }, children };
}

function flowSlide([heading, ...steps], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true })];
  // Approved v1: four span(3) tracks, 1.2 cm gutters. Details and step5
  // remain vocabulary-only; no fourth size or fractional grid tracks.
  steps.filter((_, i) => i % 2 === 0).slice(0, 4).forEach((name, i) => {
    const x = colX(i * 3), w = span(3);
    children.push(
      box({ x, y: 6.5, w, h: 2, fill: p.accent }),
      text({ x: x + 0.4, y: 6.7, w: w - 0.8, h: 1.5, value: String(i + 1).padStart(2, "0"), size: 28, font: f.heading, color: p.bg, bold: true, align: "center" }),
      text({ x, y: 9, w, h: 3, value: token(name), size: 14, font: f.body, color: p.ink, align: "center" }),
    );
    // Separate short bars, not a continuous timeline rule or connectors.
    if (i < 3) children.push(box({ x: x + w + (GUTTER - 0.4) / 2, y: 7.425, w: 0.4, h: 0.15, fill: p.accent }));
  });
  return { background: { fill: p.bg }, children };
}

function barChartSlide([heading, chartTitle, ...pairs], p, f) {
  // Designed mockup, NOT a live chart. Never parse the v1..v5 tokens: content
  // arrives after build, and the filler must not alter this fixed geometry.
  const heights = [4.4, 6.2, 8, 5.1, 3.3];
  const plotX = colX(2), plotW = span(9), baseline = 15.5;
  // Approved local exception: equal slots inside the grid-aligned plot.
  const gap = 0.25, barW = (plotW - 4 * gap) / 5;
  const children = [
    text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
    // Ink is used instead of low-contrast muted colors in some palettes.
    text({ x: plotX, y: 5, w: plotW, h: 1, value: token(chartTitle), size: 13, font: f.body, color: p.ink }),
    box({ x: plotX - 0.04, y: 7.5, w: 0.04, h: 8.04, fill: p.ink }),
    box({ x: plotX, y: baseline, w: plotW, h: 0.04, fill: p.ink }),
  ];
  [0, 25, 50, 75, 100].forEach((tick, i) => {
    const y = baseline - i * 2;
    children.push(
      text({ x: colX(0), y: y - 0.35, w: span(2), h: 0.7, value: String(tick), size: 10, font: f.body, color: p.ink, align: "right" }),
      box({ x: plotX - 0.15, y, w: 0.15, h: 0.04, fill: p.ink }),
    );
  });
  heights.forEach((h, i) => {
    const x = plotX + i * (barW + gap), y = baseline - h;
    // Ink backing gives even low-contrast accent2 a visible boundary.
    children.push(
      box({ x, y, w: barW, h, fill: p.ink }),
      box({ x: x + 0.04, y: y + 0.04, w: barW - 0.08, h: h - 0.08, fill: i === 2 ? p.accent2 : p.accent }),
      text({ x, y: y - 1, w: barW, h: 0.9, value: token(pairs[i * 2 + 1]), size: 13, font: f.body, color: p.ink, align: "center" }),
      text({ x, y: baseline + 0.35, w: barW, h: 1.1, value: token(pairs[i * 2]), size: 10, font: f.body, color: p.ink, align: "center" }),
    );
  });
  children.push(text({ x: plotX, y: 17.2, w: plotW, h: 0.9, value: "Illustrative bar heights — not scaled to values", size: 10, font: f.body, color: p.ink }));
  return { background: { fill: p.bg }, children };
}

function splitCalloutSlide([heading, b1, b2, b3, calloutLabel], p, f) {
  // Colored block only: the filler replaces text, never inserts photos.
  const children = [
    text({ x: colX(0), y: 2.7, w: span(7), h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true }),
    box({ x: colX(7), y: 5.5, w: span(5), h: 10, fill: p.accent2, geometry: "roundRect" }),
    text({ x: colX(7) + 0.7, y: 9.7, w: span(5) - 1.4, h: 1.6, value: token(calloutLabel), size: 14, font: f.heading, color: p.ink, align: "center" }),
  ];
  [b1, b2, b3].forEach((name, i) => {
    const y = 5.5 + i * 3;
    children.push(
      text({ x: colX(0), y, w: 0.8, h: 2.2, value: "•", size: 14, font: f.body, color: p.ink }),
      text({ x: colX(0) + 0.8, y, w: span(7) - 0.8, h: 2.2, value: token(name), size: 14, font: f.body, color: p.ink }),
    );
  });
  return { background: { fill: p.bg }, children };
}

function gallerySlide([heading, ...captions], p, f) {
  const children = [text({ x: colX(0), y: 2.7, w: span(12), h: 2.1, value: token(heading), size: 28, font: f.heading, color: p.ink, bold: true })];
  // Approved grid positions take precedence over the conflicting 0.3 cm gap.
  // These decorative blocks are not pictures or picture placeholders.
  captions.slice(0, 6).forEach((name, i) => {
    const x = colX((i % 3) * 4), y = i < 3 ? 5.5 : 11.5;
    children.push(
      box({ x, y, w: span(3), h: 4, fill: i % 2 === 0 ? p.surface : p.accent2, geometry: "roundRect" }),
      // Ink keeps small captions readable across every palette.
      text({ x, y: y + 4.8, w: span(3), h: 1.1, value: token(name), size: 12, font: f.body, color: p.ink }),
    );
  });
  return { background: { fill: p.bg }, children };
}

    const kinds = { splitCallout: splitCalloutSlide, gallery: gallerySlide, barChart: barChartSlide, pyramid: pyramidSlide, flow: flowSlide, statement: statementSlide, heroNumber: heroNumberSlide, agenda: agendaSlide, qa: qaSlide, matrix2x2: matrix2x2Slide };
    const names = {"statement": ["text", "attribution", "eyebrow"], "heroNumber": ["heading", "value", "label", "s1_label", "s1_value", "s2_label", "s2_value"], "agenda": ["heading", "a1", "a1_detail", "a2", "a2_detail", "a3", "a3_detail", "a4", "a4_detail", "a5", "a5_detail", "a6", "a6_detail"], "qa": ["question", "note", "contact"], "matrix2x2": ["heading", "axis_x_left", "axis_x_right", "axis_y_top", "axis_y_bottom", "tl_head", "tl_body", "tr_head", "tr_body", "bl_head", "bl_body", "br_head", "br_body"], "pyramid": ["heading", "tier1", "tier2", "tier3", "tier4"], "flow": ["heading", "s1", "s1_detail", "s2", "s2_detail", "s3", "s3_detail", "s4", "s4_detail", "s5", "s5_detail"], "barChart": ["heading", "chart_title", "c1", "v1", "c2", "v2", "c3", "v3", "c4", "v4", "c5", "v5"], "splitCallout": ["heading", "b1", "b2", "b3", "callout_label"], "gallery": ["heading", "cap1", "cap2", "cap3", "cap4", "cap5", "cap6"]};
    if (kind === "agenda") {
      const active = Array.isArray(slideFields) ? slideFields : Object.keys(fields);
      const rows = Math.min(6, Math.max(4, ...active.filter((name) => /^a\d+$/.test(name)).map((name) => Number(name.slice(1)))));
      names.agenda = names.agenda.slice(0, 1 + rows * 2);
    }
    return kinds[kind](names[kind], p, f).children.join("");
  }

  /* Existing content kinds: geometry and font sizes mirror the generator. */
  function pptContentKindPreviewHtml(kind, fields, p, f) {
    const W = 33.867, H = 19.05, M = 2.2, CW = W - M * 2;
    const GUTTER = 1.2, COL = (CW - 11 * GUTTER) / 12;
    const span = (n) => n * COL + (n - 1) * GUTTER;
    const colX = (i) => M + i * (COL + GUTTER);
    const corrected13 = {"7B8794":"1F2933", "5E8073":"062C22", "5A7F85":"062A2E", "5C7A99":"0B2545"};
    const token = (name) => fields[name] == null ? "" : String(fields[name]);
    const pos = (x,y,w,h) => `position:absolute;left:${x/W*100}%;top:${y/H*100}%;width:${w/W*100}%;height:${h/H*100}%;box-sizing:border-box;`;
    const box = ({x,y,w,h,fill}) => `<div style="${pos(x,y,w,h)}background:#${fill}"></div>`;
    const text = ({x,y,w,h,value,size,font,color,bold=false,italic=false,align="left"}) =>
      `<div style="${pos(x,y,w,h)}padding:${0.127/W*100}% ${0.254/W*100}%;color:#${size===13 ? corrected13[color] || color : color};font-family:${esc(font)};font-size:${size*100/960}cqw;font-weight:${bold?700:400};font-style:${italic?"italic":"normal"};text-align:${align};line-height:1.2;white-space:pre-wrap;overflow-wrap:break-word">${esc(value)}</div>`;
    const footer = (p) => box({x:0,y:H-.75,w:W,h:.75,fill:p.accent});
function bulletsSlide([heading, ...bullets], p, f) {
  const children = [
    box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 32, font: f.heading, color: p.ink, bold: true }),
  ];
  // Three short supports span y=5..17. The boxes are 2.4cm tall, separated
  // by 2.4cm gaps; this avoids both a full-width oversized body box and the
  // legacy bottom dead band. Step 7 handles warnings for extra payload keys.
  bullets.slice(0, 3).forEach((name, i) => {
    const y = 5 + i * 4.8;
    children.push(
      text({ x: M, y, w: 0.7, h: 2.4, value: "•", size: 14, font: f.body, color: p.ink }),
      text({ x: M + 0.7, y, w: CW - 0.7, h: 2.4, value: token(name), size: 14, font: f.body, color: p.ink }),
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function twoColSlide([heading, lh, lb, rh, rb], p, f) {
  const cardW = span(6);
  const leftX = colX(0);
  const rightX = colX(6);
  return {
    background: { fill: p.bg },
    children: [
      box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
      text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
      box({ x: leftX, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      box({ x: rightX, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      text({ x: leftX + 0.7, y: 6.2, w: cardW - 1.4, h: 1.6, value: token(lh), size: 17, font: f.heading, color: p.accent, bold: true }),
      text({ x: leftX + 0.7, y: 8.0, w: cardW - 1.4, h: 6.4, value: token(lb), size: 13, font: f.body, color: p.ink }),
      text({ x: rightX + 0.7, y: 6.2, w: cardW - 1.4, h: 1.6, value: token(rh), size: 17, font: f.heading, color: p.accent, bold: true }),
      text({ x: rightX + 0.7, y: 8.0, w: cardW - 1.4, h: 6.4, value: token(rb), size: 13, font: f.body, color: p.ink }),
      footer(p),
    ],
  };
}

function statsSlide([heading, l1, v1, l2, v2, l3, v3], p, f) {
  const cardW = span(4);
  const rows = [
    [l1, v1],
    [l2, v2],
    [l3, v3],
  ];
  const children = [
    box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 26, font: f.heading, color: p.ink, bold: true }),
  ];
  rows.forEach(([label, value], i) => {
    const x = colX(i * 4);
    children.push(
      box({ x, y: 6.0, w: cardW, h: 7.4, fill: p.surface }),
      box({ x, y: 6.0, w: cardW, h: 0.22, fill: p.accent }),
      text({ x: x + 0.8, y: 7.2, w: cardW - 1.6, h: 3.2, value: token(value), size: 34, font: f.heading, color: p.accent, bold: true }),
      text({ x: x + 0.8, y: 10.6, w: cardW - 1.6, h: 2.2, value: token(label), size: 13, font: f.body, color: p.muted })
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function compareSlide([heading, lh, lb, rh, rb], p, f) {
  const cardW = span(6);
  const leftX = colX(0);
  const rightX = colX(6);
  return {
    background: { fill: p.bg },
    children: [
      box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
      text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
      box({ x: leftX, y: 5.6, w: cardW, h: 9.6, fill: p.accent }),
      box({ x: rightX, y: 5.6, w: cardW, h: 9.6, fill: p.surface }),
      text({ x: leftX + 0.7, y: 6.2, w: cardW - 1.4, h: 1.8, value: token(lh), size: 18, font: f.heading, color: p.bg, bold: true }),
      text({ x: leftX + 0.7, y: 8.2, w: cardW - 1.4, h: 6.2, value: token(lb), size: 13, font: f.body, color: p.bg }),
      text({ x: rightX + 0.7, y: 6.2, w: cardW - 1.4, h: 1.8, value: token(rh), size: 18, font: f.heading, color: p.accent, bold: true }),
      text({ x: rightX + 0.7, y: 8.2, w: cardW - 1.4, h: 6.2, value: token(rb), size: 13, font: f.body, color: p.ink }),
      footer(p),
    ],
  };
}

function timelineSlide([heading, t1, d1, t2, d2, t3, d3, t4, d4], p, f) {
  /* Legacy 4-card row: gap 1.0, card width 6.617. This row is NOT on the
     uniform grid (span(3) would be 6.467 with the 1.2 gutter), so its track
     values are kept verbatim for pixel identity; snapping to the grid would
     change card widths and positions. */
  const cardW = (CW - 3.0) / 4;
  const rows = [
    [t1, d1],
    [t2, d2],
    [t3, d3],
    [t4, d4],
  ];
  const children = [
    box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
    box({ x: M, y: 7.4, w: CW, h: 0.18, fill: p.accent2 }),
  ];
  rows.forEach(([title, detail], i) => {
    const x = M + i * (cardW + 1.0);
    children.push(
      box({ x, y: 6.2, w: cardW, h: 7.2, fill: p.surface }),
      box({ x: x + 0.6, y: 6.9, w: 1.6, h: 1.6, fill: p.accent }),
      text({ x: x + 0.7, y: 8.9, w: cardW - 1.4, h: 1.6, value: token(title), size: 15, font: f.heading, color: p.accent, bold: true }),
      text({ x: x + 0.7, y: 10.6, w: cardW - 1.4, h: 2.4, value: token(detail), size: 12, font: f.body, color: p.ink })
    );
  });
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function tableSlide([heading, c1, c2, c3, ...cells], p, f) {
  const rows = Math.max(1, Math.floor(cells.length / 3));
  /* Legacy table columns: unequal widths (9.4/9.4/8.4) on 0.5 gaps — not
     expressible on the uniform grid (span(4) would be 9.022 at colX(4i)),
     so the track values are kept verbatim for pixel identity. The local is
     named cellX so it cannot shadow the grid's colX(). */
  const cellX = [M, M + 9.9, M + 19.8];
  const colW = [9.4, 9.4, 8.4];
  const top = 5.6;
  const rowH = Math.min(1.9, (H - top - 1.6) / rows);
  const children = [
    box({ x: M, y: 2.0, w: 5.4, h: 0.24, fill: p.accent2 }),
    text({ x: M, y: 2.7, w: CW, h: 2.1, value: token(heading), size: 30, font: f.heading, color: p.ink, bold: true }),
    box({ x: M, y: top, w: CW, h: rowH, fill: p.accent }),
  ];
  [c1, c2, c3].forEach((name, i) => {
    children.push(
      text({ x: cellX[i] + 0.5, y: top + 0.35, w: colW[i] - 1, h: rowH - 0.6, value: token(name), size: 13, font: f.heading, color: p.bg, bold: true })
    );
  });
  for (let r = 0; r < rows; r += 1) {
    const y = top + rowH * (r + 1);
    if (r % 2 === 0) children.push(box({ x: M, y, w: CW, h: rowH, fill: p.surface }));
    for (let c = 0; c < 3; c += 1) {
      const name = cells[r * 3 + c];
      if (!name) continue;
      children.push(
        text({ x: cellX[c] + 0.5, y: y + 0.3, w: colW[c] - 1, h: rowH - 0.5, value: token(name), size: 12, font: f.body, color: p.ink })
      );
    }
  }
  children.push(footer(p));
  return { background: { fill: p.bg }, children };
}

function quoteSlide([quote, author], p, f) {
  return {
    // off-grid: full-bleed panel — slide background, not grid-tracked.
    background: { fill: p.accent },
    children: [
      box({ x: colX(0), y: 5.4, w: 0.32, h: 8.2, fill: p.accent2 }),
      text({ x: colX(0) + 1.2, y: 5.4, w: span(12) - 2.4, h: 6.4, value: "“" + token(quote) + "”", size: 32, font: f.heading, color: p.bg, italic: true }),
      text({ x: colX(0) + 1.2, y: 12.2, w: span(12) - 2.4, h: 1.6, value: token(author), size: 14, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function titleSlide([title, subtitle, date], p, f) {
  return {
    background: { fill: p.accent },
    children: [
      box({ x: M, y: 5.9, w: 0.32, h: 5.6, fill: p.accent2 }),
      text({ x: M + 1.1, y: 5.7, w: CW - 1.1, h: 4.6, value: token(title), size: 40, font: f.heading, color: p.bg, bold: true }),
      text({ x: M + 1.1, y: 10.6, w: CW - 1.1, h: 1.8, value: token(subtitle), size: 18, font: f.body, color: p.bg }),
      text({ x: M + 1.1, y: 12.9, w: CW - 1.1, h: 1.2, value: token(date), size: 12, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function sectionSlide([title, subtitle], p, f) {
  return {
    background: { fill: p.ink },
    children: [
      box({ x: M, y: 8.4, w: 3.2, h: 0.22, fill: p.accent2 }),
      text({ x: M, y: 9.0, w: CW, h: 3.4, value: token(title), size: 34, font: f.heading, color: p.bg, bold: true }),
      text({ x: M, y: 12.4, w: CW, h: 1.6, value: token(subtitle), size: 15, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

function closingSlide([title, subtitle, contact], p, f) {
  return {
    background: { fill: p.ink },
    children: [
      box({ x: M, y: 6.2, w: 3.2, h: 0.22, fill: p.accent2 }),
      text({ x: M, y: 6.9, w: CW, h: 3.6, value: token(title), size: 36, font: f.heading, color: p.bg, bold: true }),
      text({ x: M, y: 10.8, w: CW, h: 1.8, value: token(subtitle), size: 16, font: f.body, color: p.bg }),
      text({ x: M, y: 13.0, w: CW, h: 1.4, value: token(contact), size: 12, font: f.body, color: p.bg }),
      box({ x: 0, y: H - 0.75, w: W, h: 0.75, fill: p.accent2 }),
    ],
  };
}

    const names = {
      quote:["quote","author"], title:["title","subtitle","date"], section:["section_title","section_note"], closing:["title","subtitle","contact"],
      bullets: ["heading", "b1", "b2", "b3"],
      twoCol: ["heading", "left_head", "left_body", "right_head", "right_body"],
      compare: ["heading", "left_head", "left_body", "right_head", "right_body"],
      stats: ["heading", "s1_label", "s1_value", "s2_label", "s2_value", "s3_label", "s3_value"],
      timeline: ["heading", "t1", "t1_detail", "t2", "t2_detail", "t3", "t3_detail", "t4", "t4_detail"],
    };
    if (kind === "table") {
      const rows = Math.max(1, ...Object.keys(fields).filter((k)=>/^r\d+c[123]$/.test(k)).map((k)=>Number(k.match(/^r(\d+)/)[1])));
      names.table = ["heading", "col1", "col2", "col3", ...Array.from({length:rows},(_,r)=>[1,2,3].map((c)=>`r${r+1}c${c}`)).flat()];
    }
    const kinds = { quote:quoteSlide, title:titleSlide, section:sectionSlide, closing:closingSlide, bullets:bulletsSlide, twoCol:twoColSlide, stats:statsSlide, compare:compareSlide, timeline:timelineSlide, table:tableSlide };
    return kinds[kind](names[kind],p,f).children.join("");
  }

  function pptDeckPreviewHtml(pptx, limit) {
    const entry = typeof pptTemplateEntry === "function" ? pptTemplateEntry(pptx && pptx.template) : null;
    const c = (entry && entry.colors) ||
      { bg: "FFFFFF", ink: "101828", muted: "667085", accent: "0F2A4A", accent2: "3B82F6", surface: "EEF2F7" };
    const f = (entry && entry.fonts) || { heading: "Georgia", body: "Arial" };
    const kinds = entry && Array.isArray(entry.slides) ? entry.slides : [];
    const plan = pptx && pptx.plan && Array.isArray(pptx.plan.slides)
      ? pptx.plan.slides.slice().sort((a, b) => Number(a.index) - Number(b.index))
      : [];
    const pt = (size) => `font-size:max(6px,${((Number(size) || 14) * 100 / 960).toFixed(3)}cqw)`;
    const v = (x) => esc(x == null ? "" : String(x));
    const has = (x) => x != null && String(x).trim() !== "";
    const base = pptDeckIndexBase(plan);
    const rendered = plan
      .map((slide, i) => {
        const fields = (slide && slide.fields && typeof slide.fields === "object") ? slide.fields : {};
        const given = Number(slide && slide.index);
        /* the kind comes from where the slide sits in the template, with the
           deck's own numbering taken into account; a slide numbered past the
           end of the template falls back to its position in the deck */
        let index = Number.isFinite(given) ? given - base : i;
        if (!(index >= 0 && index < kinds.length)) index = i < kinds.length ? i : kinds.length - 1;
        const kind = (kinds[index] && kinds[index].kind) || (index === 0 ? "title" : "bullets");
        const dark = kind === "statement" || kind === "qa" || kind === "title" || kind === "section" || kind === "quote" || kind === "closing";
        const bg = dark ? (kind === "statement" || kind === "section" || kind === "closing" ? c.ink : c.accent) : c.bg;
        const ink = dark ? c.bg : c.ink;
        const soft = dark ? c.bg : c.muted;
        const bar = `<div class="ps-accent" style="background:#${c.accent2}"></div>`;
        let body = "";

        if (["title", "section", "quote", "closing", "bullets", "twoCol", "stats", "compare", "timeline", "table"].includes(kind)) {
          body = pptContentKindPreviewHtml(kind, fields, c, f);
        } else if (["statement", "heroNumber", "agenda", "qa", "matrix2x2", "pyramid", "flow", "barChart", "splitCallout", "gallery"].includes(kind)) {
          body = pptNewKindPreviewHtml(kind, fields, c, f, kinds[index] && kinds[index].fields);

        }

        /* The kind says how to lay a slide out; the words are whatever the
           model wrote. When the kind's own keys are not the ones the model
           used, the layout above comes out empty - so the slide is drawn
           from the content it really carries instead of showing nothing. */
        if (!pptRenderedText(body)) body = pptSlideFromFields(fields, bar, {
          ink, soft, heading: f.heading, body: f.body, pt,
        });

        return (
          `<div class="ps-slide" data-ps="${i + 1}" style="background:#${bg};font-family:${v(f.body)};${["statement", "heroNumber", "agenda", "qa", "matrix2x2", "pyramid", "flow", "barChart", "splitCallout", "gallery", "title", "section", "closing", "bullets", "twoCol", "stats", "compare", "timeline", "table"].includes(kind) ? "padding:0;display:block" : ""}">` +
          body +
          `</div>`
        );
      });

    /* A sheet nothing was written on — or one whose fields do not match the
       slide kind, so no text lands — would look like a broken preview. The
       shortened card therefore leads with a slide that really shows text;
       the full preview keeps every slide, blank ones included. */
    const hasText = (html) => pptRenderedText(html) !== "";
    const withText = rendered.filter(hasText);
    const shown = typeof limit === "number" && limit > 0
      ? (withText.length ? withText : rendered).slice(0, limit)
      : rendered;

    return shown.join("");
  }

  function pptxPreviewHtml(pptx, limit) {
    /* a filled template renders from its plan; only the legacy
       code-built deck uses the designer JSON below */
    if (pptx && pptx.plan) return pptDeckPreviewHtml(pptx, limit);
    const slides = pptx && Array.isArray(pptx.slides) ? pptx.slides : [];
    const design = normalizePptxDesign((pptx && pptx.design) || {});
    const has = (v) => v != null && String(v).trim() !== "";
    const val = (v) => esc(v == null ? "" : String(v));
    /* one point on the sheet: the sheet is 13.333in = 960pt wide and its
       width is 100 container units, so pt -> cqw is a fixed ratio */
    const pt = (size) => `font-size:max(6px,${((Number(size) || 14) * 100 / 960).toFixed(3)}cqw)`;
    const lines = (v) =>
      String(v == null ? "" : v)
        .split(/\r?\n/)
        .map((line) => `<div class="ps-line">${line.trim() ? val(line) : "<br>"}</div>`)
        .join("");
    const shown = typeof limit === "number" && limit > 0 ? slides.slice(0, limit) : slides;
    return shown
      .map((slide, i) => {
        const s = slide && typeof slide === "object" ? slide : {};
        /* layout slides carry placeholder values: show the most meaningful
           one as the title and the rest as body lines */
        const shownTitle = has(s.title) ? s.title
          : has(s.quote) ? s.quote
          : has(s.caption) ? s.caption
          : has(s.subtitle) ? s.subtitle
          : has(s.leftHead) ? s.leftHead
          : s.layout ? String(s.layout)
          : "Slide " + (i + 1);
        const shownBody = has(s.body) ? s.body
          : Object.keys(s).filter((k) => k !== "layout" && k !== "title" && has(s[k])).map((k) => s[k]).join("\n");
        const bg = /^[\da-f]{6}$/i.test(String(design.background || "")) ? design.background : "F7F7F5";
        const tc = /^[\da-f]{6}$/i.test(String(design.titleColor || "")) ? design.titleColor : "1A1A2E";
        const bc = /^[\da-f]{6}$/i.test(String(design.textColor || "")) ? design.textColor : "333333";
        const ac = /^[\da-f]{6}$/i.test(String(design.accent || "")) ? design.accent : "E94560";
        return (
          `<div class="ps-slide" data-ps="${i + 1}" style="background:#${bg}${design.fontBody ? ";font-family:" + val(design.fontBody) : ""}">` +
          `<div class="ps-title" style="color:#${tc}${design.fontTitle ? ";font-family:" + val(design.fontTitle) : ""};${pt(s.titleSize || design.titleSize || 28)}">${val(shownTitle)}</div>` +
          `<div class="ps-accent" style="background:#${ac}"></div>` +
          (has(shownBody) ? `<div class="ps-body" style="color:#${bc};${pt(s.bodySize || design.bodySize || 15)}">${lines(shownBody)}</div>` : "") +
          (design.footer ? `<div class="ps-foot">${val(design.footer)}</div>` : "") +
          `</div>`
        );
      })
      .join("");
  }

  function pptxReadySummary(m) {
    const written = m && m.pptx ? String(m.pptx.summary || "").trim() : "";
    if (written) return written;
    const deck = m && m.pptx;
    if (deck && deck.plan && Array.isArray(deck.plan.slides)) {
      const ordered = deck.plan.slides.slice().sort((a, b) => Number(a.index) - Number(b.index));
      const names = ordered
        .map((slide) => String((slide.fields && (slide.fields.heading || slide.fields.section_title || slide.fields.title)) || "").trim())
        .filter(Boolean);
      if (!ordered.length) return "The slide deck has been created and is ready to download.";
      const what = typeof pptTemplateName === "function" ? pptTemplateName(deck.template) : "deck";
      return "A " + ordered.length + "-slide " + what + (names.length ? " covering " + names.slice(0, 4).join(", ") : "") + ".";
    }
    const slides = (m && m.pptx && Array.isArray(m.pptx.slides)) ? m.pptx.slides : [];
    const titles = slides.map((s) => String(s && s.title || "").trim()).filter(Boolean);
    if (!slides.length) return "The slide deck has been created and is ready to download.";
    const head = "A " + slides.length + "-slide deck" + (titles.length ? " covering " + titles.slice(0, 4).join(", ") : "");
    return head + ".";
  }

  /* the card under the answer: file badge, name, slide preview, buttons */
  function pptxCardHtml(m) {
    const pptx = m && m.pptx;
    if (!pptx || !pptx.filename) return "";
    const slides = Array.isArray(pptx.slides) ? pptx.slides : [];
    const count = pptx.plan && Array.isArray(pptx.plan.slides) ? pptx.plan.slides.length : slides.length;
    const kb = Number(pptx.size) > 0 ? Math.max(1, Math.round(Number(pptx.size) / 1024)) + " KB" : "";
    return (
      `<figure class="doc-card pptx-card" data-pptx-card="${esc(m.id || "")}">` +
      `<figcaption class="doc-head">` +
      `<span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
      `<span class="doc-id"><b>${esc(pptx.filename)}</b>` +
      `<small>PowerPoint deck · ${count} slide${count === 1 ? "" : "s"}${kb ? " &middot; " + kb : ""}</small>` +
      (pptx.previewOnly ? `<small>Preview only — no file could be built on this device</small>` : "") +
      `</span>` +
      `<span class="grow"></span>` +
      `<button type="button" class="btn ghost" data-pptx-open>Preview</button>` +
      (pptx.previewOnly ? "" : `<button type="button" class="btn" data-pptx-dl>Download</button>`) +
      `</figcaption>` +
      `<div class="doc-sheet pptx-sheet-preview" data-pptx-open title="Click to see the whole deck">` +
      pptxCardPreviewHtml(pptx, 1) +
      (count > 1 ? `<div class="ps-more">+ ${count - 1} more slide${count === 2 ? "" : "s"}</div>` : "") +
      `</div>` +
      `</figure>` +
      pptxNoteHtml(m)
    );
  }

  /* The note under the card repeats what the deck holds, or what the model
     wrote after the block. When the reply above already ends with those very
     words, printing them again is just noise — so it is left out. */
  function pptxNoteHtml(m) {
    const note = String(pptxReadySummary(m) || "").trim();
    if (!note) return "";
    const said = String((m && m.content) || "").replace(/\s+/g, " ").trim();
    if (said === note || (said.length > note.length && said.slice(-note.length) === note)) return "";
    return `<p class="body doc-after-summary" data-pptx-summary>${esc(note)}</p>`;
  }

  /* ---------------------------------------------------------
     the PowerPoint block: a template id plus the content for
     every slide of that template
     --------------------------------------------------------- */

  /* a name a filesystem accepts, always ending in .pptx */
  function pptxFilename(raw, fallback) {
    let n = String(raw == null ? "" : raw).trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "-");
    /* never let a name walk out of the download folder */
    while (/^\./.test(n)) n = n.slice(1);
    n = n.replace(/^[-]+/, "");
    if (!n) n = String(fallback || "presentation") + ".pptx";

    if (!/\.pptx$/i.test(n)) n += ".pptx";
    return n.slice(0, 80);
  }

  const PPT_FENCE_RE =
    /(?:```[ \t]*(?:pptx|ppt|powerpoint|slides?|deck|presentation)\b|(?:^|\n)[ \t]*(?:pptx|powerpoint|slides?|deck)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[]))/i;

  /* field names that only ever belong to a slide: a block whose slides carry
     them is a deck, even when the model forgot to name a template */
  const PPT_SLIDE_FIELD_RE =
    /^(title|heading|subtitle|body|quote|caption|section_title|section_note|left_head|left_body|right_head|right_body|col[1-3]|b\d+|s\d+_(?:label|value)|t\d+(?:_detail)?|r\d+c\d+|layout|notes|image|bullets?|points?|content|text)$/i;

  function pptLooksLikeSlide(slide) {
    if (!slide || typeof slide !== "object") return false;
    if (slide.fields && typeof slide.fields === "object") return Object.keys(slide.fields).length > 0;
    return Object.keys(slide).some((k) => PPT_SLIDE_FIELD_RE.test(k));
  }

  /* Is this JSON a deck? `mode` is "deck" when the block was written inside a
     deck fence (```pptx and friends): there, slides alone are enough, because
     the model has already said what it is writing. Inside any other fence the
     block has to look unmistakably like a file before it is taken. */
  function isPptOpPayload(o, mode) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return false;
    const named = typeof o.template === "string" || typeof o.kind === "string" || typeof o.deck === "string";
    const slides = pptSlidesArray(o.slides);
    if (!slides.length) return false;
    /* at least one slide has to carry real content, otherwise the block is
       prose and must be left alone */
    if (!slides.some((slide) => {
      if (!slide || typeof slide !== "object") return false;
      if (slide.fields && typeof slide.fields === "object") return Object.keys(slide.fields).length > 0;
      return Object.keys(slide).filter((k) => k !== "index" && k !== "kind").length > 0;
    })) return false;
    if (named) return true;
    const fileish = typeof o.filename === "string" || typeof o.file === "string" ||
      typeof o.name === "string" || typeof o.title === "string";
    const slideish = slides.some(pptLooksLikeSlide);
    if (mode === "deck") return fileish || slideish;
    return fileish && slideish;
  }

  /* slides may arrive as an array (normal), as an object keyed by number, or
     as a single slide object — normalise all three before anything reads it */
  function pptSlidesArray(raw) {
    if (Array.isArray(raw)) return raw.filter((s) => s && typeof s === "object");
    if (raw && typeof raw === "object") {
      const values = Object.values(raw).filter((s) => s && typeof s === "object");
      return values.length ? values : [raw];
    }
    return [];
  }

  function parsePptOpsBody(body) {
    const raw = String(body == null ? "" : body).trim();
    if (!raw) return [];
    let value = null;
    try {
      value = JSON.parse(raw);
    } catch {
      const found = raw.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
      if (!found) return [];
      try {
        value = JSON.parse(found[0]);
      } catch {
        return [];
      }
    }
    return (Array.isArray(value) ? value : [value]).filter((o) => o && typeof o === "object");
  }

  /* A deck the model never finished writing: keep every slide that is whole
     and drop the half-written line at the end, so a cut-off stream still
     produces the deck instead of a wall of JSON. */
  function pptSalvageTruncated(body) {
    const raw = String(body == null ? "" : body);
    if (!raw.trim()) return raw;
    try {
      JSON.parse(raw);
      return raw;
    } catch {}
    const start = raw.search(/[{[]/);
    if (start < 0) return raw;
    /* walk the JSON and remember where the last complete value ended; quotes
       are skipped so braces inside text do not confuse the walk */
    let depth = 0;
    let inString = false;
    let escaped = false;
    let lastWhole = -1;
    for (let i = start; i < raw.length; i += 1) {
      const ch = raw[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') { inString = true; continue; }
      if (ch === "{" || ch === "[") depth += 1;
      else if (ch === "}" || ch === "]") {
        depth -= 1;
        lastWhole = i;
        if (depth <= 0) break;
      }
    }
    if (lastWhole < 0) return raw;
    const cut = raw.slice(0, lastWhole + 1);
    /* close what is still open — the slides array, the deck object, maybe a
       half-written string — and keep the first closing that parses */
    for (const tail of ["", "]", "]}", '"]}', "}", '"}', "\"]}"]) {
      try {
        JSON.parse(cut + tail);
        return cut + tail;
      } catch {}
    }
    return raw;
  }

  function extractPptOps(text) {
    const out = [];
    const original = String(text == null ? "" : text);
    let s = original;

    /* the documented form: ```pptx ... ``` — inside a deck fence the slides
       themselves are enough, a model that leaves out the template name still
       gets its deck instead of its JSON printed on the screen */
    s = s.replace(/```[ \t]*(?:pptx|ppt|powerpoint|slides?|deck|presentation)[ \t]*\r?\n?([\s\S]*?)```/gi, (m, body) => {
      const ops = parsePptOpsBody(body).filter((o) => isPptOpPayload(o, "deck"));
      if (!ops.length) return m; // prose, not a tool call -> leave the block alone
      ops.forEach((o) => out.push(o));
      return "";
    });

    /* a model that labels the fence ```json by accident */
    s = s.replace(/```[^\r\n]*\r?\n([\s\S]*?)```/gi, (m, body) => {
      const ops = parsePptOpsBody(body).filter((o) => isPptOpPayload(o));
      if (!ops.length) return m;
      ops.forEach((o) => out.push(o));
      return "";
    });

    /* no fence at all: the marker alone on a line, then the JSON */
    for (;;) {
      const plain = /(?:^|\n)[ \t]*(?:pptx|slides|deck)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[])/gi.exec(s);
      if (!plain) break;
      const start = plain.index + plain[0].length;
      let end = typeof findJsonValueEnd === "function" ? findJsonValueEnd(s, start) : -1;
      if (end < 0) end = s.length;
      const ops = parsePptOpsBody(s.slice(start, end)).filter((o) => isPptOpPayload(o, "deck"));
      if (!ops.length) break;
      ops.forEach((o) => out.push(o));
      s = s.slice(0, plain.index) + "\n" + s.slice(end);
    }

    /* A deck fence that never got closed: the reply was cut off, or the model
       simply never wrote the last line. The slides that did arrive become the
       deck, and the block is never printed as JSON on the screen. */
    for (let guard = 0; guard < 20; guard += 1) {
      const openFence = /```[ \t]*(?:pptx|ppt|powerpoint|slides?|deck|presentation)[ \t]*\r?\n?([\s\S]*)$/i.exec(s);
      if (!openFence) break;
      /* only what belongs to that block: a second fence means it ended there */
      let body = openFence[1];
      const nextFence = body.indexOf("```");
      const closed = nextFence >= 0;
      if (closed) body = body.slice(0, nextFence);
      const ops = parsePptOpsBody(pptSalvageTruncated(body)).filter((o) => isPptOpPayload(o, "deck"));
      /* A closed block that holds no deck is ordinary writing that happens
         to carry a deck-ish label: it belongs to the reply and must stay.
         An open one that is not a deck either is left alone as well - only
         a block that really is a deck, finished or cut off, is taken out. */
      if (!ops.length && closed) break;
      ops.forEach((o) => out.push(o));
      /* a half-written deck is not shown to the user either way: the words
         before it stay, the JSON goes */
      const consumed = openFence[0].length - (openFence[1].length - body.length);
      s = (s.slice(0, openFence.index) + s.slice(openFence.index + consumed)).replace(/\s+$/, "");
    }

    /* what the model wrote after the block is the note on the card, the same
       way the document and PDF tools read theirs */
    let summary = "";
    const fenceRe = /```[ \t]*(?:pptx|ppt|powerpoint|slides?|deck|presentation)[ \t]*\r?\n?[\s\S]*?```/gi;
    let hit = null;
    let found;
    while ((found = fenceRe.exec(original)) !== null) hit = found;
    if (hit) summary = original.slice(hit.index + hit[0].length).replace(/```[\s\S]*$/g, " ").replace(/\s+/g, " ").trim();
    /* A model that was nudged to continue can leave a second block behind
       the first one: what follows is then machine data again, not the note
       it meant to write. Only real prose is kept as the card's note. */
    if (summary && (/"(?:slides|template|kind|deck|fields)"\s*:/.test(summary) ||
        /^\s*(?:pptx|ppt|powerpoint|slides?|deck|presentation)\b[\s\S]*$/i.test(summary))) {
      summary = "";
    }

    return { ops: out, clean: s, summary };
  }

  /* the message node is never rebuilt after the answer finishes, so the
     card is put into the live node once the file exists */
  function refreshDocCard(m, node) {
    const host = node || $("#threadInner").querySelector('[data-id="' + (m && m.id) + '"]');
    if (!host) return;
    const old = host.querySelector("[data-doc-card]");
    if (old) old.remove();
    const oldPdf = host.querySelector("[data-pdf-card]");
    if (oldPdf) oldPdf.remove();
    const oldPptx = host.querySelector("[data-pptx-card]");
    if (oldPptx) oldPptx.remove();
    host.querySelectorAll("[data-doc-summary]").forEach((el) => el.remove());
    host.querySelectorAll("[data-pdf-summary]").forEach((el) => el.remove());
    host.querySelectorAll("[data-pptx-summary]").forEach((el) => el.remove());
    /* every file this answer carries gets its card, in the same order the
       thread renders them: a reply that built a document and a deck shows
       both, not just the first one */
    const html = [docCardHtml(m), pdfCardHtml(m), pptxCardHtml(m)].filter(Boolean).join("");
    if (html) {
      const body = host.querySelector(".body");
      if (body) body.insertAdjacentHTML("afterend", html);
    }
    /* the row under the message was built before the file existed: give it
       the Download button now, so all three kinds behave the same */
    refreshActionRow(m, host);
  }

  /* the model is writing its document block: the JSON never renders (md
     skips the fence) — a skeleton card and the creating status stand in
     until the file is really built */
  const DOC_FENCE_RE =
    /(?:```[ \t]*(?:document|docx|word|doc|files)\b|(?:^|\n)[ \t]*(?:document|docx|word|doc|files)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[]))/i;

  function visibleDocumentPlan(text) {
    const s = String(text || "");
    const fence = s.match(/```[ \t]*(?:document|docx|word|doc|files)\b/i);
    const plain = /(?:^|\n)[ \t]*(?:document|docx|word|doc|files)[ \t]*(?:\r?\n[ \t]*)?(?=[{\[])/i.exec(s);
    let genericFenceIndex = -1;
    const genericFence = /```[^\r\n]*\r?\n([\s\S]*?)(?:```|$)/gi;
    let genericMatch;
    while ((genericMatch = genericFence.exec(s))) {
      if (typeof extractDocOps === "function" && extractDocOps(genericMatch[0]).ops.length) {
        genericFenceIndex = genericMatch.index;
        break;
      }
    }
    /* a PowerPoint block is hidden the same way: only the plan before it stays */
    let pptFenceIndex = -1;
    if (typeof PPT_FENCE_RE !== "undefined") {
      const pptFence = PPT_FENCE_RE.exec(s);
      if (pptFence) pptFenceIndex = pptFence.index;
    }
    const candidates = [fence && fence.index, plain && plain.index]
      .concat(genericFenceIndex >= 0 ? [genericFenceIndex] : [])
      .concat(pptFenceIndex >= 0 ? [pptFenceIndex] : [])
      .filter((v) => typeof v === "number");
    const index = candidates.length ? Math.min.apply(null, candidates) : -1;
    if (index < 0) return s.trim();
    return s.slice(0, index).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function condenseDocumentPlan(text) {
    const s = String(text || "").replace(/\r/g, "");
    if (!s.trim()) return "";
    const internalLine =
      /^(?:let me|i need|i(?:'|’)ll|i should|i will|we need|actually|wait|looking at|for the |the user wants|they want|i think|to be safe)/i;
    const internalReasoning =
      /\b(?:let me break this down|looking at the template|template structure|looking more carefully|as a next step|start with the)\b/i;

    let candidates = s
      .split(/\n+/)
      .map((line) => line.trim().replace(/^(?:#{1,6}|plan\s*:?)\s*/i, "").trim())
      .filter(Boolean)
      .filter((line) => !internalLine.test(line) && !internalReasoning.test(line))
      .filter((line) => !/^\d+[.)]\s+(?:first|second|third|fourth|i\b|let\b|actually\b|for\b)/i.test(line))
      .filter((line) => !/^(?:```|document\b|[\{\[])/i.test(line));

    if (!candidates.length) return "";
    const result = candidates.slice(0, 5).join("\n");
    return result.length > 700 ? result.slice(0, 697).replace(/\s+\S*$/, "") + "..." : result;
  }

  function normalizeDocumentSummary(text) {
    let s = String(text || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/```[\s\S]*$/g, " ")
      .replace(/\r/g, "")
      .replace(/(?:^|\n)\s*(?:I'll create|I will create|I need to create|Let me create)[^\n]*(?:\n|$)/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!s) return "";
    s = s
      .replace(/^(?:the document is ready|the document has been created|created successfully)[.!,-]*\s*/i, "")
      .replace(/\s+(?:document is ready|file is ready)[.!]*$/i, ".")
      .trim();
    if (!/[.!?]$/.test(s)) s += ".";
    return s.length > 650 ? s.slice(0, 647).replace(/\s+\S*$/, "") + "..." : s;
  }

  /* the model answered with nothing but the pptx block: say what was built */
  function derivePptPlan(op) {
    if (!op || typeof op !== "object") return "";
    const key = pptTemplateKey(op.template || op.kind || op.deck || "pitch-deck");
    const entry = pptTemplateEntry(key);
    const slides = pptSlidesArray(op.slides);
    const first = slides[0] || null;
    const source = first && first.fields && typeof first.fields === "object" ? first.fields : first || {};
    const title = String(source.title || source.heading || source.section_title || "").trim();
    const lines = [`Deck: ${entry && entry.name ? entry.name : key}`];
    if (title) lines.push(`Opens with: ${title}`);
    lines.push(`${slides.length} slide${slides.length === 1 ? "" : "s"}, filled from the ${entry && entry.name ? entry.name : key} template.`);
    return lines.join("\n");
  }

  function deriveDocumentPlan(op) {
    if (!op || typeof op !== "object") return "";
    const data = op.data && typeof op.data === "object" ? op.data : op;
    const title = String(data.title || data.name || op.filename || "Requested document").replace(/\.docx$/i, "").trim();
    const headings = Array.isArray(data.sections)
      ? data.sections.map((section) => String(section && (section.heading || section.title) || "").trim()).filter(Boolean).slice(0, 3)
      : [];
    const lines = [`Document: ${title}`];
    if (headings.length) lines.push(`Structure: ${headings.join(", ")}.`);
    lines.push(op.filename ? `Filename: ${op.filename}` : "Preparing a ready-to-download .docx file");
    return lines.join("\n");
  }

  function docSkeletonHtml() {
    return (
      `<figure class="doc-card is-skeleton" data-doc-card="" aria-busy="true" aria-label="Creating your document">` +
      `<figcaption class="doc-head">` +
      `<span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
      `<span class="doc-id"><b class="sk-line" style="width:170px"></b><small>Creating your document…</small></span>` +
      `<span class="grow"></span>` +
      `</figcaption>` +
      `<div class="doc-sheet">` +
      `<span class="sk-block" style="width:54%;height:17px"></span>` +
      `<span class="sk-block" style="width:33%;height:11px"></span>` +
      `<span class="sk-block" style="width:100%;height:11px"></span>` +
      `<span class="sk-block" style="width:94%;height:11px"></span>` +
      `<span class="sk-block" style="width:97%;height:11px"></span>` +
      `<span class="sk-block" style="width:58%;height:15px;margin-top:18px"></span>` +
      `<span class="sk-block" style="width:100%;height:76px;margin-top:10px"></span>` +
      `</div>` +
      `</figure>`
    );
  }

  /* show the skeleton (once) and move the system indicator to "creating" */
  function showPdfCreating(m, node, chat) {
    if (!m) return;
    const host = node || $("#threadInner").querySelector('[data-id="' + m.id + '"]');
    if (host) {
      // Remove any accidental Word or deck skeleton from the same live message.
      host.querySelectorAll("[data-doc-card]").forEach((el) => el.remove());
      host.querySelectorAll("[data-pptx-card]").forEach((el) => el.remove());
      host.querySelectorAll("[data-doc-summary]").forEach((el) => el.remove());
      host.querySelectorAll("[data-pptx-summary]").forEach((el) => el.remove());
      const body = host.querySelector(".body");
      if (body && !host.querySelector("[data-pdf-card]")) body.insertAdjacentHTML("afterend",
        `<figure class="doc-card is-skeleton" data-pdf-card="" aria-busy="true" aria-label="Creating your PDF">` +
        `<figcaption class="doc-head"><span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
        `<span class="doc-id"><b class="sk-line" style="width:170px"></b><small>Creating your PDF…</small></span><span class="grow"></span></figcaption>` +
        `<div class="doc-sheet"><span class="sk-block" style="width:55%;height:16px"></span><span class="sk-block" style="width:100%;height:11px"></span><span class="sk-block" style="width:92%;height:11px"></span><span class="sk-block" style="width:100%;height:92px;margin-top:14px"></span></div></figure>`
      );
    }
    setStatusFor(chat || activeChat(), "pdf", "Authoring the PDF document and preparing its preview.");
  }

  /* show the skeleton (once) and move the system indicator to "creating" */
  function showPptxCreating(m, node, chat) {
    if (!m) return;
    const host = node || $("#threadInner").querySelector('[data-id="' + m.id + '"]');
    if (host) {
      // remove any Word or PDF skeleton the same live message picked up
      host.querySelectorAll("[data-doc-card]").forEach((el) => el.remove());
      host.querySelectorAll("[data-pdf-card]").forEach((el) => el.remove());
      host.querySelectorAll("[data-doc-summary]").forEach((el) => el.remove());
      host.querySelectorAll("[data-pdf-summary]").forEach((el) => el.remove());
      host.querySelectorAll("[data-pptx-summary]").forEach((el) => el.remove());
      const body = host.querySelector(".body");
      if (body && !host.querySelector("[data-pptx-card]")) {
        body.insertAdjacentHTML(
          "afterend",
          `<figure class="doc-card pptx-card is-skeleton" data-pptx-card="" aria-busy="true" aria-label="Creating your presentation">` +
          `<figcaption class="doc-head"><span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
          `<span class="doc-id"><b class="sk-line" style="width:170px"></b><small>Creating your presentation…</small></span><span class="grow"></span></figcaption>` +
          `<div class="doc-sheet pptx-sheet-preview">` +
          `<span class="sk-block" style="width:58%;height:16px"></span><span class="sk-block" style="width:34%;height:11px"></span>` +
          `<span class="sk-block" style="width:100%;height:96px;margin-top:12px"></span>` +
          `<span class="sk-block" style="width:100%;height:52px;margin-top:10px"></span>` +
          `</div></figure>`
        );
      }
    }
    const steps = m.steps || [];
    const last = steps[steps.length - 1];
    if (!last || last.kind !== "pptx") {
      setStatusFor(chat || activeChat(), "pptx", "Filling the slide deck template with your content.");
    }
  }

  /* show the skeleton (once) and move the system indicator to "creating" */
  function showDocCreating(m, node, chat) {
    if (!m) return;
    const host = node || $("#threadInner").querySelector('[data-id="' + m.id + '"]');
    if (host) {
      // remove a PDF or deck skeleton the same live message picked up first
      host.querySelectorAll("[data-pdf-card]").forEach((el) => el.remove());
      host.querySelectorAll("[data-pptx-card]").forEach((el) => el.remove());
      host.querySelectorAll("[data-pdf-summary]").forEach((el) => el.remove());
      host.querySelectorAll("[data-pptx-summary]").forEach((el) => el.remove());
      host.querySelectorAll("[data-doc-summary]").forEach((el) => el.remove());
    }
    if (host && !host.querySelector("[data-doc-card]")) {
      const body = host.querySelector(".body");
      if (body) body.insertAdjacentHTML("afterend", docSkeletonHtml());
    }
    const steps = m.steps || [];
    const last = steps[steps.length - 1];
    if (!last || last.kind !== "document") {
      setStatusFor(chat || activeChat(), "document", "Creating your document — your content is being prepared in the background.");
    }
  }

  /* open the whole document in the side pane, the way an artifact opens */
  function openDocPreview(m) {
    const doc = m && m.doc;
    if (!doc || !doc.filename) return;
    currentDoc = doc;
    currentArtifact = null;
    $("#apName").textContent = doc.filename;
    $("#apMeta").textContent = docTemplateName(doc.template) + " · Word file";
    $("#apBody").innerHTML = `<div class="doc-sheet doc-full">${docPreviewHtml(doc)}</div>`;
    $("#btnApPrev").hidden = true;
    $("#btnApNext").hidden = true;
    $("#btnApCopy").hidden = true;
    $("#artifactPane").hidden = false;
    $("#app").classList.add("has-artifact");
    blip("tick");
  }
  async function buildPdf(op) {
    const nested = op && op.data && typeof op.data === "object" ? op.data : {};
    const data = op && typeof op === "object" ? { ...op, ...nested } : {};
    const filenameRaw = String(op && op.filename ? op.filename : "filled.pdf")
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "-");
    const filename = /\.pdf$/i.test(filenameRaw) ? filenameRaw : filenameRaw + ".pdf";
    let templateKey = typeof pdfTemplateKey === "function" ? pdfTemplateKey(op.template || op.kind || "form") : "form";
    const intended = [op.template, op.kind, data.title, data.subtitle, filenameRaw]
      .filter(Boolean).join(" ").toLowerCase();
    if (/(research report|research-study|academic study)/.test(intended)) templateKey = pdfTemplateKey("research-report");
    else if (/human evolution|psychology|evolution/.test(intended)) templateKey = pdfTemplateKey("research-report");
    const templateUrl = PDF_TEMPLATES[templateKey] || PDF_TEMPLATES.form || "ai-document/form";
    const { generateFilledPdf } = await import("./pdf.js");
    const result = await generateFilledPdf(templateUrl, data);
    return { template: templateKey, filename, data, size: result.blob.size };
  }

  async function runPdfOps(ops, chat, assistant, modelSummary) {
    let built = null;
    for (const op of ops) {
      try {
        const pdf = await buildPdf(op);
        built = pdf;
        if (assistant) {
          assistant.pdf = {
            template: pdf.template,
            filename: pdf.filename,
            data: pdf.data,
            size: pdf.size,
            summary: String(modelSummary || "The AI-authored PDF is formatted, paginated, and ready to preview.").trim(),
          };
          const live = $("#threadInner").querySelector('[data-id="' + assistant.id + '"]');
          if (live) refreshDocCard(assistant, live);
        }
        setStatusFor(chat, "pdf", "Built " + pdf.filename + " on this device — preview and download are available on the card.");
        toast("PDF ready — " + pdf.filename);
      } catch (e) {
        console.warn("[pdf-ops]", (e && e.message) || e);
        setStatusFor(chat, "pdferror", "The PDF was not built: " + ((e && e.message) || e));
        toast("Couldn't build the PDF — " + ((e && e.message) || e));
      }
    }
    return built;
  }

  async function downloadPdf(saved) {
    if (!saved || !saved.filename) return toast("That PDF is no longer available");
    try {
      const { generateFilledPdf, downloadBlob } = await import("./pdf.js");
      const key = typeof pdfTemplateKey === "function" ? pdfTemplateKey(saved.template || "form") : "form";
      const templateUrl = PDF_TEMPLATES[key] || PDF_TEMPLATES.form || "ai-document/form";
      const result = await generateFilledPdf(templateUrl, saved.data || {});
      await downloadBlob(result.blob, saved.filename);
      toast("PDF downloaded");
    } catch (e) {
      console.warn("[pdf]", (e && e.message) || e);
      toast("Couldn't build the PDF — " + ((e && e.message) || e));
    }
  }

  function openPdfPreview(saved) {
    if (!saved || !saved.filename) return;
    try {
      currentPdf = { ...saved };
      currentDoc = null;
      currentArtifact = null;
      $("#apName").textContent = saved.filename;
      $("#apMeta").textContent = "Document-style PDF · AI-authored · Unlimited pages";
      $("#apBody").innerHTML = `<div class="doc-sheet doc-full pdf-full-preview">${pdfPreviewHtml(saved)}</div>`;
      $("#btnApPrev").hidden = true;
      $("#btnApNext").hidden = true;
      $("#btnApCopy").hidden = true;
      $("#artifactPane").hidden = false;
      $("#app").classList.add("has-artifact");
    } catch (e) {
      console.warn("[pdf-preview]", (e && e.message) || e);
      toast("Couldn't preview the PDF — " + ((e && e.message) || e));
    }
  }

  /* one pptx call -> the chosen template, filled on this device.
     Nothing downloads here: the file waits on the card until the user
     presses Download. */
  /* ---------------------------------------------------------
     loading the PowerPoint filler
     js/ppt.js is a separate module, so the deck tool stays out of
     the app bundle. A server started before the file existed, or a
     service worker holding an old entry, can refuse the first
     request: it is retried with a cache-buster and then from the
     site root. Nothing here guesses a different library — the same
     pinned module is simply asked for again.
     --------------------------------------------------------- */
  async function loadPptFiller() {
    const fresh = "?v=" + Date.now();
    const attempts = ["./js/ppt.js", "./js/ppt.js" + fresh, "/js/ppt.js", "/js/ppt.js" + fresh];
    let last = null;
    for (const specifier of attempts) {
      try {
        const mod = await import(specifier);
        if (mod && typeof mod.fillPptTemplate === "function") return { fillPptTemplate: mod.fillPptTemplate, warning: "" };
        last = new Error("js/ppt.js did not export fillPptTemplate");
      } catch (error) {
        last = error;
      }
    }
    return {
      fillPptTemplate: null,
      warning:
        "the PowerPoint tool module (js/ppt.js) could not be loaded — restart the app server and reload the page (" +
        ((last && last.message) || "unknown error") +
        ")",
    };
  }

  /* Last resort: the app's own deck generator. It cannot use the chosen
     template, but it still hands the user a real .pptx, which is better
     than failing a request they already made. The reason travels in the
     warnings so the status line can say what happened. */
  async function buildPptxInCode(op, key, slides, reason) {
    const { generatePptx } = await import("./pptx.js");
    const titleKeys = ["title", "heading", "section_title", "quote"];
    const skip = new Set(titleKeys.concat(["author", "date", "subtitle", "contact", "left_head", "right_head", "col1", "col2", "col3"]));
    const mapped = slides
      .map((slide) => {
        const fields = (slide && slide.fields) || {};
        const title = titleKeys.map((k) => fields[k]).find((v) => v != null && String(v).trim() !== "") || "";
        const body = Object.keys(fields)
          .filter((k) => !skip.has(k))
          .map((k) => String(fields[k]))
          .filter((v) => String(v).trim())
          .join("\n");
        return { title: String(title), body };
      })
      .filter((slide) => slide.title || slide.body);
    if (!mapped.length) throw new Error("the deck carried no slide content to fill");
    const built = await generatePptx({ slides: mapped, design: {} });
    const blob = built && built.blob;
    if (!blob || !blob.size) throw new Error("the deck generator returned no file");
    const warnings = [reason ? "built without the " + key + " template: " + reason : "built without a template"];
    warnings.forEach((warning) => console.warn("[ppt]", warning));
    return {
      template: key,
      filename: pptxFilename(op && op.filename, key),
      plan: { template: PPT_TEMPLATES[key] || key + ".pptx", slides },
      slideCount: mapped.length,
      size: blob.size,
      blob,
      warnings,
      fromTemplate: false,
    };
  }

  /* The block -> { key, file, slides } step, shared by the builder and by the
     code that draws the deck when no file could be assembled, so both agree
     on what the model asked for. */
  function pptBuildPlan(op) {
    /* slides may arrive as an array, or as an object keyed by number;
       pptSlidesArray accepts both, and the deck builder must accept what
       the detector already recognised */
    const raw = pptSlidesArray(op && op.slides);
    const key = pptTemplateKey((op && op.template) || (op && op.kind) || (op && op.deck) || "pitch-deck");
    const file = PPT_TEMPLATES[key] || key + ".pptx";
    /* accept {index, fields} and a flat {index, ...values} shape, so a model
       that forgets the "fields" wrapper still produces a deck */
    const slides = pptSlidesArray(raw)
      .map((entry, position) => {
        if (!entry || typeof entry !== "object") return null;
        /* a model that forgets "index" still gets a deck: slides in the order
           they were written */
        const given = Number(entry.index);
        const index = Number.isInteger(given) && given >= 0 ? given : position;
        const source = entry.fields && typeof entry.fields === "object" && !Array.isArray(entry.fields)
          ? entry.fields
          : entry;
        const fields = {};
        Object.keys(source).forEach((name) => {
          if (name === "index" || name === "fields") return;
          const value = source[name];
          if (value == null) return;
          fields[name] = Array.isArray(value) ? value.join("\n") : String(value);
        });
        return Object.keys(fields).length ? { index, fields } : null;
      })
      .filter(Boolean);
    return { key, file, slides };
  }

  async function buildPptx(op) {
    const { key, file, slides } = pptBuildPlan(op);
    if (!slides.length) throw new Error("the deck carried no slide content to fill");

    const { fillPptTemplate, warning } = await loadPptFiller();
    if (!fillPptTemplate) return buildPptxInCode(op, key, slides, warning);

    let result;
    try {
      result = await fillPptTemplate({ template: file, slides });
    } catch (error) {
      /* the template itself refused: the deck is still built, just not
         from the design the model picked */
      return buildPptxInCode(op, key, slides, (error && error.message) || String(error));
    }
    (result.warnings || []).forEach((warning) => console.warn("[ppt]", warning));

    return {
      template: key,
      filename: pptxFilename(op && op.filename, key),
      plan: { template: file, slides },
      slideCount: slides.length,
      size: result.blob.size,
      blob: result.blob,
      warnings: result.warnings || [],
      fromTemplate: true,
    };
  }

  async function runPptxOps(ops, chat, assistant, modelSummary) {
    let built = null;
    for (const op of ops) {
      try {
        const pptx = await buildPptx(op);
        built = pptx;
        if (assistant) {
          assistant.pptx = {
            template: pptx.template || "",
            filename: pptx.filename,
            /* the finished file is kept so Download works even when the
               template or the tool module is gone by then */
            blob: pptx.blob || null,
            /* and it is written to the device, so it is still there after
               a reload, when the file can no longer be rebuilt */
            fileKey: pptx.blob ? "pptx:" + assistant.id : "",
            fromTemplate: pptx.fromTemplate !== false,
            plan: pptx.plan || null,
            slideCount: pptx.slideCount || (Array.isArray(pptx.slides) ? pptx.slides.length : 0),
            /* the built deck is described by its plan; keeping the same
               slides here means anything that reads them — the preview
               above all — always has the content to draw */
            slides: pptx.plan && Array.isArray(pptx.plan.slides)
              ? pptx.plan.slides
              : Array.isArray(pptx.slides) ? pptx.slides : [],
            size: pptx.size,
            summary: typeof normalizeDocumentSummary === "function"
              ? normalizeDocumentSummary(modelSummary)
              : String(modelSummary || "").trim(),
          };
          if (pptx.blob) keepFile("pptx:" + assistant.id, pptx.blob);
          const live = $("#threadInner").querySelector('[data-id="' + assistant.id + '"]');
          if (live) refreshDocCard(assistant, live);
        }
        setStatusFor(chat, "pptx", "Built " + pptx.filename + " on this device — preview and download are available on the card.");
        toast("Presentation ready — " + pptx.filename);
      } catch (e) {
        console.warn("[pptx-ops]", (e && e.message) || e);
        const why = (e && e.message) || String(e);
        setStatusFor(chat, "pptxerror", "The slide deck was not built: " + why);
        toast("Couldn't build the slide deck — " + why);
        /* No file, but the reply must not end blank: the deck the model
           wrote is drawn from its plan anyway, marked as preview only so
           the card never offers a download that would fail. */
        if (assistant && !assistant.pptx) {
          let plan = null;
          try {
            plan = pptBuildPlan(op);
          } catch {}
          if (plan && plan.slides.length) {
            assistant.pptx = {
              template: plan.key,
              filename: pptxFilename(op && op.filename, plan.key),
              plan: { template: plan.file, slides: plan.slides },
              slideCount: plan.slides.length,
              size: 0,
              summary: "",
              previewOnly: true,
              error: why,
            };
            const live = $("#threadInner").querySelector('[data-id="' + assistant.id + '"]');
            if (live) refreshDocCard(assistant, live);
          }
        }
      }
    }
    return built;
  }

  /* ---------------------------------------------------------
     the finished file: kept on the device so Download keeps
     working after a reload, without rebuilding the deck
     ---------------------------------------------------------
     A built deck only lives in memory, and localStorage cannot hold file
     bytes — so after a reload Download had to rebuild the deck from its
     plan, which needs the PowerPoint tool again. The finished file is
     therefore stored here, and Download takes it back from here. */
  const FILE_DB = "openchat-files";
  const FILE_STORE = "files";
  let filesDbPromise = null;
  /* IndexedDB keeps the bytes out of localStorage, whose budget is shared
     with the whole conversation. Where it is unavailable (private
     browsing) the deck is rebuilt from its plan, exactly as before. */
  function filesDb() {
    if (filesDbPromise) return filesDbPromise;
    filesDbPromise = new Promise((resolve) => {
      let done = false;
      const finish = (value) => { if (!done) { done = true; resolve(value); } };
      try {
        if (typeof indexedDB === "undefined") return finish(null);
        const req = indexedDB.open(FILE_DB, 1);
        req.onupgradeneeded = () => { try { req.result.createObjectStore(FILE_STORE); } catch {} };
        req.onsuccess = () => finish(req.result);
        req.onerror = () => finish(null);
        req.onblocked = () => finish(null);
        setTimeout(() => finish(null), 4000);
      } catch {
        finish(null);
      }
    });
    return filesDbPromise;
  }

  async function keepFile(key, blob) {
    if (!key || !blob || !blob.size) return;
    const db = await filesDb();
    if (!db) return;
    try {
      /* bytes and type travel together: both survive being stored */
      const bytes = await blob.arrayBuffer();
      await new Promise((resolve) => {
        let tx;
        try { tx = db.transaction(FILE_STORE, "readwrite"); } catch { return resolve(); }
        try { tx.objectStore(FILE_STORE).put({ type: blob.type || "", bytes }, key); } catch { return resolve(); }
        tx.oncomplete = resolve;
        tx.onerror = resolve;
        tx.onabort = resolve;
      });
    } catch {}
  }

  async function storedFile(key) {
    if (!key) return null;
    const db = await filesDb();
    if (!db) return null;
    try {
      const rec = await new Promise((resolve) => {
        let tx;
        try { tx = db.transaction(FILE_STORE, "readonly"); } catch { return resolve(null); }
        const req = tx.objectStore(FILE_STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (!rec || !rec.bytes || !rec.bytes.byteLength) return null;
      return new Blob([rec.bytes], { type: rec.type || "application/octet-stream" });
    } catch {
      return null;
    }
  }

  /* One click saves one file. A repeated event for the same deck — the
     browser firing the click twice, a card re-rendered under the pointer —
     must never reach the disk twice, so a deck that is already being saved
     is skipped instead of saved again. */
  const pptxSaving = new Set();

  async function downloadPptx(saved) {
    if (!saved || !saved.filename) return toast("That presentation is no longer available");
    const key = saved.filename;
    if (pptxSaving.has(key)) {
      console.warn("[pptx] duplicate download ignored for", key);
      return;
    }
    pptxSaving.add(key);
    try {
      const { downloadBlob } = await import("./docx.js");
      let blob = saved.blob && saved.blob.size ? saved.blob : null;
      /* the file this page built is still in memory; after a reload it is
         taken back from the device instead of being built again */
      if (!blob && saved.fileKey) {
        blob = await storedFile(saved.fileKey);
        if (blob) saved.blob = blob;
      }
      if (!blob) {
        if (!saved.plan) throw new Error("that deck no longer carries its content");
        const { fillPptTemplate, warning } = await loadPptFiller();
        if (!fillPptTemplate) throw new Error(warning || "the PowerPoint tool module is unavailable");
        blob = (await fillPptTemplate(saved.plan)).blob;
      }
      await downloadBlob(blob, saved.filename);
      toast("Presentation downloaded");
    } catch (e) {
      console.warn("[pptx]", (e && e.message) || e);
      toast("Couldn't build the slide deck — " + ((e && e.message) || e));
    } finally {
      /* a short pause after the save, so the same file can still be saved
         again on purpose but a repeated event cannot */
      setTimeout(() => pptxSaving.delete(key), 1000);
    }
  }

  /* The plainest way to show a deck: one card per slide with the words the
     model wrote. It is only used when the sheet renderer cannot draw it, and
     it is never allowed to raise — a deck that exists is always shown. */
  function pptSlidesFallbackHtml(pptx, limit) {
    try {
      const all = pptx && pptx.plan && Array.isArray(pptx.plan.slides)
        ? pptx.plan.slides.slice().sort((a, b) => Number(a.index) - Number(b.index))
        : [];
      const slides = typeof limit === "number" && limit > 0 ? all.slice(0, limit) : all;
      return slides
        .map((slide, i) => {
          const fields = (slide && slide.fields && typeof slide.fields === "object") ? slide.fields : {};
          const title = fields.heading || fields.title || fields.section_title || fields.quote || "Slide " + (i + 1);
          const body = Object.keys(fields)
            .filter((k) => !/^(heading|title|section_title|quote|index)$/.test(k))
            .filter((k) => fields[k] != null && String(fields[k]).trim())
            .map((k) => `<div class="ps-line">${esc(String(fields[k]))}</div>`)
            .join("");
          return (
            `<div class="ps-slide" data-ps="${i + 1}">` +
            `<div class="ps-title">${esc(String(title))}</div>` +
            (body ? `<div class="ps-body">${body}</div>` : "") +
            `</div>`
          );
        })
        .join("");
    } catch (e) {
      console.warn("[pptx-preview-fallback]", (e && e.message) || e);
      return "";
    }
  }

  /* the card draws the first slide; a deck it cannot draw is still shown as
     a plain list, so a rendering problem never breaks the whole answer */
  function pptxCardPreviewHtml(pptx, limit) {
    try {
      const html = pptxPreviewHtml(pptx, limit);
      if (String(html).trim()) return html;
    } catch (e) {
      console.warn("[pptx-card]", (e && e.message) || e);
    }
    return pptSlidesFallbackHtml(pptx, limit);
  }

  function openPptxPreview(saved) {
    if (!saved || !saved.filename) return;
    const setText = (sel, value) => { const el = $(sel); if (el) el.textContent = value; };
    try {
      currentPptx = { ...saved };
      currentDoc = null;
      currentArtifact = null;
      const slides = Array.isArray(saved.slides) ? saved.slides : [];
      const count = saved.plan && Array.isArray(saved.plan.slides) ? saved.plan.slides.length : slides.length;
      setText("#apName", saved.filename);
      setText("#apMeta", "PowerPoint deck · " + count + " slide" + (count === 1 ? "" : "s") +
        (saved.template ? " · " + pptTemplateName(saved.template) : ""));
      /* the deck is what the user asked to see: a sheet that fails to draw
         falls back to the plain list instead of an error message */
      let html = "";
      try {
        html = pptxPreviewHtml(saved);
      } catch (e) {
        console.warn("[pptx-preview]", (e && e.message) || e);
      }
      if (!String(html).trim()) html = pptSlidesFallbackHtml(saved);
      /* a deck with nothing in it says so, instead of opening a blank pane */
      if (!String(html).trim()) html = `<div class="card body">This deck carries no slides to show.</div>`;
      const body = $("#apBody");
      if (body) body.innerHTML = `<div class="doc-sheet doc-full pptx-full-preview">${html}</div>`;
      ["#btnApPrev", "#btnApNext", "#btnApCopy"].forEach((sel) => { const el = $(sel); if (el) el.hidden = true; });
      const pane = $("#artifactPane");
      if (pane) pane.hidden = false;
      const app = $("#app");
      if (app) app.classList.add("has-artifact");
    } catch (e) {
      console.warn("[pptx-preview]", (e && e.message) || e);
      toast("Couldn't preview the presentation — " + ((e && e.message) || e));
    }
  }

  /* one document call -> template filled, file downloaded */
  async function buildDocument(op) {
    const wanted = String(op.template || op.kind || "document");
    const key = docTemplateKey(wanted) || "document";
    const templateUrl = DOC_TEMPLATES[key] || DOC_TEMPLATES.document;
    if (!templateUrl) throw new Error('no "' + wanted + '" template');
    const data = op.data && typeof op.data === "object" ? op.data : op;
    const filename = safeDocxName(op.filename, key + "-document");
    const { generateDocxFromUrl } = await import("./docx.js");
    // built quietly in the background — nothing downloads until the user
    // presses Download on the card
    const blob = await generateDocxFromUrl(templateUrl, data);
    return { template: key, filename, data, size: blob.size };
  }

  /* every document of this answer: download it, then keep it on the message so
     the same file can be downloaded again later without asking the model */
  async function runDocOps(ops, chat, assistant, modelSummary) {
    let built = null;
    for (const op of ops) {
      try {
        const doc = await buildDocument(op);
        built = doc;
        if (assistant) {
          assistant.doc = {
            template: doc.template,
            filename: doc.filename,
            data: doc.data,
            size: doc.size,
            summary: String(modelSummary || "").trim(),
          };
        }
        setStatusFor(
          chat,
          "document",
          "Built " + doc.filename + " on this device — the card below carries its preview and download."
        );
        toast("Document ready — " + doc.filename);
      } catch (e) {
        console.warn("[doc-ops]", (e && e.message) || e);
        setStatusFor(chat, "docerror", "The file was not built: " + ((e && e.message) || e));
        toast("Couldn't build the document — " + ((e && e.message) || e));
      }
    }
    return built;
  }

  /* download a document that is already attached to a message */
  async function downloadDocx(saved) {
    if (!saved || !saved.filename) return toast("That document is no longer available");
    const templateUrl = DOC_TEMPLATES[saved.template] || DOC_TEMPLATES.document;
    try {
      const { generateDocxFromUrl, downloadBlob } = await import("./docx.js");
      const blob = await generateDocxFromUrl(templateUrl, saved.data || {});
      await downloadBlob(blob, saved.filename);
      toast("Document downloaded");
    } catch (e) {
      console.warn("[docx]", (e && e.message) || e);
      toast("Couldn't build the document — " + ((e && e.message) || e));
    }
  }

  /* the whole chat as a Word file — no model call needed */
  async function exportChatDocx() {
    const c = activeChat();
    if (!c) return toast("No chat open");
    const msgs = c.msgs.filter((m) => !m.hidden && m.content && m.content.trim());
    if (!msgs.length) return toast("Nothing to export yet");
    const data = {
      title: c.title || "Chat export",
      subtitle: "Conversation export",
      date: new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }),
      author: S.settings.name || "",
      intro: msgs.length + " message" + (msgs.length === 1 ? "" : "s") + " from " + CFG.brand + ".",
      sections: msgs.map((m) => ({
        heading: m.role === "user" ? "You" : CFG.brand,
        body: m.role === "assistant" ? visibleDocumentText(m.content) : String(m.content || ""),
      })),
      closing: "",
    };
    try {
      const { generateDocxFromUrl, downloadBlob } = await import("./docx.js");
      const blob = await generateDocxFromUrl(DOC_TEMPLATES.document, data);
      await downloadBlob(blob, safeDocxName(c.title, "chat-export"));
      toast("Word document downloaded");
    } catch (e) {
      console.warn("[docx]", (e && e.message) || e);
      toast("Couldn't build the document — " + ((e && e.message) || e));
    }
  }

  /* ---------------------------------------------------------
     the document tool's safety net
     A weak model may ignore the block above and answer with
     copy-and-paste instructions instead. The user still asked for a
     file, so the app (a) reminds the model inside this very turn's
     prompt, and (b) if the model still skips the tool, builds the
     file out of the answer it just wrote.
     --------------------------------------------------------- */

  /* ---------- what did the user actually ask for? ----------
     One shared reader for "does this turn want a file, and which kind".
     The deck test lives in pptRequestNote above and wins when it fires:
     a request for slides is never a request for a Word document. */

  const DOC_FILE_HINT_RE =
    /\.(docx?|pdf)\b|\b(word\s+document|word\s+file|docx?|pdf|invoice|receipt|quotation|estimate|resume|cv|cover\s+letter|report|memo|letter|contract|agreement|minutes|proposal\s+document)\b/i;
  const DOC_CREATE_RE =
    /\b(make|create|build|generate|prepare|draft|design|produce|need|want|turn|convert|export|write|put together|send)\b/i;

  function lastUserText() {
    const c = typeof activeChat === "function" ? activeChat() : null;
    const messages = c && Array.isArray(c.msgs) ? c.msgs : [];
    const last = [...messages].reverse().find((m) => m && m.role === "user" && !m.hidden);
    const text = last && typeof last.content === "string" ? last.content : "";
    return text && text.length <= 1200 && !/```/.test(text) ? text : "";
  }

  function userWantsDocument(text) {
    const request = typeof text === "string" ? text : lastUserText();
    if (!request) return false;
    if (PPT_QUESTION_RE.test(request)) return false; // advice, not a file
    if (userWantsDeck({ msgs: [{ role: "user", content: request }] })) return false; // it's a deck
    if (!DOC_FILE_HINT_RE.test(request)) return false;
    return DOC_CREATE_RE.test(request) || /\.(docx?|pdf)\b/i.test(request);
  }

  /* the file name the user asked for, if they named one */
  function docxNameFromRequest(text) {
    const s = String(text || "");
    const i = s.toLowerCase().lastIndexOf(".docx");
    if (i < 0) return "";
    const body = s.slice(Math.max(0, i - 60), i);
    const parts = body.split(/\.\s+|[,;!?()]|\s{2,}/);
    let cand = (parts[parts.length - 1] || "").trim();
    const tidy = (v) => v.replace(/^["'*\s]+/, "").replace(/["'*\s]+$/, "").trim();
    cand = tidy(cand);
    cand = cand.replace(
      /^(?:save\s+(?:it|this|the\s+file)\s+as|save\s+as|named|called|filename|file\s*name|name\s*[:\-])\s*[:\-]?\s*/i,
      ""
    );
    cand = tidy(cand);
    return /[A-Za-z0-9]/.test(cand) ? cand.slice(0, 60) + ".docx" : "";
  }

  /* ---------- does this turn ask for a slide deck? ----------
     The app decides, like the Word and PDF notes do: when the user's last
     message asks for a deck file, the model is told so in one line, which
     stops it answering with an HTML artifact or a Word document instead. */
  const PPT_WORD_RE = /\b(pptx?|power\s?point|slide\s?deck|slides|deck|keynote|presentation)\b/i;
  const PPT_HARD_RE = /\.(pptx?)\b|\bpower\s?point\b|\bslide\s?deck\b|\bpptx?\b/i;
  const PPT_CREATE_RE =
    /\b(make|create|build|generate|prepare|draft|design|produce|need|want|turn|convert|export|give me|write|put together)\b/i;
  const PPT_QUESTION_RE =
    /^\s*(how|why|what|when|who|which|where|is|are|do|does|can you explain|explain|advice|tips|best way)\b/i;

  function userWantsDeck(chat) {
    const messages = chat && Array.isArray(chat.msgs) ? chat.msgs : [];
    const last = [...messages].reverse().find((m) => m && m.role === "user");
    const text = last && typeof last.content === "string" ? last.content : "";
    if (!text || text.length > 1200 || /```/.test(text)) return false;
    if (PPT_QUESTION_RE.test(text)) return false; // advice, not a file request
    if (!PPT_WORD_RE.test(text)) return false;
    return PPT_HARD_RE.test(text) || PPT_CREATE_RE.test(text);
  }

  function pptRequestNote(chat) {
    if (!userWantsDeck(chat)) return "";
    return (
      "The user is asking for a slide deck file right now. Answer with the PowerPoint tool: " +
      "a short plan, then exactly one ```pptx block holding a template id from the PowerPoint catalog " +
      "and the content for every slide of that template, in order. " +
      "Do not substitute an HTML artifact, a Word document, a PDF, a Markdown outline, or steps to build it by hand — build the real .pptx in this reply."
    );
  }

  /* the extra line this turn's system prompt gets when a file was asked for */
  function documentRequestNote() {
    return (
      "For each user message, choose the deliverable format from the user's explicit request and intent: .pdf means use the PDF tool and PDF catalog only; .docx or 'Word document' means use the Word document tool and Word catalog only; .pptx, PowerPoint, slides, or a slide deck means use the PowerPoint tool and PowerPoint catalog only. " +
      "Never route a PDF request through the Word document tool, never route a slide deck through the PDF or Word tool, and never answer a request for a .pptx file with an HTML artifact, a Markdown outline, or instructions to build it by hand. An unspecified file request lets you decide from the purpose. " +
      "If the user asks for ordinary conversation, explanation, comparison, rewriting, or code without requesting a file, answer normally without a file tool block. " +
      "Use this skill-level judgment every turn. When you decide that a file is appropriate, complete planning and creation in one reply with exactly one tool block for that format, covering every page or slide of the template you chose. Keep the brief plan visible and let the application render the preview and summary."
    );
  }

  /* ---------- markdown -> plain text ---------- */
  const mdStrip = (s) =>
    String(s || "")
      .replace(/```[\s\S]*?```/g, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      .replace(/\*([^*\n]+)\*/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^\s{0,3}#{1,6}\s+/, "")
      .replace(/^\s{0,3}[-*+]\s+/, "")
      .trim();

  /* paragraphs that only teach the user how to export by hand — dropped
     when the answer is turned into a file */
  const MANUAL_WORD_RE =
    /\bfile\s*>\s*save\b|\bsteps? to save\b|\b(copy|paste)\b[\s\S]{0,70}\b(word|document|docx)\b|\bopen\s+(microsoft\s+)?word\b|\bsave\s+(it|this|the)\s+as\b[\s\S]{0,60}\b(word|\.docx)|\bformatted for (microsoft\s+)?word\b|\bcopy the (text|table|content|above)\b/i;

  /* words that mean the answer should become an invoice-like document.
     The capture group becomes the document title (Invoice, Receipt, ...). */
  const DOC_FILE_WORDS = /\b(invoice|receipt|quotation|quote|estimate|bill|statement|pro\s+forma|credit\s+note)\b/i;

  /* ---------- markdown table ---------- */
  function parseMdTable(md) {
    const lines = String(md || "").split("\n");
    const isRow = (l) => /^\s*\|.*\|\s*$/.test(l);
    const start = lines.findIndex(isRow);
    if (start < 0) return null;
    const sep = lines[start + 1] || "";
    if (!isRow(sep) || !/-{3,}/.test(sep)) return null;
    const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    const header = cells(lines[start]);
    const rows = [];
    for (let i = start + 2; i < lines.length; i++) {
      if (!isRow(lines[i])) break;
      rows.push(cells(lines[i]));
    }
    return rows.length ? { header, rows } : null;
  }

  const colMatch = (header, keys) =>
    header.findIndex((h) => keys.some((k) => String(h).toLowerCase().includes(k)));

  const money = (s) => {
    const m = String(s == null ? "" : s).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  };

  /* "Subtotal: $3,050.00" -> "$3,050.00" */
  function labeledAmount(text, labels) {
    const flat = String(text || "").replace(/[*#`]/g, "");
    const re = new RegExp("\\b(" + labels.join("|") + ")\\b[^\\n]{0,25}?\\s*([$€£¥]?\\s*\\d[\\d,.]*)", "i");
    const m = flat.match(re);
    return m ? m[2].replace(/\s+/g, "").trim() : "";
  }

  /* "From:" / "**Bill To:**" followed by its lines -> "Acme\n12 Market St" */
  function labeledBlock(text, labels) {
    const lines = String(text || "").split("\n");
    const withColon = new RegExp("^(" + labels.join("|") + ")\\s*[:\\-]\\s*(.*)$", "i");
    const alone = new RegExp("^(" + labels.join("|") + ")$", "i");
    for (let i = 0; i < lines.length; i++) {
      const plain = lines[i].replace(/[*#`]/g, "").trim();
      let head = "";
      if (withColon.test(plain)) {
        head = ((plain.match(withColon) || [])[2] || "").trim();
      } else if (alone.test(plain)) {
        head = "";
      } else {
        continue;
      }
      const out = [];
      if (head) out.push(head);
      for (let j = i + 1; j < lines.length && out.length < 4; j++) {
        const t = lines[j].trim();
        if (!t || /^([-*=:_])\1{2,}$/.test(t)) break;
        out.push(t.replace(/^[*:]+/, "").replace(/[*:]+$/, "").trim());
      }
      if (out.length) return out.join("\n");
    }
    return "";
  }

  /* the invoice the model wrote as markdown -> invoice template data */
  function invoiceDataFrom(text, userText, table) {
    const h = table.header;
    const iDesc = colMatch(h, ["description", "item", "service", "product", "work", "detail", "part"]);
    const iQty = colMatch(h, ["qty", "quantity", "hours", "days", "units", "pcs", "nos"]);
    const iUnit = colMatch(h, ["unit price", "unit cost", "rate", "price", "fee", "cost", "each"]);
    const iAmount = colMatch(h, ["amount", "total", "value"]);
    if (iDesc < 0 || iAmount < 0 || (iQty < 0 && iUnit < 0)) return null;

    const items = table.rows
      .map((r) => {
        const cell = (i) => (i >= 0 && r[i] != null ? String(r[i]).trim() : "");
        let amount = cell(iAmount);
        if (!amount && iQty >= 0 && iUnit >= 0) {
          const q = money(cell(iQty));
          const u = money(cell(iUnit));
          if (q != null && u != null) {
            const sym = (cell(iUnit).match(/[$€£¥]/) || [""])[0];
            amount = sym + (q * u).toFixed(2);
          }
        }
        return { description: cell(iDesc), quantity: cell(iQty) || "1", unitPrice: cell(iUnit), amount };
      })
      .filter((it) => it.description);
    if (!items.length) return null;

    const src = String(userText || "") + "\n" + String(text || "").slice(0, 1500);
    const kind = (src.match(DOC_FILE_WORDS) || [])[1] || "invoice";
    const number =
      (src.match(/\b(?:invoice|receipt|quotation|order)\s*(?:number|no\.?|#)\s*[:#]?\s*([A-Za-z0-9][\w\-\/]*)/i) ||
        src.match(/\b(INV[\s\-]?[\w\-]+)\b/i) ||
        [])[1] || "";
    const date =
      (src.match(/\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan\.?|Feb\.?|Mar\.?|Apr\.?|Jun\.?|Jul\.?|Aug\.?|Sep\.?|Sept\.?|Oct\.?|Nov\.?|Dec\.)\s+\d{4})\b/i) ||
        src.match(/\b((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b/i) ||
        src.match(/\b(\d{4}-\d{2}-\d{2})\b/) ||
        [])[1] || "";

    const subtotal = labeledAmount(src, ["sub\\s?total"]);
    const tax = labeledAmount(src, ["tax", "vat", "gst", "sales tax"]);
    const total = labeledAmount(src, ["total\\s?due", "grand\\s?total", "amount\\s?due", "balance\\s?due", "total"]);
    return {
      title: kind.charAt(0).toUpperCase() + kind.slice(1).toLowerCase(),
      number,
      date,
      from: labeledBlock(src, ["from", "seller", "supplier", "vendor", "bill from"]),
      to: labeledBlock(src, ["bill\\s*to", "ship\\s*to", "sold\\s*to", "customer", "client", "buyer", "to"]),
      items,
      subtotal,
      tax,
      total,
      payment: labeledBlock(src, ["payment terms", "payment", "terms", "due"]),
      notes: labeledBlock(src, ["notes", "note", "reference", "memo"]),
    };
  }

  /* the letter/report the model wrote as markdown -> document template data */
  function documentDataFrom(text, chat) {
    const blocks = String(text || "")
      .split(/\n\s*\n/)
      .filter((b) => b.trim() && !MANUAL_WORD_RE.test(b));
    const clean = blocks.join("\n\n").trim();
    if (clean.length < 60) return null;

    const sections = [];
    const intro = [];
    let cur = null;
    let title = "";
    let headingCount = 0;
    for (const raw of clean.split("\n")) {
      const t = raw.trim();
      if (!t) {
        if (cur) cur.body.push("");
        continue;
      }
      if (/^([-*_])\1{2,}$/.test(t)) continue; // horizontal rule
      const h = t.match(/^#{1,6}\s+(.+)$/) || t.match(/^\*\*([^*]+)\*\*[.:]?$/) || t.match(/^__([^_]+)__[.:]?$/);
      if (h) {
        const heading = h[1].replace(/[*#_]/g, "").trim();
        if (!heading) continue;
        // a bare date is content, not a heading (the date field has it already)
        if (/^\d{1,2}(?:st|nd|rd|th)?\s+\w+\s+\d{4}$|^\w+\s+\d{1,2},?\s+\d{4}$|^\d{4}-\d{2}-\d{2}$/.test(heading)) {
          (cur ? cur.body : intro).push(heading);
          continue;
        }
        headingCount++;
        const isTop = headingCount === 1 && !intro.length && !sections.length;
        if (isTop && (t.charAt(0) === "#" || (heading.length <= 32 && !/[a-z]/.test(heading)))) {
          title = heading; // an h1 or an ALL-CAPS title at the top
          continue;
        }
        cur = { heading, body: [] };
        sections.push(cur);
        continue;
      }
      (cur ? cur.body : intro).push(mdStrip(t));
    }

    const introText = intro.join("\n").trim();
    const secs = sections
      .map((s) => ({ heading: s.heading, body: s.body.join("\n").trim() }))
      .filter((s) => s.body);
    if (!introText && !secs.length) return null;

    return {
      title: title || (chat && chat.title) || "Document",
      subtitle: "",
      date: new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }),
      author: "",
      intro: introText,
      sections: secs,
      closing: "",
    };
  }

  /* the model answered with the document instead of the tool call */
  function documentFromAnswer(answer, chat, userText) {
    const text = String(answer || "");
    const wantInvoice = DOC_FILE_WORDS.test(userText || "") || /subtotal|total due|line item/i.test(text.slice(0, 800));
    const table = parseMdTable(text);
    const filename = safeDocxName(docxNameFromRequest(userText) || (chat && chat.title) || "", "document");
    if (wantInvoice && table) {
      const data = invoiceDataFrom(text, userText, table);
      if (data && data.items.length) return { template: "invoice", filename, data };
    }
    const data = documentDataFrom(text, chat);
    if (!data) return null;
    return { template: "document", filename, data };
  }

  /* ---------- on-device code execution (sandboxed worker) ---------- */

  /* ---------------------------------------------------------
     19b. PROJECT + DOCUMENT UI
     --------------------------------------------------------- */
  function sheetNewProject() {
    openSheet(
      "New project",
      `<div class="field"><label>Name</label><input type="text" id="npName" placeholder="my-project" autofocus></div>
       <div class="field"><label>Standing instructions</label><textarea id="npInstr" placeholder="Always answer in Spanish. Use pnpm. Keep answers short."></textarea></div>
       <div class="field"><label>Files <small style="color:var(--muted)">(optional — stored on this device)</small></label>
         <input type="file" id="npFiles" multiple>
       </div>
       <div class="btnrow"><button class="btn" id="npCreate">Create project</button>
         <span style="align-self:center;color:var(--faint);font-size:12px">Ctrl / ⌘ + Enter to create</span>
       </div>`,
      (root) => {
        const create = async () => {
          const name = $("#npName").value.trim();
          if (!name) {
            toast("Give the project a name");
            return;
          }
          const p = {
            id: uid(),
            name,
            instructions: $("#npInstr").value.trim(),
            files: [],
            docs: [],
            chats: [],
            pinned: false,
            created: Date.now(),
            updated: Date.now(),
          };
          const fl = $("#npFiles").files;
          for (const f of fl) {
            const text = /\.(txt|md|json|csv|js|ts|py|html|css|xml|yml|yaml)$/i.test(f.name) ? await f.text().catch(() => "") : "";
            p.files.push({
              id: uid(),
              path: f.name,
              content: text,
              lang: langOf(f.name),
              size: f.size,
              created: Date.now(),
              updated: Date.now(),
              source: "user",
            });
          }
          S.projects.unshift(p);
          save();
          closeSheet();
          renderAll();
          toast("Project created");
          setTimeout(() => sheetProject(p), 150);
        };
        on($("#npCreate"), "click", create);
        on(root, "keydown", (e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            create();
          }
        });
        setTimeout(() => $("#npName") && $("#npName").focus(), 120);
      }
    );
  }

  function sheetProject(p) {
    if (!p) return;
    const tabs = ["Chats", "Settings"];
    const body = () => {
      if (p._tab === "Chats") {
        const chats = S.chats.filter((c) => c.project === p.id);
        return `<div class="btnrow"><button class="btn" id="pjNewChat">+ New chat in this project</button></div>
          <div class="list-pick" id="pjChats">
            ${
              chats.length
                ? chats
                    .map(
                      (c) =>
                        `<button data-c="${c.id}"><span class="m"><b>${esc(c.title)}</b><small>${c.msgs.length} message(s)</small></span>${icon("i-chevron", "ic sm")}</button>`
                    )
                    .join("")
                : `<div class="list-empty">No chats in this project yet.</div>`
            }
          </div>`;
      }
      if (p._tab === "Settings") {
        return `<div class="field"><label>Name</label><input type="text" id="pjName" value="${esc(p.name)}"></div>
          <div class="field"><label>Standing instructions</label><textarea id="pjInstr">${esc(p.instructions || "")}</textarea></div>
          <div class="btnrow">
            <button class="btn" id="pjSave">Save</button>
            <button class="btn ghost" id="pjExport">Export project</button>
            <button class="btn danger" id="pjDelete">Delete project</button>
          </div>`;
      }
    };

    const render = () => {
      openSheet(
        p.name,
        `<div class="seg" id="pjTabs" style="margin:6px 0 10px">${tabs.map((t) => `<button data-t="${t}" class="${(p._tab || "Chats") === t ? "on" : ""}">${t}</button>`).join("")}</div>
         <div id="pjBody">${body()}</div>`,
        (root) => {
          on($("#pjTabs"), "click", (e) => {
            const b = e.target.closest("button[data-t]");
            if (!b) return;
            p._tab = b.dataset.t;
            render();
          });
          wireProjectTab(p, root);
        }
      );
    };
    render();
  }

  function wireProjectTab(p, root) {
    const on1 = (sel, ev, fn) => on($(sel, root), ev, fn);
    if (p._tab === "Chats") {
      on1("#pjNewChat", "click", () => {
        const c = newChat({ project: p.id, title: p.name });
        c.project = p.id;
        save();
        closeSheet();
        toast("Chat created in " + p.name);
        $("#input").focus();
      });
      on(root, "click", (e) => {
        const b = e.target.closest("button[data-c]");
        if (!b) return;
        S.activeChatId = b.dataset.c;
        save();
        closeSheet();
        renderAll();
      });
    } else if (p._tab === "Settings") {
      on1("#pjSave", "click", () => {
        p.name = $("#pjName", root).value.trim() || p.name;
        p.instructions = $("#pjInstr", root).value.trim();
        save();
        sheetProject(p);
        toast("Project saved");
      });
      on1("#pjExport", "click", () => {
        const chats = S.chats.filter((c) => c.project === p.id);
        const out = [
          `# ${p.name}`,
          "",
          p.instructions ? `## Instructions\n\n${p.instructions}` : "",
          "",
          ...chats.map(
            (c) =>
              `## ${c.title}\n\n` + c.msgs.map((m) => `**${m.role === "user" ? "You" : "OpenChat"}:** ${m.content}`).join("\n\n")
          ),
        ]
          .filter(Boolean)
          .join("\n");
        download(p.name.replace(/[^\w.-]+/g, "_") + ".md", out, "text/markdown");
        toast("Project exported");
      });
      on1("#pjDelete", "click", () => {
        if (!confirm(`Delete the project "${p.name}" and its files?`)) return;
        S.projects = S.projects.filter((x) => x.id !== p.id);
        S.chats.forEach((c) => c.project === p.id && (c.project = null));
        save();
        closeSheet();
        renderAll();
        toast("Project deleted");
      });
    }
  }

  /* ---------- direct PDF (no library, no print dialog) ---------- */
  /* ---------- the editable document editor ---------- */
  /* ---------------------------------------------------------
     19c. DOCUMENT FORMATS  (mirrors the APK: pdf, docx, xlsx,
     odt/ods/odp, epub, rtf, md, txt, csv, html, json)
         Everything is parsed on the device — no upload, no
         library, no cloud.
     --------------------------------------------------------- */

  /* ---------- zip ---------- */
  async function inflateRaw(bytes) {
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function zipRead(buf) {
    const dv = new DataView(buf);
    const len = buf.byteLength;
    let eocd = -1;
    for (let i = len - 22; i >= Math.max(0, len - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error("not a zip container");
    const count = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    const out = {};
    const dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      if (off + 46 > len || dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true);
      const compSize = dv.getUint32(off + 20, true);
      const nameLen = dv.getUint16(off + 28, true);
      const extraLen = dv.getUint16(off + 30, true);
      const commentLen = dv.getUint16(off + 32, true);
      const localOff = dv.getUint32(off + 42, true);
      const name = dec.decode(new Uint8Array(buf, off + 46, nameLen));
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const raw = new Uint8Array(buf, start, compSize);
      out[name] = method === 0 ? raw : await inflateRaw(raw);
      off += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }
  /* ---------- text helpers ---------- */
  const xmlText = (xml) =>
    String(xml)
      .replace(/<w:tab[^>]*\/>/g, "\t")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const decodeEntities = (s) =>
    String(s)
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ");

  /* ---------- importers ---------- */
  async function extractFile(file) {
    const name = (file.name || "").toLowerCase();
    const ext = (name.match(/\.([a-z0-9]+)$/) || [])[1] || "";
    const buf = await file.arrayBuffer();
    const dec = new TextDecoder();

    if (ext === "docx" || ext === "odt" || ext === "ods" || ext === "odp" || ext === "epub") {
      const zip = await zipRead(buf);
      if (ext === "docx") {
        const doc = zip["word/document.xml"];
        if (!doc) throw new Error("docx: word/document.xml missing");
        let xml = dec.decode(doc);
        const out = [];
        const re = /<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g;
        let m;
        while ((m = re.exec(xml)) !== null) {
          const p = m[0];
          const style = (p.match(/w:pStyle w:val="([^"]+)"/) || [])[1] || "";
          const text = xmlText(p);
          if (!text.trim()) continue;
          const lvl = (style.match(/Heading(\d)/i) || [])[1];
          out.push(lvl ? "#".repeat(Math.min(6, +lvl)) + " " + text : text);
        }
        return { kind: "md", text: out.join("\n\n"), title: file.name };
      }
      if (ext === "epub") {
        const parts = [];
        for (const p of Object.keys(zip)) {
          if (/^[^/]+\.(x?html|htm)$/i.test(p)) {
            const html = dec.decode(zip[p]);
            const body = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
            const t = decodeEntities(body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
            if (t) parts.push(t);
          }
        }
        return { kind: "txt", text: parts.join("\n\n"), title: file.name };
      }
      // odf
      const content = zip["content.xml"];
      if (!content) throw new Error("odf: content.xml missing");
      let xml = dec.decode(content);
      const cells = [];
      const cre = /<table:table-cell[\s\S]*?<\/table:table-cell>|<table:table-cell[^>]*\/>/g;
      let cm;
      while ((cm = cre.exec(xml)) !== null) cells.push(xmlText(cm[0]).trim());
      const paras = [];
      const pre = /<text:(?:h|p)[^>]*>([\s\S]*?)<\/text:(?:h|p)>/g;
      let pm;
      while ((pm = pre.exec(xml)) !== null) {
        const t = xmlText(pm[1]).trim();
        if (t) paras.push(t);
      }
      const text = paras.length ? paras.join("\n") : cells.join("\t");
      return { kind: "txt", text, title: file.name, cells: ext === "ods" ? cells : null };
    }

    if (ext === "xlsx") {
      const zip = await zipRead(buf);
      const sst = zip["xl/sharedStrings.xml"] ? dec.decode(zip["xl/sharedStrings.xml"]) : "";
      const strings = [];
      const sre = /<si>([\s\S]*?)<\/si>/g;
      let sm;
      while ((sm = sre.exec(sst)) !== null) strings.push(xmlText(sm[1]));
      const sheetNames = Object.keys(zip).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
      const rows = [];
      for (const sn of sheetNames) {
        const sx = dec.decode(zip[sn]);
        const rre = /<row[^>]*>([\s\S]*?)<\/row>/g;
        let rm;
        while ((rm = rre.exec(sx)) !== null) {
          const cells = [];
          const cre = /<c([^>]*)>([\s\S]*?)<\/c>|<c([^>]*)\/>/g;
          let cm;
          while ((cm = cre.exec(rm[1])) !== null) {
            const attrs = cm[1] || cm[3] || "";
            const inner = cm[2] || "";
            const t = (attrs.match(/t="([^"]+)"/) || [])[1];
            let v = "";
            if (t === "s") {
              const idx = +(inner.match(/<v>(\d+)<\/v>/) || [])[1] || 0;
              v = strings[idx] ?? "";
            } else if (t === "inlineStr") {
              v = xmlText(inner);
            } else {
              v = decodeEntities((inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || "");
            }
            cells.push(v);
          }
          rows.push(cells);
        }
      }
      const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(",")).join("\n");
      return { kind: "csv", text: csv, title: file.name, rows };
    }

    if (ext === "pdf") {
      const text = await pdfText(buf);
      if (!text.trim()) throw new Error("No text layer found in this PDF (scanned or encrypted)");
      return { kind: "txt", text, title: file.name };
    }

    if (ext === "rtf") {
      let rtf = dec.decode(buf);
      rtf = rtf.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict)\b[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, " ");
      rtf = rtf.replace(/\\'([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
      rtf = rtf.replace(/\\par[d]?\b/g, "\n").replace(/\\line\b/g, "\n").replace(/\\tab\b/g, "\t");
      rtf = rtf.replace(/\\[a-z]+-?\d* ?/g, " ").replace(/[{}]/g, " ");
      return { kind: "txt", text: rtf.split("\n").map((l) => l.trim()).filter(Boolean).join("\n"), title: file.name };
    }

    // text-ish
    const text = dec.decode(buf);
    if (ext === "html" || ext === "htm") {
      const stripped = text.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
      return { kind: "html", text: stripped, title: file.name };
    }
    if (ext === "md" || ext === "markdown") return { kind: "md", text, title: file.name };
    if (ext === "csv" || ext === "tsv") return { kind: "csv", text, title: file.name };
    return { kind: "txt", text, title: file.name };
  }

  /* minimal PDF text layer extraction (no library) */
  async function pdfText(buf) {
    const bytes = new Uint8Array(buf);
    const dec = new TextDecoder("latin1");
    const raw = dec.decode(bytes);
    const parts = [];
    const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
      let content = m[1];
      // try to inflate
      try {
        const start = raw.indexOf(content);
        if (start >= 0) {
          const inflated = await inflateRaw(bytes.subarray(start, start + content.length));
          content = new TextDecoder("latin1").decode(inflated);
        }
      } catch {}
      if (!/\bT[jJ]\b/.test(content)) continue;
      const chunks = [];
      const tre = /\((?:\\.|[^\\)])*\)/g;
      let tm;
      while ((tm = tre.exec(content)) !== null) {
        chunks.push(tm[0].slice(1, -1).replace(/\\([()\\])/g, "$1").replace(/\\(\d{1,3})/g, (x, o) => String.fromCharCode(parseInt(o, 8))));
      }
      if (chunks.length) parts.push(chunks.join(" "));
    }
    return parts.join("\n").replace(/[ \t]+/g, " ").trim();
  }

  /* ---------- exporters ---------- */
  /* ---------------------------------------------------------
     20. boot
     --------------------------------------------------------- */
  async function loadModels() {
    try {
      const r = await fetch("/api/models");
      if (!r.ok) throw new Error("models");
      const j = await r.json();
      S.models = j.models || [];
    } catch {
      S.models = [];
    }
    updateModelLabel();
  }

  function wire() {
    /* Sheet bodies are replaced whenever a sheet opens. Wire collapsible
       lists once at document level so Appearance and the shortcut guide
       always respond to click, Enter and Space, even after a re-render. */
    const toggleCollapsible = (head) => {
      const selector = head.getAttribute("data-collapse");
      const list = selector && $(selector);
      if (!list) return;
      const open = list.hidden;
      list.hidden = !open;
      head.setAttribute("aria-expanded", String(open));
      head.classList.toggle("open", open);
    };
    on(document, "click", (e) => {
      const head = e.target && e.target.closest ? e.target.closest(".collapsible[data-collapse]") : null;
      if (head) toggleCollapsible(head);
    });
    on(document, "keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "Spacebar") return;
      const head = e.target && e.target.closest ? e.target.closest(".collapsible[data-collapse]") : null;
      if (!head) return;
      e.preventDefault();
      toggleCollapsible(head);
    });
    /* a background tab throttles timers -> re-check deadlines when the user
       comes back, so a reminder is never silently missed */
    on(document, "visibilitychange", () => {
      if (document.hidden) return;
      tickReminders().finally(scheduleReminders);
    });
    /* topbar */
    on($("#btnDrawer"), "click", () => {
      if (isDesktop()) {
        const app = $("#app");
        const collapsed = app.classList.toggle("collapsed");
        S.settings.collapsed = collapsed;
        $("#btnDrawer").setAttribute("aria-expanded", String(!collapsed));
        save();
        return;
      }
      const d = $("#drawer");
      d.classList.contains("open") ? closeDrawer() : openDrawer();
    });
    on($("#scrim"), "click", closeDrawer);
    on($("#btnNew"), "click", () => {
      newChat();
      closeDrawer();
      $("#input").focus();
    });
    on($("#btnSettings"), "click", sheetSettings);
    on($("#btnModel"), "click", sheetModels);
    on($("#projChip"), "click", () => {
      const p = ensureProject();
      if (p) sheetProject(p);
    });
    on($("#btnTopSearch"), "click", () => {
      openDrawer();
      $("#searchInput").focus();
    });
    on($("#btnIncognito"), "click", toggleIncognito);
    on($("#btnMemory"), "click", sheetMemory);
    on($("#btnArchive"), "click", () => {
      S.listFilter = S.listFilter === "archived" ? "active" : "archived";
      S.section = "chats";
      $$(".tab").forEach((t) => t.classList.toggle("is-on", t.dataset.section === "chats"));
      renderList();
      toast(S.listFilter === "archived" ? "Showing archived chats" : "Showing active chats");
    });

    /* drawer sections */
    on($("#sectionTabs"), "click", (e) => {
      const b = e.target.closest(".tab");
      if (!b) return;
      S.section = b.dataset.section;
      $$(".tab").forEach((t) => t.classList.toggle("is-on", t === b));
      renderList();
      if (S.section === "projects" && !S.projects.length) sheetNewProject();
      if (S.section === "tasks" && !S.tasks.length) sheetTasks();
    });
    on($("#searchInput"), "input", renderList);

    /* chat options: long press on every device, right click and keyboard */
    const list = $("#list");
    const chatMenu = $("#chatMenu");
    const chatMenuBackdrop = $("#chatMenuBackdrop");
    const pressRowFromEvent = (e) => {
      const t = e.target && e.target.closest ? e.target : null;
      const row = t && t.closest(".chat-row");
      if (!row || row.classList.contains("is-editing") || (t && t.closest("button,input"))) return null;
      return row;
    };
    on(list, "pointerdown", (e) => {
      const row = pressRowFromEvent(e);
      if (!row) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.isPrimary === false) return;
      clearSuppressedChatClick();
      startChatPress(row, pointerPressPoint(e));
    });
    on(document, "pointermove", (e) => moveChatPress(pointerPressPoint(e)), { passive: true });
    on(document, "pointerup", cancelChatPress);
    on(document, "pointercancel", cancelChatPress);

    /* Browsers without PointerEvent get the same hold gesture from native
       touch and mouse events. Touch scrolling is never blocked. */
    if (!("PointerEvent" in window)) {
      let fallbackPressId = null;
      let lastTouchAt = 0;
      on(list, "touchstart", (e) => {
        const row = pressRowFromEvent(e);
        const point = touchPressPoint(e);
        if (!row || !point) return;
        lastTouchAt = Date.now();
        fallbackPressId = point.id;
        clearSuppressedChatClick();
        startChatPress(row, point);
      }, { passive: true });
      on(document, "touchmove", (e) => {
        if (!chatPress) return;
        const point = touchPressPoint(e, fallbackPressId);
        if (point) moveChatPress(point);
      }, { passive: true });
      const endTouchPress = () => {
        cancelChatPress();
        fallbackPressId = null;
      };
      on(document, "touchend", endTouchPress);
      on(document, "touchcancel", endTouchPress);
      on(list, "mousedown", (e) => {
        if (e.button !== 0 || Date.now() - lastTouchAt < 700) return;
        const row = pressRowFromEvent(e);
        if (!row) return;
        clearSuppressedChatClick();
        startChatPress(row, { id: "mouse", x: e.clientX, y: e.clientY });
      });
      on(document, "mousemove", (e) => moveChatPress({ id: "mouse", x: e.clientX, y: e.clientY }));
      on(document, "mouseup", cancelChatPress);
      const closeMenuOutside = (e) => {
        if (chatMenu.hidden) return;
        const t = e.target && e.target.closest ? e.target : null;
        if (t && (t.closest("#chatMenu") || t.closest("#chatMenuBackdrop"))) return;
        closeChatMenu();
      };
      on(document, "mousedown", closeMenuOutside, true);
      on(document, "touchstart", closeMenuOutside, { capture: true, passive: true });
    }

    on(list, "contextmenu", (e) => {
      const row = pressRowFromEvent(e);
      if (!row) return;
      e.preventDefault();
      cancelChatPress();
      if (!chatMenu.hidden && chatMenuChatId === row.dataset.chatId) return;
      const r = row.getBoundingClientRect();
      const hasPoint = Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && (e.clientX > 0 || e.clientY > 0);
      openChatMenu(row.dataset.chatId, row, hasPoint ? e.clientX : r.left + 12, hasPoint ? e.clientY : r.bottom + 4);
    });
    on(document, "pointerdown", (e) => {
      if (chatMenu.hidden) return;
      const t = e.target && e.target.closest ? e.target : null;
      if (t && (t.closest("#chatMenu") || t.closest("#chatMenuBackdrop"))) return;
      closeChatMenu();
    }, true);
    on(chatMenuBackdrop, "pointerdown", (e) => e.stopPropagation());
    on(chatMenuBackdrop, "click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      /* the pointer that triggered the long press can land a click on the
         fresh backdrop when it lifts — never dismiss the menu with it */
      if (Date.now() - chatMenuOpenedAt < 320) return;
      closeChatMenu(true);
    });
    on(chatMenuBackdrop, "contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    on(chatMenu, "click", (e) => {
      const t = e.target && e.target.closest ? e.target : null;
      const b = t && t.closest("button[data-cm-act]");
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      const id = chatMenuChatId;
      closeChatMenu();
      runChatMenuAction(b.dataset.cmAct, id);
    });
    on(chatMenu, "keydown", (e) => {
      if (chatMenu.hidden) return;
      const items = $$(".cm-item", chatMenu);
      if (!items.length) return;
      const i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        focusWithoutScroll(items[i < 0 ? 0 : (i + step + items.length) % items.length]);
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        focusWithoutScroll(items[e.key === "Home" ? 0 : items.length - 1]);
      } else if (e.key === "Escape" || e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        closeChatMenu(true);
      }
    });
    on(document, "scroll", () => {
      if (!chatMenu.hidden) closeChatMenu();
    }, true);
    on(window, "resize", () => {
      if (!chatMenu.hidden) closeChatMenu();
    });

    /* composer */
    const input = $("#input");
    on(input, "input", autoGrow);
    on(input, "keydown", (e) => {
      if (e.key === "Escape" && editingMsgId) {
        e.preventDefault();
        cancelEdit();
        return;
      }
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
      }
    });
    on($("#composer"), "submit", (e) => {
      e.preventDefault();
      send();
    });
    on($("#btnSend"), "click", () => {
      const cur = activeChat();
      if (cur && streams.has(cur.id)) stop();
      else send();
    });
    /* the per-message status row opens the step list; every step inside it
       opens its own detail — both are closed again by a second click */
    on(document, "click", (e) => {
      const srow = e.target.closest(".step-row");
      if (srow) {
        const key = srow.dataset.step;
        if (openSteps.has(key)) openSteps.delete(key);
        else openSteps.add(key);
        const m = findMsg(srow.dataset.msg);
        if (m) paintStepList(m);
        return;
      }
      const row = e.target.closest(".msg-status");
      if (!row) return;
      const id = row.dataset.msg;
      if (openPanels.has(id)) openPanels.delete(id);
      else openPanels.add(id);
      const m = findMsg(id);
      if (!m) return;
      paintStatusRow(m);
      paintStepList(m);
    });
    on($("#btnWeb"), "click", () => {
      setWebFeature(!S.settings.web);
      toast(S.settings.web ? "Web search context on" : "Web search context off");
    });
    on($("#btnThink"), "click", () => {
      S.settings.think = !S.settings.think;
      applySettings();
      save();
      toast(S.settings.think ? "Extended thinking on" : "Extended thinking off");
    });
    on($("#btnAttach"), "click", attachFile);
    on($("#btnMic"), "pointerdown", (e) => {
      e.preventDefault();
      holding = true;
      lastMicSend = 0;
      startMic();
    });
    on(window, "pointerup", () => {
      if (holding) {
        holding = false;
        lastMicSend = Date.now();
        stopMic(true);
      }
    });
    on($("#btnMic"), "click", () => {
      if (Date.now() - lastMicSend < 400) return; // the press/release already handled it
      if (micRecognition) {
        stopMic(false);
        toast("Dictation off");
      } else {
        startMic();
        toast("Dictation on — tap again to stop");
      }
    });

    /* artifact pane */
    on($("#btnApClose"), "click", closeArtifact);
    on($("#btnApPrev"), "click", () => stepArtifact(-1));
    on($("#btnApNext"), "click", () => stepArtifact(1));
    on($("#btnApCopy"), "click", () => {
      if (currentDoc) return;
      const a = S.artifacts.find((x) => x.id === currentArtifact);
      if (a) copyText(a.code);
      else toast("No artifact open");
    });
    on($("#btnApDownload"), "click", () => {
      if (currentDoc) return downloadDocx(currentDoc);
      if (currentPdf) return downloadPdf(currentPdf);
      /* a deck open in the pane downloads from here too, the same way the
         Word file and the PDF do */
      if (currentPptx && currentPptx.previewOnly)
        return toast("That presentation has no file — it could not be built on this device");
      if (currentPptx) return downloadPptx(currentPptx);
      const a = S.artifacts.find((x) => x.id === currentArtifact);
      if (!a) return toast("No artifact open");
      const ext = a.lang === "html" || a.lang === "htm" ? "html" : a.lang === "svg" || a.lang === "xml" ? "svg" : a.lang === "markdown" || a.lang === "md" ? "md" : "txt";
      download(a.name.replace(/[^\w.-]+/g, "_") + "." + ext, a.code);
      toast("Artifact downloaded");
    });

    /* sheets */
    on($("#btnSheetClose"), "click", () => {
      taskEditId = null; // leaving the task editor drops the edit state
      dismissSheet();
      closeSheet();
    });
    on($("#sheetWrap"), "click", (e) => {
      if (e.target === $("#sheetWrap")) {
        taskEditId = null;
        dismissSheet();
        closeSheet();
      }
    });

    /* palette */
    on($("#paletteInput"), "input", () => {
      palIdx = 0;
      paintPalette();
    });
    on($("#paletteInput"), "keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        palIdx++;
        paintPalette();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        palIdx--;
        paintPalette();
      } else if (e.key === "Enter") {
        e.preventDefault();
        runPalette(palIdx);
      } else if (e.key === "Escape") closePalette();
    });
    on($("#paletteList"), "click", (e) => {
      const b = e.target.closest("button[data-i]");
      if (b) runPalette(+b.dataset.i);
    });
    on($("#paletteWrap"), "click", (e) => {
      if (e.target === $("#paletteWrap")) closePalette();
    });

    /* delegated: code copy + artifact buttons */
    on(document, "click", async (e) => {
      const cp = e.target.closest("[data-copy]");
      if (cp) {
        const pre = cp.closest(".code-block");
        const code = pre && pre.querySelector("code");
        if (code) copyText(code.textContent);
        return;
      }

      // the document card: download the .docx or open its full preview
      const docMsgAt = (ev) => {
        const card = ev.target.closest("[data-doc-card]");
        if (!card) return null;
        const chat = activeChat();
        const id = card.getAttribute("data-doc-card");
        return (chat && chat.msgs.find((x) => x.id === id)) || null;
      };
      if (e.target.closest("[data-doc-dl]")) {
        const dm = docMsgAt(e);
        if (dm && dm.doc) downloadDocx(dm.doc);
        return;
      }
      if (e.target.closest("[data-doc-open]")) {
        const dm = docMsgAt(e);
        if (dm && dm.doc) openDocPreview(dm);
        return;
      }
      if (e.target.closest("[data-pdf-dl]")) {
        const card = e.target.closest("[data-pdf-card]");
        const chat = activeChat();
        const dm = card && chat ? chat.msgs.find((m) => m.id === card.getAttribute("data-pdf-card")) : null;
        if (dm && dm.pdf) downloadPdf(dm.pdf);
        return;
      }
      if (e.target.closest("[data-pdf-open]")) {
        const card = e.target.closest("[data-pdf-card]");
        const chat = activeChat();
        const dm = card && chat ? chat.msgs.find((m) => m.id === card.getAttribute("data-pdf-card")) : null;
        if (dm && dm.pdf) openPdfPreview(dm.pdf);
        return;
      }
      if (e.target.closest("[data-pptx-dl]")) {
        const card = e.target.closest("[data-pptx-card]");
        const chat = activeChat();
        const dm = card && chat ? chat.msgs.find((m) => m.id === card.getAttribute("data-pptx-card")) : null;
        if (dm && dm.pptx) downloadPptx(dm.pptx);
        return;
      }
      if (e.target.closest("[data-pptx-open]")) {
        const card = e.target.closest("[data-pptx-card]");
        const chat = activeChat();
        const dm = card && chat ? chat.msgs.find((m) => m.id === card.getAttribute("data-pptx-card")) : null;
        if (dm && dm.pptx) openPptxPreview(dm.pptx);
        return;
      }
      const op = e.target.closest("[data-artifact]");
      if (op) {
        const pre = op.closest(".code-block");
        const code = pre && pre.querySelector("code");
        const lang = op.dataset.artifact || "html";
        if (!code) return;
        const chat = activeChat();
        const text = code.textContent;
        const hash = simpleHash(text + "|" + lang);
        let a = S.artifacts.find((x) => x.hash === hash);
        if (!a) {
          a = {
            id: uid(),
            hash,
            chatId: chat ? chat.id : null,
            chatTitle: chat ? chat.title : "Chat",
            lang,
            code: text,
            name: artName(text, lang, S.artifacts.length),
            created: Date.now(),
            updated: Date.now(),
          };
          S.artifacts.unshift(a);
        }
        save();
        renderList();
        openArtifact(a.id);
        toast("Opened as artifact");
      }
    });

    /* keyboard */
    on(window, "keydown", (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
      } else if (mod && e.key.toLowerCase() === "n") {
        e.preventDefault();
        newChat();
        closeDrawer();
      } else if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openDrawer();
        $("#searchInput").focus();
      } else if (mod && e.key === "/") {
        e.preventDefault();
        sheetShortcuts();
      } else if (e.key === "Escape") {
        if (!$("#chatMenu").hidden) closeChatMenu(true);
        else if (!$("#paletteWrap").hidden) closePalette();
        else if (!$("#sheetWrap").hidden) {
          dismissSheet();
          closeSheet();
        }
        else if (!$("#artifactPane").hidden) closeArtifact();
        else closeDrawer();
      }
    });

    /* scroll state */
    on($("#thread"), "scroll", () => {
      const th = $("#thread");
      $(".topbar").classList.toggle("is-scrolled", th.scrollTop > 8);
    });

    /* prompt chips */
    on($("#prompts"), "click", (e) => {
      const b = e.target.closest(".prompt");
      if (!b) return;
      $("#input").value = b.querySelector("span").textContent + " ";
      autoGrow();
      $("#input").focus();
    });

    /* media query */
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applySettings);
    on(window, "resize", () => {
      if (isDesktop()) closeDrawer();
    });
  }

  async function attachFile() {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.multiple = true;
    inp.accept =
      ".txt,.md,.markdown,.json,.csv,.tsv,.js,.ts,.jsx,.tsx,.py,.html,.htm,.css,.xml,.yml,.yaml," +
      ".pdf,.docx,.xlsx,.odt,.ods,.odp,.epub,.rtf,.png,.jpg,.jpeg,.webp,.gif";
    inp.onchange = async () => {
      const strip = $("#attachStrip");
      strip.hidden = false;
      for (const f of inp.files) {
        const isImg = /^image\//.test(f.type);
        const chip = document.createElement("div");
        chip.className = "chip";
        const item = { name: f.name, size: f.size, dataURL: null, text: null, kind: null };
        if (isImg && f.size <= 2.5e6) {
          item.dataURL = await readAsDataURL(f);
          item.kind = "image";
          chip.innerHTML = `<img class="thumb" src="${item.dataURL}" alt="">`;
        } else {
          chip.innerHTML = `${icon("i-file", "ic sm")}`;
        }
        const nm = document.createElement("span");
        nm.className = "nm";
        nm.textContent = f.name;
        chip.appendChild(nm);
        const x = document.createElement("button");
        x.innerHTML = icon("i-x", "ic sm");
        on(x, "click", () => {
          pending = pending.filter((p) => p !== item);
          chip.remove();
          if (!strip.children.length) strip.hidden = true;
        });
        chip.appendChild(x);
        strip.appendChild(chip);
        pending.push(item);
        if (!isImg) {
          nm.textContent = f.name + " · reading…";
          try {
            const ex = await extractFile(f);
            item.text = ex.text;
            item.kind = ex.kind;
            nm.textContent = f.name + " · " + ex.kind;
          } catch (err) {
            nm.textContent = f.name + " · unreadable";
            toast(f.name + ": " + (err.message || "could not read"));
          }
        }
      }
      inp.value = "";
    };
    inp.click();
  }

  function readAsDataURL(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  }

  async function init() {
    load();
    memLoad();
    applySettings();
    wire();
    renderAll();
    updateMemUI();
    // rebuild the artifact list from every chat (code blocks become artifacts)
    for (const c of S.chats) syncArtifacts(c);
    // the assistant speaks up when a task deadline is reached
    scheduleReminders();
    try {
      const h = await fetch("/api/health").then((r) => r.json());
      S.keyOk = !!h.key;
    } catch {
      S.keyOk = false;
    }
    updateModelLabel();
    if (S.keyOk) loadModels();
    else toast("No server key — chats will fail until one is set");

    // the web search switch lives on the server - follow it
    await readWebFeature();

    // the Word template catalog: which designs exist and what they are for
    loadDocCatalog();
    loadPptCatalog();
    // the premium PDF template catalog: AI can select by intent, category, theme, and palette
    loadPdfCatalog();

    // PWA share target: prefill the composer with shared text
    try {
      const qp = new URLSearchParams(location.search);
      const shared = [qp.get("title"), qp.get("text"), qp.get("url")].filter(Boolean).join("\n\n");
      if (shared) {
        $("#input").value = shared;
        autoGrow();
        $("#input").focus();
      }
    } catch {}

    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker
        .register("./sw.js")
        .then((reg) => {
          // a new build is waiting -> activate it and reload once so the user
          // never keeps running a stale copy of the app
          reg.addEventListener("updatefound", () => {
            const sw = reg.installing;
            if (!sw) return;
            sw.addEventListener("statechange", () => {
              if (sw.state === "installed" && navigator.serviceWorker.controller) {
                sw.postMessage({ type: "SKIP_WAITING" });
                let reloaded = false;
                navigator.serviceWorker.addEventListener("controllerchange", () => {
                  if (reloaded) return;
                  reloaded = true;
                  location.reload();
                });
              }
            });
          });
          setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
        })
        .catch(() => {});
    }

    // debug/inspection handle (also used by the test snippets)
    window.OpenChat = {
      S,
      ACCENTS,
      SURFACES,
      MEM,
      memSave,
      memLoad,
      memEntries,
      memRetrieve,
      classifyMemory,
      applyMemoryOps,
      extractMemoryOps,
      extractOps,
      extractDocOps,
      extractPdfOps,
      PDF_TEMPLATES,
      PDF_CATALOG,
      pdfTemplateKey,
      pdfTemplateName,
      PPT_TEMPLATES,
      PPT_CATALOG,
      pptTemplateKey,
      pptTemplateName,
      extractPptOps,
      pptxCardHtml,
      pptxPreviewHtml,
      derivePptPlan,
      buildPptx,
      downloadPptx,
      openPptxPreview,
      userWantsDeck,
      pptRequestNote,
      showPptxCreating,
      extractFile,
      documentFromAnswer,
      userWantsDocument,
      visibleDocumentText,
      DOC_TEMPLATES,
      DOCUMENT_TOOL_DOC,
      systemPrompt: (c) => systemPrompt(c || activeChat()),
      zipRead,
      sheetNewProject,
      ensureProject,
      toast,
    };
  }

  init();
})();
