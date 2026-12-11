---
name: stage
description: Iniciar una etapa del proyecto creando plan.md en la raíz a partir de plans/template.md, o cerrarla moviendo plan.md a plans/. Usar cuando el equipo quiere empezar o dar por terminada una etapa de stages.md.
---

# Iniciar o cerrar una etapa

## Iniciar

1. Verificá que no exista `plan.md` en la raíz de la rama. Si existe, la etapa anterior de esa rama no se cerró: avisá y no sigas.
2. Preguntá qué etapa se inicia, según "Líneas de trabajo" de `stages.md`, y leé su objetivo, requisitos y decisiones previas.
3. Revisá en `criteria.md` las áreas que toca la etapa. Si alguna está vacía, hacele al equipo las preguntas guía de esa área, esperá la respuesta y transcribila con sus palabras.
4. Copiá `plans/template.md` a `plan.md` y completá objetivo, requisitos, criterio y decisiones con lo anterior.
5. Proponé las tareas, en orden y chicas, pensadas para que los tres puedan trabajar en paralelo sin pisarse. Cada una tiene un responsable, que eligen los integrantes. Mostrá el plan y esperá a que un integrante lo apruebe o lo cambie. El plan es del equipo: no lo des por aprobado.

## Cerrar

1. Verificá "Terminada cuando" en `plan.md`. Si falta algo, decí qué y no cierres.
2. Completá "Notas de cierre" con el equipo: qué cambió respecto al plan, qué quedó pendiente y qué aprendieron. Lo pendiente va también a `TODO.md`.
3. Marcá en `stages.md` los requisitos cumplidos y actualizá "Etapas en curso": sacá la que se cierra y sumá la siguiente de su línea, si el equipo ya la inicia.
4. Mové `plan.md` a `plans/stage-N-short-name.md` (por ejemplo `plans/stage-0-base.md`).
5. Mostrá los cambios y esperá la confirmación de un integrante antes de commitear.
