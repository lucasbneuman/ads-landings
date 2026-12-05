/* ============================================================================
   Medición Meta (Pixel) — copia operativa de ads-meta-acquisition
   (lbo37-lanzamiento/05-implementacion/browser/meta-pixel.js).

   APAGADO POR DEFECTO. Sin `window.LBIA_META_CONFIG.pixelId` (o el meta tag
   `meta-pixel-id`) y sin `window.LBIA_CONSENT.marketing === true`, este archivo
   no inyecta scripts, no crea imágenes y no llama a fetch/sendBeacon: cero
   requests. La fuente de verdad del contrato es el repo ADS; si cambia el
   comportamiento, se cambia allí y se copia acá.
   ========================================================================== */
(function () {
  "use strict";

  var VERSION = "1.0.0";
  var state = { enabled: false, reason: "not-initialized", pixelId: null, queue: [] };

  function readMetaPixelId() {
    var m = document.querySelector && document.querySelector('meta[name="meta-pixel-id"]');
    return m && m.getAttribute("content") ? m.getAttribute("content").trim() : "";
  }

  function config() {
    var c = window.LBIA_META_CONFIG || {};
    return {
      pixelId: (c.pixelId || readMetaPixelId() || "").trim(),
      requireConsent: c.requireConsent !== false,
      debug: c.debug === true
    };
  }

  function consented(requireConsent) {
    if (!requireConsent) return true;
    var c = window.LBIA_CONSENT || {};
    return c.marketing === true;
  }

  function log() {
    if (state.debug && window.console) {
      var args = Array.prototype.slice.call(arguments);
      args.unshift("[meta-pixel]");
      window.console.log.apply(window.console, args);
    }
  }

  function off(reason) {
    state.enabled = false;
    state.reason = reason;
    state.queue.length = 0;
    log("apagado:", reason);
    return false;
  }

  function ensureFbq() {
    // fbevents.js espera que el stub de fbq exista antes de cargar. Sin esto,
    // el script falla con "fbq is not defined" y el pixel nunca se inicializa.
    if (window.fbq) return;
    var fbq = function () {
      fbq.callMethod ? fbq.callMethod.apply(fbq, arguments) : fbq.queue.push(arguments);
    };
    window.fbq = fbq;
    if (!window._fbq) window._fbq = fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
  }

  function loadScript(done) {
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://connect.facebook.net/en_US/fbevents.js";
    s.onload = done;
    s.onerror = function () { off("script-error"); };
    (document.head || document.documentElement).appendChild(s);
  }

  function boot() {
    var c = config();
    state.debug = c.debug;
    if (!c.pixelId) return off("no-pixel-id");
    if (!consented(c.requireConsent)) return off("no-consent");

    state.pixelId = c.pixelId;
    state.reason = "loading";
    ensureFbq();
    loadScript(function () {
      if (typeof window.fbq !== "function") return off("fbq-missing");
      window.fbq("init", c.pixelId);
      state.enabled = true;
      state.reason = "enabled";
      log("activo con pixel", c.pixelId);
      var pending = state.queue.slice();
      state.queue.length = 0;
      pending.forEach(function (call) { window.fbq.apply(null, call); });
    });
    return true;
  }

  // track(name, params, eventId): encola si todavía no cargó; no-op si está apagado.
  function track(name, params, eventId) {
    if (!state.enabled) {
      if (state.reason === "not-initialized" || state.reason === "loading") {
        state.queue.push(["track", name, params || {}, { eventID: eventId }]);
      }
      return false;
    }
    window.fbq("track", name, params || {}, eventId ? { eventID: eventId } : undefined);
    return true;
  }

  function lead(eventId, params) {
    if (!eventId) {
      log("Lead sin event_id: se descarta para no duplicar");
      return false;
    }
    return track("Lead", params || {}, eventId);
  }

  window.LBIA_META = {
    version: VERSION,
    status: function () {
      return { enabled: state.enabled, reason: state.reason, pixelId: state.pixelId };
    },
    track: track,
    lead: lead,
    boot: boot
  };

  // Nada se ejecuta si no hay configuración: boot() devuelve false y no toca la red.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      if (boot()) track("ViewContent", { content_name: document.title }, null);
    });
  } else {
    if (boot()) track("ViewContent", { content_name: document.title }, null);
  }

  // CTA: sólo diagnóstico. No es evento de optimización.
  document.addEventListener("click", function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest("[data-cta]") : null;
    if (!el) return;
    track("CTAClick", { placement: el.getAttribute("data-cta") || "" }, null);
  }, true);

  // Lead: lo dispara landing.js únicamente después de un 200 del backend.
  document.addEventListener("lead:accepted", function (ev) {
    var d = (ev && ev.detail) || {};
    lead(d.event_id, {
      content_name: d.product || "taller",
      content_category: d.product === "desarrollo" ? "diagnostic_booking" : "interest_list"
    });
  });
})();
