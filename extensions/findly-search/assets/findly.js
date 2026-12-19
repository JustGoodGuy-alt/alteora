(function () {
  "use strict";
  var cfg = window.FindlyConfig || {};
  var root = cfg.root || "/";
  var base = root.charAt(root.length - 1) === "/" ? root : root + "/";
  var text = cfg.text || {};
  var SELECTOR = 'form[action*="/search"] input[name="q"], input[type="search"][name="q"]';

  if (cfg.hideNative) document.documentElement.classList.add("findly-hide-native");
  if (cfg.accent) document.documentElement.style.setProperty("--findly-accent", cfg.accent);

  var panel = document.createElement("div");
  panel.className = "findly-panel";
  panel.setAttribute("role", "listbox");
  panel.id = "findly-results";
  document.body.appendChild(panel);

  // Stores that installed the app before its rename keep the old proxy path: try the new one, fall back once.
  var proxy = "apps/alteora";
  try { if (sessionStorage.getItem("alteora_proxy")) proxy = sessionStorage.getItem("alteora_proxy"); } catch (e) {}

  var active = null, timer = null, logTimer = null, controller = null, items = [], selected = -1, lastQuery = "";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function formatMoney(amount) {
    var fmt = cfg.moneyFormat || "{{amount}}";
    function num(n, decimals, thousands, dec) {
      var fixed = Number(n).toFixed(decimals);
      var parts = fixed.split(".");
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
      return parts.length > 1 ? parts[0] + dec + parts[1] : parts[0];
    }
    return fmt.replace(/\{\{\s*(\w+)\s*\}\}/, function (_, k) {
      switch (k) {
        case "amount_no_decimals": return num(amount, 0, ",", ".");
        case "amount_with_comma_separator": return num(amount, 2, ".", ",");
        case "amount_no_decimals_with_comma_separator": return num(amount, 0, ".", ",");
        case "amount_with_space_separator": return num(amount, 2, " ", ",");
        case "amount_with_apostrophe_separator": return num(amount, 2, "'", ".");
        default: return num(amount, 2, ",", ".");
      }
    }).replace(/<[^>]*>/g, "");
  }

  function place() {
    if (!active) return;
    var r = active.getBoundingClientRect();
    var width = Math.max(r.width, Math.min(420, window.innerWidth - 16));
    var left = Math.min(r.left, window.innerWidth - width - 8);
    panel.style.top = r.bottom + 6 + "px";
    panel.style.left = Math.max(8, left) + "px";
    panel.style.width = width + "px";
  }

  function close() {
    panel.classList.remove("is-open");
    if (active) active.setAttribute("aria-expanded", "false");
    selected = -1;
  }

  function fullPageUrl(q) {
    return base + proxy + "/page?q=" + encodeURIComponent(q);
  }

  function filterChips(f) {
    if (!f) return "";
    var chips = [];
    if (f.min != null && f.max != null) chips.push(formatMoney(f.min) + " – " + formatMoney(f.max));
    else if (f.max != null) chips.push((text.under || "Under") + " " + formatMoney(f.max));
    else if (f.min != null) chips.push((text.over || "Over") + " " + formatMoney(f.min));
    if (f.cheap) chips.push(text.cheapest || "Lowest price first");
    if (f.inStock) chips.push(text.inStock || "In stock");
    if (!chips.length) return "";
    return '<div class="findly-chips">' + chips.map(function (c) { return '<span class="findly-chip">' + esc(c) + "</span>"; }).join("") + "</div>";
  }

  function render(results, q, data) {
    data = data || {};
    items = results;
    selected = -1;
    var head = filterChips(data.filters) +
      (data.suggested && results.length ? '<div class="findly-note">' + esc(text.suggested || "No exact match. Closest products:") + "</div>" : "");
    if (!results.length) {
      panel.innerHTML = head + '<div class="findly-empty">' + esc(text.noResults || "No products found") + "</div>";
    } else {
      panel.innerHTML = head + results.map(function (r, i) {
        var meta = [];
        if (cfg.showPrice) meta.push(esc(formatMoney(r.price)));
        if (!r.available) meta.push(esc(text.soldOut || "Sold out"));
        return '<a class="findly-item" role="option" id="findly-opt-' + i + '" aria-selected="false" data-alteora-q="' + esc(q) + '" data-alteora-h="' + esc(r.handle) + '" data-alteora-v="' + esc(r.price) + '" href="' +
          esc(base + r.url.replace(/^\//, "")) + '">' +
          (r.image ? '<img class="findly-item__img" src="' + esc(r.image) + '" alt="" loading="lazy">' : '<span class="findly-item__img findly-item__ph">' + esc((r.title || "").trim().charAt(0).toUpperCase()) + "</span>") +
          '<span class="findly-item__body"><span class="findly-item__title">' + esc(r.title) + '</span>' +
          (meta.length ? '<span class="findly-item__meta">' + meta.join(" · ") + "</span>" : "") + "</span></a>";
      }).join("") +
        '<a class="findly-all" href="' + esc(cfg.fullPage ? fullPageUrl(q) : base + "search?q=" + encodeURIComponent(q)) + '">' +
        esc(text.viewAll || "See all results") + "</a>";
    }
    place();
    panel.classList.add("is-open");
    active.setAttribute("aria-expanded", "true");
  }

  function query(q, log) {
    if (controller) controller.abort();
    controller = "AbortController" in window ? new AbortController() : null;
    var opts = { signal: controller ? controller.signal : undefined, headers: { Accept: "application/json" } };
    var path = function () { return base + proxy + "/search?limit=6&q=" + encodeURIComponent(q) + (log ? "&log=1" : ""); };
    return fetch(path(), opts)
      .then(function (res) {
        if (res.status === 404 && proxy === "apps/alteora") {
          proxy = "apps/findly";
          try { sessionStorage.setItem("alteora_proxy", proxy); } catch (e) {}
          return fetch(path(), opts);
        }
        return res;
      })
      .then(function (res) { return res.ok ? res.json() : { results: [] }; })
      .then(function (data) { if (active && active.value.trim() === q) render(data.results || [], q, data); })
      .catch(function () {});
  }

  function onInput(input) {
    active = input;
    input.setAttribute("autocomplete", "off");
    input.setAttribute("aria-controls", "findly-results");
    var q = input.value.trim();
    clearTimeout(timer);
    clearTimeout(logTimer);
    if (q.length < 2) { close(); return; }
    timer = setTimeout(function () { query(q, false); }, 160);
    // Count it as a real search once the shopper pauses typing.
    logTimer = setTimeout(function () { if (q !== lastQuery) { lastQuery = q; query(q, true); } }, 1500);
  }

  function select(i) {
    var links = panel.querySelectorAll(".findly-item");
    if (!links.length) return;
    selected = (i + links.length) % links.length;
    links.forEach(function (el, k) { el.setAttribute("aria-selected", k === selected ? "true" : "false"); });
    links[selected].scrollIntoView({ block: "nearest" });
    if (active) active.setAttribute("aria-activedescendant", "findly-opt-" + selected);
  }

  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t && t.matches && t.matches(SELECTOR)) onInput(t);
  }, true);

  document.addEventListener("keydown", function (e) {
    if (!active || e.target !== active || !panel.classList.contains("is-open")) return;
    if (e.key === "ArrowDown") { e.preventDefault(); select(selected + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); select(selected - 1); }
    else if (e.key === "Escape") { close(); }
    else if (e.key === "Enter" && selected >= 0) {
      var link = panel.querySelectorAll(".findly-item")[selected];
      if (link) { e.preventDefault(); window.location.href = link.getAttribute("href"); }
    }
  }, true);

  document.addEventListener("submit", function (e) {
    var form = e.target;
    var input = form && form.querySelector && form.querySelector('input[name="q"]');
    if (!input || !(form.getAttribute("action") || "").match(/\/search/)) return;
    var q = input.value.trim();
    if (!q || !cfg.fullPage) return;
    e.preventDefault();
    window.location.href = fullPageUrl(q);
  }, true);

  document.addEventListener("click", function (e) {
    if (!panel.contains(e.target) && e.target !== active) close();
  });
  // ---------- What search brings: clicks, then add to cart after a search click ----------
  var KEY = "alteora_last";
  function send(t, q, h, v) {
    var url = base + proxy + "/event?t=" + t + "&q=" + encodeURIComponent(q) + "&h=" + encodeURIComponent(h) + "&v=" + encodeURIComponent(v || 0);
    try { fetch(url, { keepalive: true, credentials: "same-origin" }); } catch (e) {}
  }
  function remember(el) {
    var q = el.getAttribute("data-alteora-q"), h = el.getAttribute("data-alteora-h"), v = el.getAttribute("data-alteora-v");
    if (!q || !h) return;
    send("click", q, h, v);
    try { localStorage.setItem(KEY, JSON.stringify({ q: q, h: h, v: Number(v) || 0, at: Date.now(), done: false })); } catch (e) {}
  }
  document.addEventListener("click", function (e) {
    var el = e.target && e.target.closest && e.target.closest("[data-alteora-h]");
    if (el) remember(el);
  }, true);
  function cartAdded() {
    try {
      var last = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!last || last.done || Date.now() - last.at > 30 * 60 * 1000) return;
      if (window.location.pathname.indexOf("/products/" + last.h) === -1) return;
      last.done = true;
      localStorage.setItem(KEY, JSON.stringify(last));
      send("cart", last.q, last.h, last.v);
    } catch (e) {}
  }
  // Themes add to cart either with a normal form or with fetch("/cart/add").
  document.addEventListener("submit", function (e) {
    var a = e.target && e.target.getAttribute && (e.target.getAttribute("action") || "");
    if (a.indexOf("/cart/add") !== -1) cartAdded();
  }, true);
  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input) {
      try {
        var u = typeof input === "string" ? input : (input && input.url) || "";
        if (u.indexOf("/cart/add") !== -1) cartAdded();
      } catch (e) {}
      return origFetch.apply(this, arguments);
    };
  }

  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, true);
})();
