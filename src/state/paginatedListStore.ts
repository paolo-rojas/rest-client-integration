import { ApiError } from '../api/errors.js';
import { HttpClient } from '../api/httpClient.js';

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  size: number;
  total: number;
  hasNext: boolean;
}

export type ListStatus = 'idle' | 'loading' | 'loadingMore' | 'empty' | 'success' | 'error';

export class PaginatedListStore<T> {
  private items: T[] = [];
  private page = 1;
  private readonly size: number;
  private total = 0;
  private hasNext = false;
  private status: ListStatus = 'idle';
  private error: ApiError | null = null;
  private filterQuery = '';
  private inFlight = false;

  constructor(
    private readonly client: HttpClient,
    private readonly endpoint: string,
    size = 10
  ) {
    this.size = size;
  }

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

  async loadFirstPage(filterQuery = this.filterQuery): Promise<void> {
    if (this.inFlight) return;
    this.inFlight = true;
    this.filterQuery = filterQuery;
    this.page = 1;
    this.status = 'loading';
    this.error = null;

    try {
      const res = await this.client.request<PaginatedResponse<T>>(this.endpoint, {
        query: { page: 1, size: this.size, q: this.filterQuery || undefined },
      });
      this.items = res.items;
      this.page = res.page;
      this.total = res.total;
      this.hasNext = res.hasNext;
      this.status = res.items.length === 0 ? 'empty' : 'success';
    } catch (err) {
      this.error = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0, 'Error cargando datos');
      this.status = 'error';
    } finally {
      this.inFlight = false;
    }
  }

  async loadNextPage(): Promise<void> {
    if (this.inFlight || !this.hasNext) return;
    this.inFlight = true;
    const nextPage = this.page + 1;
    this.status = 'loadingMore';
    this.error = null;

    try {
      const res = await this.client.request<PaginatedResponse<T>>(this.endpoint, {
        query: { page: nextPage, size: this.size, q: this.filterQuery || undefined },
      });
      this.items = [...this.items, ...res.items];
      this.page = res.page;
      this.total = res.total;
      this.hasNext = res.hasNext;
      this.status = 'success';
    } catch (err) {
      this.error = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0, 'Error cargando más datos');
      this.status = 'error';
    } finally {
      this.inFlight = false;
    }
  }
}
