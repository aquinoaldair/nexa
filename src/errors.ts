// Errores "esperados" de nexa: el CLI los muestra limpios (✗ mensaje), sin stack trace.
// Cualquier otro tipo de error se considera un bug de nexa y sí muestra el stack.

export class NexaError extends Error {}

// La configuración está mal escrita o es incoherente.
export class ConfigError extends NexaError {}

// Un agente de IA no se pudo ejecutar (no instalado, timeout, etc.).
export class AgentError extends NexaError {}
