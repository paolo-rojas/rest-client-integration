// Importa la clase de error tipada y el mapeador de códigos de estado HTTP hacia ApiError.
import { ApiError, mapHttpError } from './errors.js';

// Configuración inicial requerida o soportada al instanciar HttpClient.
export interface HttpClientConfig {
  // URL base del API (ej. "https://api.giantucchi.local")
  baseUrl: string;
  // Tiempo máximo de espera por petición en milisegundos antes de abortar
  timeoutMs?: number;
  // Función fetch inyectable (útil para pruebas unitarias con mocks sin tocar la red real)
  fetchFn?: typeof fetch;
  // Callback que devuelve el token actual de sesión o null si no está autenticado
  getToken: () => string | null;
  // Callback opcional disparado cuando el servidor responde 401 (ej. cerrar sesión)
  onUnauthorized?: () => void;
}

// Opciones aceptadas por el método genérico request().
export interface RequestOptions {
  // Verbo HTTP; por defecto se asume 'GET'
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  // Parámetros de consulta (?page=1&q=...) ignorando valores undefined o vacíos
  query?: Record<string, string | number | boolean | undefined>;
  // Cuerpo de la petición a serializar en JSON (para POST, PUT, etc.)
  body?: unknown;
  // Encabezados adicionales o sobrescrituras por petición
  headers?: Record<string, string>;
}

// Cliente HTTP centralizado encargado de armar URLs, adjuntar auth, controlar timeouts y normalizar fallos.
export class HttpClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly getToken: () => string | null;
  private readonly onUnauthorized?: () => void;

  constructor(config: HttpClientConfig) {
    // Elimina barras finales sobrantes en baseUrl para evitar dobles barras ("//") al concatenar rutas
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    // Usa 8000 ms (8 segundos) como límite de tiempo por defecto si no se especifica otro
    this.timeoutMs = config.timeoutMs ?? 8000;
    // Usa el fetch global de Node si no se pasa un mock (como en Vitest)
    this.fetchFn = config.fetchFn ?? fetch;
    this.getToken = config.getToken;
    this.onUnauthorized = config.onUnauthorized;
  }

  // Ejecuta una petición HTTP tipada con respuesta esperada de tipo <T>.
  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    // Construye la URL final combinando baseUrl, path y query params válidos
    const url = this.buildUrl(path, options.query);

    // AbortController permite cancelar la petición si tarda más de timeoutMs
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    // Prepara encabezados base; los headers propios de la petición pueden sobrescribirlos
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...options.headers,
    };

    // Si hay un token activo disponible, adjunta el encabezado estándar Bearer
    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    // Solo declara Content-Type JSON cuando se envía un cuerpo de petición
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    let response: Response;
    try {
      // Dispara la petición HTTP enlazada a controller.signal para soportar cancelación por timeout
      response = await this.fetchFn(url, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      // Limpia el temporizador ante cualquier error inmediato
      clearTimeout(timer);
      // Si el error proviene de controller.abort(), fue un timeout controlado
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiError('TIMEOUT_ERROR', 0, 'La petición excedió el tiempo de espera.', undefined, true);
      }
      // Cualquier otro fallo en fetch (sin internet, DNS, servidor caído) se reporta como error de red
      throw new ApiError('NETWORK_ERROR', 0, 'Error de conexión con el servidor.', undefined, true);
    } finally {
      // Garantiza limpiar el timer tanto si fetch resolvió como si lanzó error
      clearTimeout(timer);
    }

    // Lee el cuerpo como texto primero para manejar respuestas vacías (ej. 204 o '') o JSON inválido
    const text = await response.text();
    let data: unknown = null;
    if (text.length > 0) {
      try {
        // Intenta parsear el cuerpo como JSON
        data = JSON.parse(text);
      } catch {
        // Si el estatus fue exitoso (2xx) pero el cuerpo no es JSON válido, lanza INVALID_RESPONSE
        if (response.ok) {
          throw new ApiError('INVALID_RESPONSE', response.status, 'Respuesta JSON malformada del servidor.');
        }
        // Si la respuesta ya venía con error HTTP y texto no-JSON, data queda en null y mapHttpError usará el status
      }
    }

    // Si el código HTTP está fuera del rango 200-299 (!response.ok)
    if (!response.ok) {
      // Ante 401, notifica al gestor de sesión (ej. auth.logout) antes de lanzar el ApiError
      if (response.status === 401 && this.onUnauthorized) {
        this.onUnauthorized();
      }
      // Convierte el estatus y el cuerpo en una instancia tipada de ApiError
      throw mapHttpError(response.status, data);
    }

    // Devuelve los datos parseados tipados como T
    return data as T;
  }

  // Une baseUrl + path y agrega únicamente los parámetros de consulta definidos y no vacíos.
  private buildUrl(path: string, query?: Record<string, string | number | boolean | undefined>): string {
    // Asegura que path empiece con "/" para construir la URL correctamente
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${normalizedPath}`);

    if (query) {
      for (const [key, value] of Object.entries(query)) {
        // Omite parámetros undefined o cadenas vacías para no ensuciar la query string
        if (value !== undefined && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }

    return url.toString();
  }
}