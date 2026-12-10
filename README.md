# Integración de Endpoints REST y Manejo de Estados/Errores en Cliente

Entregable de integración cliente-servidor en TypeScript y Node.js con manejo centralizado de errores HTTP (`4xx`/`5xx`), red y timeouts, gestión de sesión con token `Bearer`, paginación con control de estados y pruebas unitarias con Vitest.

## Estructura del Proyecto

- `docs/api-contracts.md`: Especificación de endpoints (`/auth/login`, `/items`), payloads, estados y tabla de errores.
- `src/api/errors.ts`: Definición de `ApiErrorCode`, clase `ApiError` y mapeo de estados HTTP mediante `mapHttpError`.
- `src/api/httpClient.ts`: Cliente HTTP (`HttpClient`) con `baseUrl`, `AbortController` para `timeoutMs`, cabecera `Authorization: Bearer`, manejo de respuestas vacías/JSON inválido y callback `onUnauthorized` (`401`).
- `src/services/authService.ts`: Almacén de autenticación (`AuthStore`) con estados (`idle`, `authenticating`, `authenticated`, `unauthenticated`), `login`, `logout` y `getToken`.
- `src/state/paginatedListStore.ts`: Almacén paginado genérico (`PaginatedListStore<T>`) con estados (`idle`, `loading`, `loadingMore`, `empty`, `success`, `error`), filtros (`q`), bloqueo de llamadas concurrentes (`inFlight`) y conservación de ítems previos ante errores al paginar.
- `src/index.ts`: Punto de entrada que instancia `AuthStore`, `apiClient` (`HttpClient`) y la fábrica `createItemsStore()`.
- `tests/apiIntegration.test.ts`: Suite de pruebas con Vitest cubriendo autenticación, `401`, `422`, paginación, duplicados, `503` con reintento y fallos de red.

## Requisitos Previos

- Node.js (versión con soporte nativo para `fetch` y `Response`) y `npm`.

## Instalación y Ejecución

1. Instalar dependencias:

   ```bash
   npm install
