/**
 * Sesión del CRM para el micro-front (copia del AuthService de mf-cotizaciones).
 *
 * Dentro del CRM, gtc-crm-root deja la sesión cifrada en sessionStorage y de ahí sale el token de cada llamada.
 * En la app suelta (4400) no hay sesión: getToken() devuelve null y el mini front (tools/mini-front/servidor.py)
 * agrega el token de prueba.
 */
import { Injectable } from '@angular/core';
import * as CryptoJS from 'crypto-js';
import { environment } from 'src/environments/environment';
import { GtcSessionData } from '../models/gtc-session-data';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly encryptionKey = environment.keyEcriptFront;

  public getSessionInfo(): GtcSessionData | null {
    const encryptedSession = sessionStorage.getItem('gtcprojectSession');

    if (!encryptedSession) {
      // Normal en la app suelta (sin CRM): no se registra como error.
      return null;
    }

    try {
      const decryptedJson = CryptoJS.AES.decrypt(
        encryptedSession,
        this.encryptionKey
      ).toString(CryptoJS.enc.Utf8);

      if (!decryptedJson) {
        console.error('[AuthService] getSessionInfo: La desencriptacion resulto vacia. Verifica la clave.');
        return null;
      }

      return JSON.parse(decryptedJson) as GtcSessionData;
    } catch (error) {
      console.error('[AuthService] getSessionInfo: Error al parsear la sesion desencriptada.', error);
      return null;
    }
  }

  public validateSession(): void {
    const sessionInfo = this.getSessionInfo();
    if (!sessionInfo?.token) {
      console.error('[AuthService] validateSession: Sesion invalida o token ausente.');
      throw new Error('Sesion de GTC no valida.');
    }
  }

  public getToken(): string | null {
    return this.getSessionInfo()?.token ?? null;
  }
}
