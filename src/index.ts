import { HttpClient } from './api/httpClient.js';
import { AuthStore } from './services/authService.js';
import { PaginatedListStore } from './state/paginatedListStore.js';

const auth = new AuthStore();

export const apiClient = new HttpClient({
  baseUrl: process.env.API_BASE_URL ?? 'https://api.giantucchi.local',
  getToken: auth.getToken,
  onUnauthorized: auth.logout,
});

export function createItemsStore() {
  return new PaginatedListStore<{ id: number; title: string }>(apiClient, '/items', 10);
}

console.log('Cliente REST inicializado. Estado de sesión:', auth.getState().status);
