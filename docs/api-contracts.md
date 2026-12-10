# Contratos de API — Integración Cliente REST

**Base URL:** `process.env.API_BASE_URL` (ej. `https://api.giantucchi.local`)

## 1. Autenticación (`POST /auth/login`)
- **Auth:** Pública.
- **Body:** `{ "email": "string", "password": "string" }`
- **Response `200`:** `{ "accessToken": "string", "user": { "id": "string", "email": "string", "name": "string" } }`
- **Errores:** `400`/`422` validación, `401` credenciales inválidas, `429` límite de peticiones, `5xx` error de servidor.

## 2. Listado Paginado (`GET /items`)
- **Auth:** `Authorization: Bearer <accessToken>`
- **Query Params:** `page` (default `1`), `size` (default `10`), `q` (opcional)
- **Response `200`:** `{ "items": [], "page": 1, "size": 10, "total": 0, "hasNext": false }`
- **Errores:** `401` sesión expirada, `403` sin permisos, `404` no encontrado, `5xx` error de servidor.
