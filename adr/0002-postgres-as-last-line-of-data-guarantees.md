# ADR-0002 - Postgres como única base y última garantía de los datos

## Equipo

- Federico Vareika

## Fuerzas

- **Nada se puede duplicar** (R4). Recibir dos veces una solicitud, un evento o una notificación no puede duplicar puntajes, entregas de Skills ni cambios de estado. Los casos que lo exigen:
  - el registro de usuarios sin identificaciones duplicadas (F1);
  - el NNF y las notificaciones de la CNA (F2);
  - un solo evento válido por tirada, salvo una regla explícita de reprocesamiento (F9);
  - el mismo evento no suma dos veces (F10);
  - una notificación de pago duplicada no entrega más unidades (F15);
  - una Skill consumible no se reusa (F16).
- **Hay pedidos concurrentes que pueden pisarse.** Un solo proceso de Node ya intercala pedidos en cada `await`, así que una verificación del estilo "leo, compruebo y después escribo" puede fallar aunque haya un solo proceso. El criterio del equipo prevé además varios procesos con PM2, a decidir en la etapa 4. Los casos:
  - una suspensión mientras se crea una batalla (F3, F4);
  - el cierre de una batalla mientras llega una tirada (F5, F6);
  - eventos simultáneos sobre el mismo puntaje (F10);
  - dos moderadores sobre la misma tirada o la misma impugnación (F17, F18).
- **La historia no se borra** (R5, F18). No pueden modificarse:
  - las versiones de reglas (F8);
  - los Eventos de Aura (F9);
  - las aplicaciones de Skills, que no cambian aunque cambie la Skill (F13, F16);
  - las intervenciones del Moderador (F17);
  - los movimientos compensatorios (F18);
  - el registro de operaciones (R6).

  Además, una suspensión no revierte las acciones hechas antes (F3). Eso no las vuelve inmodificables: las batallas y las tiradas siguen cambiando de estado (F5).
- **No se pierden tiradas aceptadas** en picos de hasta 50 veces la carga normal, unas 167 por segundo (F6, R2). El registro inicial tiene que tardar menos de 500 ms (R1).
- **El ADR-0001 fija las reglas de los módulos:** una sola base compartida, cada tabla con un único módulo dueño, la transacción compartida entre módulos y los módulos con hexagonal, donde el dominio no depende de la infraestructura.
- **Las garantías tienen que poder demostrarse con tests** (R8, y `AGENTS.md`: "cada táctica para un requisito no funcional tiene un test que demuestra que funciona").
- **Criterio del equipo:**
  - "Usemos una sola base desde un principio. Que sea postgres."
  - "Tenemos que garantizar la correctitud de los datos, y que no hayan cosas repetidas".
  - "Postgres es un buen estandar, y para un proyecto como este, no necesitamos nada mas especializado."
  - Arquitectura mínima.

**Requisitos relacionados:** F1 a F19, R1, R2, R4, R5, R6, R8.

## Decisión

Nosotros usaremos **Postgres como única base del sistema** y la trataremos como **la última garantía de la correctitud de los datos**.

1. **Garantías en la base.** Las garantías contra duplicados y carreras las aplica la base, no el código de la aplicación. Según el caso, se usan:
   - restricciones únicas como claves de idempotencia, incluidos índices parciales cuando la unicidad tiene excepciones;
   - actualizaciones condicionales, del estilo "cambiar solo si el estado sigue siendo pendiente";
   - bloqueo de fila.

   La táctica concreta de cada caso se decide en la etapa del requisito.
