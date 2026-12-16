/**
 * Permisos del usuario según el menú del CRM (copia del SecurityContextService de mf-cotizaciones).
 *
 * Dentro del CRM, gtc-crm-root deja el contexto en sessionStorage y la pantalla muestra solo los botones permitidos.
 * En la app suelta (4400) no hay contexto: findItemByRoute() devuelve undefined, la pantalla muestra todos los
 * botones y el backend decide.
 */
import { computed, Injectable, OnDestroy, signal } from '@angular/core';
import {
  CrmSecurityContext,
  SecurityContextStatus,
  SecurityMenuItem,
  SecurityPermission,
  SECURITY_CONTEXT_STORAGE_KEY,
  SECURITY_CONTEXT_UPDATED_EVENT,
  SECURITY_CONTEXT_VERSION,
} from '../interface/security-context.interface';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class SecurityContextService implements OnDestroy {
  private readonly context = signal<CrmSecurityContext | null>(null);
  private readonly permissions = signal<Map<number, Map<string, boolean>>>(new Map());
  private readonly superAdmin = signal<boolean>(false);
  private readonly contextStatus = signal<SecurityContextStatus>('pending');
  private readonly contextUpdatedListener = () => this.hydrate();

  readonly status = computed(() => this.contextStatus());
  readonly loaded = computed(() => this.contextStatus() === 'loaded');

  constructor(private readonly authService: AuthService) {
    this.hydrate();
    globalThis.addEventListener(SECURITY_CONTEXT_UPDATED_EVENT, this.contextUpdatedListener);
  }

  ngOnDestroy(): void {
    globalThis.removeEventListener(SECURITY_CONTEXT_UPDATED_EVENT, this.contextUpdatedListener);
  }

  can(route: string, action: string): boolean {
    if (!this.loaded()) {
      return false;
    }

    // Superadmin (ROLE_SUPERADMIN en el JWT): el permission-service ya entrega todo permitido.
    if (this.superAdmin()) {
      return true;
    }

    const assignmentId = this.findItemByRoute(route)?.assignmentId;
    if (assignmentId == null) {
      return false;
    }

    return this.permissions().get(assignmentId)?.get(action) === true;
  }

  findItemByRoute(route: string): SecurityMenuItem | undefined {
    const normalizedRoute = this.normalizeRoute(route);
    const items = this.flatten(this.context()?.menuItems ?? []);
    const exactItem = items.find(
      (item) => this.normalizeRoute(item.routerLink) === normalizedRoute
    );
    if (exactItem) {
      return exactItem;
    }

    return items
      .filter((item) => {
        const itemRoute = this.normalizeRoute(item.routerLink);
        return itemRoute !== '' && normalizedRoute.startsWith(itemRoute + '/');
      })
      .sort(
        (first, second) =>
          this.normalizeRoute(second.routerLink).length -
          this.normalizeRoute(first.routerLink).length
      )[0];
  }

  isSuperAdmin(): boolean {
    return this.superAdmin();
  }

  refresh(): void {
    this.hydrate();
  }

  private hydrate(): void {
    const rawContext = sessionStorage.getItem(SECURITY_CONTEXT_STORAGE_KEY);
    if (!rawContext) {
      this.setUnavailable('missing');
      return;
    }

    try {
      const context = JSON.parse(rawContext) as CrmSecurityContext;
      const session = this.authService.getSessionInfo();

      if (
        context?.version !== SECURITY_CONTEXT_VERSION ||
        !session?.userId ||
        context.userId !== String(session.userId) ||
        !context.moduleId ||
        !Array.isArray(context.menuItems) ||
        !Array.isArray(context.permissions)
      ) {
        this.setUnavailable('invalid');
        return;
      }

      this.context.set(context);
      this.permissions.set(this.indexPermissions(context.permissions));
      this.superAdmin.set(context.superAdmin === true);
      this.contextStatus.set('loaded');
    } catch {
      this.setUnavailable('invalid');
    }
  }

  private indexPermissions(
    permissions: SecurityPermission[]
  ): Map<number, Map<string, boolean>> {
    const result = new Map<number, Map<string, boolean>>();

    for (const permission of permissions) {
      const assignmentId = Number(permission?.assignmentId);
      const action = typeof permission?.action === 'string' ? permission.action.trim() : '';
      if (!Number.isFinite(assignmentId) || !action || typeof permission?.allowed !== 'boolean') {
        continue;
      }

      const actions = result.get(assignmentId) ?? new Map<string, boolean>();
      actions.set(action, permission.allowed);
      result.set(assignmentId, actions);
    }

    return result;
  }

  private flatten(items: SecurityMenuItem[]): SecurityMenuItem[] {
    return items.flatMap((item) => [
      item,
      ...this.flatten(item.subMenuItems ?? []),
    ]);
  }

  private normalizeRoute(route?: string): string {
    if (!route) {
      return '';
    }

    const [withoutHash] = route.split('#');
    const [path] = withoutHash.split('?');
    return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  }

  private setUnavailable(status: Exclude<SecurityContextStatus, 'loaded'>): void {
    this.context.set(null);
    this.permissions.set(new Map());
    this.superAdmin.set(false);
    this.contextStatus.set(status);
  }
}
