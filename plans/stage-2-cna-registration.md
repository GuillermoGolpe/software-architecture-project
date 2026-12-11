# Plan de la etapa 2: Habilitación ante la CNA

## Objetivo

Solicitar la habilitación como Farmeador y recibir las respuestas y las suspensiones del simulador de la CNA, sin duplicar efectos.

## Requisitos

- [x] F2 - Solicitar habilitación como Farmeador
- [x] F3 - Actualizar habilitación
- R4 (parte): notificaciones duplicadas de la CNA.
- R3 (parte): la CNA caída o lenta.

## Criterio del equipo

De `criteria.md`:

- **Servicios externos:** cierta cantidad de reintentos con timeouts.
- **Procesamiento repetido:** una clave de idempotencia en la tabla de operaciones, con la que el chequeo es atómico, pero que necesita que el proveedor dé la clave o acepte la nuestra. Al final se prefiere el versionado: cada notificación trae una versión, y solo se aplica si es mayor que la última guardada.
- **Seguridad:** las notificaciones se verifican con un JWT, como en la etapa anterior, porque es la forma de verificar que vienen de la CNA.

## Decisiones de arquitectura

- [x] Integración con la CNA: cómo se pide la habilitación, cómo se reciben y se autentican las notificaciones, su contrato con versión, y qué pasa si la CNA cae o tarda (F2, F3, R3, R4) → ADR-0007
- [x] Modelo de la solicitud de habilitación: estados y transiciones (incluido levantar una suspensión), NNF, formato de las especialidades y escritura del rol Farmeador (F2, F3) → ADR-0007

## Tareas

Toda la etapa usa una sola feature, `features/stage-2-cna-registration.md`: un cuestionario, una revisión y un Acuerdo que cubren las cuatro tareas.

- [x] Proponer y registrar la integración con la CNA y el modelo de la solicitud (ADR) — Responsable: Federico — Feature: `features/stage-2-cna-registration.md`
- [x] Simulador de la CNA que muestre aprobación, observación, rechazo, suspensión, levantamiento de la suspensión, revocación, demora, caída, notificación duplicada y notificaciones desordenadas — Responsable: Federico — Feature: `features/stage-2-cna-registration.md`
- [x] Habilitación de punta a punta (F2, F3, R3, R4): solicitarla con al menos una especialidad, con reintentos, timeout y circuit breaker hacia la CNA; recibir la respuesta (aprobada con NNF y rol Farmeador, observada o rechazada), la suspensión, su levantamiento y la revocación, sin efectos duplicados ni avisos viejos aplicados; el rol Farmeador se quita o se devuelve en la misma transacción, por la interfaz pública de `users`, sin alterar lo hecho antes; cada solicitud y cada cambio de estado quedan en `operations` (ADR-0004) — Responsable: Federico — Feature: `features/stage-2-cna-registration.md`
- [x] Datos de la demo de la etapa y requests de Bruno en orden para correrla de punta a punta — Responsable: Federico — Feature: `features/stage-2-cna-registration.md`

## Terminada cuando

- [x] Todos los requisitos de la etapa cumplen la definición de terminado de AGENTS.md.
- [x] La demo de la etapa corre de punta a punta en Bruno.
- [x] Un integrante la revisó y la puede explicar.

## Notas de cierre

### Qué cambió respecto al plan

- Federico pidió que la etapa le pidiera lo menos posible: una sola feature para toda la etapa, con un cuestionario, una revisión y un Acuerdo, y 4 tareas en lugar de 5. Después autorizó terminarla sin pedirle confirmación en cada commit.
- La única decisión de arquitectura fue el ADR-0007, que cubre la integración con la CNA y el modelo de la solicitud.
- Se sumaron piezas que el plan no tenía:
  - `src/simulators/shared/`: los modos, el control, las claves, la firma JWT y el arranque, que comparten los simuladores de autenticación y de la CNA;
  - en `src/platform/`: el verificador JWT (`jwt.ts`), `queryRows` (`database/query.ts`), la lectura de campos del cuerpo (`http/body.ts`) y la lectura de respuestas externas (`http-response.ts`), que usan `users` y `farmers`;
  - los endpoints `POST /farmers/registration-requests`, `GET /farmers/registration-requests/current` y `POST /cna/notifications`;
  - los datos del solicitante son su nombre completo y las especialidades;
  - los campos de log `registrationRequestId`, `registrationStatus` y `noticeVersion`, en `AGENTS.md`.
- Se corrigieron dos cosas que encontraron la revisión y la demo:
  - la solicitud se guarda con versión 0, para que cualquier aviso de la CNA sea más nuevo, aunque la CNA decida entre un pedido y su reintento;
  - el simulador emite NNF aleatorios, porque al reiniciarlo repetía números que la base ya tenía.
- Por decisión de Federico, la línea Núcleo no se mergea a `develop` al cerrar esta etapa, como pide `stages.md` en "Ramas de cada línea", sino al terminar la etapa 3. Es una excepción de esta línea: las otras siguen la regla general.
- No hay seeder nuevo: el simulador de la CNA guarda las solicitudes en memoria, así que los Farmeadores de la demo se crean con la colección de Bruno (F02 y F03).

### Qué quedó pendiente

Está en `TODO.md`:

- el riesgo de una CNA real que reabre una solicitud cerrada;
- la idempotencia de las cantidades, para las etapas 5 y 7 (Felipe).

### Qué aprendimos

Aprendimos sobre cómo hacer que las notificaciones sean idempotentes, que se realize un sistema de versionado de las notificaciones para esto. También vimos que podemos garantizar que las notificaciones son del CNA aunque sean a través de webhooks al tener verificación con JWT.
