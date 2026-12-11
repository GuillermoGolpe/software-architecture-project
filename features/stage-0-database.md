# Feature: Base de datos

- **Etapa:** 0
- **Responsable:** Federico
- **Requisitos:** ninguno propio de la etapa 0. La base la usan todos los módulos; pesan sobre todo R4 (procesamiento repetido), R5 (trazabilidad), F9, F10, F15 y F16. Decisión: ADR-0002. Cubre también la tarea de conexión con Sequelize y migraciones.

## Idea del equipo

Lo responde el integrante, con sus palabras. El agente no completa esta parte.

1. **¿Qué problema resuelve?** ¿Qué tiene que poder hacer el usuario al terminar?

   mappeo automatico de node a postgres utilizando sequalize. el uso de una base relacional simplifica la correctitud de los datos, la mayoria de las acciones crud, que no hayan datos repetidos, y que trabajemos con una tecnologia familiar para los integrantes.

2. **¿Cómo lo resolverían?** El flujo, las partes del sistema que intervienen y los datos que se guardan.

   - La pondria en la base, con restricciones `unique` y asegurando que las transacciones son cumplen ACID.
   - En un principio por convencion, pero si es mala idea, dimelo.
   - En un principio lo resuelvo con tablas convencionales, si esto se convierte en un problema (o por volumen, o latencia de transacciones), se puede tomar en cuenta cambiarlo a JSONB, pero de igual forma se deberia diseniar la solucion para que estos datos (posiblemente strings largos), se muevan lo menor posible en el sistema, y si se mueven, preferiblemente lo hagan en batch.

3. **¿Qué puede salir mal?** Servicios caídos o lentos, pedidos repetidos, permisos y datos inválidos.

   la base no se deberia caer, lo importante es mantener la historia a salvo.

4. **¿Cómo se prueba y cómo se muestra en la demo?**

   los tests se pueden hacer contra sqlite, o mismo contra un contenedor de docker corriendo. o ambos, dime que te parece mejor.

5. **¿Qué dudas o alternativas consideraron?**

   Consideramos por arriba otras bases como sqlserver, pero creemos que postgres es suficiente, y no quisimos armarnos problema por esta decision que no parece ser una sumamente grande mirando los problemas principales de este

## Revisión del agente

Qué falta o choca con `requirements.md`, `criteria.md` o los ADRs, y qué cambios sugiere, cada uno con su motivo.

La revisión se hizo contra `requirements.md` (con el subagente `requirements-analyst`), `criteria.md` y el ADR-0001.

### 1. Sequelize: modelos dentro del adaptador y migraciones en vez de `sync()`

El mapeo automático de Sequelize está bien, con dos condiciones:

- **Los modelos de Sequelize viven en `adapters/persistence/` del módulo dueño.** Las entidades de `domain/` no extienden de `Model`, y el repositorio traduce entre una y otra.
  - **Motivo:** si el dominio depende del ORM, se pierde lo que justificó el hexagonal en el ADR-0001: testear con adaptadores en memoria (R8) y tener el dominio en un lugar fijo.
- **El schema evoluciona con migraciones versionadas, nunca con `sync()`.**
  - **Motivo:** `sync()` puede alterar tablas sin dejar rastro, y la historia es justamente lo que hay que cuidar (R5).

### 2. Garantías en la base: sí, pero ACID solo no alcanza con varios procesos

Coincide con la letra: con varios procesos (PM2), la garantía no puede vivir en la memoria de un proceso. Pero que las transacciones sean ACID no evita todas las carreras. Con el nivel de aislamiento por defecto de Postgres, dos procesos pueden pisarse en casos como estos:

- sumar puntaje (F10);
- consumir una Skill (F16);
- entregar unidades de una compra (F15);
- cerrar una batalla mientras llega una tirada (F5 frente a F6).

**Sugerencia:** el ADR-0002 fija un principio: **la base es la última garantía contra duplicados y carreras**. Se usan tres herramientas, según el caso:

- restricciones únicas como claves de idempotencia (por ejemplo, un solo evento válido por tirada, F9, o una sola confirmación por compra, F15);
- actualizaciones condicionales, del estilo "cambiar solo si el estado sigue siendo pendiente";
- bloqueo de fila cuando haga falta.

La táctica concreta de cada caso se decide en su etapa (R4 en la etapa 2, eventos en la 5 y pagos en la 7).

### 3. Propiedad de tablas por convención: alcanza si se apoya en el lint del ADR-0001

No es mala idea, pero el ADR-0001 marca como riesgo que una regla sin verificación se rompe sin que nadie lo note.

Hay una forma barata de verificarla. Si los modelos de Sequelize viven en `adapters/persistence/` (punto 1), la regla de lint del ADR-0001, que prohíbe importar archivos internos de otro módulo, ya impide que un módulo use las tablas de otro. Lo único que queda afuera es el SQL escrito a mano, que se revisa en el code review.

**Alternativa:** un schema de Postgres por módulo (por ejemplo `battles.battle`), que hace visible en la base quién es el dueño. Cuesta poco, pero complica un poco las migraciones.

