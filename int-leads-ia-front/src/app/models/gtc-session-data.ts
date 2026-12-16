/** Sesión que gtc-crm-root guarda cifrada en sessionStorage ('gtcprojectSession'). Igual que en mf-cotizaciones. */
export interface GtcSessionData {
    userId: number;
    providerId?: any;
    username: string;
    language?: string;
    token: string;
}
