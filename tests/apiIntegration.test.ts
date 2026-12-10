import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/errors.js';
import { HttpClient } from '../src/api/httpClient.js';
import { AuthStore } from '../src/services/authService.js';
import { PaginatedListStore } from '../src/state/paginatedListStore.js';

function mockResponse(status: number, body: unknown): Response {
  return new Response(body === null ? '' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Integración REST: Auth, Paginación y Errores 4xx/5xx', () => {
  it('autentica usuario, guarda token y lo envía en Authorization Bearer', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        mockResponse(200, {
          accessToken: 'jwt-token-123',
          user: { id: 'u1', email: 'dev@giantucchi.com', name: 'Leonardo' },
        })
      )
      .mockResolvedValueOnce(
        mockResponse(200, { items: [{ id: 1, title: 'Tarea 1' }], page: 1, size: 10, total: 1, hasNext: false })
      );

    const auth = new AuthStore();
    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: auth.getToken,
      onUnauthorized: auth.logout,
    });

    await auth.login(client, 'dev@giantucchi.com', '123456');
    expect(auth.getState().status).toBe('authenticated');

    const store = new PaginatedListStore<{ id: number; title: string }>(client, '/tasks', 10);
    await store.loadFirstPage();

    const secondCallHeaders = fetchMock.mock.calls[1][1]?.headers as Record<string, string>;
    expect(secondCallHeaders['Authorization']).toBe('Bearer jwt-token-123');
    expect(store.getState().status).toBe('success');
  });

  it('cierra sesión automáticamente cuando recibe 401 Unauthorized', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(mockResponse(401, { message: 'Token expirado' }));

    const auth = new AuthStore();
    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: () => 'expired-token',
      onUnauthorized: auth.logout,
    });

    await expect(client.request('/tasks')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      status: 401,
    });
    expect(auth.getState().status).toBe('unauthenticated');
    expect(auth.getToken()).toBeNull();
  });

  it('mapea errores de validación 422 con detalles por campo', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      mockResponse(422, {
        message: 'Error de validación',
        errors: { email: ['Formato inválido'] },
      })
    );

    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: () => null,
    });

    await expect(client.request('/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 422,
      fieldErrors: { email: ['Formato inválido'] },
      retryable: false,
    });
  });

  it('maneja lista vacía, paginación incremental, última página y bloqueo de llamadas duplicadas', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(mockResponse(200, { items: [], page: 1, size: 2, total: 0, hasNext: false }))
      .mockResolvedValueOnce(
        mockResponse(200, { items: [{ id: 1 }, { id: 2 }], page: 1, size: 2, total: 3, hasNext: true })
      )
      .mockResolvedValueOnce(mockResponse(200, { items: [{ id: 3 }], page: 2, size: 2, total: 3, hasNext: false }));

    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: () => 'valid-token',
    });

    const store = new PaginatedListStore<{ id: number }>(client, '/items', 2);

    await store.loadFirstPage('inexistente');
    expect(store.getState().status).toBe('empty');

    await Promise.all([store.loadFirstPage(''), store.loadFirstPage('')]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.getState().items).toHaveLength(2);

    await store.loadNextPage();
    expect(store.getState().items).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(store.getState().hasNext).toBe(false);

    await store.loadNextPage();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('conserva ítems previos si falla con 503 al cargar siguiente página y permite reintentar', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(mockResponse(200, { items: [{ id: 1 }], page: 1, size: 1, total: 2, hasNext: true }))
      .mockResolvedValueOnce(mockResponse(503, { message: 'Servicio no disponible' }))
      .mockResolvedValueOnce(mockResponse(200, { items: [{ id: 2 }], page: 2, size: 1, total: 2, hasNext: false }));

    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: () => 'valid-token',
    });

    const store = new PaginatedListStore<{ id: number }>(client, '/items', 1);
    await store.loadFirstPage();

    await store.loadNextPage();
    expect(store.getState().status).toBe('error');
    expect(store.getState().error).toBeInstanceOf(ApiError);
    expect(store.getState().error?.retryable).toBe(true);
    expect(store.getState().items).toEqual([{ id: 1 }]);

    await store.loadNextPage();
    expect(store.getState().status).toBe('success');
    expect(store.getState().items).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it('captura fallo de red sin colgarse', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: () => null,
    });

    await expect(client.request('/health')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      retryable: true,
    });
  });
});
