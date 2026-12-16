import { Injectable } from '@angular/core';

/**
 * Reemplazo local del SecurityContextService de mf-cotizaciones. Sin menú del CRM no hay ítem para la ruta, así que
 * la pantalla muestra todos los botones y el backend decide (igual que con el MF abierto solo).
 */
@Injectable({ providedIn: 'root' })
export class SecurityContextService {
  findItemByRoute(_route: string): undefined {
    return undefined;
  }

  can(_route: string, _action: string): boolean {
    return true;
  }
}
