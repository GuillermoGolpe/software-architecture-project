# ADR-0012 - Compras guardadas antes de pagar, avisos firmados y versionados, y consulta de las pendientes

## Equipo

- Felipe Lemos

## Fuerzas

- **Un Farmeador inicia la compra de una Skill disponible en la pasarela externa, y la compra puede quedar pendiente hasta la confirmación** (F14).
- **Con el pago confirmado, la Skill entra al inventario, y las notificaciones duplicadas no entregan más unidades,** salvo que la compra sea explícitamente de más de una (F15).
- **La letra dice que el proveedor "podrá informar pagos aprobados, pendientes o rechazados, y podrá enviar la misma notificación más de una vez", y que "podrá ser sustituido en el futuro"** (sección "Skills y tienda", R3).
- **Si la pasarela cae, lo que no depende de ella sigue funcionando** (R3). Los simuladores muestran aprobaciones, rechazos, demoras, caídas y notificaciones duplicadas (R8).
- **Recibir dos veces una solicitud o una notificación no duplica entregas ni cambios de estado** (R4). Se registra quién hizo cada cosa (R6), y se miden los pagos pendientes y los errores por servicio externo (R7).
- **Decisiones previas:**
  - el ADR-0001 deja la compra (F14, F15) y el adaptador de pagos en el módulo `skills`;
  - el ADR-0002 pone las garantías contra duplicados en la base;
  - el ADR-0003 da los reintentos, el timeout y el circuit breaker de `platform/`, y deja a cada ADR cómo se autentican las notificaciones;
  - el ADR-0004 registra en `operations` lo que hace un servicio externo, con él como actor;
  - el ADR-0011 define el inventario de `skills` en el que se entregan las unidades;
  - el ADR-0007, "Habilitación ante la CNA con avisos por webhook firmados y versionados", resuelve los avisos de la CNA con un JWT firmado, el estado completo y una versión, y lleva el verificador JWT a `platform/`.
- **Criterio del equipo:**
  - "cada operación tenga una clave única del negocio que se proteja con UNIQUE, y con transiciones de estado condicionales";
  - "Si el aviso es repetido, no se hace nada y se responde OK";
  - "en las compras sí protegería también los pedidos repetidos del usuario, porque un doble clic serían dos cobros";
  - "se debería consultar a la pasarela de pagos, ya que no puede quedar colgada con algún pago pendiente [...] si el farmeador pagó y no recibe la skill, es peor que una habilitación demorada".

**Requisitos relacionados:** F14, F15, R3, R4, R6, R7, R8.

## Decisión

Nosotros integraremos la pasarela de pagos así, en el módulo `skills`, que el ADR-0001 hace dueño de F14 y F15 y del adaptador de pagos, con la pasarela detrás de un puerto con un adaptador HTTP y uno en memoria:

