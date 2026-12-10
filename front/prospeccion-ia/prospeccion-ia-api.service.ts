import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { environment } from 'src/environments/environment';
import { AuthService } from 'src/app/services/auth.service';
import { ApiResult } from './prospeccion-ia.models';

interface GeneralResponse<T> {
  success?: boolean;
  messageKey?: string;
  detail?: string;
  data?: T;
}

/**
 * Cliente de msa-prospeccion por el gateway (environment.APIProspeccion). Nunca lanza: cada llamada termina en un
 * ApiResult con ok o el motivo, para que la pantalla muestre el error en una Alert.
 */
@Injectable({ providedIn: 'root' })
export class ProspeccionIaApiService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  /**
   * Un 403 al consultar (acción Abrir del menú) significa que la persona no puede ver el módulo: la pantalla muestra el
   * Error Screen de "Sin permisos" y no el contenido (estándar ES-GS-004 v5, estado 8).
   */
  readonly sinPermiso = signal(false);

  get<T>(path: string, params?: Record<string, string | number | null | undefined>): Observable<ApiResult<T>> {
    return this.call(this.http.get<GeneralResponse<T>>(this.url(path), { headers: this.headers(), params: this.params(params) }))
      .pipe(tap((res) => {
        if (!res.ok && res.status === 403) {
          this.sinPermiso.set(true);
        }
      }));
  }

  post<T>(path: string, body: unknown = {}): Observable<ApiResult<T>> {
    const headers = this.headers();
    // Solo para depurar. El token se enmascara: no lo pegue completo en ningún lado.
    console.log('[PIA] POST', this.url(path),
      '\nCuerpo:', JSON.parse(JSON.stringify(body)),
      '\nHeaders:', Object.fromEntries(headers.keys().map((k) => [
        k, k.toLowerCase() === 'authorization' ? 'Bearer ***' + (headers.get(k) ?? '').slice(-6) : headers.get(k)])),
      '\nTiene token:', Boolean(headers.get('Authorization')));
    return this.call(this.http.post<GeneralResponse<T>>(this.url(path), body, { headers }));
  }

  put<T>(path: string, body: unknown): Observable<ApiResult<T>> {
    return this.call(this.http.put<GeneralResponse<T>>(this.url(path), body, { headers: this.headers() }));
  }

  patch<T>(path: string, body: unknown): Observable<ApiResult<T>> {
    return this.call(this.http.patch<GeneralResponse<T>>(this.url(path), body, { headers: this.headers() }));
  }

  private url(path: string): string {
    return environment.APIProspeccion + path.replace(/^\//, '');
  }

  private headers(): HttpHeaders {
    const token = this.auth.getToken();
    return token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : new HttpHeaders();
  }

  private params(values?: Record<string, string | number | null | undefined>): HttpParams {
    let params = new HttpParams();
    Object.entries(values ?? {}).forEach(([key, value]) => {
      if (value !== null && value !== undefined && value !== '') {
        params = params.set(key, String(value));
      }
    });
    return params;
  }

  private call<T>(request: Observable<GeneralResponse<T>>): Observable<ApiResult<T>> {
    return request.pipe(
      map((body) => ({
        ok: body?.success !== false,
        status: 200,
        data: body?.data,
        messageKey: body?.messageKey,
        detail: body?.detail,
      })),
      catchError((error: HttpErrorResponse) => of({
        ok: false,
        status: error.status,
        messageKey: error.error?.messageKey,
        detail: error.error?.detail,
      })),
    );
  }
}
