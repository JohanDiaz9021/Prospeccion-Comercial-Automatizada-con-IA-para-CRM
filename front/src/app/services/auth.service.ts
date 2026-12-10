import { Injectable } from '@angular/core';

/**
 * Reemplazo local del AuthService de mf-cotizaciones. No hay sesión del CRM: devuelve null y el mini front
 * (tools/mini-front/servidor.py) agrega el token de prueba a cada llamada.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  getToken(): string | null {
    return null;
  }
}
