# Feature: Habilitación ante la CNA

- **Etapa:** 2
- **Responsable:** Federico
- **Requisitos:** F2, F3, R3 (parte: la CNA caída o lenta), R4 (parte: notificaciones duplicadas de la CNA), y la parte de la CNA de R6, R7 y R8. Cubre las cuatro tareas de `plan.md`.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   Esto resuelve poder recibir notificaciones del CNA (o un simulado) para los NNF de las personas, y sus estados. Usamaremos Webhooks para esto, con versionado incremental de las notificaciones, tal que si la versión es igual o menor a la última recibida, sabemos que es duplicada o recibimos fuera de orden al menos. Se guarda la versión de las notificaciones.
2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   La solicitud tiene todo lo que necesita y la versión, las especialidades en texto libre
   Se entera cada vez que se envía un request
   No se
3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   Notificaciones fuera de orden, que llevarían a un resultado diferente, y el versionado solo cancela notificaciones viejas
4. **¿Cómo se prueba y cómo se muestra en la demo?**

   Se prueba con simuladores
5. **¿Qué dudas o alternativas consideraron?**

   No se

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

Revisada con el `requirements-analyst` contra `requirements.md`, `criteria.md` y los ADRs 0001 a 0004.

### Requisitos que tocan la pieza

- **Ahora:**
  - F2 y F3;
  - R3 y R4, en sus partes;
  - R6: quién pidió la habilitación y cada cambio de estado, con la CNA como actor;
  - R7: los logs de cada llamada y de cada aviso;
  - R8: el simulador y los tests de concurrencia contra Postgres.
- **Más adelante:**
  - F4: solo Farmeadores habilitados crean batallas, así que `farmers` expone una consulta de habilitación que recibe la transacción;
  - F6: no se registran tiradas sin habilitación. Alcanza con la fila de rol, que ya se lee en cada pedido (R1);
  - F12: los perfiles pueden mostrar el NNF y las especialidades;
  - F15 y F16: el inventario es del Farmeador, así que hay que fijar su identidad.

### Qué falta o choca, y qué sugiero

1. **Cómo sabemos que el aviso viene de la CNA.** Respondiste "No se", y `criteria.md` no dice nada sobre esto. Sin autenticación, cualquiera que conozca la URL puede aprobarse solo o suspender a otro (R6). Las opciones para `propose-decision` son:
   - una firma HMAC del cuerpo, con un secreto compartido en `.env`;
   - un JWT firmado por la CNA y verificado con `jose`, como en ADR-0003.
2. **El aviso trae el estado completo, no el cambio.** El versionado descarta los avisos viejos, así que una versión intermedia se puede saltear. Por ejemplo, si llega la v3 (suspendida) antes que la v2 (aprobada, con el NNF), y el NNF solo venía en la v2, se pierde. **Sugerencia:** cada aviso trae el estado, el NNF y la versión, y la CNA es la autoridad: se aplica cualquier estado con una versión mayor, sin validar la transición.
3. **Un duplicado también responde `2xx`.** Si no, la CNA sigue reintentando. `4xx` queda solo para una firma inválida, una solicitud desconocida o un NNF repetido (punto 10). El contrato exige una versión estrictamente creciente por solicitud.
4. **La solicitud desconocida responde `404`, y la CNA reintenta.** Así se cubre el caso del aviso que llega antes de que guardemos la solicitud.
5. **Dos solicitudes del mismo usuario.** **Sugerencia:** un índice único parcial en la base, que permite una sola solicitud viva por usuario (pendiente, aprobada o suspendida). La segunda responde `409 REGISTRATION_ALREADY_EXISTS`, sin llamar a la CNA.
6. **El reintento del pedido puede crear dos solicitudes en la CNA.** Pasa si vence el timeout después de que la CNA recibió el pedido. **Sugerencia:** mandar nuestro id de solicitud como clave, y que el simulador devuelva la misma solicitud si lo recibe dos veces (R4).
7. **La CNA caída al pedir.** **Sugerencia:**
   - Después de los reintentos se responde `503` y no se guarda nada, igual que el registro de usuarios (ADR-0004).
   - Primero se llama a la CNA con el id ya generado, y después se guarda en una transacción corta, para no tener una transacción abierta durante la llamada.
   - Guardar la solicitud y reenviarla después necesita un outbox, y eso adelanta la asincronía persistente de la etapa 4.
