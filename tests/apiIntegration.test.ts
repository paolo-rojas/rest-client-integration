// Funciones de Vitest para estructurar suites (describe), casos de prueba (it), aserciones (expect) y mocks (vi).
import { describe, expect, it, vi } from 'vitest';
// Importa ApiError para verificar instancias y propiedades de error.
import { ApiError } from '../src/api/errors.js';
// Importa HttpClient para probar peticiones HTTP simuladas con fetchFn.
import { HttpClient } from '../src/api/httpClient.js';
// Importa AuthStore para probar login, estado de sesión y logout automático ante 401.
import { AuthStore } from '../src/services/authService.js';
// Importa PaginatedListStore para probar paginación, filtros, vacíos, duplicados y errores.
import { PaginatedListStore } from '../src/state/paginatedListStore.js';

// Helper que construye una instancia real de Response con estado HTTP y cuerpo serializado en JSON.
function mockResponse(status: number, body: unknown): Response {
  return new Response(body === null ? '' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Suite principal de pruebas unitarias/de integración del cliente REST.
describe('Integración REST: Auth, Paginación y Errores 4xx/5xx', () => {
  // Caso 1: flujo feliz de login + envío automático del token en peticiones posteriores.
  it('autentica usuario, guarda token y lo envía en Authorization Bearer', async () => {
    // Mockea dos respuestas secuenciales: primero login (200 con token) y luego listado (200 con ítems)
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

    // Conecta AuthStore y HttpClient tal como en producción
    const auth = new AuthStore();
    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: auth.getToken,
      onUnauthorized: auth.logout,
    });

    // Inicia sesión y comprueba que el estado pasa a "authenticated"
    await auth.login(client, 'dev@giantucchi.com', '123456');
    expect(auth.getState().status).toBe('authenticated');

    // Carga la primera página de /tasks y verifica que la segunda llamada incluya el Bearer token
    const store = new PaginatedListStore<{ id: number; title: string }>(client, '/tasks', 10);
    await store.loadFirstPage();

    const secondCallHeaders = fetchMock.mock.calls[1][1]?.headers as Record<string, string>;
    expect(secondCallHeaders['Authorization']).toBe('Bearer jwt-token-123');
    expect(store.getState().status).toBe('success');
  });

  // Caso 2: expiración o rechazo de sesión (401) limpia el token y marca sesión no autenticada.
  it('cierra sesión automáticamente cuando recibe 401 Unauthorized', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(mockResponse(401, { message: 'Token expirado' }));

    const auth = new AuthStore();
    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: () => 'expired-token',
      onUnauthorized: auth.logout,
    });

    // Espera que client.request rechace con ApiError UNAUTHORIZED (401)
    await expect(client.request('/tasks')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      status: 401,
    });

    // Verifica que onUnauthorized (auth.logout) haya limpiado estado y token
    expect(auth.getState().status).toBe('unauthenticated');
    expect(auth.getToken()).toBeNull();
  });

  // Caso 3: respuesta 422 expone errores de validación por campo y marca retryable: false.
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

  // Caso 4: cubre estado "empty", prevención de llamadas duplicadas, paginación y límite en última página.
  it('maneja lista vacía, paginación incremental, última página y bloqueo de llamadas duplicadas', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      // 1ra llamada: búsqueda sin resultados ("empty")
      .mockResolvedValueOnce(mockResponse(200, { items: [], page: 1, size: 2, total: 0, hasNext: false }))
      // 2da llamada: primera página con 2 elementos y hasNext: true
      .mockResolvedValueOnce(
        mockResponse(200, { items: [{ id: 1 }, { id: 2 }], page: 1, size: 2, total: 3, hasNext: true })
      )
      // 3ra llamada: segunda y última página con 1 elemento y hasNext: false
      .mockResolvedValueOnce(mockResponse(200, { items: [{ id: 3 }], page: 2, size: 2, total: 3, hasNext: false }));

    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: () => 'valid-token',
    });

    const store = new PaginatedListStore<{ id: number }>(client, '/items', 2);

    // Lista vacía al filtrar por algo inexistente
    await store.loadFirstPage('inexistente');
    expect(store.getState().status).toBe('empty');

    // Dispara dos loadFirstPage simultáneos: solo debe ejecutarse 1 petición (total acumulado: 2 llamadas)
    await Promise.all([store.loadFirstPage(''), store.loadFirstPage('')]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.getState().items).toHaveLength(2);

    // Carga la siguiente página y concatena el ítem 3; ahora hasNext es false
    await store.loadNextPage();
    expect(store.getState().items).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(store.getState().hasNext).toBe(false);

    // Al estar en la última página (hasNext === false), loadNextPage no debe hacer nuevas peticiones
    await store.loadNextPage();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  // Caso 5: ante error 503 al paginar, conserva ítems cargados previamente y permite reintentar con éxito.
  it('conserva ítems previos si falla con 503 al cargar siguiente página y permite reintentar', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      // Página 1 exitosa
      .mockResolvedValueOnce(mockResponse(200, { items: [{ id: 1 }], page: 1, size: 1, total: 2, hasNext: true }))
      // Intento de página 2 falla con 503 Service Unavailable
      .mockResolvedValueOnce(mockResponse(503, { message: 'Servicio no disponible' }))
      // Reintento de página 2 tiene éxito
      .mockResolvedValueOnce(mockResponse(200, { items: [{ id: 2 }], page: 2, size: 1, total: 2, hasNext: false }));

    const client = new HttpClient({
      baseUrl: 'https://api.giantucchi.local',
      fetchFn: fetchMock,
      getToken: () => 'valid-token',
    });

    const store = new PaginatedListStore<{ id: number }>(client, '/items', 1);
    await store.loadFirstPage();

    // Falla al pedir página 2: pasa a "error" reintentable, pero conserva [{ id: 1 }]
    await store.loadNextPage();
    expect(store.getState().status).toBe('error');
    expect(store.getState().error).toBeInstanceOf(ApiError);
    expect(store.getState().error?.retryable).toBe(true);
    expect(store.getState().items).toEqual([{ id: 1 }]);

    // Reintenta loadNextPage(): recupera el ítem 2 y vuelve a "success"
    await store.loadNextPage();
    expect(store.getState().status).toBe('success');
    expect(store.getState().items).toEqual([{ id: 1 }, { id: 2 }]);
  });

  // Caso 6: si fetch rechaza por caída de red, lanza ApiError NETWORK_ERROR reintentable sin colgarse.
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