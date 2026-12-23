/* Comportamiento compartido: formulario, sticky CTA y eventos. Sin dependencias. */
(function () {
  "use strict";

  // Cola de eventos. El vendor de analítica se enchufa después (GA4/Meta/Plausible)
  // leyendo window.dataLayer; acá no se carga ningún script externo.
  window.dataLayer = window.dataLayer || [];
  function track(event, detail) {
    var payload = Object.assign({ event: event, product: document.body.dataset.product || "" }, detail || {});
    var leadMagnet = document.body.dataset.leadMagnet || "";
    if (leadMagnet) {
      if (!payload.lead_magnet) payload.lead_magnet = leadMagnet;
      if (!payload.origin) payload.origin = "lead_magnet";
    }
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
  function setMarketingConsent(granted, persist) {
    window.LBIA_CONSENT = window.LBIA_CONSENT || {};
    window.LBIA_CONSENT.marketing = !!granted;
    if (persist !== false) {
      try { localStorage.setItem(CONSENT_KEY, granted ? "granted" : "denied"); } catch (e) { /* modo privado */ }
    }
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
    // En formularios con marketing_consent obligatorio (mapa de primer paso) la
    // casilla arranca siempre desmarcada: el opt-in tiene que ser una acción
    // afirmativa de esta sesión (SP/18, SP/20). Ningún consentimiento arranca
    // premarcado; marcar guide_consent no se propaga a marketing ni dispara pixeles.
    // Si el consentimiento es opcional (taller/desarrollo) se respeta el permiso
    // guardado de una visita anterior, como hasta ahora.
    if (!consentInput.required && storedConsent === "granted") consentInput.checked = true;
    // El estado inicial no pisa la preferencia guardada; sí se persiste cuando
    // la persona marca/desmarca o al enviar.
    setMarketingConsent(consentInput.checked, false);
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
  var EXTRA_KEYS = ["keyword", "content_id"];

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
    UTM_KEYS.concat(CLICK_KEYS, EXTRA_KEYS).forEach(function (key) {
      var value = params.get(key);
      if (value) stored[key] = value.slice(0, 300);
    });
    if (params.get("fbclid")) stored.fbclid_ts = Date.now();
    try { sessionStorage.setItem("cw_utm", JSON.stringify(stored)); } catch (e) { /* modo privado */ }
    return stored;
  }

  // Persistir UTMs, keyword y content_id apenas carga la página para no
  // perderlos si la persona navega entre landings antes de convertir.
  readUtms();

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
    var guideBox = form.elements.guide_consent;
    var ok = true;

    // Email normalizado en minúsculas antes de validar y enviar.
    if (contact) {
      var rawContact = String(contact.value || "").trim();
      if (rawContact.indexOf("@") !== -1) {
        rawContact = rawContact.toLowerCase();
        contact.value = rawContact;
      }
    }

    // Validación genérica: cualquier campo con `required`, incluidos select,
    // textarea y checkboxes (privacidad/guía). El form usa `novalidate` para
    // que el mensaje sea consistente y accesible.
    form.querySelectorAll("[required]").forEach(function (input) {
      input.removeAttribute("aria-invalid");
      var missing = input.type === "checkbox" ? !input.checked : !String(input.value || "").trim();
      if (missing) {
        input.setAttribute("aria-invalid", "true");
        ok = false;
      }
    });
    if (contact && contact.value.trim() && !validEmail(contact.value.trim()) && !/^[+\d][\d\s()-]{6,}$/.test(contact.value.trim())) {
      contact.setAttribute("aria-invalid", "true");
      ok = false;
    }
    if (!ok) {
      var invalidMessage = guideBox
        ? "Revisá los campos marcados y aceptá los dos consentimientos para enviar."
        : "Revisá los campos marcados, incluida la política de privacidad.";
      setMsg(invalidMessage, "error");
      var firstInvalid = form.querySelector('[aria-invalid="true"]');
      if (firstInvalid && typeof firstInvalid.focus === "function") firstInvalid.focus();
      return;
    }

    button.disabled = true;
    setMsg("Enviando…");

    var utms = readUtms();
    var leadMagnet = form.dataset.leadMagnet || document.body.dataset.leadMagnet || "";
    var keyword = utms.keyword || form.dataset.keyword || "";
    var contentId = utms.content_id || form.dataset.contentId || "";
    var DETAIL_FIELDS = ["company", "role", "process", "cost", "decision", "budget", "timing", "expectation", "systems", "problema", "rubro", "proceso", "como_hoy", "personas", "herramientas", "objetivo_freno"];
    var details = {};
    DETAIL_FIELDS.forEach(function (key) {
      var el = form.elements[key];
      if (!el) return;
      var value = "";
      if (el.multiple) {
        value = Array.prototype.map.call(el.selectedOptions || [], function (option) { return option.value; }).join(", ");
      } else {
        value = String(el.value || "").trim();
      }
      if (value) details[key] = value.slice(0, 1000);
    });
    // Compatibilidad con el resumen que ya arma sp-sales-channel-gateway para
    // el CRM: los campos nuevos viajan también en las claves conocidas.
    if (leadMagnet || details.rubro || details.proceso || details.como_hoy || details.herramientas || details.objetivo_freno || details.personas) {
      if (details.rubro) details.role = details.rubro;
      var processBits = [];
      if (leadMagnet) processBits.push("lead_magnet=" + leadMagnet);
      if (keyword) processBits.push("keyword=" + keyword);
      if (contentId) processBits.push("content_id=" + contentId);
      if (details.proceso) processBits.push("proceso=" + details.proceso);
      if (details.como_hoy) processBits.push("como_hoy=" + details.como_hoy);
      if (processBits.length) details.process = processBits.join("; ").slice(0, 300);
      var expectationBits = [];
      if (details.personas) expectationBits.push("personas=" + details.personas);
      if (details.objetivo_freno) expectationBits.push("objetivo_freno=" + details.objetivo_freno);
      if (expectationBits.length) details.expectation = expectationBits.join("; ").slice(0, 300);
      if (details.herramientas) details.systems = details.herramientas;
    }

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
    if (leadMagnet) payload.lead_magnet = leadMagnet;
    if (keyword) payload.keyword = keyword;
    if (contentId) payload.content_id = contentId;
    UTM_KEYS.concat(CLICK_KEYS).forEach(function (key) { if (utms[key]) payload[key] = utms[key]; });
    if (utms.fbclid_ts) payload.fbclid_ts = utms.fbclid_ts;
    payload.fbp = readCookie("_fbp");

    // Consentimiento de marketing: separado y opcional. Nunca se infiere.
    var consentBox = form.elements.marketing_consent;
    var marketingOk = !!(consentBox && consentBox.checked);
    setMarketingConsent(marketingOk);
    payload.marketing_consent = marketingOk;
    payload.consent = marketingOk ? "granted" : "unknown";
    if (consentBox && consentBox.dataset.consentVersion) {
      payload.marketing_consent_version = consentBox.dataset.consentVersion;
      payload.marketing_consent_at = marketingOk ? new Date().toISOString() : "";
    }
    // Aceptación de privacidad/guía: obligatoria para enviar, separada del marketing.
    if (guideBox) {
      var guideOk = !!guideBox.checked;
      payload.guide_consent = guideOk;
      payload.privacy_consent = guideOk;
      if (guideBox.dataset.consentVersion) payload.guide_consent_version = guideBox.dataset.consentVersion;
      if (guideBox.dataset.consentVersion) payload.guide_consent_at = guideOk ? new Date().toISOString() : "";
    } else {
      payload.privacy_consent = !!(form.elements.privacy_consent && form.elements.privacy_consent.checked);
    }

    try {
      var res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error("http " + res.status);
      var acceptedId = submissionId();
      var submitDetail = { ok: true };
      if (leadMagnet) submitDetail.lead_magnet = leadMagnet;
      if (keyword) submitDetail.keyword = keyword;
      if (contentId) submitDetail.content_id = contentId;
      track("lead_submit", submitDetail);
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
        setMsg(form.dataset.success || "Listo. Te escribimos a ese contacto.", "ok");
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
