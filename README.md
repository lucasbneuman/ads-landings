# ads-landings

Landings de la escalera de ofertas de LBIA: una página por producto, un solo
sistema de diseño compartido. HTML, CSS y JS sin build step y sin dependencias
externas (no hay fuentes remotas ni scripts de terceros).

## Estructura

```
index.html            hub de preview (noindex, no se publica)
shared/tokens.css     paleta y tipografías de lucasbenites.com (Kadence)
shared/base.css       reset, tipografía, botones, foco
shared/landing.css    hero asimétrico, panel, pasos, FAQ, formulario, sticky CTA
shared/landing.js     eventos (window.dataLayer), sticky CTA, validación del form
taller/               Implementá IA — lista de espera
desarrollo/           Desarrollo a medida — formulario-filtro y reserva
mapa-primer-paso/     Lead magnet «Mapa de primer paso» — formulario corto y guía por email
assets/favicon.svg
assets/fonts/         Montserrat y Source Sans 3 autoalojadas (subset latin)
```

El producto de cada página se fija en `<body data-product="…">` y no hay selector
en la UI: una landing responde solo por su producto.

## Preview local

```bash
python3 -m http.server 8088 --bind 127.0.0.1
# http://127.0.0.1:8088/  (hub) · /taller/ · /desarrollo/ · /mapa-primer-paso/
# /consultoria/ devuelve 301 a /desarrollo/ (O2 archivada)
```

## Formularios

Cada página tiene un `<form data-lead data-endpoint="/api/lead">`. El taller pide
nombre y contacto; desarrollo agrega un formulario-filtro de calidad con proceso,
decisión, presupuesto, timing, sistemas y consentimiento de privacidad. El lead
magnet «Mapa de primer paso» pide nombre, email, el problema principal en
texto libre y seis preguntas cerradas (rubro, proceso, cómo lo hace hoy,
personas, herramientas y objetivo/freno). Usa consentimientos versión `v2`:
guía premarcado y marketing sin premarcar, ambos obligatorios (fecha registrada
al enviar). El form postea a `/api/lead` en el mismo origen:
`nginx.conf` proxya esa ruta al gateway de canales
(`https://sales-bot.lucasbenites.com/api/lead`), así que el HTML no depende de
CORS ni de un host absoluto.

El gateway valida, normaliza el teléfono a E.164, deduplica y persiste el lead
en SQLite. `shared/landing.js` manda además `submission_id` (idempotencia del
reintento), `surface`, `page_url`, `referrer`, los `utm_*` guardados en
`sessionStorage`, `details` y `privacy_consent`. Si el form declara
`data-booking-url`, después del alta muestra la reserva y redirige a Brevo.

Si el endpoint no responde, el formulario muestra un fallback con mailto en vez
de simular éxito. Contrato y operación:
`sp-sales-channel-gateway/docs/lead-endpoint.md`.

## Deploy

Sitio estático en Coolify: app `ads-landings`
(uuid `00mlou0es09ipwuxevr6tzoc`), Dockerfile + nginx, puerto 80,
FQDN `https://promo.lucasbenites.com`. `/` y `/index.html` redirigen a
`https://lucasbenites.com`; las landings viven en `/{producto}/`.

Deploy por API (el repo se clona desde GitHub `main`):

```bash
curl -X POST "http://76.13.170.240:8000/api/v1/deploy?uuid=00mlou0es09ipwuxevr6tzoc" \
  -H "Authorization: Bearer $HERMES_COOLIFY_API_TOKEN"
```

Verificación post-deploy:

```bash
for p in taller desarrollo; do
  curl -s -o /dev/null -w "$p %{http_code}\n" "https://promo.lucasbenites.com/$p/"
done
curl -s -o /dev/null -w "consultoria %{http_code} -> %{redirect_url}\n" "https://promo.lucasbenites.com/consultoria/"
curl -s -X POST https://promo.lucasbenites.com/api/lead \
  -H 'Content-Type: application/json' -H 'Origin: https://promo.lucasbenites.com' \
  -d '{"name":"Test","contact":"test@example.com","product":"taller"}'
```

## Estado

- Estándares de conversión y diseño: `ADS-40`.
- Sistema compartido: `ADS-41`. Taller: `ADS-42`. Consultoría: `ADS-43`. Media: `ADS-44`.
- Deploy y medición: `ADS-45`. Captura de leads end-to-end: `ADS-48`.
- Validación de paleta y tipografía: `ADS-46` (bloqueante de publicación).

## Pendientes de decisión

- Dominio definitivo: hoy `promo.lucasbenites.com`; si las landings pasan a
  `ofertas.lucasbenites.com` hay que actualizar canonicals, `og:url`, el
  tracker de Umami, la env `LEAD_CORS_ORIGINS` del gateway y el proxy de nginx.
- Consentimiento explícito: el form no tiene checkbox, así que el lead se
  guarda con `consent="unknown"`. Definir texto y base legal antes de escalar
  inversión en ads.

## Analítica

Umami autoalojado (Coolify, proyecto Infrastructure):

- Panel: `https://analytics.lucasbenites.com`
- Sitio creado: `promo.lucasbenites.com` (id `7f5fa208-0727-4953-bccd-c9f593f752ff`)
- El tracker se carga en las landings vigentes con `data-website-id`; `shared/landing.js`
  reenvía a Umami los eventos propios (`cta_click`, `lead_submit`, `faq_open`) además de
  dejarlos en `window.dataLayer`. En `mapa-primer-paso/` los eventos `form_start` y
  `lead_submit` incluyen `lead_magnet`/`origin: lead_magnet`.
- Contrato local del lead magnet: `docs/lead-magnet-mapa-primer-paso.md`.

Cuando exista el DNS `analytics.lucasbenites.com`, se cambia la URL del tracker en las
landings vigentes y el dominio en la aplicación de Coolify.

### Medición Meta (pixel)

`shared/measurement.js` es una copia operativa de
`ads-meta-acquisition/lbo37-lanzamiento/05-implementacion/browser/meta-pixel.js`.
Está cargada en las landings vigentes con el pixel `2155506275839653` en el meta tag
`meta-pixel-id`. **Solo se activa con consentimiento de marketing**: sin
`window.LBIA_CONSENT.marketing === true` no inyecta scripts ni hace ninguna request. `shared/landing.js` marca el consentimiento y llama `boot()` al tildar la casilla; emite
`lead:accepted` (con `event_id` = `submission_id`) sólo después de que `POST /api/lead`
responde 200, y de ahí sale el evento `Lead`. No cambiar acá: se cambia en el repo ADS y se copia.
