# Rendimiento mobile — landings promo

**Fecha:** 2026-11-23  
**Herramienta:** Lighthouse 13.6.0, Chromium 155.0.8059.84, `--form-factor=mobile --throttling-method=simulate` (throttling simulado por Lighthouse; Moto G Power 2022 emulado, viewport 412×823). No se usó `--preset=desktop`, porque contradice la medición mobile solicitada.  
**Muestra:** 3 corridas por página; valores de la tabla son medianas. Métricas temporales en segundos salvo TBT y TTFB, que están en milisegundos. CLS y score no tienen unidad.

## Medianas

| Página | LCP | FCP | CLS | TBT | Speed Index | TTFB | Performance |
|---|---:|---:|---:|---:|---:|---:|---:|
| [taller](https://promo.lucasbenites.com/taller/) | 0,93 s | 0,93 s | 0 | 0 ms | 1,30 s | 53 ms | 100 |
| [consultoria](https://promo.lucasbenites.com/consultoria/) | 1,70 s | 0,92 s | 0 | 55 ms | 0,98 s | 49 ms | 100 |
| [desarrollo](https://promo.lucasbenites.com/desarrollo/) | 1,06 s | 0,94 s | 0 | 0 ms | 1,06 s | 53 ms | 100 |

TTFB es `server-response-time` de Lighthouse bajo la ejecución indicada, no una medición de campo ni el TTFB sin throttling.

## Oportunidades que señala Lighthouse

En las tres páginas, la única oportunidad con recursos identificados es **Render-blocking requests**: las tres hojas de estilo propias que participan en el primer render. Ordenadas por transferencia observada en los reportes:

| Recurso | Transferencia observada | Ahorro estimado por Lighthouse | Área |
|---|---:|---|---|
| `/shared/landing.css` | ~2,4 KB | No cuantificado (`wastedMs` ausente) | Código del sitio: CSS crítico/carga de estilos |
| `/shared/base.css` | ~1,4 KB | No cuantificado (`wastedMs` ausente) | Código del sitio: CSS crítico/carga de estilos |
| `/shared/tokens.css` | ~1,4 KB | No cuantificado (`wastedMs` ausente) | Código del sitio: CSS crítico/carga de estilos |

Los tamaños son **transferencia actual**, no ahorro estimado. Lighthouse no informa un ahorro positivo en ms o KB para estas filas; las auditorías clásicas de minificación y CSS/JS no usados reportan 0 ms/0 bytes. No atribuye una oportunidad de mejora a infraestructura. El HTML, CSS y scripts son del sitio; el reporte se obtuvo del sitio publicado, no del checkout local.

## Verificaciones solicitadas

| Comprobación | Resultado | Evidencia |
|---|---|---|
| (a) ¿LCP mobile por debajo de 2,5 s? | **Sí** | Las tres medianas quedan por debajo: 0,93 s; 1,70 s; 1,06 s. |
| (b) ¿No hay requests de terceros bloqueando el render? | **Sí** | Lighthouse identifica como bloqueantes solo los CSS de `promo.lucasbenites.com`. El único tercero observado es el script/API de Umami en `sslip.io`; su script es `defer`/prioridad baja y no aparece entre los recursos bloqueantes. |
| (c) ¿Los woff2 vienen de `promo.lucasbenites.com`, no de Google Fonts? | **Sí** | Las solicitudes de fuentes observadas son woff2 del mismo host. No hubo solicitudes a `fonts.googleapis.com` ni `fonts.gstatic.com`. |

## Atípico y repetición

La corrida original 3 de **desarrollo** (`lh-desarrollo-3.json`) registró CLS **0,1595** y TBT **63 ms**. En la muestra inicial sus medianas eran 0,0000597 y 7 ms respectivamente; ambos valores exceden el doble de esas medianas. La repetí y excluí esa corrida del cálculo; la corrida de reemplazo (`lh-desarrollo-4.json`) dio CLS 0, TBT 0 ms y score 100. Las medianas publicadas para desarrollo usan corridas 1, 2 y 4. La anomalía no se reprodujo; conviene verificar CLS con datos reales de usuarios si vuelve a aparecer.

No se descartaron corridas de taller ni consultoria. Valores sub-milisegundo de TBT y CLS cercanos a cero se interpretan con la precisión efectiva de Lighthouse; no representan una regresión material.

## Qué arreglaría primero

1. **Revisaría si se puede reducir o delimitar el CSS que bloquea el primer render** (`landing.css`, `base.css`, `tokens.css`). Es la única oportunidad repetida que Lighthouse señala, aunque no cuantifica ahorro y las tres páginas ya tienen LCP mobile menor a 2,5 s y score mediano 100.
2. **Vigilaría CLS de desarrollo en RUM o una repetición controlada** antes de cambiar código: el pico de la corrida descartada fue notorio, pero no se reprodujo.
3. **No priorizaría infraestructura ni eliminaría Umami por rendimiento según esta muestra**: Lighthouse no reporta ahorro positivo para ello y no detectó terceros bloqueando el render.

## Artefactos y reproducibilidad

Los JSON completos están en [`docs/lighthouse/`](./lighthouse/): tres corridas por URL más `lh-desarrollo-4.json`, que reemplaza la corrida atípica en el resumen. Lighthouse 13.6.0 se ejecutó con Chromium en modo headless, `CHROME_PATH=/usr/bin/chromium` y throttling simulado. Las corridas fueron secuenciales.