1. **La compra.** Solo un Farmeador compra (`403` para el resto) una Skill habilitada y vigente, de una o más unidades; una no consumible, de a una y una sola vez (ADR-0011). Esto último lo garantiza la base: la compra copia si la Skill es consumible, que no se edita (ADR-0011), y un índice único parcial por Farmeador y Skill sobre las compras pendientes o aprobadas de las no consumibles impide una segunda: si una compra se rechaza, el Farmeador puede volver a comprarla. La compra guarda la Skill, las unidades, el precio pagado, su estado (pendiente, aprobada o rechazada) y la versión del último aviso aplicado.
2. **El doble clic.** Cada pedido lleva un `Idempotency-Key`, como el registro de tiradas, con un `UNIQUE (farmer_id, idempotency_key)`. La compra se inserta con `ON CONFLICT DO NOTHING`: si el segundo pedido llega mientras el primero todavía llama a la pasarela, encuentra la compra guardada y la devuelve sin volver a llamar. La misma clave con otra Skill u otras unidades responde `409`, comparando con lo que la compra guardó.
3. **Se guarda primero y después se llama.** La compra se guarda como pendiente y se registra en `operations`. Después se llama a la pasarela, fuera de esa transacción, con nuestro id de compra como clave: un reintento no crea un segundo cobro. La llamada usa los reintentos, el timeout y el circuit breaker de `platform/` (ADR-0003). Si la pasarela responde, su respuesta trae el estado y la versión de la compra y se aplica con el mismo `UPDATE` condicional del punto 5, así un aprobado o un rechazo inmediato se aplican en ese momento, y se responde `201` con el estado de la compra. Si no responde, se responde `202`, porque la compra quedó registrada y la consulta del punto 6 la vuelve a enviar.
4. **Los avisos son JWT firmados con el estado completo y una versión,** como los de la CNA. Llegan por webhook, sin login. El cuerpo es un JWT firmado con la clave privada de la pasarela, con emisor, destinatario y vencimiento, que se verifica con su clave pública (en `.env`) y con el verificador de `platform/`. Trae la compra, el estado y una versión que la pasarela incrementa en cada aviso.
5. **El aviso se aplica con un `UPDATE` condicional.** `UPDATE ... WHERE id = $1 AND version < $2 AND status = 'PENDING'` cambia el estado y la versión. Aprobada y rechazada son finales: un aviso repetido, viejo o que llega desordenado no cambia nada, y se responde `2xx` para que la pasarela deje de reintentar. Si la compra pasa a aprobada, aunque la Skill se haya deshabilitado o vencido mientras estaba pendiente (se cobró), en la misma transacción las unidades entran al inventario, dentro del mismo módulo (ADR-0011), y el cambio queda en `operations` con la pasarela como actor. Una firma inválida responde `401`. Un aviso de una compra que no conocemos responde `404`: como la compra se guarda antes de llamar, no puede ser una carrera, sino un error de la pasarela o un aviso falso, y la pasarela deja de reintentarlo después de un número limitado de intentos, como la CNA.
6. **Un proceso consulta las compras pendientes viejas.** Corre aparte, con PM2, como el relay del outbox. Cada 5 minutos le pregunta a la pasarela por las compras pendientes de más de 15 minutos, y reenvía el inicio de las que la pasarela no conoce (responde `404` a la consulta). La consulta la inicia el backend, así que no lleva JWT: la pasarela responde el estado y la versión de la compra, y se aplican con el mismo `UPDATE` condicional del punto 5. Si un aviso y una consulta llegan a la vez, solo uno cambia la fila, y las unidades se entregan solo si el `UPDATE` cambió una fila: esa es la garantía de F15. Los dos tiempos van en `.env`, y en la demo se usan valores cortos. Si la pasarela está caída, el circuit breaker corta y se reintenta en la vuelta siguiente.
7. **El simulador de pagos es un proceso aparte,** como los de autenticación e IA (ADR-0003). Firma sus avisos con su clave privada y, por su API de control, muestra pago aprobado, pendiente, rechazado, demora, caída, aviso duplicado y avisos desordenados.
8. **Observabilidad.** Cada llamada a la pasarela y cada aviso dejan un log con `service: 'payments'`, `purchaseId`, `operation`, `outcome` y `durationMs` (R7).

## Justificación

Guardamos la compra antes de llamar porque hay plata de por medio: si la pasarela cobra y la respuesta se pierde, la compra tiene que existir para recibir el aviso y para que la consulta la encuentre. Con la CNA se eligió lo contrario porque, si la CNA no responde, no queda nada guardado y el usuario vuelve a pedir; el aviso que nunca llega queda como riesgo aceptado (ADR-0007). Usar nuestro id como clave en la pasarela es lo que hace seguro reenviar el inicio.

Usamos el mismo esquema de avisos que la CNA para resolver un problema igual de una sola forma (regla 5). La firma asimétrica autentica a la pasarela sin compartir un secreto (R6). El estado completo con su versión resuelve los duplicados y el desorden en un solo `UPDATE` condicional (ADR-0002, R4), y que aprobada y rechazada sean finales evita que un "pendiente" atrasado deshaga un pago. Entregar en la misma transacción que la aprobación es lo que impide entregar dos veces (F15).

La consulta de las pendientes existe por el criterio: la compra no puede quedar colgada si se pierde un aviso o si la pasarela no respondió al inicio. 15 minutos es del mismo orden que el tiempo de reenvío que el equipo configuró para el outbox (`OUTBOX_RESEND_AFTER_MS`, ADR-0005).