2. **Historia append-only, protegida en la base.** Una tabla de historia es una tabla cuyas filas no cambian nunca una vez escritas. Son las que se listan en las fuerzas. Esas tablas rechazan `UPDATE`, `DELETE` y `TRUNCATE` con triggers de Postgres, y sus repositorios no ofrecen esas operaciones. Un test demuestra que la base rechaza la modificación. Los cambios sobre la historia, como invalidar un evento por reprocesamiento (F9) o anularlo por una impugnación (F18), se expresan con filas nuevas, no modificando las existentes. Si el diseño de la etapa 5 necesita una columna de estado en una tabla de historia, el trigger de esa tabla admite cambiar solo esa columna.
3. **Aceptar después del commit.** Una operación se informa como aceptada recién cuando su transacción se confirmó.
4. **El ORM vive en el adaptador.** El acceso al ORM vive en `adapters/persistence/` del módulo dueño de la tabla, con SQL parametrizado y sin modelos (`AGENTS.md`, "Herramientas"). Las entidades de `domain/` no dependen del ORM, y el repositorio traduce entre las filas y las entidades.
5. **Migraciones versionadas.** El schema evoluciona solo con migraciones versionadas y repetibles, nunca con la sincronización automática del ORM.
6. **Propiedad de tablas.** Se respeta por convención y se verifica con la regla de lint del ADR-0001: como los modelos solo existen dentro de su módulo, ningún otro módulo puede importarlos. No usamos un schema de Postgres por módulo.
7. **Tablas convencionales.** Los datos se guardan en columnas tipadas, y los textos largos (evidencia, descripción de una tirada) en `TEXT`. `JSONB` queda como opción si aparece un problema concreto de volumen o de latencia.
8. **Tests.** Los unitarios no usan base: usan los adaptadores en memoria. Los de integración corren contra Postgres real, nunca contra otro motor.

## Justificación

Elegimos Postgres porque es una base relacional estándar, conocida por el equipo y suficiente para este proyecto. Una base relacional simplifica la correctitud de los datos y la mayoría de las operaciones CRUD.

Ponemos las garantías en la base porque hay pedidos concurrentes. Ya pasa con un solo proceso de Node, que intercala pedidos en cada `await`, y pasa más con varios procesos. Una verificación hecha en el código ("leo, compruebo y después escribo") se rompe cuando otro pedido hace lo mismo al mismo tiempo. Las transacciones ACID solas tampoco alcanzan: con el aislamiento por defecto de Postgres (Read Committed), dos transacciones pueden pisarse si leen antes de escribir. Las restricciones únicas, las actualizaciones condicionales y los bloqueos de fila, en cambio, la base los resuelve de forma atómica frente a cualquier pedido y cualquier proceso.

Elegimos Postgres frente a MySQL, el motor del curso, por dos capacidades que esta letra aprovecha:

- **Índices parciales.** Permiten expresar en la base una unicidad con excepciones. Por ejemplo, "un solo evento válido por tirada, salvo reprocesamiento" (F9). Cómo se expresa depende de cómo se modele el reprocesamiento en la etapa 5.
- **Cambios de schema transaccionales.** Una migración que falla se revierte completa, en vez de dejar el schema a medias.

Protegemos la historia en la base, y no solo en el código, para ser coherentes con el principio de esta decisión. Si la inmutabilidad dependiera solo de que los repositorios no tengan métodos de actualizar ni borrar, un SQL escrito a mano o una migración equivocada podrían modificar la historia que piden R5 y F18. Los triggers rechazan esas operaciones por accidente, con una sola función reutilizada en cada tabla de historia. No protegen contra alguien que los desactive o los borre a propósito: eso se cuida en el code review de las migraciones, y es lo que se aceptó al rechazar los permisos separados. Aceptar después del commit es lo que hace cierto "sin perder tiradas aceptadas" (R2): nunca se le confirma al cliente algo que no quedó guardado.

El ORM vive en el adaptador para respetar el ADR-0001. Si el dominio dependiera del ORM, no podría testearse con adaptadores en memoria (R8) y el dominio dejaría de tener un lugar propio. Usamos migraciones en vez de la sincronización automática del ORM porque esa sincronización puede alterar tablas sin dejar rastro.

Verificamos la propiedad de tablas con el lint que ya pide el ADR-0001, y no con un schema por módulo, porque el lint cubre el caso real (usar el modelo de otro módulo) sin sumar complejidad a las migraciones. Es el criterio de arquitectura mínima. El único hueco que queda es el SQL escrito a mano, que se revisa en el code review.

Testeamos la integración contra Postgres real porque las garantías de esta decisión dependen del motor: concurrencia, bloqueos, índices parciales y triggers. Un test contra otro motor podría pasar y no demostrar nada sobre R4.

Suposiciones:

- **Alcanza con una sola instancia de Postgres.** La letra no pide alta disponibilidad de la base.
- **Una instancia soporta el pico de R2**, unas 167 escrituras de tiradas por segundo. Se valida con la prueba de carga de la etapa 9.

### Impacto en los atributos de calidad (ISO/IEC 25010:2023)