**Sugerencia:** convención más el lint, sin schemas por módulo, por el criterio de arquitectura mínima.

### 4. Tablas convencionales antes que `JSONB`: de acuerdo

Encaja con "arquitectura mínima". Los textos largos, como la evidencia o la descripción de una tirada, van en columnas `TEXT`. Las consultas de listados no los traen, y así esos datos se mueven poco, como pide la idea. `JSONB` queda como opción si aparece un problema concreto.

### 5. "La base no se debería caer": es el punto único de falla, y hay que decir qué se promete

En un monolito con una sola base, si Postgres cae, cae todo. R3 habla de servicios externos, no de la base. Pero R2 pide no perder tiradas aceptadas, y R5 que la historia no se borre.

**Sugerencia de compromisos para el ADR:**

- **Aceptar recién después del commit:** una operación se informa como aceptada solo cuando su transacción se confirmó (F6, R2).
- **Historia append-only:** los datos de historia no se modifican ni se borran. Son las tiradas (salvo su estado), las evaluaciones, las intervenciones del Moderador, las versiones de reglas, los Eventos de Aura, los movimientos compensatorios, las aplicaciones de Skills y el registro de operaciones (F8, F9, F16, F17, F18, R5, R6). Sus repositorios no tienen métodos para actualizar ni borrar, y un test lo demuestra.
- **Datos persistentes en desarrollo:** los datos sobreviven al reinicio del contenedor, con un volumen persistente. Los backups y la alta disponibilidad quedan fuera de alcance, porque la letra no los pide.

### 6. Tests: Postgres real en Docker, no SQLite

**Sugerencia:**

- **Unitarios:** sin base, con los adaptadores en memoria que permite el ADR-0001.
- **Integración:** contra Postgres real en Docker.

**Motivo:**

- SQLite no tiene la misma concurrencia ni los mismos bloqueos que Postgres. Los tests que demuestren R4 y las carreras del punto 2 pasarían en SQLite y podrían fallar en producción. `AGENTS.md` pide que "cada táctica para un requisito no funcional tiene un test que demuestra que funciona".
- SQLite no soporta `FOR UPDATE SKIP LOCKED`, que probablemente use la cola de la etapa 4, ni `JSONB`.
- Usar las dos sería tener tres formas de testear, con más mantenimiento y una confianza falsa en lo que pasa con SQLite.

Cómo se levanta Postgres para los tests (Docker Compose u otra herramienta) se decide en la tarea de herramientas.

### 7. Qué fija el ADR-0002 y qué queda para después

- **Ahora:**
  - Postgres como única base;
  - modelos en el adaptador de cada módulo;
  - migraciones versionadas;
  - la base como última garantía;
  - historia append-only;
  - aceptar después del commit;
  - propiedad de tablas verificada con el lint;
  - integración contra Postgres real.
- **Después:**
  - las tácticas de idempotencia de la CNA (etapa 2);
  - el modelo de eventos y reglas versionadas (etapa 5);
  - los rankings (etapa 6);
  - la entrega de pagos (etapa 7);
  - la cola (etapa 4).

### 8. Dudas de la letra (no bloquean esta decisión)

- F9: en el reprocesamiento (Second Chance), ¿el evento anterior queda inválido o compensado? Esto define cómo se arma la unicidad de "un evento válido por tirada".
- F2 y F3: ¿qué pasa si las notificaciones de la CNA llegan desordenadas? Por ejemplo, una suspensión antes de la aprobación.
- R2: no dice cuánto dura un pico, y eso define cuánta cola tiene que absorber la base.

## Acuerdo

Lo que se implementa, después de revisar la idea entre los dos. Si incluye una decisión de arquitectura, va el ADR.

Federico eligió la opción 1 de la propuesta: Postgres con las garantías en la base. Se registra en ADR-0002.

- **Base:** Postgres como única base, con acceso por Sequelize.
- **Garantías:** la base es la última garantía contra duplicados y carreras, con restricciones únicas, actualizaciones condicionales o bloqueo de fila. La táctica de cada caso se decide en su etapa.
- **Historia append-only:** las tablas de historia (filas que no cambian nunca) rechazan `UPDATE`, `DELETE` y `TRUNCATE` con triggers de Postgres; los cambios sobre la historia se expresan con filas nuevas, y sus repositorios no ofrecen esas operaciones. Ajustado después de la revisión del `adr-reviewer` y confirmado por Federico.
- **Durabilidad:** una operación se acepta recién después del commit de su transacción.
- **Modelos y migraciones:** los modelos de Sequelize viven en `adapters/persistence/` del módulo dueño, y el schema evoluciona con migraciones versionadas, sin `sync()`.
- **Propiedad de tablas:** por convención, verificada con el lint del ADR-0001, sin schemas por módulo.
- **Datos:** tablas convencionales, con los textos largos en `TEXT`.
- **Tests:** los unitarios usan adaptadores en memoria; los de integración corren contra Postgres real.
- **En la etapa 0 se implementa** la conexión en `src/platform/`, el mecanismo de migraciones y un test de conexión contra Postgres real.
