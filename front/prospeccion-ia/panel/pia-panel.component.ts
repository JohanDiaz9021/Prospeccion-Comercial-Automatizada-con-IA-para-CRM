import { Component, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ProspeccionIaApiService } from '../prospeccion-ia-api.service';
import { CreditSummary, Dashboard, Page, SearchRun } from '../prospeccion-ia.models';
import {
  ESTADOS_BUSQUEDA, ESTADOS_CREDITO, hoyColombia, numero, partesFecha, porcentaje, textoError,
} from '../prospeccion-ia.textos';

interface PasoEmbudo {
  nombre: string;
  ayuda: string;
  valor: number;
  ancho: number;
  conversion: string;
  detalle: string;
}

/** Un paso del embudo: clave en Funnel, nombre y qué significa. */
const PASOS: [keyof Dashboard['funnel'], string, string][] = [
  ['processed', 'Personas Nuevas', 'Procesadas por las búsquedas del periodo (no vistas antes)'],
  ['qualified', 'Calificadas por la IA', 'Alcanzaron el umbral del perfil de interés'],
  ['contacts', 'Contactos Creados', 'Con correo de trabajo verificado y sin exclusiones'],
  ['drafted', 'Con Borrador', 'Gemini redactó el correo'],
  ['approved', 'Aprobados', 'Una persona aprobó el correo'],
  ['sent', 'Enviados', 'Salieron por el buzón'],
  ['replied', 'Respondieron', 'Contestaron el correo'],
  ['handedOff', 'Pasaron al Vendedor', 'Tarea creada en el CRM sobre su prospecto'],
];

/**
 * Panel de Prospección IA (tarea 6.1 en el CRM): lo que espera hoy, embudo y tasas de las búsquedas del periodo (por
 * cohorte) y créditos del mes. Los créditos se cargan aparte para que el saldo de Hunter no frene el resto.
 */
@Component({
  selector: 'app-pia-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './pia-panel.component.html',
})
export class PiaPanelComponent implements OnInit {
  private readonly api = inject(ProspeccionIaApiService);

  @Output() irABandeja = new EventEmitter<void>();
  @Output() irABusqueda = new EventEmitter<void>();
  /** Acción de configurar: enviar el resumen semanal a mano. */
  @Input() puedeConfigurar = false;
  /** Pestaña "Resumen Semanal": solo el resumen (sin filtros, embudo ni créditos). */
  @Input() soloResumen = false;

  // ---------- Resumen semanal en pantalla (lo mismo que llega por correo los lunes) ----------
  readonly resumenSemana = signal<Dashboard | null>(null);
  readonly errorSemana = signal<string | null>(null);

