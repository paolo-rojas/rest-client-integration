// Importa ApiError para tipar y propagar errores de autenticación de forma consistente.
import { ApiError } from '../api/errors.js';
// Importa HttpClient para enviar la petición de inicio de sesión contra el backend.
import { HttpClient } from '../api/httpClient.js';

// Estados posibles del ciclo de vida de autenticación en el cliente.
export type AuthStatus =
  | 'idle'             // Estado inicial antes de intentar iniciar sesión
  | 'authenticating'   // Petición de login en curso
  | 'authenticated'    // Sesión activa con token válido en memoria
  | 'unauthenticated'; // Sin sesión activa (login fallido, cierre manual o 401)

// Estructura esperada cuando el endpoint de login responde correctamente (200 OK).
export interface LoginResponse {
  // Token de acceso (ej. JWT) que luego se enviará en "Authorization: Bearer <token>"
  accessToken: string;
  // Datos básicos del usuario autenticado
  user: { id: string; email: string; name: string };
}

// Almacén (store) encargado de gestionar el estado de sesión, el token y el flujo de login/logout.
export class AuthStore {
  // Token almacenado en memoria; empieza en null hasta autenticarse
  private token: string | null = null;
  // Estado actual de autenticación
  private status: AuthStatus = 'idle';
  // Último error ocurrido durante el inicio de sesión (si hubo)
  private error: ApiError | null = null;

  // Devuelve una instantánea del estado actual de autenticación para consultar desde la UI o tests.
  getState() {
    return {
      token: this.token,
      status: this.status,
      error: this.error,
    };
  }

  // Función flecha pública para entregar el token actual a HttpClient.getToken().
  // Al ser arrow function, conserva el contexto "this" de la instancia aunque se pase como callback.
  getToken = (): string | null => this.token;

  // Limpia el token en memoria y marca la sesión como no autenticada.
  // También sirve como callback onUnauthorized para HttpClient ante un 401.
  logout = (): void => {
    this.token = null;
    this.status = 'unauthenticated';
  };

  // Envía credenciales a POST /auth/login, actualiza el estado de sesión y guarda el token si tiene éxito.
  async login(client: HttpClient, email: string, password: string): Promise<LoginResponse> {
    // Indica que la autenticación está en progreso y limpia errores previos
    this.status = 'authenticating';
    this.error = null;

    try {
      // Realiza la petición POST a /auth/login con email y password
      const res = await client.request<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });

      // Guarda el token recibido y marca la sesión como autenticada
      this.token = res.accessToken;
      this.status = 'authenticated';
      return res;
    } catch (err) {
      // Si falla el login, asegura que no quede ningún token residual y marca unauthenticated
      this.token = null;
      this.status = 'unauthenticated';

      // Conserva el ApiError si ya viene tipado o envuelve fallos inesperados como NETWORK_ERROR
      this.error = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0, 'Error al autenticar');

      // Re-lanza el error para que el llamador (formulario, vista o test) sepa que falló
      throw this.error;
    }
  }
}