// Contexto de permisos que gtc-crm-root guarda en sessionStorage. Igual que en mf-cotizaciones.
export const SECURITY_CONTEXT_VERSION = 1;
export const SECURITY_CONTEXT_STORAGE_KEY = 'gtc_crm_security_context_v1';
export const SECURITY_CONTEXT_UPDATED_EVENT = 'gtc-crm-security-context-updated';

export interface SecurityMenuItem {
  label: string;
  icon: string;
  routerLink?: string;
  submenu?: boolean;
  subMenuItems?: SecurityMenuItem[];
  assignmentId?: number;
}

export interface SecurityPermission {
  assignmentId: number;
  action: string;
  allowed: boolean;
}

export interface CrmSecurityContext {
  version: number;
  userId: string;
  moduleId: string;
  menuItems: SecurityMenuItem[];
  permissions: SecurityPermission[];
  superAdmin?: boolean;
  loadedAt: number;
}

export type SecurityContextStatus = 'pending' | 'loaded' | 'missing' | 'invalid';
