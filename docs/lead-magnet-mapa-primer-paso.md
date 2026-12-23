# Lead magnet «Mapa de primer paso» — contrato técnico local

Issues: `ADS-63` (v1), `ADS-66` (v2) · Correlation ID: `lead-magnet-mapa-primer-paso-v1`

## Superficie

- Página: `/mapa-primer-paso/` (`mapa-primer-paso/index.html`).
- CTA de entrada: `/taller/` enlaza a `../mapa-primer-paso/` desde hero y sección propia; el hub `index.html` suma la card de preview.
- Formulario: `form[data-lead]` → `POST /api/lead` (mismo origen; nginx proxya al gateway de canales).
- Origin: `product="mapa-primer-paso"`, `surface="/mapa-primer-paso"`, `lead_magnet="mapa-primer-paso"`.
- Layout v2: hero-grid de primera pantalla con H1 + lead corto a la izquierda y formulario a la derecha (visible de entrada en desktop). En mobile va H1 y enseguida el formulario. Se quitaron el panel lateral de 4 bullets, la sección «Cómo funciona» y el sticky CTA: con el formulario en la primera pantalla el sticky es redundante. Footer sobrio.

## Campos del formulario

| Campo | Tipo | Obligatorio | Detalle |
| --- | --- | --- | --- |
| `name` | text | Sí | Nombre. |
| `contact` | email | Sí | Email normalizado a minúsculas en cliente y gateway. |
| `problema` | textarea | Sí | Problema principal que quiere resolver (texto libre, `maxlength="800"`). Viaja en `details.problema` truncado a 1000 chars y se usa para armar la guía. |
| `rubro` | select | Sí | Rubro o tipo de trabajo (8 opciones cerradas, incluye «Otro»). |
| `proceso` | select | Sí | Atención al cliente, ventas y seguimiento, marketing y contenido, administración, coordinación, prospección u otro. |
| `como_hoy` | select | Sí | Cómo se hace el proceso hoy (opciones cerradas). |
| `personas` | select | Sí | 1, 2–3, 4–10, más de 10 o no sabe. |
| `herramientas` | select multiple | Sí | WhatsApp, Email, Planilla, CRM, ERP, Papel; se envía como texto separado por comas. |
| `objetivo_freno` | select | Sí | Qué quiere lograr / qué lo frena (opciones cerradas). |
| `guide_consent` | checkbox | Sí | Premarcado (`checked`) y requerido. Texto versión `v2`. |
| `marketing_consent` | checkbox | Sí | Requerido y **no** premarcado (SP/18, SP/20: el opt-in tiene que ser afirmativo). Texto versión `v2`. |

## Consentimientos

- **Guía (obligatorio, premarcado, versión `v2`):** «Quiero que Lucas Benites use mi nombre, mi email, mis respuestas y el problema que describo para armar y enviarme esta guía personalizada. Entiendo que la guía se genera con asistencia de inteligencia artificial y que estos datos se usan solo para este fin. Ver política de privacidad.»
- **Lista/carta (obligatorio, sin premarcar, versión `v2`):** «Quiero recibir por email los escritos de Lucas Benites y las novedades del taller Implementá IA (aproximadamente 2 veces por semana). Puedo darme de baja cuando quiera desde cualquier email. Ver política de privacidad.»
- El payload registra `guide_consent`, `guide_consent_version`, `guide_consent_at`, `marketing_consent`, `marketing_consent_version`, `marketing_consent_at` (fecha ISO solo cuando hay consentimiento) y mantiene `privacy_consent`/`consent` para compatibilidad.
- Los pixeles siguen apagados salvo `marketing_consent` marcado o `window.LBIA_CONSENT.marketing === true`. En este formulario `marketing_consent` arranca siempre desmarcado, incluso si `localStorage.lbia_consent` tiene `granted` de una visita previa: el opt-in se renueva en la sesión y el pre-check de `guide_consent` nunca propaga estado a marketing ni dispara pixeles.

## Payload de ejemplo (datos de prueba)

