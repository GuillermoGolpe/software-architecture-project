# Feature: Simulación de fallas para la demo

- **Etapa:** 9
- **Responsable:** Federico
- **Requisitos:** R8, R3, R4

## Idea del equipo

Federico pidió no hacer el cuestionario e inferir la idea de su criterio en "Servicios externos (R3)" (`criteria.md`): *"Hacer cierta cantidad de reintentos con timeouts"*, y que lo que no depende del servicio caído siga funcionando (R3). La letra pide poder simular *"fallas y demoras de los servicios externos, respuestas duplicadas, baja confianza de la IA e incrementos bruscos de carga"* (R8), y `AGENTS.md` ("Pruebas") pide que los simuladores de CNA, pagos y autenticación simulen éxito, rechazo, demora, caída y respuesta duplicada, y el de IA, baja confianza en lugar de duplicado.

## Revisión del agente

Los cuatro simuladores ya tienen todos los modos. Lo que faltaba era ver en Bruno qué hace el backend con cada uno: varios modos solo se probaban directo contra el simulador (`bruno/simulators/`).

| Servicio | Éxito | Rechazo | Demora | Caída | Duplicado | Otros |
|---|---|---|---|---|---|---|
| IA | ya estaba | ya estaba (`ai-failures`) | ya estaba | ya estaba | no aplica | baja confianza, ya estaba (`moderation`) |
| CNA | ya estaba | faltaba | faltaba | ya estaba (`F02`) | faltaba la respuesta perdida | avisos duplicados y desordenados, ya estaban (`F03`) |
| Pagos | ya estaba | faltaba (solo el pago rechazado del negocio) | faltaba | ya estaba (`purchases`) | faltaba la respuesta perdida | avisos duplicados, aviso perdido y doble clic, ya estaban |
| Autenticación | ya estaba | faltaba | faltaba | faltaba | faltaba | |

Antes de escribir los requests se probó cada modo contra el backend en vivo, y todos cumplen R3 y R4:

- **Rechazo:** registrarse da `502 AUTH_SERVICE_REJECTED`, pedir la habilitación `502 CNA_REJECTED` sin guardar nada, y comprar deja la compra en `REJECTED`. Iniciar sesión da `401 INVALID_CREDENTIALS`: el simulador rechaza con 401, que es lo que el servicio de autenticación responde a una contraseña incorrecta, así que el backend no puede distinguirlos.
- **Demora menor al timeout (1 s):** todo funciona, más lento.
- **Demora mayor al timeout (3 s):** los tres intentos de 2 s fallan y el backend responde como con el servicio caído, a los 6,4 s: `503` en el login y en la habilitación, y `202` en la compra, que queda guardada. La habilitación no queda guardada en el backend, pero la CNA igual puede tomar el primer intento y quedarse con una solicitud que el backend no tiene; sus avisos se ignoran (`request-registration.ts`). La pasarela también procesa el pago, y su aviso aprueba la compra.
- **Caída:** con la autenticación caída, iniciar sesión da `503`, pero una sesión ya abierta sigue funcionando, porque el token se verifica en el backend (R3).
- **Respuesta perdida:** el backend reintenta y el servicio ve el mismo pedido dos veces. Queda una sola cuenta, una sola solicitud en la CNA y un solo pago, que entrega una sola unidad (R4).

El circuit breaker se abre con tres fallas seguidas del mismo servicio. Cada carpeta separa sus fallas con llamadas que funcionan, para que no se abra y la siguiente carpeta empiece limpia.

## Acuerdo

Federico aprobó la propuesta. Se implementa:

1. Tres carpetas de Bruno, con el patrón de `bruno/ai-failures/`: `auth-failures`, `cna-failures` y `payments-failures`. Cada una pone el simulador en un modo, hace el pedido al backend con los asserts de lo que tiene que responder, y vuelve el simulador a éxito.
2. Las tres corren con `npm run api-test`, después de `purchases`.
3. Sin cambios en el código: el backend ya cumplía R3 y R4 en todos los casos. La caída de Redis y de los workers se sigue mostrando en vivo en el video (`bruno/ai-failures/folder.bru`), y los picos de carga van en `features/stage-9-load-tests.md`.
