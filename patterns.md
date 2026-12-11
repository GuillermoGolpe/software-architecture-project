# Patrones

## Estilos de arquitectura

- **Monolito:** una sola unidad desplegable con módulos muy acoplados que corren en un mismo proceso.
- **Monolito modular:** una sola unidad desplegable organizada en módulos por dominio, con interfaces internas y bajo acoplamiento.
- **Layered:** el sistema se divide en capas técnicas (presentación, negocio, datos) que solo se comunican con la adyacente.
- **Pipeline:** el procesamiento pasa por una cadena de filtros independientes conectados por pipes.
- **Microkernel:** un núcleo mínimo al que se le agregan funcionalidades como plug-ins.
- **Shared Data:** varios sistemas o componentes se integran a través de una base de datos que no pertenece a ninguno.
- **Service-based:** pocos servicios de dominio grandes, desplegados por separado, que suelen compartir la base de datos.
- **Event-driven:** componentes que se comunican de forma asíncrona publicando eventos y reaccionando a ellos.
- **Space-based:** datos replicados en memoria entre unidades de procesamiento para escalar a cargas muy altas.
- **SOA:** servicios de negocio reutilizables que se integran por contratos, normalmente a través de un bus (ESB).
- **Microservicios:** servicios chicos, desplegables por separado, cada uno con su propia base de datos.

## Patrones

- **Hexagonal (puertos y adaptadores):** el dominio queda en el centro y se conecta con lo externo solo a través de interfaces y adaptadores.
- **Publicador-suscriptor:** los productores publican mensajes en un canal y los consumidores suscriptos los reciben sin conocerse entre sí.
- **Orquestación:** un componente central coordina el orden y la lógica de los pasos de un flujo.
- **Coreografía:** no hay coordinador; cada participante reacciona a los eventos de los demás.
- **Pipes and filters:** un procesamiento dividido en pasos independientes y reemplazables, conectados en secuencia.
- **MVC:** separa modelo, vista y controlador para que cambiar uno no afecte a los otros.
- **CQRS:** separa el modelo que escribe (comandos) del que lee (consultas).
- **Event sourcing:** se guardan los cambios como eventos inmutables y el estado actual se deriva de ellos.
- **Event Forwarding:** evita perder mensajes con colas persistentes, envío sincrónico al broker y confirmación del consumidor después de procesar.
- **Circuit breaker:** deja de llamar a un servicio que está fallando y vuelve a probar después de un tiempo.
- **Sidecar:** las tareas operativas (logs, métricas, seguridad) corren en un componente al lado de cada servicio.
- **Service mesh:** la red de sidecars de todos los servicios, administrada en conjunto.
- **Broker-Domain:** un único broker de mensajes para todos los dominios.
- **Domain-Broker:** un broker de mensajes por dominio.
- **Redundancia activa (hot spare):** varios nodos procesan las mismas entradas en paralelo, con el estado sincronizado.
- **Redundancia pasiva (warm spare):** el nodo activo envía actualizaciones de estado periódicas a los de reserva.
- **Repuesto en frío (cold spare):** el repuesto queda fuera de servicio hasta que hace falta reemplazar al que falló.
- **Triple Modular Redundancy:** tres componentes hacen lo mismo y se vota el resultado.
- **Process Pairs:** un proceso guarda checkpoints para que su par retome desde ahí si falla.
- **Forward Error Recovery:** ante un error, el sistema avanza hacia un estado válido en lugar de volver atrás.