| Característica | Efecto | Justificación |
|---|---|---|
| Adecuación funcional | + | Las restricciones únicas, los índices parciales y las actualizaciones condicionales hacen cumplir F1, F2, F9, F10, F15, F16 y R4 en la base. Con la historia protegida por triggers se cumple R5. |
| Eficiencia de desempeño | = | Las restricciones e índices cuestan poco, y el insert de una tirada es barato (R1). Como costo, los bloqueos y las actualizaciones condicionales sobre filas muy disputadas, como el puntaje de una batalla (F10), ordenan las escrituras de a una y pueden sumar espera en los picos (R2). La capacidad en el pico se valida en la etapa 9. |
| Compatibilidad | = | Sin integraciones con otros productos: la base la comparten solo los procesos del mismo monolito (ADR-0001), con las mismas garantías, porque ninguna depende de la memoria de un proceso. |
| Capacidad de interacción | = | La elección de la base no cambia la API. |
| Fiabilidad | + | Las garantías valen para cualquier pedido y cualquier proceso, y aceptar después del commit evita perder tiradas (R2). Como costo, la base es el punto único de falla del monolito: si cae, cae todo el sistema. |
| Seguridad | + | La historia protegida en la base sostiene la trazabilidad y el no repudio de las acciones (R5, R6), también frente a un `UPDATE`, `DELETE` o `TRUNCATE` accidental. |
| Mantenibilidad | + | Las migraciones versionadas hacen explícita la evolución del schema, el ORM queda aislado en su adaptador y los tests corren contra el motor real. Como costo, los tests de integración necesitan Postgres levantado. |
| Flexibilidad | = | Cambiar de ORM toca solo los adaptadores. Como costo, cambiar de motor obligaría a rehacer las migraciones y las garantías que dependen de capacidades propias de Postgres (índices parciales, triggers, cambios de schema transaccionales). |
| Protección (safety) | = | El sistema no tiene riesgos para la seguridad física de las personas. |

## Estado

Aceptada

## Consecuencias

- Se adoptó por: los duplicados y las carreras entre pedidos se resuelven en la base, para todos los módulos y procesos por igual (R4).
- Se adoptó por: la historia no se puede modificar ni borrar por accidente, ni desde el código ni con SQL escrito a mano (R5, F18).
- Se adoptó por: ninguna tirada se confirma sin estar guardada (F6, R2).
- Se adoptó a pesar de: la base es el punto único de falla del sistema. Backups y alta disponibilidad quedan fuera de alcance.
- Se adoptó a pesar de: los tests de integración necesitan Postgres levantado. Cómo se levanta (por ejemplo, con Docker Compose) se decide en la tarea de herramientas de la etapa 0.
- Se adoptó a pesar de: traducir entre entidades de dominio y modelos del ORM agrega código en cada repositorio.
- Se adoptó a pesar de: cada tabla de historia necesita sus triggers en la migración que la crea.
- Se adoptó a pesar de: el mismo usuario de base que usa la aplicación puede desactivar o borrar los triggers. Se cuida en el code review de las migraciones.
- Se adoptó a pesar de: el SQL escrito a mano puede saltear la propiedad de tablas sin que el lint lo detecte. Se revisa en el code review.
- Se adoptó a pesar de: el sistema queda atado a capacidades propias de Postgres. Cambiar de motor no sería solo cambiar un adaptador.
- Riesgo: si una operación concurrente se implementa sin la táctica adecuada, se pierden actualizaciones sin error visible. Cada táctica tiene que llegar con un test de concurrencia contra Postgres real.
- Riesgo: las filas muy disputadas, como el puntaje de una batalla, pueden volverse un cuello de botella en los picos. Se mide en la etapa 9.
- Riesgo: si hay varios procesos y cada uno abre su pool de conexiones, pueden agotar las conexiones de Postgres. Se configura cuando se decida PM2, en la etapa 4.
- Posibilidad, sin decidir: con esta base, la cola persistente de la etapa 4 podría vivir en Postgres, como prevé el criterio del equipo, que también deja abierto Redis con Bull. Lo decide el ADR de esa etapa.
- Se implementa ahora (etapa 0): la conexión en `src/platform/`, el mecanismo de migraciones y un test de conexión contra Postgres real.
- Se implementa después, con las tablas de cada módulo y sus migraciones:
  - usuarios sin identificaciones duplicadas y el registro de operaciones (etapa 1);
  - la idempotencia de las notificaciones de la CNA (etapa 2);
  - la carrera entre una suspensión y la creación de una batalla, y entre el cierre de una batalla y una tirada (etapa 3);
  - la cola persistente (etapa 4);
  - eventos, reglas versionadas y puntaje (etapa 5);
  - los rankings (etapa 6);
  - la entrega de compras (etapa 7);
  - los movimientos compensatorios (etapa 8).

  El trigger de append-only y su test llegan con la primera tabla de historia.

