/* Comportamiento compartido: formulario, sticky CTA y eventos. Sin dependencias. */
(function () {
  "use strict";

  // Cola de eventos. El vendor de analítica se enchufa después (GA4/Meta/Plausible)
  // leyendo window.dataLayer; acá no se carga ningún script externo.
  window.dataLayer = window.dataLayer || [];
  function track(event, detail) {
    var payload = Object.assign({ event: event, product: document.body.dataset.product || "" }, detail || {});
    window.dataLayer.push(payload);
    // Umami escucha los mismos eventos: si el tracker está cargado, se reenvían.
    if (window.umami && typeof window.umami.track === "function") {
      try { window.umami.track(event, payload); } catch (e) { /* nunca romper por analítica */ }
    }
  }

  // --- Sticky CTA (solo mobile, aparece pasada la primera pantalla) ----------
  var sticky = document.querySelector(".sticky-cta");
  if (sticky) {
    var onScroll = function () {
      sticky.classList.toggle("show", window.scrollY > window.innerHeight * 0.8);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    sticky.querySelector("a, button")?.addEventListener("click", function () {
      track("cta_click", { placement: "sticky" });
    });
  }

  // --- CTA principal --------------------------------------------------------
  document.querySelectorAll("[data-cta]").forEach(function (el) {
    el.addEventListener("click", function () {
      track("cta_click", { placement: el.dataset.cta });
    });
  });

  // --- FAQ ------------------------------------------------------------------
  document.querySelectorAll(".faq details").forEach(function (d) {
    d.addEventListener("toggle", function () {
      if (d.open) track("faq_open", { question: d.querySelector("summary")?.textContent.trim().slice(0, 80) });
    });
  });

  // --- Formulario -----------------------------------------------------------
  var form = document.querySelector("form[data-lead]");
  if (!form) return;

  // Consentimiento de marketing: los pixeles solo se cargan si la persona lo
  // marca. Se evalua en el checkbox, se recuerda en localStorage y se vuelve a
  // evaluar al enviar.
  var CONSENT_KEY = "lbia_consent";
  function setMarketingConsent(granted) {
    window.LBIA_CONSENT = window.LBIA_CONSENT || {};
    window.LBIA_CONSENT.marketing = !!granted;
    try { localStorage.setItem(CONSENT_KEY, granted ? "granted" : "denied"); } catch (e) { /* modo privado */ }
    if (granted && window.LBIA_META && typeof window.LBIA_META.boot === "function") {
      try { window.LBIA_META.boot(); } catch (e) { /* nunca romper por medicion */ }
    }
    if (granted && window.LBIA_TIKTOK && typeof window.LBIA_TIKTOK.boot === "function") {
      try { window.LBIA_TIKTOK.boot(); } catch (e) { /* nunca romper por medicion */ }
    }
  }
  var consentInput = form.elements.marketing_consent;
  var storedConsent = "";
  try { storedConsent = localStorage.getItem(CONSENT_KEY) || ""; } catch (e) { storedConsent = ""; }
  if (consentInput) {
    // Si ya dio permiso antes, se refleja en el checkbox y se cargan los pixeles.
    // Si nunca lo dio, queda desmarcado y apagado.
    if (storedConsent === "granted") consentInput.checked = true;
    setMarketingConsent(consentInput.checked);
    consentInput.addEventListener("change", function () {
      setMarketingConsent(consentInput.checked);
    });
  }

  // Primer contacto con el formulario: señal de intención, antes de enviar.
  var formStarted = false;
  form.addEventListener("input", function () {
    if (formStarted) return;
    formStarted = true;
    track("form_start");
  }, { passive: true });

  var msg = form.querySelector(".form-msg");
  var button = form.querySelector("button[type=submit]");
  var endpoint = form.dataset.endpoint || "/api/lead";
  var fallback = form.dataset.fallback || "mailto:lucas@lucasbenites.com";
  var UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  var CLICK_KEYS = ["fbclid", "ttclid", "gclid"];

  function setMsg(text, state) {
    if (!msg) return;
    msg.textContent = text || "";
    if (state) msg.dataset.state = state;
    else delete msg.dataset.state;
  }

  function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
  }

  function readCookie(name) {
    var match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return match ? decodeURIComponent(match[1]) : "";
  }

  // UTM: se guardan en sessionStorage para no perderlos si el usuario navega
  // entre landings antes de convertir.
  function readUtms() {
    var stored = {};
    try { stored = JSON.parse(sessionStorage.getItem("cw_utm") || "{}") || {}; } catch (e) { stored = {}; }
    var params = new URLSearchParams(window.location.search);
    UTM_KEYS.concat(CLICK_KEYS).forEach(function (key) {
      var value = params.get(key);
      if (value) stored[key] = value.slice(0, 300);
    });
    if (params.get("fbclid")) stored.fbclid_ts = Date.now();
    try { sessionStorage.setItem("cw_utm", JSON.stringify(stored)); } catch (e) { /* modo privado */ }
    return stored;
  }

  // Un id por intento: si el POST falla y el usuario reintenta, el backend
  // deduplica y no se generan dos leads de la misma persona.
  function submissionId() {
    if (!form.dataset.submissionId) {
      var id = "";
      try {
        id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "";
      } catch (e) { id = ""; }
      if (!id) id = "s-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
      form.dataset.submissionId = id;
    }
    return form.dataset.submissionId;
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    var name = form.elements.name;
    var contact = form.elements.contact;
    var ok = true;

    // Validación genérica: cualquier campo con `required`, incluidos select,
    // textarea y checkboxes (privacidad). El form usa `novalidate` para que el
    // mensaje sea consistente y accesible.
    form.querySelectorAll("[required]").forEach(function (input) {
      input.removeAttribute("aria-invalid");
      var missing = input.type === "checkbox" ? !input.checked : !String(input.value || "").trim();
      if (missing) {
        input.setAttribute("aria-invalid", "true");
        ok = false;
      }
    });
    if (contact.value.trim() && !validEmail(contact.value.trim()) && !/^[+\d][\d\s()-]{6,}$/.test(contact.value.trim())) {
      contact.setAttribute("aria-invalid", "true");
      ok = false;
    }
    if (!ok) { setMsg("Revisá los campos marcados, incluida la política de privacidad.", "error"); return; }

    button.disabled = true;
    setMsg("Enviando…");

    var utms = readUtms();
    var DETAIL_FIELDS = ["company", "role", "process", "cost", "decision", "budget", "timing", "expectation", "systems"];
    var details = {};
    DETAIL_FIELDS.forEach(function (key) {
      var el = form.elements[key];
      if (el && String(el.value || "").trim()) details[key] = String(el.value).trim().slice(0, 1000);
    });

    var payload = {
      product: document.body.dataset.product || "",
      surface: window.location.pathname.replace(/\/$/, "") || "/",
      name: name.value.trim(),
      contact: contact.value.trim(),
      submission_id: submissionId(),
      page_url: window.location.href.slice(0, 300),
      referrer: document.referrer.slice(0, 300),
      session_id: (window.localStorage && localStorage.getItem("cw_sid")) || ""
    };
    if (Object.keys(details).length) payload.details = details;
    UTM_KEYS.concat(CLICK_KEYS).forEach(function (key) { if (utms[key]) payload[key] = utms[key]; });
    if (utms.fbclid_ts) payload.fbclid_ts = utms.fbclid_ts;
    payload.fbp = readCookie("_fbp");

    // Consentimiento de marketing: separado y opcional. Nunca se infiere.
    var consentBox = form.elements.marketing_consent;
    var marketingOk = !!(consentBox && consentBox.checked);
    setMarketingConsent(marketingOk);
    payload.marketing_consent = marketingOk;
    payload.consent = marketingOk ? "granted" : "unknown";
    // Aceptación de privacidad: obligatoria para enviar, separada del marketing.
    payload.privacy_consent = !!(form.elements.privacy_consent && form.elements.privacy_consent.checked);

    try {
      var res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error("http " + res.status);
      var acceptedId = submissionId();
      track("lead_submit", { ok: true });
      // Señal de conversión con id estable, sólo después del 200 del backend.
      // shared/measurement.js la escucha y deduplica pixel/CAPI por event_id.
      if (marketingOk && typeof CustomEvent === "function") {
        document.dispatchEvent(new CustomEvent("lead:accepted", {
          detail: {
            event_id: acceptedId,
            product: document.body.dataset.product || "",
            surface: payload.surface
          }
        }));
      }

      var bookingUrl = form.dataset.bookingUrl || "";
      var success = form.parentElement.querySelector("[data-booking-success]");
      if (bookingUrl && success) {
        // El lead ya quedó guardado. Ahora se ofrece la reserva en Brevo.
        form.hidden = true;
        success.hidden = false;
        var link = success.querySelector("[data-booking-link]");
        if (link) link.href = bookingUrl;
        track("booking_redirect", { url: bookingUrl });
        window.setTimeout(function () { window.location.href = bookingUrl; }, 4000);
      } else {
        setMsg("Listo. Te escribimos a ese contacto.", "ok");
        form.reset();
        delete form.dataset.submissionId;
      }
    } catch (err) {
      // El lead no se guardo: se ofrece el canal directo para no perderlo.
      setMsg("", null);
      if (msg) {
        msg.dataset.state = "error";
        msg.innerHTML = 'No pudimos registrar el contacto. Escribinos a <a href="' + fallback + '">lucas@lucasbenites.com</a>.';
      }
      track("lead_submit", { ok: false, reason: String(err).slice(0, 60) });
    } finally {
      button.disabled = false;
    }
  });
})();