Suposiciones:
- La letra no menciona reembolsos ni contracargos. Aprobada y rechazada son finales.
- Las confirmaciones desordenadas no están en la letra. Las agregó el equipo.
- Una compra rechazada queda cerrada: el Farmeador inicia otra.
- La letra no define la moneda. El precio es un entero en una sola moneda.
- La pasarela reintenta sus avisos durante menos de 15 minutos, así que una compra pendiente más vieja perdió su aviso. El simulador lo cumple.
- Un Farmeador suspendido o revocado no compra: el rol Farmeador existe solo mientras la habilitación está aprobada (ADR-0004 y el ADR de la CNA). Si lo suspenden con una compra pendiente y después se aprueba, se le entrega igual, porque se cobró.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Cubre aprobado, pendiente, rechazado, duplicado y desordenado, y entrega exactamente las unidades compradas (F14, F15). |
| Eficiencia de desempeño | + | La consulta solo pregunta por lo pendiente y viejo, y aplicar un aviso es un `UPDATE` por clave. |
| Compatibilidad | + | Interopera con la pasarela por un estándar (JWT, RFC 7519) y detrás de un puerto reemplazable (R3). |
| Capacidad de interacción | + | El doble clic no crea dos compras, y el Farmeador recibe su Skill aunque se pierda un aviso o la pasarela no responda al inicio. |
| Fiabilidad | + | Ninguna compra se pierde ni se entrega dos veces: se guarda antes de llamar, la entrega es condicional y la consulta recupera lo colgado (R3, R4). Con la pasarela caída, el resto del sistema sigue funcionando. |
| Seguridad | + | Los avisos se autentican con una firma asimétrica, y cada compra y cada entrega quedan en `operations` (R6). |
| Mantenibilidad | − | Suma un proceso más (la consulta) y un simulador, aunque reusa el verificador, el componente de reintentos y el patrón de la CNA. |
| Flexibilidad | + | Cambiar de pasarela es escribir otro adaptador del puerto (R3). |
| Protección (safety) | = | Sin impacto. |

## Estado

Aceptada

## Consecuencias

- Se adoptó por: ninguna compra pagada queda sin entregar, y ninguna se entrega dos veces (F15, R4).
- Se adoptó por: el doble clic no crea dos compras ni dos cobros (criterio).
- Se adoptó por: los avisos de la CNA y de la pasarela se resuelven de la misma forma.
- Se adoptó a pesar de: un proceso más en PM2, con su configuración.
- Se adoptó a pesar de: si un aviso se pierde, el Farmeador puede esperar hasta unos 20 minutos su Skill con los tiempos por defecto.
- Resuelto: el verificador JWT de `platform/` ya estaba en `develop` al implementar los pagos (`c065b47`).
- Riesgo: reenviar el inicio solo es seguro si la pasarela trata nuestro id como clave. El simulador lo cumple; un proveedor real tiene que ofrecerlo.
- Contempla a futuro: la cantidad de pagos pendientes para las métricas (R7, etapa 9).
- Se implementa ahora (etapa 7): en el módulo `skills`, la compra con el puerto de pagos y sus dos adaptadores, la compra, el webhook, la consulta de las pendientes, el simulador de pagos, sus tests (incluidos el aviso duplicado y el desordenado) y la colección de Bruno.

### Opción rechazada: solo consulta, sin webhook

El backend preguntaría por cada compra pendiente cada pocos segundos. No habría avisos que perder ni que autenticar, pero haría muchas llamadas a la pasarela y no usaría las notificaciones que describe la letra.

### Opción rechazada: la consulta dentro del relay del outbox

El relay ya corre cada tanto, así que no haría falta otro proceso en PM2. Se rechazó porque mezcla dos responsabilidades en un proceso de `platform/`, y una pasarela lenta o caída frenaría el reenvío de los avisos de las tiradas, que es lo que sostiene R2.

### Opción rechazada: un job diferido de BullMQ por compra

Cada compra programaría su propia consulta con el outbox de `platform/`. Reusaría la cola, pero un job por compra pendiente es más difícil de mostrar y de razonar que una consulta periódica, y si se pierde el job, la compra queda colgada otra vez.

### Opción rechazada: webhook con secreto compartido, sin versión ni consulta

El aviso se autenticaría con un HMAC y se aplicaría si la compra sigue pendiente. Sería lo más simple, pero un aviso perdido dejaría la compra colgada, en contra del criterio, y sería una segunda forma de autenticar avisos en el repo.

## Material de referencia

- Letra del obligatorio, sección "3. Skills y tienda", y F10 y F11 del cuerpo.
- ADR-0001, ADR-0002, ADR-0003, ADR-0004, ADR-0005 y ADR-0011.
- ADR-0007, "Habilitación ante la CNA con avisos por webhook firmados y versionados".
- [RFC 7519: JSON Web Token](https://www.rfc-editor.org/rfc/rfc7519).
- Chris Richardson, [Idempotent Consumer](https://microservices.io/patterns/communication-style/idempotent-consumer.html), para aplicar avisos repetidos una sola vez.
- `features/stage-7-skills-payments.md`: la idea de Felipe, la revisión del agente y el acuerdo.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
