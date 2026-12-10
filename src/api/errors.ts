// Catálogo cerrado de códigos de error normalizados que maneja el cliente REST.
// Permite que la UI y los servicios reaccionen a errores semánticos sin depender de mensajes crudos del backend.
export type ApiErrorCode =
  | 'VALIDATION_ERROR'   // Datos inválidos enviados al servidor (400 / 422)
  | 'UNAUTHORIZED'       // Token ausente, inválido o expirado (401)
  | 'FORBIDDEN'          // Usuario autenticado pero sin permisos suficientes (403)
  | 'NOT_FOUND'          // Recurso o endpoint inexistente (404)
  | 'RATE_LIMITED'       // Demasiadas peticiones en poco tiempo (429)
  | 'SERVER_ERROR'       // Fallo interno del servidor (5xx) u otro estado HTTP inesperado
  | 'NETWORK_ERROR'      // Sin conexión o caída de red antes de obtener respuesta HTTP
  | 'TIMEOUT_ERROR'      // La petición superó el tiempo máximo de espera configurado
  | 'INVALID_RESPONSE';  // Respuesta 2xx con cuerpo JSON malformado/no parseable

// Error personalizado de dominio que extiende Error nativo de JavaScript/TypeScript.
// Estandariza cómo se propaga cualquier fallo de red, HTTP o validación hacia los stores y vistas.
export class ApiError extends Error {
  constructor(
    // Código semántico interno del error (facilita switch/if o mapeo visual)
    public readonly code: ApiErrorCode,
    // Código de estado HTTP (0 cuando el fallo ocurre en red o timeout antes de recibir respuesta)
    public readonly status: number,
    // Mensaje legible para mostrar o registrar en logs
    message: string,
    // Errores de validación agrupados por campo (ej. { email: ["Formato inválido"] })
    public readonly fieldErrors?: Record<string, string[]>,
    // Indica si conviene ofrecer o ejecutar un reintento automático/manual
    public readonly retryable: boolean = false
  ) {
    // Inicializa la clase base Error con el mensaje principal
    super(message);
    // Establece explícitamente el nombre de la clase para depuración e instanceof/logs
    this.name = 'ApiError';
  }
}

// Traduce un código de estado HTTP y un cuerpo de respuesta desconocido hacia una instancia de ApiError.
export function mapHttpError(status: number, body: unknown): ApiError {
  // Asegura trabajar con un objeto plano de forma segura aunque body sea null, primitivo o undefined
  const payload = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  // Extrae un mensaje descriptivo del backend solo si viene como string
  const serverMsg = typeof payload.message === 'string' ? payload.message : undefined;

  // Extrae el diccionario de errores por campo si viene como objeto no nulo
  const fieldErrors =
    typeof payload.errors === 'object' && payload.errors !== null
      ? (payload.errors as Record<string, string[]>)
      : undefined;

  // 400 (Bad Request) y 422 (Unprocessable Entity): errores de validación de entrada; no reintentables tal cual
  if (status === 400 || status === 422) {
    return new ApiError(
      'VALIDATION_ERROR',
      status,
      serverMsg ?? 'Los datos enviados no son válidos.',
      fieldErrors,
      false
    );
  }

  // 401 (Unauthorized): sesión no válida o vencida; no se reintenta automáticamente sin reautenticar
  if (status === 401) {
    return new ApiError('UNAUTHORIZED', 401, serverMsg ?? 'Sesión expirada o no autorizada.', undefined, false);
  }

  // 403 (Forbidden): sin permisos para el recurso; reintentar con los mismos datos no resolverá el permiso
  if (status === 403) {
    return new ApiError('FORBIDDEN', 403, serverMsg ?? 'No tienes permisos para realizar esta acción.', undefined, false);
  }

  // 404 (Not Found): recurso no encontrado
  if (status === 404) {
    return new ApiError('NOT_FOUND', 404, serverMsg ?? 'El recurso solicitado no existe.', undefined, false);
  }

  // 429 (Too Many Requests): límite de tasa alcanzado; sí es reintentable tras esperar
  if (status === 429) {
    return new ApiError(
      'RATE_LIMITED',
      429,
      serverMsg ?? 'Demasiadas peticiones. Intenta nuevamente en unos segundos.',
      undefined,
      true
    );
  }

  // Rango 500–599: fallos del lado del servidor; suelen ser transitorios y reintentables
  if (status >= 500 && status <= 599) {
    return new ApiError(
      'SERVER_ERROR',
      status,
      serverMsg ?? 'Error interno del servidor. Intenta nuevamente.',
      undefined,
      true
    );
  }

  // Respaldo para cualquier otro código HTTP no contemplado arriba (por ejemplo 409, 415, etc.)
  return new ApiError('SERVER_ERROR', status, serverMsg ?? `Error HTTP inesperado (${status}).`, undefined, false);
}