8. **Observada, rechazada y revocada.** La letra no dice qué pasa después. **Sugerencia:**
   - observada y rechazada cierran esa solicitud, y el usuario puede crear otra;
   - revocada no permite volver a pedir.
9. **Levantar una suspensión** no está en la letra: lo agrega el equipo. Va en el ADR como extensión, con el motivo: una suspensión que no se levanta equivale a una revocación. Levantarla devuelve el rol Farmeador en la misma transacción.
10. **El NNF es único entre usuarios.** Si la CNA manda un NNF que ya tiene otro usuario, se responde `409` y se registra un log `error`.
11. **Nuestra URL sale de la configuración** (`.env`), no del cliente. Va en cada pedido a la CNA, como dijiste.
12. **Un aviso que nunca llega** deja la solicitud pendiente. La letra no pide reconciliar consultando a la CNA, así que es un riesgo aceptado y se anota en el ADR.
13. **Todo en una transacción:** el `UPDATE` condicional, el rol por la interfaz de `users` y la entrada en `operations`. Si el `UPDATE` no actualiza nada, no se hace nada más.
14. **La identidad del Farmeador:** el id del usuario. Así el `farmerId` de los logs y el inventario de la etapa 7 no necesitan un id nuevo.
15. **Especialidades en texto libre:** una lista de textos, con al menos uno y sin vacíos.
16. **Las pruebas,** además de los simuladores:
    - tests unitarios con el adaptador en memoria de la CNA;
    - tests de integración de dos avisos simultáneos, del mismo aviso dos veces y de los avisos desordenados;
    - en Bruno, pedir la habilitación, aprobarla desde el control del simulador y ver el rol en `GET /users/me`, y después suspender y levantar la suspensión.

### Para `propose-decision` (ADR)

- la recepción por webhook, el contrato con el estado completo y la versión, y las respuestas (puntos 2, 3, 4 y 11);
- la autenticación de los avisos (punto 1);
- la idempotencia del pedido y la CNA caída (puntos 6 y 7);
- el modelo de la solicitud: los estados, una sola solicitud viva, el NNF único, las especialidades y el Farmeador (puntos 5, 8, 9, 10, 14 y 15).

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico aprobó los puntos 2 a 16 de la revisión, y eligió la opción A de `propose-decision` (webhook con JWT de la CNA), registrada en [ADR-0007](../adr/0007-cna-webhooks-signed-and-versioned.md). Para el punto 1 dio su criterio, que quedó en `criteria.md`. Se implementa:

- **Pedido:** `farmers` genera el id de la solicitud y lo manda a la CNA junto con la URL de avisos de `.env`, usando reintentos, timeout y circuit breaker. Si la CNA está caída, responde `503` y no guarda nada. Si la acepta, la guarda como pendiente.
- **Avisos:**
  - llegan por webhook, como un JWT firmado por la CNA con el estado completo y la versión;
  - se verifican con la clave pública de `.env`, y el verificador pasa a `platform/`;
  - se aplican con un `UPDATE` condicional por versión, en la misma transacción que el rol Farmeador y `operations`;
  - responden `2xx` si se aplican o se descartan, `401` si la firma es inválida, `404` si la solicitud es desconocida y `409` si el NNF está repetido.
- **Modelo:**
  - estados pendiente, aprobada, observada, rechazada, suspendida y revocada, con el rol Farmeador solo mientras está aprobada;
  - una sola solicitud por usuario entre pendiente, aprobada, suspendida y revocada. El índice del punto 5 incluye revocada para cumplir el punto 8;
  - NNF único;
  - especialidades como una lista de textos, con al menos uno;
  - el id del Farmeador es el del usuario.
- **Simulador:** un proceso aparte, que firma sus avisos y muestra los modos del plan.
- **Pruebas y demo:** las del punto 16 de la revisión.
