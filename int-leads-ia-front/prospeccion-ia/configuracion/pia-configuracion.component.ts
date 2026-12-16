import { Component, ElementRef, HostListener, Input, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { PiaFieldInfoComponent } from '../busqueda/pia-field-info.component';
import { LineaDiff, diffLineas, plegar, resumenDiff } from './diff-lineas';
import { Page, TenantConfig, TenantConfigVersion } from '../prospeccion-ia.models';
import { NIVELES_APOLLO, PRIORIDADES, Prioridad, TAMANOS_APOLLO, numero, partesFecha, textoError } from '../prospeccion-ia.textos';
import {
  FormPerfil, MAX_MENSAJE, MAX_PERFIL, Problema, aFormulario, aPerfil, categoriasCubren, leerPerfil, sumaMaximos,
  validarPerfil,
} from './perfil-formulario';

interface Aviso {
  tipo: 'error' | 'success' | 'info' | 'warning';
  titulo: string;
  texto: string;
  lista?: string[];
}

/** Datos de la versión cargada en el formulario, para detectar cambios y armar el PUT. */
interface Base {
  config: TenantConfig;
  perfil: Record<string, unknown>;
  /** JSON del perfil como quedaría guardado sin cambios (normalizado por el formulario). */
  perfilNormalizado: string;
  /** Campo "version" del perfil vigente: la versión nueva sube desde aquí. */
  versionPerfil: number | null;
  firma: string;
}

const MARCA_PENDIENTE = /\[validar\]/i;

/**
 * Configuración de Prospección IA en el CRM (tarea 6.2): límites de envío, perfil de interés por secciones, mensaje
 * base e historial de versiones. Cada guardado crea una versión nueva (la anterior queda en el historial); si otra
 * persona guardó mientras tanto, el servicio responde 409 y la pantalla pide recargar.
 *
 * Lo que el formulario no conoce del perfil se conserva tal cual (perfil-formulario.ts).
 */
@Component({
  selector: 'app-pia-configuracion',
  standalone: true,
  imports: [CommonModule, FormsModule, PiaFieldInfoComponent],
  templateUrl: './pia-configuracion.component.html',
})
export class PiaConfiguracionComponent implements OnInit {
  private readonly api = inject(ProspeccionIaApiService);

  /** Operación CONFIGURAR. Si es falso (o el servicio responde 403), la pestaña queda de solo lectura. */
  @Input() puedeConfigurar = true;

  @ViewChild('drawer', { static: true }) drawerRef!: ElementRef<HTMLDialogElement>;
  @ViewChild('dialogo', { static: true }) dialogoRef!: ElementRef<HTMLDialogElement>;
  @ViewChild('historialDialogo', { static: true }) historialRef!: ElementRef<HTMLDialogElement>;

  /** Índice de secciones: id del ancla y nombre. */
  readonly secciones: [string, string][] = [
    ['pia-cfg-limites', 'Límites y Envío'], ['pia-cfg-empresa', 'Qué Vendemos'], ['pia-cfg-exclusiones', 'Exclusiones'],
    ['pia-cfg-mensaje', 'Mensaje Base'], ['pia-cfg-historial', 'Historial'], ['pia-cfg-avanzado', 'Avanzado'],
  ];
  readonly prioridades = PRIORIDADES;
  readonly nivelesApollo = NIVELES_APOLLO;
  readonly maxMensaje = MAX_MENSAJE;
  readonly numero = numero;
  readonly partesFecha = partesFecha;

  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly errorCarga = signal<string | null>(null);
  readonly aviso = signal<Aviso | null>(null);
  readonly sinPermiso = signal(false);
  readonly conflicto = signal(false);
  readonly hayCambios = signal(false);
  readonly problemas = signal<Problema[]>([]);
  readonly vigente = signal<TenantConfigVersion | null>(null);

  // ---------- Formulario ----------
  umbral: number | null = null;
  limiteDiario: number | null = null;
  espaciado: number | null = null;
  linkedin = '';
  mensaje = '';
  form: FormPerfil | null = null;
  /** Error al leer el perfil guardado (no era JSON): se muestra y se edita en Avanzado. */
  readonly errorPerfil = signal<string | null>(null);
  jsonAvanzado = '';
  readonly avisoAvanzado = signal<Aviso | null>(null);
  private base: Base | null = null;

  // ---------- Historial ----------
  readonly historial = signal<Page<TenantConfigVersion> | null>(null);
  readonly cargandoHistorial = signal(false);
  readonly errorHistorial = signal<string | null>(null);
  readonly versionDrawer = signal<TenantConfigVersion | null>(null);
  readonly contenidoDrawer = signal<TenantConfig | null>(null);
  readonly errorDrawer = signal<string | null>(null);
  /** Versión anterior a la abierta, para resaltar qué cambió: undefined = cargando, null = no hay (es la primera). */
  readonly versionAnterior = signal<TenantConfigVersion | null | undefined>(undefined);
  readonly contenidoAnterior = signal<TenantConfig | null | undefined>(undefined);
  /** Cambios del Mensaje Base y del Perfil respecto a la versión anterior (rojo lo quitado, verde lo agregado). */
  readonly diffMensaje = computed(() => this.calcularDiff((c) => c.baseMessage));
  readonly diffPerfil = computed(() => this.calcularDiff((c) => this.perfilLegible(c.profileOfInterest)));
  readonly confirmacion = signal<{ titulo: string; texto: string; boton: string; icono: string } | null>(null);
  private resolver: ((ok: boolean) => void) | null = null;

  ngOnInit(): void {
    this.cargar();
  }

  get soloLectura(): boolean {
    return !this.puedeConfigurar || this.sinPermiso();
  }

  /** Avisa antes de cerrar o recargar la página con cambios sin guardar. */
  @HostListener('window:beforeunload', ['$event'])
  alSalir(evento: BeforeUnloadEvent): void {
    if (this.hayCambios()) {
      evento.preventDefault();
    }
  }

  // ---------------------------------------------------------------- carga

  cargar(): void {
    this.cargando.set(true);
    this.errorCarga.set(null);
    this.conflicto.set(false);
    this.api.get<TenantConfig>('config').subscribe((res) => {
      this.cargando.set(false);
      if (!res.ok || !res.data) {
        this.errorCarga.set(textoError(res));
        return;
      }
      this.pintar(res.data);
    });
    this.cargarHistorial(0);
  }

  private pintar(config: TenantConfig): void {
    const perfilTexto = config.profileOfInterest;
    this.umbral = config.scoreThreshold;
    this.limiteDiario = config.dailySendLimit;
    this.espaciado = config.minSpacingSeconds;
    this.linkedin = config.companyLinkedinUrl ?? '';
    this.mensaje = config.baseMessage ?? '';
    const leido = leerPerfil(perfilTexto);
    this.errorPerfil.set(leido.error);
    this.form = aFormulario(leido.json, TAMANOS_APOLLO.map((t) => t[0]));
    this.base = { config, perfil: leido.json, perfilNormalizado: '', versionPerfil: this.form.version, firma: '' };
    // Normalizado por el formulario: así un perfil sin cambios no cuenta como cambio por espacios u orden.
    const perfilNormalizado = this.perfilTexto(aPerfil(this.form, leido.json));
    this.base.perfilNormalizado = Object.keys(leido.json).length ? perfilNormalizado : '';
    this.base.firma = this.firma();
    // Si el perfil guardado no se pudo leer, se muestra tal cual en Avanzado para corregirlo.
    this.jsonAvanzado = leido.error ? (perfilTexto ?? '') : this.base.perfilNormalizado;
    this.hayCambios.set(false);
    this.problemas.set([]);
    this.aviso.set(null);
  }

  // ---------------------------------------------------------------- cambios

  /** Se llama en cada input o change del formulario y al agregar o quitar filas. */
  revisar(): void {
    if (this.base) {
      this.hayCambios.set(this.firma() !== this.base.firma);
    }
  }

  private firma(): string {
    return JSON.stringify([this.umbral, this.limiteDiario, this.espaciado, this.linkedin.trim(), this.mensaje,
      this.form ? this.perfilTexto(aPerfil(this.form, this.base?.perfil ?? {})) : '']);
  }

  private perfilTexto(perfil: Record<string, unknown>): string {
    return Object.keys(perfil).length ? JSON.stringify(perfil, null, 2) : '';
  }

  agregarServicio(): void {
    this.form?.servicios.push({ name: '', solves: '', bestFor: '' });
    this.revisar();
  }

  quitarServicio(i: number): void {
    this.form?.servicios.splice(i, 1);
    this.revisar();
  }

  agregarSector(n: Prioridad): void {
    this.form?.sectores[n].push({ name: '', industrias: '' });
    this.revisar();
  }

  quitarSector(n: Prioridad, i: number): void {
    this.form?.sectores[n].splice(i, 1);
    this.revisar();
  }

  alternarNivel(n: Prioridad, nivel: string): void {
    if (!this.form) {
      return;
    }
    const lista = this.form.cargos[n].niveles;
    const i = lista.indexOf(nivel);
    if (i >= 0) {
      lista.splice(i, 1);
    } else {
      // Un nivel de Apollo está en una sola prioridad: al marcarlo aquí se quita de las demás.
      PRIORIDADES.forEach(([otra]) => {
        const j = this.form!.cargos[otra].niveles.indexOf(nivel);
        if (j >= 0) {
          this.form!.cargos[otra].niveles.splice(j, 1);
        }
      });
      lista.push(nivel);
    }
    this.revisar();
  }

  nivelEn(n: Prioridad, nivel: string): boolean {
    return !!this.form?.cargos[n].niveles.includes(nivel);
  }

  rangosTamano(): [string, string][] {
    const nombres = new Map(TAMANOS_APOLLO);
    return Object.keys(this.form?.tamanos ?? {}).map((r) => [r, nombres.get(r) ?? r]);
  }

  sumaMaximos(): number {
    return this.form ? sumaMaximos(this.form) : 0;
  }

  categoriasOk(): boolean {
    return this.form ? categoriasCubren(this.form.puntaje.categorias) : true;
  }

  lineasDe(valor: string): number {
    return valor.split(/\r?\n/).filter((l) => l.trim()).length;
  }

  /** Alto de un textarea para que se vean todas sus líneas (entre un mínimo y 10). */
  filas(valor: string, minimo: number): number {
    return Math.min(Math.max(valor.split(/\r?\n/).length, minimo), 10);
  }

  marcaPendiente(valor: string): boolean {
    return MARCA_PENDIENTE.test(valor);
  }

  ir(seccion: string): void {
    // El historial no está en la página: se abre en un modal.
    if (seccion === 'pia-cfg-historial') {
      this.abrirHistorial();
      return;
    }
    document.getElementById(seccion)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  abrirHistorial(): void {
    const d = this.historialRef.nativeElement;
    if (!d.open) {
      d.showModal();
    }
  }

  cerrarHistorial(): void {
    this.historialRef.nativeElement.close();
  }

  // ---------------------------------------------------------------- avanzado (JSON)

  verJsonActual(): void {
    if (this.form) {
      this.jsonAvanzado = this.perfilTexto(aPerfil(this.form, this.base?.perfil ?? {}));
      this.avisoAvanzado.set(null);
    }
  }

  aplicarJson(): void {
    const leido = leerPerfil(this.jsonAvanzado);
    if (leido.error || !this.jsonAvanzado.trim()) {
      this.avisoAvanzado.set({ tipo: 'error', titulo: 'JSON no Válido', texto: leido.error ?? 'El JSON está vacío.' });
      return;
    }
    if (!this.base) {
      return;
    }
    // El JSON pegado pasa a ser la base: así se conservan también sus claves nuevas.
    this.base.perfil = leido.json;
    this.form = aFormulario(leido.json, TAMANOS_APOLLO.map((t) => t[0]));
    this.errorPerfil.set(null);
    this.revisar();
    this.avisoAvanzado.set({ tipo: 'success', titulo: 'Aplicado al Formulario',
      texto: 'Revise las secciones de arriba. Aún no está guardado: use "Guardar Versión Nueva".' });
  }

  // ---------------------------------------------------------------- guardar

  descartar(): void {
    if (this.base) {
      this.pintar(this.base.config);
      this.aviso.set({ tipo: 'info', titulo: 'Cambios Descartados', texto: 'El formulario volvió a la versión vigente.' });
    }
  }

  guardar(): void {
    if (!this.form || !this.base || this.soloLectura) {
      return;
    }
    const problemas = this.validar();
    this.problemas.set(problemas);
    if (problemas.length) {
      this.aviso.set({ tipo: 'error', titulo: 'Revise los Datos', texto: 'Corrija esto antes de guardar:',
        lista: problemas.map((p) => p.texto) });
      this.ir('pia-cfg-arriba');
      return;
    }

    const perfil = aPerfil(this.form, this.base.perfil);
    // La versión del perfil sube solo si el perfil cambió: cada calificación guarda con qué versión se hizo.
    const perfilCambio = this.perfilTexto(perfil) !== this.base.perfilNormalizado;
    if (perfilCambio) {
      perfil['version'] = Math.max(this.form.version ?? 0, this.base.versionPerfil ?? 0) + 1;
    }
    const perfilTexto = this.perfilTexto(perfil);
    const cuerpo: TenantConfig = {
      id: this.base.config.id,
      profileOfInterest: perfilTexto || null,
      baseMessage: this.mensaje.trim() ? this.mensaje : null,
      scoreThreshold: this.umbral,
      dailySendLimit: this.limiteDiario,
      minSpacingSeconds: this.espaciado,
      companyLinkedinUrl: this.linkedin.trim() || null,
    };

    this.guardando.set(true);
    this.aviso.set(null);
    this.api.put<TenantConfig>('config', cuerpo).subscribe((res) => {
      this.guardando.set(false);
      if (!res.ok || !res.data) {
        this.alFallarGuardado(res.status, textoError(res));
        return;
      }
      const anterior = cuerpo.id;
      this.pintar(res.data);
      this.aviso.set({ tipo: 'success', titulo: 'Cambios Guardados',
        texto: `Se guardó como versión #${res.data.id}${anterior ? ` (la #${anterior} quedó en el historial)` : ''}`
          + `${perfilCambio ? `. El perfil quedó en la versión ${perfil['version']}` : ''}. Las búsquedas nuevas ya la usan.` });
      this.cargarHistorial(0);
      this.ir('pia-cfg-arriba');
    });
  }

  private alFallarGuardado(status: number, texto: string): void {
    if (status === 409) {
      this.conflicto.set(true);
      this.aviso.set({ tipo: 'warning', titulo: 'Otra Persona Guardó Primero',
        texto: 'Mientras usted editaba se guardó una versión nueva. Recargue para ver la vigente; sus cambios no se guardaron.' });
    } else if (status === 403) {
      this.sinPermiso.set(true);
      this.aviso.set({ tipo: 'error', titulo: 'Sin Permiso para Configurar', texto });
    } else {
      this.aviso.set({ tipo: 'error', titulo: 'No se Pudo Guardar', texto });
    }
    this.ir('pia-cfg-arriba');
  }

  private validar(): Problema[] {
    const problemas: Problema[] = [];
    const agregar = (seccion: string, texto: string) => problemas.push({ seccion, texto });
    if (this.limiteDiario != null && (!Number.isInteger(this.limiteDiario) || this.limiteDiario < 0)) {
      agregar('pia-cfg-limites', 'Los correos por día deben ser un número entero mayor o igual a 0.');
    }
    if (this.espaciado != null && (!Number.isInteger(this.espaciado) || this.espaciado < 0)) {
      agregar('pia-cfg-limites', 'Los segundos entre correos deben ser un número entero mayor o igual a 0.');
    }
    if (this.linkedin.trim() && !/^https:\/\/\S+$/.test(this.linkedin.trim())) {
      agregar('pia-cfg-limites', 'El LinkedIn de la empresa debe empezar por https://');
    }
    if (this.errorPerfil()) {
      agregar('pia-cfg-avanzado', 'El perfil guardado no se pudo leer: corríjalo en Avanzado y use "Aplicar al Formulario".');
    }
    if (this.form) {
      // Cargos, sectores, tamaño, ubicación, señales y puntaje ya no se editan aquí (el PM elige a quién desbloquear): no bloquean el guardado.
      problemas.push(...validarPerfil(this.form).filter((p) => !['pia-cfg-cargos', 'pia-cfg-sectores', 'pia-cfg-puntaje'].includes(p.seccion)));
      const texto = this.perfilTexto(aPerfil(this.form, this.base?.perfil ?? {}));
      if (texto.length > MAX_PERFIL) {
        agregar('pia-cfg-avanzado', `El perfil ocupa ${numero(texto.length)} caracteres: el máximo es ${numero(MAX_PERFIL)}.`);
      }
      if (MARCA_PENDIENTE.test(texto)) {
        agregar('pia-cfg-empresa', 'El perfil tiene marcas [validar] sin resolver.');
      }
    }
    if (this.mensaje.length > MAX_MENSAJE) {
      agregar('pia-cfg-mensaje', `El mensaje base pasa de ${numero(MAX_MENSAJE)} caracteres.`);
    }
    if (MARCA_PENDIENTE.test(this.mensaje)) {
      agregar('pia-cfg-mensaje', 'El mensaje base tiene marcas [validar] sin resolver.');
    }
    return problemas;
  }

  tieneProblema(seccion: string): boolean {
    return this.problemas().some((p) => p.seccion === seccion);
  }

  // ---------------------------------------------------------------- historial

  cargarHistorial(pagina: number): void {
    this.cargandoHistorial.set(true);
    this.errorHistorial.set(null);
    this.api.get<Page<TenantConfigVersion>>('config/versions', { page: pagina, size: 20 }).subscribe((res) => {
      this.cargandoHistorial.set(false);
      if (!res.ok || !res.data) {
        this.errorHistorial.set(textoError(res));
        return;
      }
      this.historial.set(res.data);
      const activa = res.data.content.find((v) => v.active);
      if (activa || pagina === 0) {
        this.vigente.set(activa ?? null);
      }
    });
  }

  rango(h: Page<unknown>): string {
    if (!h.totalElements) {
      return '0 de 0';
    }
    const desde = h.number * h.size + 1;
    return `${numero(desde)}–${numero(desde + h.content.length - 1)} de ${numero(h.totalElements)}`;
  }

  verVersion(v: TenantConfigVersion): void {
    this.versionDrawer.set(v);
    this.contenidoDrawer.set(null);
    this.errorDrawer.set(null);
    this.drawerRef.nativeElement.showModal();
    this.api.get<TenantConfig>(`config/versions/${v.id}`).subscribe((res) => {
      if (!res.ok || !res.data) {
        this.errorDrawer.set(textoError(res));
        return;
      }
      this.contenidoDrawer.set(res.data);
    });
    this.cargarAnterior(v);
  }

  /**
   * Busca la versión justo anterior a `v` (el historial viene de la más nueva a la más vieja) y su contenido, para
   * resaltar los cambios. Se pide la fila siguiente con páginas de 1: funciona aunque esté en otra página del historial.
   */
  private cargarAnterior(v: TenantConfigVersion): void {
    this.versionAnterior.set(undefined);
    this.contenidoAnterior.set(undefined);
    const h = this.historial();
    const indice = h?.content.findIndex((x) => x.id === v.id) ?? -1;
    if (!h || indice < 0) {
      this.versionAnterior.set(null);
      this.contenidoAnterior.set(null);
      return;
    }
    const posicion = h.number * h.size + indice;
    this.api.get<Page<TenantConfigVersion>>('config/versions', { page: posicion + 1, size: 1 }).subscribe((res) => {
      if (this.versionDrawer()?.id !== v.id) {
        return; // Ya se abrió otra versión.
      }
      const anterior = res.ok ? res.data?.content[0] : undefined;
      if (!anterior || anterior.id === v.id) {
        this.versionAnterior.set(null);
        this.contenidoAnterior.set(null);
        return;
      }
      this.versionAnterior.set(anterior);
      this.api.get<TenantConfig>(`config/versions/${anterior.id}`).subscribe((r) => {
        if (this.versionDrawer()?.id === v.id) {
          this.contenidoAnterior.set(r.ok && r.data ? r.data : null);
        }
      });
    });
  }

  /** null = no hay con qué comparar (primera versión o aún cargando): se muestra el texto completo sin colores. */
  private calcularDiff(texto: (c: TenantConfig) => string | null): { lineas: LineaDiff[]; agregadas: number; quitadas: number } | null {
    const actual = this.contenidoDrawer();
    const anterior = this.contenidoAnterior();
    if (!actual || !anterior) {
      return null;
    }
    const diff = diffLineas(texto(anterior), texto(actual));
    return { lineas: plegar(diff), ...resumenDiff(diff) };
  }

  tieneCambios(lineas: LineaDiff[]): boolean {
    return lineas.some((l) => l.tipo === 'agregada' || l.tipo === 'quitada');
  }

  /** Un dato que cambió respecto a la versión anterior (para tacharlo en rojo y mostrar el nuevo en verde). */
  cambio<T>(actual: T, anterior: T | undefined): boolean {
    return this.versionAnterior() != null && anterior !== undefined && actual !== anterior;
  }

  cerrarDrawer(): void {
    this.drawerRef.nativeElement.close();
  }

  perfilLegible(texto: string | null): string {
    const leido = leerPerfil(texto);
    return leido.error ? (texto ?? '') : this.perfilTexto(leido.json);
  }

  /** Carga una versión del historial en el formulario, sin guardar: la persona revisa y guarda como versión nueva. */
  async usarVersion(): Promise<void> {
    const c = this.contenidoDrawer();
    const v = this.versionDrawer();
    if (!c || !v || !this.base) {
      return;
    }
    if (this.hayCambios()) {
      this.cerrarDrawer();
      const ok = await this.confirmar({ titulo: '¿Descartar los Cambios sin Guardar?',
        texto: `El formulario tiene cambios. Si carga la versión #${v.id}, esos cambios se pierden.`, boton: 'Cargar Versión', icono: 'history' });
      if (!ok) {
        return;
      }
    }
    const vigente = this.base;
    this.pintar({ ...c, id: vigente.config.id });
    // Se compara contra la vigente: "Guardar" crea una versión nueva sobre ella y el perfil sube desde su versión.
    this.base = { ...this.base!, config: vigente.config, perfilNormalizado: vigente.perfilNormalizado,
      versionPerfil: vigente.versionPerfil, firma: vigente.firma };
    this.revisar();
    this.cerrarDrawer();
    // La versión queda en el formulario: se cierra también el modal del historial para verla.
    this.cerrarHistorial();
    this.aviso.set({ tipo: 'info', titulo: `Versión #${v.id} en el Formulario`,
      texto: 'Aún no está guardada. Revísela y use "Guardar Versión Nueva" para que quede vigente.' });
    this.ir('pia-cfg-arriba');
  }

  // ---------------------------------------------------------------- Confirmation Dialog

  private confirmar(datos: { titulo: string; texto: string; boton: string; icono: string }): Promise<boolean> {
    this.confirmacion.set(datos);
    this.dialogoRef.nativeElement.showModal();
    return new Promise((resolve) => (this.resolver = resolve));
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
