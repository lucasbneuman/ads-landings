/* Pixel de TikTok — apagado por defecto.
 *
 * Sin `meta[name="tiktok-pixel-id"]` (o `window.LBIA_TIKTOK_CONFIG.pixelId`) y
 * sin `window.LBIA_CONSENT.marketing === true` no carga events.js ni hace
 * requests. El ID se agrega cuando exista en TikTok Ads Manager.
 */
(function () {
  "use strict";

  var state = { enabled: false, reason: "not-initialized", pixelId: null };

  function readPixelId() {
    var m = document.querySelector && document.querySelector('meta[name="tiktok-pixel-id"]');
    return m && m.getAttribute("content") ? m.getAttribute("content").trim() : "";
  }

  function config() {
    var c = window.LBIA_TIKTOK_CONFIG || {};
    return { pixelId: (c.pixelId || readPixelId() || "").trim() };
  }

  function consented() {
    var c = window.LBIA_CONSENT || {};
    return c.marketing === true;
  }

  function off(reason) {
    state.enabled = false;
    state.reason = reason;
    return false;
  }

  function boot() {
    var c = config();
    if (!c.pixelId) return off("no-pixel-id");
    if (!consented()) return off("no-consent");
    if (state.enabled || state.reason === "loading") return true;

    state.pixelId = c.pixelId;
    state.reason = "loading";

    (function (w, d, t) {
      w.TiktokAnalyticsObject = t;
      var ttq = (w[t] = w[t] || []);
      ttq.methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie"];
      ttq.setAndDefer = function (obj, method) {
        obj[method] = function () {
          obj.push([method].concat(Array.prototype.slice.call(arguments, 0)));
        };
      };
      for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
      ttq.instance = function (id) {
        var inst = ttq._i[id] || [];
        for (var j = 0; j < ttq.methods.length; j++) ttq.setAndDefer(inst, ttq.methods[j]);
        return inst;
      };
      ttq.load = function (id, opts) {
        var url = "https://analytics.tiktok.com/i18n/pixel/events.js";
        ttq._i = ttq._i || {};
        ttq._i[id] = [];
        ttq._i[id]._u = url;
        ttq._t = ttq._t || {};
        ttq._t[id] = +new Date();
        ttq._o = ttq._o || {};
        ttq._o[id] = opts || {};
        var script = d.createElement("script");
        script.type = "text/javascript";
        script.async = true;
        script.src = url + "?sdkid=" + id + "&lib=" + t;
        var first = d.getElementsByTagName("script")[0];
        first.parentNode.insertBefore(script, first);
      };
      ttq.load(c.pixelId);
      ttq.page();
    })(window, document, "ttq");

    state.enabled = true;
    state.reason = "enabled";
    return true;
  }

  function track(name, params) {
    if (!state.enabled || !window.ttq) return false;
    try {
      window.ttq.track(name, params || {});
      return true;
    } catch (e) {
      return false;
    }
  }

  window.LBIA_TIKTOK = {
    status: function () { return { enabled: state.enabled, reason: state.reason, pixelId: state.pixelId }; },
    boot: boot,
    track: track
  };

  // Lead: lo dispara landing.js solo después del 200 de /api/lead.
  document.addEventListener("lead:accepted", function (ev) {
    var d = (ev && ev.detail) || {};
    track("SubmitForm", {
      content_name: d.product || "landing",
      content_category: d.product === "desarrollo" ? "diagnostic_booking" : "interest_list"
    });
  });
})();