### Opción rechazada: garantías en el código de la aplicación

Era verificar en el código antes de escribir ("leo, compruebo y después escribo"), o coordinar con bloqueos en la memoria del proceso. Se rechazó porque no resiste la concurrencia: un solo proceso de Node ya intercala pedidos en cada `await`, y un bloqueo en memoria no protege contra otro proceso. Las garantías de R4 serían correctas solo cuando no hubiera dos pedidos a la vez.

### Opción rechazada: aislamiento Serializable con reintentos

Era correr las transacciones con el nivel de aislamiento más estricto de Postgres y reintentar las que fallan por conflicto, en lugar de restricciones únicas, actualizaciones condicionales y bloqueos. Se rechazó por tres motivos:

- obliga a envolver todas las transacciones del sistema con lógica de reintento, por si fallan;
- Postgres puede abortar transacciones aunque no haya un conflicto real, porque su detección es conservadora;
- ante un duplicado no da un error claro, como una restricción única violada, y es más difícil de demostrar con tests.

### Opción rechazada: historia append-only solo en el código

Era confiar la inmutabilidad de la historia a que los repositorios no ofrezcan actualizar ni borrar. Se rechazó porque contradice el principio de esta decisión, que la base sea la última garantía: un SQL escrito a mano o una migración equivocada podrían modificar la historia.

### Opción rechazada: quitar permisos de actualizar y borrar al usuario de la aplicación

Era proteger la historia con permisos de Postgres en lugar de triggers. Se rechazó porque obliga a tener dos usuarios de base, uno para las migraciones y otro para la aplicación, con su configuración y sus secretos. Los triggers dan la misma protección con menos piezas.

### Opción rechazada: Postgres con un schema por módulo

Era la misma decisión, con las tablas de cada módulo en su propio schema de Postgres (por ejemplo `battles.battle`). Hacía visible en la base quién es el dueño de cada tabla, y más adelante permitía restringir el acceso con permisos. Se rechazó porque complica las migraciones y las claves foráneas entre módulos. Además, la propiedad de tablas ya queda verificada por el lint del ADR-0001, y el criterio del equipo pide una arquitectura mínima.

### Opción rechazada: MySQL

Era el motor del ejemplo Crypto del curso, con las mismas garantías. Se rechazó por dos motivos:

- no tiene índices parciales, así que una unicidad con excepciones, como la de F9, necesita un rodeo;
- sus cambios de schema no son transaccionales, y una migración que falla a la mitad deja el schema a medias.

La familiaridad con los ejemplos del curso no compensaba esas pérdidas.

### Opción rechazada: SQL Server

El equipo la consideró de pasada. Se rechazó porque no aporta nada frente a Postgres para este proyecto, y el equipo prefirió no complicarse con una decisión que no está entre los problemas principales del sistema.

### Opción rechazada: SQLite para los tests

Se consideró correr los tests contra SQLite, solo o junto con Postgres. Se rechazó porque SQLite no tiene bloqueo de fila: bloquea la base entera al escribir. Los tests de concurrencia de R4 podrían pasar ahí y fallar en Postgres. Usar los dos motores sumaba mantenimiento y daba una confianza falsa.

## Material de referencia

- Documentación de PostgreSQL:
  - [Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html);
  - [Unique Constraints](https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-UNIQUE-CONSTRAINTS) e [INSERT … ON CONFLICT](https://www.postgresql.org/docs/current/sql-insert.html#SQL-ON-CONFLICT);
  - [Partial Indexes](https://www.postgresql.org/docs/current/indexes-partial.html);
  - [The Locking Clause](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE);
  - [Triggers](https://www.postgresql.org/docs/current/triggers.html).
- `patterns.md`: Shared Data, el riesgo que evita la propiedad de tablas.
- ADR-0001: monolito modular por dominio con hexagonal liviano en cada módulo.
- `features/stage-0-database.md`: idea del equipo, revisión y acuerdo.
- Plantilla basada en [ADR-template de Paulo Merson](https://github.com/pmerson/ADR-template/blob/master/ADR-template_es-ES.md).
