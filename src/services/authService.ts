import { ApiError } from '../api/errors.js';
import { HttpClient } from '../api/httpClient.js';

export type AuthStatus = 'idle' | 'authenticating' | 'authenticated' | 'unauthenticated';

export interface LoginResponse {
  accessToken: string;
  user: { id: string; email: string; name: string };
}

export class AuthStore {
  private token: string | null = null;
  private status: AuthStatus = 'idle';
  private error: ApiError | null = null;

  getState() {
    return {
      token: this.token,
      status: this.status,
      error: this.error,
    };
  }

  getToken = (): string | null => this.token;

  logout = (): void => {
    this.token = null;
    this.status = 'unauthenticated';
  };

  async login(client: HttpClient, email: string, password: string): Promise<LoginResponse> {
    this.status = 'authenticating';
    this.error = null;
    try {
      const res = await client.request<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      this.token = res.accessToken;
      this.status = 'authenticated';
      return res;
    } catch (err) {
      this.token = null;
      this.status = 'unauthenticated';
      this.error = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0, 'Error al autenticar');
      throw this.error;
    }
  }
}
