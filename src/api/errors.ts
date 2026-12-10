export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT_ERROR'
  | 'INVALID_RESPONSE';

export class ApiError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    public readonly status: number,
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
    public readonly retryable: boolean = false
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function mapHttpError(status: number, body: unknown): ApiError {
  const payload = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const serverMsg = typeof payload.message === 'string' ? payload.message : undefined;
  const fieldErrors =
    typeof payload.errors === 'object' && payload.errors !== null
      ? (payload.errors as Record<string, string[]>)
      : undefined;

  if (status === 400 || status === 422) {
    return new ApiError(
      'VALIDATION_ERROR',
      status,
      serverMsg ?? 'Los datos enviados no son válidos.',
      fieldErrors,
      false
    );
  }
  if (status === 401) {
    return new ApiError('UNAUTHORIZED', 401, serverMsg ?? 'Sesión expirada o no autorizada.', undefined, false);
  }
  if (status === 403) {
    return new ApiError('FORBIDDEN', 403, serverMsg ?? 'No tienes permisos para realizar esta acción.', undefined, false);
  }
  if (status === 404) {
    return new ApiError('NOT_FOUND', 404, serverMsg ?? 'El recurso solicitado no existe.', undefined, false);
  }
  if (status === 429) {
    return new ApiError(
      'RATE_LIMITED',
      429,
      serverMsg ?? 'Demasiadas peticiones. Intenta nuevamente en unos segundos.',
      undefined,
      true
    );
  }
  if (status >= 500 && status <= 599) {
    return new ApiError(
      'SERVER_ERROR',
      status,
      serverMsg ?? 'Error interno del servidor. Intenta nuevamente.',
      undefined,
      true
    );
  }
  return new ApiError('SERVER_ERROR', status, serverMsg ?? `Error HTTP inesperado (${status}).`, undefined, false);
}
