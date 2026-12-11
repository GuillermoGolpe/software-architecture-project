---
name: propose-decision
description: Presentar una decisión de diseño al equipo con opciones, impacto ISO/IEC 25010:2023 y recomendación, y esperar aprobación antes de implementar. Usar antes de cualquier decisión de diseño (ver AGENTS.md, Regla 1).
---

# Proponer una decisión de diseño

No escribas código de la decisión hasta que un integrante la apruebe.

1. **Problema.** Qué requisito de la letra (F/R) motiva la decisión, en una o dos líneas.
2. **Requisitos que afectan a esta pieza.** Todos los F y R de `requirements.md` que la van a tocar, también los que se implementan más adelante.
3. **Criterio del equipo.** Qué dice `criteria.md` sobre esta área, citado. Si no dice nada, preguntale al equipo qué piensa, terminá tu respuesta y esperá. No propongas opciones sin ese criterio. Cuando respondan, transcribí su respuesta en `criteria.md` con sus palabras, sin agregar nada tuyo.
4. **Opciones.** Revisa `patterns.md` para ver los patrones del curso. Dos o tres alternativas reales que soporten esos requisitos sin tener que reemplazarse después, y que no vayan más allá de la letra.
5. **Impacto en calidad.** Para cada opción, una tabla con las 9 características de ISO/IEC 25010:2023 (Adecuación funcional, Eficiencia de desempeño, Compatibilidad, Capacidad de interacción, Fiabilidad, Seguridad, Mantenibilidad, Flexibilidad, Protección) con `+`, `−` o `=` y una línea de justificación. Ninguna fila vacía.
6. **Trade-off.** Qué atributo se sacrifica a cambio de cuál.
7. **Qué se implementa ahora y qué después.** Qué parte se construye en esta tarea y cómo la solución ya deja lugar para el resto.
8. **Recomendación** y por qué, a partir del criterio del equipo. Si se aparta de él, decilo y justificalo.
9. **Pregunta** explícitamente cuál opción eligen y termina tu respuesta. No continúes.

Cuando el equipo apruebe: si es una decisión de arquitectura del programa, usa `/adr` para registrarla antes de implementar. Si es de herramientas o de forma de trabajo, anotala en "Cómo trabajamos" de AGENTS.md. Si resultó ser un detalle de implementación, no se registra.
