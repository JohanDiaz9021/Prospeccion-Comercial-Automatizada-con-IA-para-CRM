import { Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { ApiResult, Dashboard, Draft, Page } from '../prospeccion-ia.models';
import { AVISOS_BORRADOR, ESTADOS_BORRADOR, hoyColombia, numero, partesFecha, textoError } from '../prospeccion-ia.textos';

interface Confirmacion {
  titulo: string;
  texto: string;
  boton: string;
  icono: string;
  destructivo: boolean;
  conMotivo: boolean;
}

/**
 * Bandeja de borradores (tarea 5.1 en el CRM): el único paso humano de Prospección IA. Revisar, editar (versión
 * nueva), redactar de nuevo, descartar con motivo y aprobar; al aprobar el correo entra a la cola de envío con su turno.
 */
const BandejaFiltro = { MAXIMO: 500 };

@Component({
  selector: 'app-pia-bandeja',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './pia-bandeja.component.html',
})
export class PiaBandejaComponent implements OnInit {
  private readonly api = inject(ProspeccionIaApiService);

  /** Acción Editar del menú: aprobar, editar, descartar y redactar de nuevo. */
  @Input() puedeAprobar = true;
  @Output() irAPanel = new EventEmitter<void>();

  /** Resumen del mes en curso, arriba de la lista: lo esencial del Panel sin salir de Correos por Aprobar. */
  readonly resumen = signal<Dashboard | null>(null);

  @ViewChild('drawer', { static: true }) drawerRef!: ElementRef<HTMLDialogElement>;
  @ViewChild('dialogo', { static: true }) dialogoRef!: ElementRef<HTMLDialogElement>;

  readonly estados = ESTADOS_BORRADOR;
  readonly numero = numero;
  readonly partesFecha = partesFecha;

  estado = '1';
  filtroContacto = '';
  filtroCargo = '';
  filtroEmpresa = '';
  filtroFecha = '';
  readonly pagina = signal<Page<Draft> | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<{ tipo: string; titulo: string; texto: string } | null>(null);

  // ---------- Revisión (drawer) ----------
  readonly borrador = signal<Draft | null>(null);
  readonly avisoDrawer = signal<{ tipo: string; titulo: string; texto: string } | null>(null);
  readonly ocupado = signal<string | null>(null);
  editando = false;
  asunto = '';
  cuerpo = '';
  hayCambios = false;
  /** Lo que el PM le pide a Gemini para la próxima versión (otro producto, algo más que ofrecer). */
  indicaciones = '';

  // ---------- Confirmation Dialog ----------
  readonly confirmacion = signal<Confirmacion | null>(null);
  motivo = '';
  motivoInvalido = false;
  private resolver: ((valor: string | null) => void) | null = null;

  ngOnInit(): void {
    this.cargar(0);
  }

  private cargarResumen(): void {
    const hoy = hoyColombia();
    this.api.get<Dashboard>('dashboard', { from: `${hoy.slice(0, 8)}01`, to: hoy }).subscribe((res) => {
      // Si el resumen no carga, la lista funciona igual: solo no se muestra la franja.
      this.resumen.set(res.ok && res.data ? res.data : null);
    });
  }

  cargar(numeroPagina: number): void {
    // Al cambiar de página o de filtro, lo marcado deja de verse: se desmarca para no aprobar algo que no está a la vista.
    this.seleccion.set(new Set());
    this.error.set(null);
    this.cargando.set(true);
    this.cargarResumen();
    // Contacto, empresa y fecha se filtran aquí (el servicio solo filtra por estado): se traen hasta 500 y se pagina aquí.
    const local = this.hayFiltrosLocales();
    const params = local ? { status: this.estado, page: 0, size: BandejaFiltro.MAXIMO } : { status: this.estado, page: numeroPagina, size: 20 };
    this.api.get<Page<Draft>>('drafts', params).subscribe((res) => {
      this.cargando.set(false);
      if (!res.ok || !res.data) {
        this.pagina.set(null);
        this.error.set(textoError(res));
        return;
      }
      if (!local) {
        this.pagina.set(res.data);
        return;
      }
      const todos = res.data.content.filter((d) => this.cumpleFiltros(d));
      const desde = numeroPagina * 20;
      this.pagina.set({ content: todos.slice(desde, desde + 20), totalElements: todos.length, number: numeroPagina, size: 20,
        first: numeroPagina === 0, last: desde + 20 >= todos.length });
    });
  }

  /** Se carga solo al cambiar un filtro; al escribir, espera a que deje de teclear. */
  private espera?: ReturnType<typeof setTimeout>;
  alCambiarFiltro(escribiendo = false): void {
    clearTimeout(this.espera);
    this.espera = setTimeout(() => this.cargar(0), escribiendo ? 300 : 0);
  }

  private hayFiltrosLocales(): boolean {
    return !!(this.filtroContacto.trim() || this.filtroCargo.trim() || this.filtroEmpresa.trim() || this.filtroFecha);
  }

  private cumpleFiltros(d: Draft): boolean {
    const norm = (t: string | null | undefined) => (t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (this.filtroContacto.trim() && !norm(d.contactName).includes(norm(this.filtroContacto.trim()))) { return false; }
    if (this.filtroCargo.trim() && !norm(d.contactTitle).includes(norm(this.filtroCargo.trim()))) { return false; }
    if (this.filtroEmpresa.trim() && !norm(d.organizationName).includes(norm(this.filtroEmpresa.trim()))) { return false; }
    if (this.filtroFecha) {
      const dia = (d.createdDate ?? '').slice(0, 10);
      const [desde, hasta] = this.rangoFecha();
      if (!dia || dia < desde || dia > hasta) { return false; }
    }
    return true;
  }

  /** Rango (aaaa-mm-dd) de la opción de fecha elegida, en hora de Colombia. */
  private rangoFecha(): [string, string] {
    const hoy = hoyColombia();
    const dia = (base: string, mas: number) => {
      const f = new Date(`${base}T12:00:00Z`);
      f.setUTCDate(f.getUTCDate() + mas);
      return f.toISOString().slice(0, 10);
    };
    switch (this.filtroFecha) {
      case 'hoy': return [hoy, hoy];
      case 'ayer': return [dia(hoy, -1), dia(hoy, -1)];
      case '7': return [dia(hoy, -6), hoy];
      case '30': return [dia(hoy, -29), hoy];
      case 'mes': return [`${hoy.slice(0, 8)}01`, hoy];
      case 'mesPasado': {
        const fin = dia(`${hoy.slice(0, 8)}01`, -1);
        return [`${fin.slice(0, 8)}01`, fin];
      }
      default: return ['0000-00-00', '9999-99-99'];
    }
  }

  limpiarFiltros(): void {
    this.estado = '1';
    this.filtroContacto = '';
    this.filtroCargo = '';
    this.filtroEmpresa = '';
    this.filtroFecha = '';
    this.cargar(0);
  }

  contacto(d: Draft): string {
    return [d.contactName, d.contactTitle].filter(Boolean).join(' · ') || `Contacto ${d.pmLeafletContactId}`;
  }

  textoAviso(codigo: string): string {
    return AVISOS_BORRADOR[codigo] ?? codigo;
  }

  rango(p: Page<Draft>): string {
    const desde = p.number * p.size + 1;
    return `${desde}–${desde + p.content.length - 1} de ${numero(p.totalElements)}`;
  }

  // ---------- Revisión ----------

  abrir(id: number): void {
    this.borrador.set(null);
    this.indicaciones = '';
    this.avisoDrawer.set(null);
    this.editando = false;
    this.hayCambios = false;
    this.drawerRef.nativeElement.showModal();
    this.api.get<Draft>(`drafts/${id}`).subscribe((res) => {
      if (!res.ok || !res.data) {
        this.avisoDrawer.set({ tipo: 'error', titulo: 'No se Pudo Abrir', texto: textoError(res) });
        return;
      }
      this.mostrar(res.data);
    });
  }

  private mostrar(d: Draft): void {
    this.borrador.set(d);
    this.asunto = d.subject;
    this.cuerpo = d.body;
    this.hayCambios = false;
  }

  async cerrarDrawer(): Promise<void> {
    if (this.hayCambios) {
      const ok = await this.confirmar({ titulo: '¿Salir sin Guardar?', texto: 'Hay cambios en el borrador que no se han guardado.',
        boton: 'Salir sin Guardar', icono: 'logout', destructivo: true, conMotivo: false });
      if (ok === null) {
        return;
      }
    }
    this.hayCambios = false;
    this.drawerRef.nativeElement.close();
  }

  /** Esc en el drawer: lo mismo que Cancelar (pide confirmación si hay cambios). */
  alCancelarDrawer(evento: Event): void {
    evento.preventDefault();
    this.cerrarDrawer();
  }

  editar(): void {
    this.editando = true;
  }

  descartarEdicion(): void {
    const d = this.borrador();
    if (d) {
      this.asunto = d.subject;
      this.cuerpo = d.body;
    }
    this.editando = false;
    this.hayCambios = false;
  }

  /** Editor de texto normal: lo que escribe la persona se guarda como HTML sin que lo vea. */
  alEscribir(editor: HTMLElement): void {
    this.cuerpo = editor.textContent?.trim() ? editor.innerHTML : '';
    this.hayCambios = true;
  }

  formato(orden: 'bold' | 'insertUnorderedList'): void {
    document.execCommand(orden);
  }

  /** Al pegar entra solo el texto, sin los estilos del lugar de donde se copió. */
  alPegar(evento: ClipboardEvent): void {
    evento.preventDefault();
    document.execCommand('insertText', false, evento.clipboardData?.getData('text/plain') ?? '');
  }

  guardar(): void {
    const d = this.borrador();
    if (!d || !this.asunto.trim() || !this.cuerpo.trim()) {
      this.avisoDrawer.set({ tipo: 'error', titulo: 'Faltan Datos', texto: 'El asunto y el cuerpo no pueden quedar vacíos.' });
      return;
    }
    this.ejecutar('guardar', this.api.put<Draft>(`drafts/${d.id}`, { subject: this.asunto.trim(), body: this.cuerpo, version: d.version }),
      (nuevo) => {
        this.editando = false;
        this.mostrar(nuevo);
        this.avisoDrawer.set({ tipo: 'success', titulo: 'Versión Guardada',
          texto: `Se guardó como la versión ${nuevo.version}.` });
        this.cargar(this.pagina()?.number ?? 0);
      });
  }

  redactarDeNuevo(): void {
    const d = this.borrador();
    if (!d) {
      return;
    }
    const indicaciones = this.indicaciones.trim();
    this.ejecutar('redactar', this.api.post<Draft>(`drafts/contacts/${d.pmLeafletContactId}/generate`,
      indicaciones ? { instructions: indicaciones } : {}), (nuevo) => {
      this.mostrar(nuevo);
      this.indicaciones = '';
      this.avisoDrawer.set({ tipo: 'success', titulo: 'Nueva Versión',
        texto: indicaciones ? 'Gemini redactó una versión nueva con sus cambios.'
          : 'Gemini redactó una versión nueva.' });
      this.cargar(this.pagina()?.number ?? 0);
    });
  }

  // ---------- Aprobar varios ----------

  /** IDs marcados en la página actual. Solo se marcan borradores por revisar y con correo. */
  readonly seleccion = signal<Set<number>>(new Set());
  /** "3 de 10" mientras se aprueban. */
  readonly progreso = signal('');

  sePuedeAprobar(d: Draft): boolean {
    return d.statusCode === '1' && !!d.contactEmail && this.puedeAprobar;
  }

  aprobables(p: Page<Draft>): Draft[] {
    return p.content.filter((d) => this.sePuedeAprobar(d));
  }

  todosSeleccionados(p: Page<Draft>): boolean {
    const lista = this.aprobables(p);
    return lista.length > 0 && lista.every((d) => this.seleccion().has(d.id));
  }

  alternar(id: number): void {
    const s = new Set(this.seleccion());
    if (s.has(id)) {
      s.delete(id);
    } else {
      s.add(id);
    }
    this.seleccion.set(s);
  }

  seleccionarTodos(p: Page<Draft>, marcar: boolean): void {
    this.seleccion.set(marcar ? new Set(this.aprobables(p).map((d) => d.id)) : new Set());
  }

  /**
   * Aprueba uno por uno con el mismo servicio de "Aprobar" (cada uno pasa sus validaciones y toma su turno en la cola).
   * Si uno falla, sigue con los demás y al final dice cuántos no se pudieron.
   */
  async aprobarSeleccionados(): Promise<void> {
    const ids = [...this.seleccion()];
    if (!ids.length) {
      return;
    }
    const ok = await this.confirmar({ titulo: `¿Aprobar y Enviar ${ids.length} Correos?`,
      texto: 'Entran a la cola de envío y salen en su turno, dentro del horario de la Ley 2300.',
      boton: 'Aprobar', icono: 'send', destructivo: false, conMotivo: false });
    if (ok === null) {
      return;
    }
    this.aviso.set(null);
    this.ocupado.set('aprobarVarios');
    let aprobados = 0;
    const fallidos: string[] = [];
    for (const [i, id] of ids.entries()) {
      this.progreso.set(`${i + 1} de ${ids.length}`);
      const res = await firstValueFrom(this.api.post<Draft>(`drafts/${id}/approve`));
      if (res.ok) {
        aprobados++;
      } else {
        const d = this.pagina()?.content.find((x) => x.id === id);
        fallidos.push(`${d ? this.contacto(d) : 'Borrador ' + id}: ${textoError(res)}`);
      }
    }
    this.ocupado.set(null);
    this.progreso.set('');
    this.seleccion.set(new Set());
    this.aviso.set(fallidos.length
      ? { tipo: 'warning', titulo: `Se Aprobaron ${aprobados} de ${ids.length}`, texto: 'No se pudieron: ' + fallidos.join(' · ') }
      : { tipo: 'success', titulo: `Se Aprobaron ${aprobados} Correos`, texto: 'Están en la cola de envío.' });
    this.cargar(this.pagina()?.number ?? 0);
  }

  async aprobar(): Promise<void> {
    const d = this.borrador();
    if (!d) {
      return;
    }
    const ok = await this.confirmar({ titulo: '¿Aprobar y Enviar?',
      texto: `El correo a ${d.contactEmail ?? 'este contacto'} entra a la cola de envío y sale en su turno, dentro del horario de la Ley 2300.`,
      boton: 'Aprobar', icono: 'send', destructivo: false, conMotivo: false });
    if (ok === null) {
      return;
    }
    this.ejecutar('aprobar', this.api.post<Draft>(`drafts/${d.id}/approve`), (aprobado) => {
      this.mostrar(aprobado);
      // Con turno, la tarjeta "En la Cola de Envío" del drawer ya lo dice.
      if (!aprobado.scheduledAt) {
        this.avisoDrawer.set({ tipo: 'success', titulo: 'Aprobado', texto: 'Está en la cola de envío.' });
      }
      this.cargar(this.pagina()?.number ?? 0);
    });
  }

  async descartar(): Promise<void> {
    const d = this.borrador();
    if (!d) {
      return;
    }
    const motivo = await this.confirmar({ titulo: '¿Descartar el Borrador?',
      texto: 'Al contacto no se le escribe. El motivo ayuda a mejorar el perfil de interés y el mensaje base.',
      boton: 'Descartar', icono: 'delete', destructivo: true, conMotivo: true });
    if (motivo === null) {
      return;
    }
    this.ejecutar('descartar', this.api.post<Draft>(`drafts/${d.id}/discard`, { reason: motivo }), (descartado) => {
      this.mostrar(descartado);
      this.avisoDrawer.set({ tipo: 'success', titulo: 'Descartado', texto: 'Queda en la bandeja con su motivo.' });
      this.cargar(this.pagina()?.number ?? 0);
    });
  }

  private ejecutar(accion: string, peticion: ReturnType<ProspeccionIaApiService['post']>, alTerminar: (d: Draft) => void): void {
    this.avisoDrawer.set(null);
    this.ocupado.set(accion);
    peticion.subscribe((res: ApiResult<unknown>) => {
      this.ocupado.set(null);
      if (!res.ok || !res.data) {
        this.avisoDrawer.set({ tipo: 'error', titulo: 'No se Pudo Completar', texto: textoError(res) });
        return;
      }
      alTerminar(res.data as Draft);
    });
  }

  // ---------- Confirmation Dialog ----------

  private confirmar(c: Confirmacion): Promise<string | null> {
    this.motivo = '';
    this.motivoInvalido = false;
    this.confirmacion.set(c);
    this.dialogoRef.nativeElement.showModal();
    return new Promise((resolver) => { this.resolver = resolver; });
  }

  aceptarDialogo(): void {
    const c = this.confirmacion();
    if (c?.conMotivo && !this.motivo.trim()) {
      this.motivoInvalido = true;
      return;
    }
    this.cerrarDialogo(c?.conMotivo ? this.motivo.trim() : '');
  }

  cerrarDialogo(valor: string | null): void {
    this.dialogoRef.nativeElement.close();
    this.resolver?.(valor);
    this.resolver = null;
  }

  alCancelarDialogo(evento: Event): void {
    evento.preventDefault();
    this.cerrarDialogo(null);
  }
}