  // Filtro por mes y semana del mes (más fácil que un calendario): Primera = días 1 a 7, Segunda = 8 a 14,
  // Tercera = 15 a 21, Cuarta = 22 a 28 y Quinta = del 29 al fin de mes. Lo que aún no ha pasado no se puede elegir.
  private static readonly NOMBRES_SEMANA = ['Primera Semana', 'Segunda Semana', 'Tercera Semana', 'Cuarta Semana', 'Quinta Semana'];
  private static readonly MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre',
    'Octubre', 'Noviembre', 'Diciembre'];
  /** Mes elegido: AAAA-MM. */
  mesSemana = '';
  /** Semana del mes elegida: 1 a 5. */
  numeroSemana = 1;
  /** Rango que se está mostrando. */
  readonly rangoSemana = signal<{ desde: string; hasta: string } | null>(null);

  /** Primer mes con datos del módulo: antes no hay nada que mostrar. */
  private static readonly PRIMER_MES = '2026-11';

  /** De noviembre de 2026 hasta el mes actual, el actual primero. */
  readonly mesesSemana = (() => {
    const [a, m] = hoyColombia().split('-').map(Number);
    const meses: { valor: string; texto: string }[] = [];
    for (let i = 0; ; i++) {
      const fecha = new Date(Date.UTC(a, m - 1 - i, 1));
      const valor = fecha.toISOString().slice(0, 7);
      if (valor < PiaPanelComponent.PRIMER_MES) {
        break;
      }
      meses.push({ valor, texto: `${PiaPanelComponent.MESES[fecha.getUTCMonth()]} ${fecha.getUTCFullYear()}` });
    }
    return meses;
  })();

  private static ultimoDia(mes: string): number {
    const [a, m] = mes.split('-').map(Number);
    return new Date(Date.UTC(a, m, 0)).getUTCDate();
  }

  private static rango(mes: string, semana: number): { desde: string; hasta: string } {
    const inicio = (semana - 1) * 7 + 1;
    const fin = semana === 5 ? PiaPanelComponent.ultimoDia(mes) : semana * 7;
    const dia = (d: number) => `${mes}-${String(d).padStart(2, '0')}`;
    return { desde: dia(inicio), hasta: dia(fin) };
  }

  /** Semanas del mes elegido que ya empezaron, con sus días para que se entienda qué cubre cada una. */
  semanasDelMes(): { numero: number; texto: string }[] {
    if (!this.mesSemana) {
      return [];
    }
    const hoy = hoyColombia();
    const total = PiaPanelComponent.ultimoDia(this.mesSemana) > 28 ? 5 : 4;
    return Array.from({ length: total }, (_, i) => i + 1)
      .map((n) => ({ n, r: PiaPanelComponent.rango(this.mesSemana, n) }))
      .filter(({ r }) => r.desde <= hoy)
      .map(({ n, r }) => ({ numero: n,
        texto: `${PiaPanelComponent.NOMBRES_SEMANA[n - 1]} (${Number(r.desde.slice(8))} al ${Number(r.hasta.slice(8))})` }));
  }

  /**
   * Al cambiar de mes se carga solo (sin botón Buscar). Si la semana elegida no existe en ese mes, se toma la última
   * disponible.
   */
  alCambiarMes(): void {
    const disponibles = this.semanasDelMes().map((s) => s.numero);
    if (!disponibles.includes(Number(this.numeroSemana))) {
      this.numeroSemana = disponibles[disponibles.length - 1] ?? 1;
    }
    this.buscarSemana();
  }

  /** Valor inicial: la semana del mes en la que va hoy. */
  limpiarSemana(): void {
    const hoy = hoyColombia();
    this.mesSemana = hoy.slice(0, 7);
    this.numeroSemana = Math.min(5, Math.floor((Number(hoy.slice(8)) - 1) / 7) + 1);
    this.buscarSemana();
  }

  buscarSemana(): void {
    this.resumenSemana.set(null);
    this.errorSemana.set(null);
    const hoy = hoyColombia();
    const r = PiaPanelComponent.rango(this.mesSemana, Number(this.numeroSemana));
    if (r.desde > hoy) {
      this.errorSemana.set('Esa semana todavía no ha empezado.');
      return;
    }
    // La semana en curso va hasta hoy.
    const rango = { desde: r.desde, hasta: r.hasta > hoy ? hoy : r.hasta };
    this.rangoSemana.set(rango);
    this.api.get<Dashboard>('dashboard', { from: rango.desde, to: rango.hasta }).subscribe((res) => {
      if (this.rangoSemana() !== rango) {
        return; // Cambió de semana mientras cargaba.
      }
      if (!res.ok || !res.data) {
        this.errorSemana.set(textoError(res));
        return;
      }
      this.resumenSemana.set(res.data);
    });
  }

  esSemanaEnCurso(): boolean {
    const r = this.rangoSemana();
    return !!r && r.hasta === hoyColombia();
  }

  /** Barras del embudo: ancho relativo al primer paso y porcentaje sobre el paso anterior. */
  embudoSemana(s: Dashboard): { etiqueta: string; valor: number; ancho: number; tasa: number | null }[] {
    const pasos: [string, number][] = [
      ['Desbloqueados', s.funnel.contacts],
      ['Aprobados', s.funnel.approved],
      ['Enviados', s.funnel.sent],
      ['Respondieron', s.funnel.replied],
      ['Pasaron al vendedor', s.funnel.handedOff],
    ];
    const base = Math.max(...pasos.map(([, v]) => v), 0);
    return pasos.map(([etiqueta, valor], i) => {
      const anterior = i === 0 ? null : pasos[i - 1][1];
      return {
        etiqueta,
        valor,
        ancho: base ? Math.max(valor ? 2 : 0, Math.round((valor / base) * 100)) : 0,
        tasa: anterior ? Math.round((valor / anterior) * 100) : null,
      };
    });
  }

  readonly enviandoResumen = signal(false);
  readonly avisoResumen = signal<{ tipo: string; titulo: string; texto: string } | null>(null);

  /** El mismo resumen que sale solo cada lunes (semana pasada, de lunes a domingo). */
  enviarResumen(): void {
    this.avisoResumen.set(null);
    this.enviandoResumen.set(true);
    this.api.post<{ sentTo: string[]; failed: string[] }>('dashboard/weekly-summary/send').subscribe((res) => {
      this.enviandoResumen.set(false);
      if (!res.ok || !res.data) {
        this.avisoResumen.set({ tipo: 'error', titulo: 'No se Envió el Resumen', texto: res.detail || textoError(res) });
        return;
      }
      const { sentTo, failed } = res.data;
      this.avisoResumen.set(failed.length
        ? { tipo: 'warning', titulo: 'Resumen Enviado en Parte', texto: `Llegó a ${sentTo.join(', ') || 'nadie'}; falló para ${failed.join(', ')}.` }
        : { tipo: 'success', titulo: 'Resumen Enviado', texto: `Se envió a ${sentTo.join(', ')}.` });
    });
  }

  desde = '';
  hasta = '';
  campana = '';
  readonly campanas = signal<SearchRun[]>([]);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly datos = signal<Dashboard | null>(null);
  readonly creditos = signal<CreditSummary[] | null>(null);
  readonly errorCreditos = signal<string | null>(null);
  readonly tooltip = signal<{ x: number; y: number; titulo: string; lineas: string[] } | null>(null);

  readonly numero = numero;
  readonly porcentaje = porcentaje;
  readonly partesFecha = partesFecha;

  readonly pasos = computed<PasoEmbudo[]>(() => {
    const d = this.datos();
    if (!d) {
      return [];
    }
    const maximo = Math.max(d.funnel.processed, 1);
    return PASOS.map(([clave, nombre, ayuda], i) => {
      const valor = d.funnel[clave];
      const previo = i ? d.funnel[PASOS[i - 1][0]] : null;
      const tasa = previo ? Math.round((valor * 1000) / previo) / 10 : null;
      return {
        nombre,
        ayuda,
        valor,
        ancho: valor ? Math.max((valor / maximo) * 100, 0.6) : 0,
        conversion: i ? porcentaje(tasa) : '',
        detalle: i ? (previo ? `${porcentaje(tasa)} del paso anterior` : 'Sin base en el paso anterior') : 'Base del embudo',
      };
    });
  });

  ngOnInit(): void {
    if (this.soloResumen) {
      this.limpiarSemana();
      this.cargarCreditos();
      return;
    }
    this.filtrosPorDefecto();
    this.cargarCampanas();
    this.buscar();
  }

  filtrosPorDefecto(): void {
    const hoy = hoyColombia();
    this.desde = `${hoy.slice(0, 8)}01`;
    this.hasta = hoy;
    this.campana = '';
  }

  limpiar(): void {
    this.filtrosPorDefecto();
    this.buscar();
  }

  cargarCampanas(): void {
    this.api.get<Page<SearchRun>>('search/runs', { page: 0, size: 100 }).subscribe((res) => {
      this.campanas.set(res.ok ? (res.data?.content ?? []).filter((r) => !r.parentSearchRunId) : []);
    });
  }

  buscar(): void {
    this.error.set(null);
    if (this.desde && this.hasta && this.hasta < this.desde) {
      this.error.set('La fecha final es anterior a la inicial.');
      return;
    }
    this.cargando.set(true);
    this.cargarCreditos();
    this.api.get<Dashboard>('dashboard', { from: this.desde, to: this.hasta, searchRunId: this.campana }).subscribe((res) => {
      this.cargando.set(false);
      if (!res.ok || !res.data) {
        this.datos.set(null);
        this.error.set(textoError(res));
        return;
      }
      this.datos.set(res.data);
    });
  }

  private cargarCreditos(): void {
    this.creditos.set(null);
    this.errorCreditos.set(null);
    this.api.get<CreditSummary[]>('credits').subscribe((res) => {
      if (res.ok) {
        this.creditos.set(res.data ?? []);
      } else {
        this.errorCreditos.set(textoError(res));
      }
    });
  }

  textoCampana(r: SearchRun): string {
    const texto = `#${r.id} · ${r.naturalQuery || '(Solo filtros)'}${r.scheduled ? ' · Campaña' : ''}`;
    return texto.length > 70 ? `${texto.slice(0, 69)}…` : texto;
  }

  estadoBusqueda(codigo: string): string {
    return ESTADOS_BUSQUEDA[codigo] ?? codigo;
  }

  /** Rebote: Revisar sobre 2 %, Alta sobre 5 %. Baja: Revisar sobre 1 %, Alta sobre 3 %. */
  claseTasa(valor: number | null, alerta: number, grave: number): string {
    return valor == null ? '' : valor > grave ? 'mal' : valor > alerta ? 'medio' : 'ok';
  }

  textoTasa(valor: number | null, alerta: number, grave: number): string {
    return valor == null ? 'Sin Base' : valor > grave ? 'Alta' : valor > alerta ? 'Revisar' : 'Sana';
  }

  estadoCredito(c: CreditSummary): { clase: string; texto: string } {
    return ESTADOS_CREDITO[c.status] ?? { clase: '', texto: c.status };
  }

  nombreProveedor(c: CreditSummary): string {
    return ({ APOLLO: 'Apollo', HUNTER: 'Hunter' } as Record<string, string>)[c.provider] ?? c.provider;
  }

  saldo(c: CreditSummary): string {
    if (c.providerRemaining != null) {
      return numero(c.providerRemaining, 1);
    }
    return c.provider === 'HUNTER' ? 'No se pudo leer' : 'Apollo no lo informa';
  }

  mostrarTooltip(evento: MouseEvent | FocusEvent, paso: PasoEmbudo): void {
    let x: number;
    let y: number;
    if (evento instanceof MouseEvent) {
      x = evento.clientX;
      y = evento.clientY;
    } else {
      const r = (evento.target as HTMLElement).getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top;
    }
    this.tooltip.set({ x: Math.max(8, x - 140), y: Math.max(8, y - 88), titulo: paso.nombre,
      lineas: [numero(paso.valor), paso.detalle, paso.ayuda] });
  }

  ocultarTooltip(): void {
    this.tooltip.set(null);
  }
}
