---
name: adr
description: Crear un ADR nuevo en adr/ a partir de la plantilla, con el siguiente número libre, y actualizar el índice. Usar cuando el equipo aprobó una decisión de arquitectura del programa (no de herramientas ni de forma de trabajo).
---

# Registrar una decisión (ADR)

1. Mirá `adr/README.md` y usá el siguiente número libre. Si al hacer el PR hay conflicto porque otro ADR ya tomó ese número, renombralo al siguiente libre (archivo, título y fila del índice) y seguí.
2. Copiá `adr/0000-template.md` a `adr/NNNN-short-title.md` (nombre de archivo en inglés, en minúsculas y con guiones; el contenido, en español).
3. Completá todas las secciones con lo que se discutió:
   - **Equipo:** los integrantes presentes en la decisión, como `N - Nombre y Apellido`.
   - **Fuerzas:** requisitos (F/R), restricciones y costos. Listá los requisitos relacionados.
   - **Decisión:** en voz activa ("Nosotros haremos ...").
   - **Justificación:** el **por qué**, no el cómo, con la tabla ISO de la propuesta aprobada.
   - **Consecuencias:** líneas "Se adoptó por" y "Se adoptó a pesar de", incluyendo riesgos, deuda, requisitos futuros de la letra que ya contempla y lo que se implementa más adelante.
   - **Opción rechazada:** una sección por cada alternativa descartada, con su motivo.
   - **Material de referencia:** capítulo del libro, clase del curso o documentación usada.
4. Estado: `Propuesta`. Solo un integrante lo pasa a `Aceptada`.
5. Si reemplaza a un ADR anterior, cambiá el estado del viejo a `Reemplazada por ADR-NNNN`. Fuera de eso, en un ADR aceptado solo se corrige lo que no cambia la decisión, a pedido de un integrante (ver "Correcciones a un ADR aceptado" en `AGENTS.md`).
6. Agregá la fila del ADR (número, decisión, estado) al índice de `adr/README.md`. Si el estado cambia después, actualizalo en esa fila.
7. Mostrale el ADR al usuario y pedile que lo revise o que corra el subagente `adr-reviewer`.