```json
{
  "product": "mapa-primer-paso",
  "surface": "/mapa-primer-paso",
  "name": "Test Lead",
  "contact": "test@example.com",
  "submission_id": "test-sub-001",
  "page_url": "https://promo.lucasbenites.com/mapa-primer-paso/?utm_source=meta&utm_medium=paid_social&utm_campaign=test&keyword=mapa&content_id=mapa-v1",
  "referrer": "",
  "session_id": "",
  "lead_magnet": "mapa-primer-paso",
  "keyword": "mapa",
  "content_id": "mapa-v1",
  "utm_source": "meta",
  "utm_medium": "paid_social",
  "utm_campaign": "test",
  "guide_consent": true,
  "guide_consent_version": "v2",
  "guide_consent_at": "2026-12-23T12:00:00.000Z",
  "marketing_consent": true,
  "marketing_consent_version": "v2",
  "marketing_consent_at": "2026-12-23T12:00:00.000Z",
  "consent": "granted",
  "privacy_consent": true,
  "details": {
    "problema": "Respondo consultas tarde y pierdo ventas por falta de seguimiento.",
    "rubro": "Servicios profesionales",
    "proceso": "Ventas y seguimiento",
    "como_hoy": "Por WhatsApp y mensajes sueltos",
    "personas": "Solo yo",
    "herramientas": "WhatsApp, Planilla",
    "objetivo_freno": "Ordenar el seguimiento y no perder ventas",
    "role": "Servicios profesionales",
    "process": "lead_magnet=mapa-primer-paso; keyword=mapa; content_id=mapa-v1; proceso=Ventas y seguimiento; como_hoy=Por WhatsApp y mensajes sueltos",
    "expectation": "personas=Solo yo; objetivo_freno=Ordenar el seguimiento y no perder ventas",
    "systems": "WhatsApp, Planilla"
  }
}
```

`keyword` y `content_id` se toman de la URL o de `sessionStorage` (`cw_utm`) y caen a `data-content-id` del formulario. Las UTMs se preservan igual que en las landings existentes.

## Eventos

- `form_start`: primer `input` del formulario; incluye `product`, `lead_magnet` y `origin: "lead_magnet"`.
- `lead_submit`: solo después de `200` de `/api/lead`; incluye `product`, `lead_magnet`, `origin`, `keyword`, `content_id` y `ok`.
- `lead:accepted`: se mantiene para pixel Meta/CAPI con `event_id = submission_id` sólo con consentimiento de marketing.
- Con `marketing_consent` sin marcar no se bootean Meta Pixel ni TikTok Pixel; `guide_consent` premarcado no cuenta como consentimiento de marketing.

## Propagación gateway/CRM

- Reusa `POST /api/lead` de `sp-sales-channel-gateway`; el gateway persiste `raw` completo y `details`.
- El resumen actual de `crm_forward.py` propaga `utm_source`, `utm_medium`, `utm_campaign` en `external_ids`, y `page_url`/`referrer`/UTMs + `details` en `decision_context`. Las claves `role`, `process`, `expectation` y `systems` se usan como puente para que `lead_magnet`, `keyword`, `content_id` y las respuestas lleguen al resumen actual del CRM sin cambiar el schema de `SP-76`.
- Pendiente cross-repo con `SP` (fuera de `ads-landings`): agregar `lead_magnet`, `keyword` y `content_id` como claves explícitas de `external_ids`/`decision_context` si se quiere atribución estructurada en Twenty. La generación y entrega de la guía quedan en `PRD`/`INF` (hilos paralelos).

## QA local

```bash
python3 scripts/qa_landings.py --local --root .
python3 scripts/qa_landings.py --serve --root . --port 8088 --lead-log /tmp/leads.ndjson
# http://127.0.0.1:8088/mapa-primer-paso/
```

El servidor local de `qa_landings.py` mockea `POST /api/lead` (200) y guarda cada payload en `--lead-log`; no habla con producción. No publicar ni deployar sin Human Gate.
