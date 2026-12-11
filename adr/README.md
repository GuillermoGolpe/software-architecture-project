# Decisiones de arquitectura (ADR)

Una línea por decisión. Plantilla: [0000-template.md](0000-template.md).

| N° | Decisión | Estado |
|---|---|---|
| [0001](0001-modular-monolith-with-hexagonal-modules.md) | Monolito modular por dominio con hexagonal liviano en cada módulo | Aceptada, reemplazada en parte por 0014 y 0015 |
| [0002](0002-postgres-as-last-line-of-data-guarantees.md) | Postgres como única base y última garantía de los datos | Aceptada |
| [0003](0003-auth-service-jwt-verified-locally.md) | JWT emitido por el servicio de autenticación y verificado localmente | Aceptada |
| [0004](0004-users-roles-and-global-operations-log.md) | Roles en `users` y registro global de operaciones en `platform/` | Aceptada |
| [0005](0005-postgres-outbox-and-bullmq-queue.md) | Outbox genérico en Postgres y cola en Redis con BullMQ | Aceptada |
| [0006](0006-ai-evaluation-component.md) | Componente de evaluación con IA: rúbrica, puerto, mínimo de confianza y moderación | Aceptada |
| [0007](0007-cna-webhooks-signed-and-versioned.md) | Habilitación ante la CNA con avisos por webhook firmados y versionados | Aceptada |
| [0008](0008-battles-lifecycle-by-organizer-with-active-window.md) | Batallas con ciclo de vida a cargo del Organizador y ventana activa por tiempo | Aceptada |
| [0009](0009-metrics-with-prometheus-and-grafana.md) | Métricas con Prometheus y Grafana: hechos en memoria de cada proceso y estados contados en Postgres | Aceptada |
| [0010](0010-scoring-rules-catalog-switched-off-by-admin.md) | Catálogo de reglas de puntuación sueltas que el Administrador apaga | Aceptada |
| [0011](0011-editable-skills-with-counted-inventory.md) | Skills editables, inventario con contador y foto de la Skill al aplicarla | Aceptada, reemplazada en parte por 0016 |
| [0012](0012-payments-signed-webhooks-and-reconciliation.md) | Compras guardadas antes de pagar, avisos firmados y versionados, y consulta de las pendientes | Aceptada |
| [0013](0013-aura-events-and-scores-in-one-transaction.md) | Eventos de Aura y puntaje por batalla y global en la misma transacción | Aceptada, reemplazada en parte por 0014 |
| [0014](0014-aura-moments-in-scoring-and-queries-without-rankings.md) | Aura Moments en `scoring`, consultas en `battles` y `farmers`, y contrato de lectura acordado antes de la convergencia | Aceptada |
| [0015](0015-disputes-module-with-append-only-resolutions.md) | Módulo `disputes` con impugnaciones y resoluciones append-only | Aceptada, reemplazada en parte por 0016 |
| [0016](0016-second-chance-reprocesses-the-roll-with-the-ai.md) | Second Chance en `aura-rolls`: reprocesa la tirada con la IA, una vez por tirada, y deja sin efecto las impugnaciones pendientes | Aceptada |
