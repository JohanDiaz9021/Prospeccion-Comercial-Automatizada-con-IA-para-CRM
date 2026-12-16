import {
  AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges,
  ViewChild, inject, signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { Page, SearchFilters, SearchPreview, SearchResultRow, SearchRun, UnlockResult } from '../prospeccion-ia.models';
import {
  CARGOS_COMUNES, CLASES_BUSQUEDA, PAISES_APOLLO, ESTADOS_BUSQUEDA, FRECUENCIAS, NIVELES_APOLLO, RESULTADOS_BUSQUEDA, TAMANOS_APOLLO, numero, partesFecha,
  textoError,
} from '../prospeccion-ia.textos';
import { PiaFieldInfoComponent } from './pia-field-info.component';
import { PiaMultiSelectComponent } from './pia-multi-select.component';
import { SECTORES_APOLLO, nombreSectorEs, sinTildes, traducirSectores } from './sectores-apollo';

interface Aviso {
  tipo: 'error' | 'success' | 'info' | 'warning';
  titulo: string;
  texto: string;
}

interface Confirmacion {
  titulo: string;
  texto: string;
  boton: string;
  icono: string;
}

/** Notificación flotante y temporal (Toast del estándar): confirma una acción puntual. */
interface Toast {
  tipo: 'success' | 'info' | 'warning' | 'error';
  titulo: string;
  texto: string;
}

/** Un pedazo de texto, marcado si es lo que buscó la persona. */
export interface ParteTexto {
  texto: string;
  marcado: boolean;
}

/**
 * Buscar en el CRM (tareas 3.2 y 3.3): la persona elige cargos, sectores y ciudad (los filtros son lo principal) y, si
 * quiere, pide ayuda a la IA con una frase en el chat del asistente. La búsqueda trae a las personas de Apollo sin gastar
 * créditos y quedan "Por Decidir": la persona elige a quién desbloquear (consigue el correo, crea el contacto y deja el
 * borrador en Correos por Aprobar, y eso sí gasta créditos) o la descarta. Con "Repetir" queda como campaña diaria o semanal.
 */
@Component({
  selector: 'app-pia-busqueda',
  standalone: true,
  imports: [CommonModule, FormsModule, PiaFieldInfoComponent, PiaMultiSelectComponent],
  templateUrl: './pia-busqueda.component.html',
})
export class PiaBusquedaComponent implements OnInit, OnChanges, AfterViewInit, OnDestroy {
  private readonly api = inject(ProspeccionIaApiService);

  /** Acción Crear del menú: buscar, desbloquear y manejar campañas (gasta créditos). */
  @Input() puedeEjecutar = true;
  @Output() irABandeja = new EventEmitter<void>();
  /** Panel lateral del asistente (chat). Lo abre el botón "Abrir chat" del encabezado. */
  @Input() chatAbierto = false;
  @Output() chatAbiertoChange = new EventEmitter<boolean>();

  @ViewChild('drawer', { static: true }) drawerRef!: ElementRef<HTMLDialogElement>;
  @ViewChild('chatDrawer', { static: true }) chatDrawerRef?: ElementRef<HTMLDialogElement>;
  @ViewChild('dialogo', { static: true }) dialogoRef!: ElementRef<HTMLDialogElement>;
  @ViewChild('toastEl', { static: true }) toastRef!: ElementRef<HTMLElement>;

  readonly niveles = NIVELES_APOLLO;
  readonly tamanos = TAMANOS_APOLLO;
  readonly estados = ESTADOS_BUSQUEDA;
  readonly clasesEstado = CLASES_BUSQUEDA;
  readonly resultadosTexto = RESULTADOS_BUSQUEDA;
  readonly frecuencias = FRECUENCIAS;
  readonly numero = numero;
  readonly partesFecha = partesFecha;
  readonly nombreSectorEs = nombreSectorEs;

  // ---------- Asistente con IA (chat) ----------
  frase = '';
  readonly interpretando = signal(false);
  readonly avisoFrase = signal<Aviso | null>(null);

  // ---------- Filtros (lo principal) ----------
  cargos = '';
  /** En español: se traduce al nombre de Apollo al buscar. */
  sectores = '';
  claves = '';
  nivelesMarcados = new Set<string>();
  tamanosMarcados = new Set<string>();
  frecuencia = '';
  readonly avisoFiltros = signal<Aviso | null>(null);
  readonly previa = signal<SearchPreview | null>(null);
  readonly cargandoPrevia = signal(false);
  readonly ejecutando = signal(false);

  // ---------- Avance y historial ----------
  readonly ejecucion = signal<SearchRun | null>(null);
  readonly historial = signal<Page<SearchRun> | null>(null);
  readonly cargandoHistorial = signal(false);
  readonly avisoHistorial = signal<Aviso | null>(null);
  readonly campanaOcupada = signal<number | null>(null);
  private seguimiento: ReturnType<typeof setTimeout> | null = null;

  // ---------- Drawer de personas y Confirmation Dialog ----------
  readonly runDrawer = signal<SearchRun | null>(null);
  readonly filasDrawer = signal<SearchResultRow[] | null>(null);
  readonly errorDrawer = signal<string | null>(null);
  readonly avisoDrawer = signal<Aviso | null>(null);
  /** Persona que se está desbloqueando o descartando (evita el doble clic). */
  readonly personaOcupada = signal<number | null>(null);
  /** Personas marcadas para desbloquearlas juntas (IDs de las filas Por Decidir). */
  readonly seleccionPersonas = signal<Set<number>>(new Set());
  /** Avance del desbloqueo de varias ("3 de 10"); vacío = no está corriendo. */
  readonly progresoDesbloqueo = signal('');
  /** Filtro del drawer: empresa, nombre o cargo (por ejemplo "Sanitas"). */
  filtroPersonas = '';
  readonly confirmacion = signal<Confirmacion | null>(null);
  readonly toast = signal<Toast | null>(null);
  private temporizadorToast: ReturnType<typeof setTimeout> | null = null;
  private resolver: ((ok: boolean) => void) | null = null;

  ngOnInit(): void {
    this.cargarHistorial();
  }

  ngOnChanges(cambios: SimpleChanges): void {
    if (cambios['chatAbierto']) {
      this.sincronizarChat();
    }
  }

  ngAfterViewInit(): void {
    this.sincronizarChat();
  }

  /**
   * Panel no modal: mientras el chat está abierto se ven los filtros llenarse. Se abre o cierra según chatAbierto.
   */
  private sincronizarChat(): void {
    const panel = this.chatDrawerRef?.nativeElement;
    if (!panel) {
      return;
    }
    if (this.chatAbierto && !panel.open) {
      panel.show();
      this.bajarChat();
      setTimeout(() => panel.querySelector<HTMLInputElement>('input')?.focus());
    } else if (!this.chatAbierto && panel.open) {
      panel.close();
    }
  }

  cerrarChat(): void {
    this.chatAbierto = false;
    this.sincronizarChat();
    this.chatAbiertoChange.emit(false);
  }

  ngOnDestroy(): void {
    if (this.seguimiento) {
      clearTimeout(this.seguimiento);
    }
    if (this.temporizadorToast) {
      clearTimeout(this.temporizadorToast);
    }
  }

  // ---------- Toast ----------

  /** Muestra un Toast arriba a la derecha durante 6 segundos, con barra de progreso y botón cerrar. */
  mostrarToast(toast: Toast): void {
    if (this.temporizadorToast) {
      clearTimeout(this.temporizadorToast);
    }
    // Se vuelve a crear para que la barra de progreso arranque de nuevo.
    this.toast.set(null);
    queueMicrotask(() => {
      this.toast.set(toast);
      const el = this.toastRef.nativeElement;
      try {
        // popover manual: queda en la capa superior del navegador, por encima de un modal abierto.
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
        el.showPopover();
      } catch {
        // Sin soporte de popover el Toast igual se ve (fijo arriba a la derecha).
      }
      this.temporizadorToast = setTimeout(() => this.cerrarToast(), 6000);
    });
  }

  cerrarToast(): void {
    if (this.temporizadorToast) {
      clearTimeout(this.temporizadorToast);
      this.temporizadorToast = null;
    }
    try {
      this.toastRef.nativeElement.hidePopover();
    } catch {
      // ya estaba cerrado
    }
    this.toast.set(null);
  }

  // ---------- Cargos: lista desplegable con casillas ----------

  readonly cargosComunes = CARGOS_COMUNES;
  // Ubicación: país y, de los países elegidos, sus ciudades. Se busca por ciudades si hay; si no, por países.
  readonly paisesOpciones = PAISES_APOLLO.map((p) => ({ texto: p.texto, valores: [p.valor] }));
  paises = '';
  ciudades = '';

  private lineasDe(texto: string): string[] {
    return texto.split('\n').map((x) => x.trim()).filter(Boolean);
  }

  ciudadesOpciones(): { texto: string; valores: string[] }[] {
    const elegidos = this.lineasDe(this.paises);
    const varios = elegidos.length > 1;
    return PAISES_APOLLO.filter((p) => elegidos.includes(p.valor))
      .flatMap((p) => p.ciudades.map(([texto, valor]) => ({ texto: varios ? `${texto} (${p.texto})` : texto, valores: [valor] })));
  }

  /** Si quita un país, se quitan sus ciudades. */
  alCambiarPaises(): void {
    const validas = this.ciudadesOpciones().map((o) => o.valores[0]);
    this.ciudades = this.lineasDe(this.ciudades).filter((c) => validas.includes(c)).join('\n');
  }

  /** Lo que va a Apollo: las ciudades elegidas o, si no hay, los países. */
  get ubicaciones(): string {
    return this.ciudades.trim() ? this.ciudades : this.paises;
  }

  set ubicaciones(valor: string) {
    const lista = this.lineasDe(valor);
    const paises = new Set<string>();
    const ciudades: string[] = [];
    for (const u of lista) {
      const coma = u.lastIndexOf(',');
      if (coma > 0) {
        ciudades.push(u);
        paises.add(u.slice(coma + 1).trim());
      } else {
        paises.add(u);
      }
    }
    this.paises = [...paises].join('\n');
    this.ciudades = ciudades.join('\n');
  }
  readonly sectoresComunes = SECTORES_APOLLO.map(([, es]) => ({ texto: es, valores: [es] }));

  private listaCargos(): string[] {
    return this.cargos.split(/[\n,;]/).map((c) => c.trim()).filter(Boolean);
  }

  private igual(a: string, b: string): boolean {
    return sinTildes(a).toLowerCase() === sinTildes(b).toLowerCase();
  }

  cargoMarcado(c: { valores: string[] }): boolean {
    return this.listaCargos().some((x) => this.igual(x, c.valores[0]));
  }

  /** Cargos que vinieron de la Ayuda con IA y no están en la lista: se muestran marcados para poder quitarlos. */
  cargosExtra(): string[] {
    const conocidos = this.cargosComunes.flatMap((c) => c.valores);
    return this.listaCargos().filter((x) => !conocidos.some((k) => this.igual(k, x)));
  }

  /** Lo que se ve en la caja cerrada: los nombres elegidos. */
  resumenCargos(): string[] {
    return [...this.cargosExtra(), ...this.cargosComunes.filter((c) => this.cargoMarcado(c)).map((c) => c.texto)];
  }

  // ---------- Sectores en español ----------

  /** Lo que se entendió de lo escrito en Sectores. */
  get traduccion() {
    return traducirSectores(this.sectores);
  }

  // ---------- Ayuda con IA: una frase llena los filtros y busca ----------

  // ---------- Asistente de búsqueda (chat) ----------

  chatTexto = '';
  readonly sugerencias = ['Gerentes de TI en Bogotá', 'Directores financieros de clínicas en Medellín',
    'Jefes de compras de empresas medianas en Cali'];
  readonly mensajes = signal<{ de: 'usuario' | 'ia'; texto: string; error?: boolean }[]>([]);
  @ViewChild('chatMensajes') chatMensajes?: ElementRef<HTMLElement>;

  async enviarChat(): Promise<void> {
    const texto = this.chatTexto.trim();
    if (!texto || this.interpretando()) {
      return;
    }
    this.mensajes.update((m) => [...m, { de: 'usuario', texto }]);
    this.chatTexto = '';
    this.frase = texto;
    this.bajarChat();
    await this.interpretarYBuscar();
    const aviso = this.avisoFrase();
    this.mensajes.update((m) => [...m, aviso
      ? { de: 'ia', texto: aviso.texto, error: true }
      : { de: 'ia', texto: this.resumenFiltrosChat() }]);
    this.bajarChat();
  }

  private resumenFiltrosChat(): string {
    const partes: string[] = [];
    const cargos = this.resumenCargos();
    if (cargos.length) { partes.push(`cargos: ${cargos.join(', ')}`); }
    const ubic = this.ubicaciones.split('\n').map((x) => x.trim()).filter(Boolean);
    if (ubic.length) { partes.push(`ubicación: ${ubic.join(', ')}`); }
    const sect = this.sectores.split('\n').map((x) => x.trim()).filter(Boolean);
    if (sect.length) { partes.push(`sector: ${sect.join(', ')}`); }
    if (this.tamanosMarcados.size) { partes.push(`tamaño: ${this.textoTamano()}`); }
    if (this.claves.trim()) { partes.push(`palabras clave: ${this.claves.trim()}`); }
    return partes.length
      ? `Listo. Llené los filtros (${partes.join('; ')}) y lancé la búsqueda. Puede ajustarlos abajo o escribirme otra cosa.`
      : 'Listo. Lancé la búsqueda; puede ajustar los filtros abajo.';
  }

  private bajarChat(): void {
    setTimeout(() => {
      const caja = this.chatMensajes?.nativeElement;
      if (caja) { caja.scrollTop = caja.scrollHeight; }
    });
  }

  /** Gemini llena los filtros con la frase y la búsqueda se ejecuta (con su confirmación). */
  async interpretarYBuscar(): Promise<void> {
    this.avisoFrase.set(null);
    if (!this.frase.trim()) {
      this.avisoFrase.set({ tipo: 'error', titulo: 'Falta la Búsqueda',
        texto: 'Escriba a quién busca, por ejemplo: gerentes de TI de clínicas medianas en Bogotá.' });
      return;
    }
    this.interpretando.set(true);
    const res = await firstValueFrom(this.api.post<SearchFilters>('search/interpret', { naturalQuery: this.frase.trim() }));
    this.interpretando.set(false);
    if (!res.ok || !res.data) {
      this.avisoFrase.set({ tipo: 'error', titulo: 'No se Pudo Interpretar', texto: textoError(res) });
      return;
    }
    this.pintarFiltros(res.data);
    this.previa.set(null);
    await this.ejecutar();
  }

  private pintarFiltros(f: SearchFilters): void {
    this.cargos = (f.personTitles ?? []).join('\n');
    this.ubicaciones = (f.organizationLocations ?? []).join('\n');
    // La IA propone nombres de Apollo (inglés): se muestran en español; los que no están en la lista, tal cual.
    this.sectores = (f.organizationIndustries ?? []).map(nombreSectorEs).join('\n');
    this.claves = ''; // Palabras clave ya no se muestran: no se filtra por ellas.
    // El nivel del cargo ya no se muestra: no se filtra por él.
    this.nivelesMarcados = new Set();
    const idx = (f.organizationNumEmployeesRanges ?? []).map(v => this.tamanos.findIndex(t => t[0] === v)).filter(i => i >= 0);
    this.tamanoDesde = idx.length ? Math.min(...idx) : 0;
    this.tamanoHasta = idx.length ? Math.max(...idx) + 1 : this.tamanos.length;
    this.alMoverTamano();
  }

  /**
   * Slider de tamaño: las manijas se paran en los límites (1, 10, 50… 10.000, Más), no en los rangos de Apollo.
   * Entre la posición i y la i+1 está el rango TAMANOS_APOLLO[i]. Todo abierto = sin filtro.
   */
  readonly marcasTamano = ['1', '10', '50', '200', '500', '1.000', '5.000', '10.000', 'Más'];
  tamanoDesde = 0;
  tamanoHasta = TAMANOS_APOLLO.length;

  alMoverTamano(cual?: 'desde' | 'hasta'): void {
    const max = this.tamanos.length;
    if (this.tamanoDesde >= this.tamanoHasta) {
      if (cual === 'desde') {
        this.tamanoDesde = Math.min(this.tamanoDesde, max - 1);
        this.tamanoHasta = this.tamanoDesde + 1;
      } else {
        this.tamanoHasta = Math.max(this.tamanoHasta, 1);
        this.tamanoDesde = this.tamanoHasta - 1;
      }
    }
    const todo = this.tamanoDesde === 0 && this.tamanoHasta === max;
    this.tamanosMarcados = new Set(todo ? [] : this.tamanos.slice(this.tamanoDesde, this.tamanoHasta).map(t => t[0]));
  }

  /** Dónde queda la posición i en la pista: el centro de la manija recorre de 9px a (100% - 9px). */
  posTamano(i: number): string {
    return `calc(9px + (100% - 18px) * ${i / this.tamanos.length})`;
  }

  /** Lo que se ve junto a la etiqueta del slider: "50 a 500", "Más de 50" o "Cualquier tamaño". */
  textoTamanoCorto(): string {
    return this.textoTamano().replace(/ empleados$/, '');
  }

  textoTamano(): string {
    const max = this.tamanos.length;
    if (this.tamanoDesde === 0 && this.tamanoHasta === max) { return 'Cualquier tamaño'; }
    const desde = this.marcasTamano[this.tamanoDesde];
    if (this.tamanoHasta === max) { return `Más de ${this.tamanoDesde === 0 ? '1' : desde} empleados`; }
    return `${desde} a ${this.marcasTamano[this.tamanoHasta]} empleados`;
  }

  alternar(conjunto: Set<string>, valor: string): void {
    if (conjunto.has(valor)) {
      conjunto.delete(valor);
    } else {
      conjunto.add(valor);
    }
  }

  private filtros(): SearchFilters {
    const lineas = (texto: string) => texto.split('\n').map((v) => v.trim()).filter(Boolean);
    return {
      // Cargos: uno por línea o separados por coma ("gerente, director" son dos cargos).
      personTitles: lineas(this.cargos).flatMap((c) => c.split(/[,;]/)).map((c) => c.trim()).filter(Boolean),
      personSeniorities: [...this.nivelesMarcados],
      organizationLocations: lineas(this.ubicaciones),
      organizationIndustries: [...this.traduccion.apollo, ...this.traduccion.noReconocidos.map((x) => x.toLowerCase())],
      organizationNumEmployeesRanges: [...this.tamanosMarcados],
      keywords: this.claves.split(',').map((v) => v.trim()).filter(Boolean),
    };
  }

  private filtrosValidos(): boolean {
    this.avisoFiltros.set(null);
    const noReconocidos = this.traduccion.noReconocidos;
    if (noReconocidos.length) {
      // Un sector que Apollo no entiende daría 0 personas sin explicar por qué.
      this.avisoFiltros.set({ tipo: 'error', titulo: 'Revise los Sectores',
        texto: `No se reconoce el sector: ${noReconocidos.join(', ')}. Escríbalo más simple (salud, tecnología, construcción, banca…) o déjelo vacío para buscar en todos.` });
      return false;
    }
    const f = this.filtros();
    if (!f.personTitles.length && !f.personSeniorities.length && !f.organizationIndustries.length && !f.keywords.length) {
      this.avisoFiltros.set({ tipo: 'error', titulo: 'Faltan Filtros', texto: 'Agregue al menos un cargo, un nivel, un sector '
        + 'o una palabra clave. Con solo la ciudad o el tamaño, Apollo traería a cualquier persona.' });
      return false;
    }
    return true;
  }

  // ---------- Vista previa y ejecución ----------

  vistaPrevia(): void {
    if (!this.filtrosValidos()) {
      return;
    }
    this.cargandoPrevia.set(true);
    this.previa.set(null);
    this.api.post<SearchPreview>('search/preview', { naturalQuery: this.frase.trim() || null, filters: this.filtros() })
      .subscribe((res) => {
        this.cargandoPrevia.set(false);
        if (!res.ok || !res.data) {
          this.avisoFiltros.set({ tipo: 'error', titulo: 'No se Pudo Consultar Apollo', texto: textoError(res) });
          return;
        }
        this.previa.set(res.data);
      });
  }

  async ejecutar(): Promise<void> {
    if (!this.filtrosValidos()) {
      return;
    }
    const campana = this.frecuencia
      ? ` Además, la búsqueda se repetirá sola ${this.frecuencia === 'WEEKLY' ? 'una vez por semana' : 'cada día hábil'} a las 6:00, solo con personas nuevas.`
      : '';
    const ok = await this.confirmar({ titulo: this.frecuencia ? '¿Ejecutar y Crear la Campaña?' : '¿Ejecutar la Búsqueda?',
      texto: 'Se traen hasta 100 personas nuevas de Apollo, sin gastar créditos. Luego usted elige a quién desbloquear: '
        + 'solo eso gasta créditos (conseguir el correo) y deja el borrador en Correos por Aprobar.' + campana,
      boton: 'Ejecutar Búsqueda', icono: 'play_arrow' });
    if (!ok) {
      return;
    }
    this.ejecutando.set(true);
    this.api.post<SearchRun>('search/run', { naturalQuery: this.frase.trim() || null, filters: this.filtros(),
      scheduled: Boolean(this.frecuencia), frequency: this.frecuencia || null }).subscribe((res) => {
      this.ejecutando.set(false);
      if (!res.ok || !res.data) {
        this.avisoFiltros.set({ tipo: 'error', titulo: 'No se Pudo Ejecutar', texto: textoError(res) });
        return;
      }
      this.seguir(res.data);
      this.cargarHistorial();
    });
  }

  enCurso(r: SearchRun): boolean {
    return r.statusCode === '1' || r.statusCode === '2';
  }

  /** Consulta el avance cada 2 segundos hasta que termine. */
  private seguir(r: SearchRun): void {
    if (this.seguimiento) {
      clearTimeout(this.seguimiento);
    }
    this.ejecucion.set(r);
    if (!this.enCurso(r)) {
      this.cargarHistorial();
      return;
    }
    this.seguimiento = setTimeout(() => {
      this.api.get<SearchRun>(`search/runs/${r.id}`).subscribe((res) => {
        if (res.ok && res.data) {
          this.seguir(res.data);
        }
      });
    }, 2000);
  }

  resultado(r: SearchRun, clave: string): number {
    return r.results?.[clave] ?? 0;
  }

  /** Personas que se descartaron (por la persona o, con la calificación encendida, por la IA). */
  descartadas(r: SearchRun): number {
    return this.resultado(r, 'DESCARTADO_PM') + this.resultado(r, 'DESCARTADO_IA');
  }

  // ---------- Historial y campañas ----------

  cargarHistorial(pagina = 0): void {
    this.cargandoHistorial.set(true);
    this.api.get<Page<SearchRun>>('search/runs', { page: pagina, size: 20 }).subscribe((res) => {
      this.cargandoHistorial.set(false);
      if (!res.ok || !res.data) {
        this.avisoHistorial.set({ tipo: 'error', titulo: 'No se Pudo Cargar el Historial', texto: textoError(res) });
        return;
      }
      this.historial.set(res.data);
    });
  }

  async cambiarCampana(r: SearchRun): Promise<void> {
    if (r.scheduled) {
      const ok = await this.confirmar({ titulo: '¿Desactivar la Campaña?', texto: 'La búsqueda deja de repetirse. Lo que ya creó '
        + 'sigue en Correos por Aprobar. Puede activarla de nuevo cuando quiera.', boton: 'Desactivar Campaña', icono: 'block' });
      if (!ok) {
        return;
      }
    }
    this.campanaOcupada.set(r.id);
    this.api.patch<SearchRun>(`search/runs/${r.id}/schedule`, { scheduled: !r.scheduled }).subscribe((res) => {
      this.campanaOcupada.set(null);
      if (!res.ok) {
        this.avisoHistorial.set({ tipo: 'error', titulo: 'No se Pudo Cambiar la Campaña', texto: textoError(res) });
        return;
      }
      const cada = r.frequency === 'WEEKLY' ? 'cada semana' : 'cada día hábil';
      this.mostrarToast(r.scheduled
        ? { tipo: 'success', titulo: 'Campaña Desactivada', texto: 'La búsqueda ya no se repite.' }
        : { tipo: 'success', titulo: 'Campaña Activada', texto: `Se repetirá ${cada} a las 6:00, solo con personas nuevas.` });
      this.cargarHistorial(this.historial()?.number ?? 0);
    });
  }

  filtrosDe(r: SearchRun): SearchFilters | null {
    try {
      return r.filtersJson ? JSON.parse(r.filtersJson) as SearchFilters : null;
    } catch {
      return null;
    }
  }

  /** Sectores de la búsqueda, en español. */
  sectoresDe(r: SearchRun): string[] {
    return (this.filtrosDe(r)?.organizationIndustries ?? []).map(nombreSectorEs);
  }

  // ---------- Drawer: las personas de una búsqueda ----------

  verResultados(r: SearchRun): void {
    this.runDrawer.set(r);
    this.filasDrawer.set(null);
    this.errorDrawer.set(null);
    this.avisoDrawer.set(null);
    this.filtroPersonas = '';
    this.seleccionPersonas.set(new Set());
    this.drawerRef.nativeElement.showModal();
    this.cargarPersonas(r.id);
  }

  private cargarPersonas(runId: number): void {
    this.api.get<SearchResultRow[]>(`search/runs/${runId}/results`).subscribe((res) => {
      if (!res.ok) {
        this.errorDrawer.set(textoError(res));
        return;
      }
      this.filasDrawer.set(res.data ?? []);
    });
  }

  cerrarDrawer(): void {
    this.drawerRef.nativeElement.close();
  }

  /** Cuántas personas hay en cada resultado (para los cuadros de arriba). */
  conteo(...resultados: string[]): number {
    return (this.filasDrawer() ?? []).filter((f) => resultados.includes(f.result)).length;
  }

  /** Las personas que coinciden con lo escrito en el filtro (empresa, nombre o cargo). */
  personasVisibles(): SearchResultRow[] {
    const q = sinTildes(this.filtroPersonas);
    return (this.filasDrawer() ?? []).filter((f) => !q
      || sinTildes([f.firstName, f.lastName, f.title, f.organizationName].filter(Boolean).join(' ')).includes(q));
  }

  /** Parte un texto en pedazos para resaltar lo que buscó la persona. */
  resaltar(texto: string | null | undefined): ParteTexto[] {
    const t = texto ?? '';
    const q = sinTildes(this.filtroPersonas);
    const plano = sinTildes(t);
    const i = q ? plano.indexOf(q) : -1;
    // sinTildes puede cambiar el largo (espacios repetidos): en ese caso no se resalta.
    if (i < 0 || plano.length !== t.length) {
      return [{ texto: t, marcado: false }];
    }
    return [
      { texto: t.slice(0, i), marcado: false },
      { texto: t.slice(i, i + q.length), marcado: true },
      { texto: t.slice(i + q.length), marcado: false },
    ];
  }

  nombre(f: SearchResultRow): string {
    return [f.firstName, f.lastName].filter(Boolean).join(' ');
  }

  /** Desbloquear (gasta créditos, deja el borrador en Correos por Aprobar) o descartar (no gasta nada) a una persona. */
  decidir(f: SearchResultRow, accion: 'unlock' | 'discard'): void {
    const run = this.runDrawer();
    if (!run || this.personaOcupada() !== null) {
      return;
    }
    this.personaOcupada.set(f.id);
    this.avisoDrawer.set(null);
    this.api.post<UnlockResult | null>(`search/candidates/${f.id}/${accion}`).subscribe((res) => {
      this.personaOcupada.set(null);
      if (!res.ok) {
        this.avisoDrawer.set({ tipo: 'error', titulo: 'No se Pudo', texto: textoError(res) });
        return;
      }
      if (accion === 'unlock' && res.data) {
        const creado = res.data.result === 'CREADO';
        this.mostrarToast({ tipo: creado && res.data.drafted ? 'success' : 'warning',
          titulo: creado ? 'Persona Desbloqueada' : 'Sin Contacto', texto: res.data.message });
      }
      // Refresca la lista (conservando el filtro escrito), la tarjeta de la ejecución y el historial.
      this.cargarPersonas(run.id);
      this.api.get<SearchRun>(`search/runs/${run.id}`).subscribe((r) => {
        if (r.ok && r.data) {
          this.runDrawer.set(r.data);
          if (this.ejecucion()?.id === run.id) {
            this.ejecucion.set(r.data);
          }
        }
      });
      this.cargarHistorial(this.historial()?.number ?? 0);
    });
  }

  // ---------- Desbloquear varias ----------

  /** Las personas visibles (con el filtro escrito) que se pueden desbloquear. */
  desbloqueables(): SearchResultRow[] {
    return this.puedeEjecutar ? this.personasVisibles().filter((f) => f.result === 'PENDIENTE') : [];
  }

  /** Las marcadas que siguen visibles y Por Decidir (lo que se desbloquearía). */
  seleccionadas(): SearchResultRow[] {
    const s = this.seleccionPersonas();
    return this.desbloqueables().filter((f) => s.has(f.id));
  }

  todasSeleccionadas(): boolean {
    const lista = this.desbloqueables();
    return lista.length > 0 && lista.every((f) => this.seleccionPersonas().has(f.id));
  }

  alternarPersona(id: number): void {
    const s = new Set(this.seleccionPersonas());
    if (s.has(id)) {
      s.delete(id);
    } else {
      s.add(id);
    }
    this.seleccionPersonas.set(s);
  }

  seleccionarTodas(marcar: boolean): void {
    this.seleccionPersonas.set(marcar ? new Set(this.desbloqueables().map((f) => f.id)) : new Set());
  }

  /**
   * Desbloquea a las marcadas una por una (igual que el botón de cada fila). Si falla un servicio externo se detiene,
   * para no seguir intentando con todas.
   */
  async desbloquearSeleccionadas(): Promise<void> {
    const run = this.runDrawer();
    const lista = this.seleccionadas();
    if (!run || !lista.length || this.personaOcupada() !== null) {
      return;
    }
    const n = lista.length;
    const ok = await this.confirmar({ titulo: n === 1 ? '¿Desbloquear 1 Persona?' : `¿Desbloquear ${n} Personas?`,
      texto: `Se consigue el correo de ${n === 1 ? 'la persona' : 'cada persona'} en Apollo (gasta hasta ${n} `
        + `${n === 1 ? 'crédito' : 'créditos'}; solo se cobra si hay correo). Con correo se crea el contacto y el borrador `
        + 'queda en Correos por Aprobar. No se envía nada hasta que alguien apruebe.',
      boton: n === 1 ? 'Desbloquear' : `Desbloquear ${n}`, icono: 'lock_open' });
    if (!ok) {
      return;
    }
    this.avisoDrawer.set(null);
    let creados = 0;
    let sinContacto = 0;
    let error: string | null = null;
    let hechos = 0;
    for (const f of lista) {
      this.personaOcupada.set(f.id);
      this.progresoDesbloqueo.set(`${hechos + 1} de ${n}`);
      const res = await firstValueFrom(this.api.post<UnlockResult | null>(`search/candidates/${f.id}/unlock`));
      if (!res.ok) {
        error = textoError(res);
        break;
      }
      hechos++;
      if (res.data?.result === 'CREADO') {
        creados++;
      } else {
        sinContacto++;
      }
    }
    this.personaOcupada.set(null);
    this.progresoDesbloqueo.set('');
    this.seleccionPersonas.set(new Set());
    const resumen = `${creados} ${creados === 1 ? 'desbloqueada' : 'desbloqueadas'} con borrador`
      + (sinContacto ? ` · ${sinContacto} sin correo` : '');
    if (error) {
      this.avisoDrawer.set({ tipo: 'error', titulo: `Se Detuvo en ${hechos + 1} de ${n}`,
        texto: `${error} Hasta ahí: ${resumen}. Puede volver a intentarlo con las que faltan.` });
    } else {
      this.mostrarToast({ tipo: creados ? 'success' : 'warning', titulo: 'Desbloqueo Terminado', texto: resumen + '.' });
    }
    this.cargarPersonas(run.id);
    this.api.get<SearchRun>(`search/runs/${run.id}`).subscribe((r) => {
      if (r.ok && r.data) {
        this.runDrawer.set(r.data);
        if (this.ejecucion()?.id === run.id) {
          this.ejecucion.set(r.data);
        }
      }
    });
    this.cargarHistorial(this.historial()?.number ?? 0);
  }

  /** Estado Sin resultados de filtro: ofrece Limpiar filtros. */
  limpiarFiltroPersonas(): void {
    this.filtroPersonas = '';
  }

  /** Estado Vacío del historial: el botón de alta lleva a los filtros para hacer la primera búsqueda. */
  irAFiltros(): void {
    const campo = document.getElementById('pia-cargos');
    campo?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    campo?.focus();
  }

  irAPorAprobar(): void {
    this.cerrarDrawer();
    this.irABandeja.emit();
  }

  rango(p: Page<SearchRun>): string {
    const desde = p.number * p.size + 1;
    return `${desde}–${desde + p.content.length - 1} de ${numero(p.totalElements)}`;
  }

  // ---------- Confirmation Dialog ----------

  private confirmar(c: Confirmacion): Promise<boolean> {
    this.confirmacion.set(c);
    this.dialogoRef.nativeElement.showModal();
    return new Promise((resolver) => { this.resolver = resolver; });
  }

  cerrarDialogo(ok: boolean): void {
    this.dialogoRef.nativeElement.close();
    this.resolver?.(ok);
    this.resolver = null;
  }

  alCancelarDialogo(evento: Event): void {
    evento.preventDefault();
    this.cerrarDialogo(false);
  }
}
