// Importa ApiError para tipar los fallos al cargar o paginar listados.
import { ApiError } from '../api/errors.js';
// Importa HttpClient para realizar las peticiones GET paginadas hacia el backend.
import { HttpClient } from '../api/httpClient.js';

// Contrato esperado para una página de resultados devuelta por el backend.
export interface PaginatedResponse<T> {
  // Elementos correspondientes a la página consultada
  items: T[];
  // Número de página actual devuelto por el servidor
  page: number;
  // Cantidad de elementos solicitados/devueltos por página
  size: number;
  // Total general de elementos disponibles para el criterio actual
  total: number;
  // Indica si existe al menos una página posterior disponible
  hasNext: boolean;
}

// Estados posibles de la lista en el cliente para controlar spinners, vacíos, datos y errores.
export type ListStatus =
  | 'idle'         // Estado inicial antes de solicitar la primera página
  | 'loading'      // Cargando la primera página o aplicando un filtro nuevo
  | 'loadingMore'  // Cargando páginas adicionales manteniendo los datos actuales
  | 'empty'        // Primera página resuelta con 0 elementos
  | 'success'      // Datos cargados correctamente
  | 'error';       // Ocurrió un error al consultar la primera o siguiente página

// Store genérico <T> que centraliza paginación incremental, filtros, estados y bloqueo de duplicados.
export class PaginatedListStore<T> {
  // Colección acumulada de elementos cargados hasta el momento
  private items: T[] = [];
  // Página actual cargada (inicia en 1)
  private page = 1;
  // Tamaño de página fijo para este store
  private readonly size: number;
  // Total reportado por el backend
  private total = 0;
  // Indica si hay más páginas por pedir
  private hasNext = false;
  // Estado actual del ciclo de carga de la lista
  private status: ListStatus = 'idle';
  // Último error ocurrido en loadFirstPage o loadNextPage
  private error: ApiError | null = null;
  // Texto de búsqueda/filtro activo enviado como parámetro "q"
  private filterQuery = '';
  // Bandera anti-concurrencia para evitar peticiones duplicadas simultáneas
  private inFlight = false;

  constructor(
    // Instancia de HttpClient configurada (baseUrl, auth, timeout)
    private readonly client: HttpClient,
    // Ruta del recurso paginado (ej. "/items" o "/tasks")
    private readonly endpoint: string,
    // Cantidad de ítems por página por defecto
    size = 10
  ) {
    this.size = size;
  }

  // Retorna el estado actual del store para leerlo en vistas, controladores o pruebas unitarias.
  getState() {
    return {
      items: this.items,
      page: this.page,
      size: this.size,
      total: this.total,
      hasNext: this.hasNext,
      status: this.status,
      error: this.error,
      filterQuery: this.filterQuery,
    };
  }

  // Carga la página 1 (reinicia búsqueda/paginación) aplicando un filtro opcional.
  async loadFirstPage(filterQuery = this.filterQuery): Promise<void> {
    // Si ya hay una petición en curso, ignora llamadas duplicadas/concurrentes
    if (this.inFlight) return;
    this.inFlight = true;

    // Actualiza filtro y reinicia marcador de página y estado de carga inicial
    this.filterQuery = filterQuery;
    this.page = 1;
    this.status = 'loading';
    this.error = null;

    try {
      // Solicita la primera página pasando "q" solo si no está vacío
      const res = await this.client.request<PaginatedResponse<T>>(this.endpoint, {
        query: { page: 1, size: this.size, q: this.filterQuery || undefined },
      });

      // Reemplaza la lista actual con los resultados de la primera página
      this.items = res.items;
      this.page = res.page;
      this.total = res.total;
      this.hasNext = res.hasNext;

      // Si no llegaron elementos en la primera página, marca "empty"; de lo contrario, "success"
      this.status = res.items.length === 0 ? 'empty' : 'success';
    } catch (err) {
      // Guarda el error tipado y pasa el estado a "error"
      this.error = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0, 'Error cargando datos');
      this.status = 'error';
    } finally {
      // Libera siempre el bloqueo de petición en curso al terminar (éxito o error)
      this.inFlight = false;
    }
  }

  // Solicita y concatena la siguiente página solo si existe y no hay otra petición en curso.
  async loadNextPage(): Promise<void> {
    // Evita llamadas simultáneas o pedir más páginas cuando ya no hay siguiente (hasNext === false)
    if (this.inFlight || !this.hasNext) return;
    this.inFlight = true;

    const nextPage = this.page + 1;
    this.status = 'loadingMore';
    this.error = null;

    try {
      // Pide la siguiente página manteniendo el mismo tamaño y filtro activo
      const res = await this.client.request<PaginatedResponse<T>>(this.endpoint, {
        query: { page: nextPage, size: this.size, q: this.filterQuery || undefined },
      });

      // Concatena los nuevos elementos a los ya cargados en lugar de sobrescribirlos
      this.items = [...this.items, ...res.items];
      this.page = res.page;
      this.total = res.total;
      this.hasNext = res.hasNext;
      this.status = 'success';
    } catch (err) {
      // Mantiene this.items intactos para no perder lo ya visto y permitir reintentar loadNextPage()
      this.error = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0, 'Error cargando más datos');
      this.status = 'error';
    } finally {
      // Libera el bloqueo de concurrencia
      this.inFlight = false;
    }
  }
}