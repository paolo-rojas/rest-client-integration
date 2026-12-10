// Importa el cliente HTTP base encargado de ejecutar peticiones, timeouts y mapeo de errores.
import { HttpClient } from './api/httpClient.js';
// Importa el almacén de autenticación que gestiona el token y el estado de sesión.
import { AuthStore } from './services/authService.js';
// Importa el almacén genérico para manejar listados paginados y sus estados.
import { PaginatedListStore } from './state/paginatedListStore.js';

// Crea la instancia única del store de autenticación para la sesión de la aplicación.
const auth = new AuthStore();

// Exporta el cliente HTTP configurado con:
// - baseUrl tomada de la variable de entorno API_BASE_URL o una URL por defecto si no está definida
// - getToken para adjuntar automáticamente el header Bearer en cada petición
// - onUnauthorized enlazado a auth.logout para cerrar sesión ante respuestas 401
export const apiClient = new HttpClient({
  baseUrl: process.env.API_BASE_URL ?? 'https://api.giantucchi.local',
  getToken: auth.getToken,
  onUnauthorized: auth.logout,
});

// Fábrica que crea un store paginado tipado para elementos { id, title } apuntando a "/items" con tamaño 10.
export function createItemsStore() {
  return new PaginatedListStore<{ id: number; title: string }>(apiClient, '/items', 10);
}

// Mensaje de arranque para confirmar la inicialización del cliente y el estado inicial de sesión.
console.log('Cliente REST inicializado. Estado de sesión:', auth.getState().status);