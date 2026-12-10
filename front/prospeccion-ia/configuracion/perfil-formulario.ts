/**
 * Perfil de interés (docs/negocio/perfil-de-interes.md) <-> formulario por secciones de la pestaña Configuración.
 *
 * El formulario solo cambia las claves que conoce: al armar el JSON parte de una copia del perfil cargado, así una
 * clave nueva que agregue el equipo (o el mini front) no se pierde al guardar desde el CRM.
 */
import { Prioridad } from '../prospeccion-ia.textos';

export const NIVELES: Prioridad[] = ['high', 'medium', 'low', 'excluded'];

/** Máximo de caracteres del perfil (TenantConfigDTO.profileOfInterest). */
export const MAX_PERFIL = 20000;
/** Máximo de caracteres del mensaje base (TenantConfigDTO.baseMessage). */
export const MAX_MENSAJE = 5000;

export interface Servicio {
  name: string;
  solves: string;
  bestFor: string;
}

export interface Sector {
  name: string;
  /** Industrias de Apollo, una por línea (hay nombres con coma: "leisure, travel & tourism"). */
  industrias: string;
}

export interface Criterio {
  key: string;
  label: string;
  maxPoints: number | null;
  high: [number | null, number | null];
  medium: [number | null, number | null];
  low: [number | null, number | null];
  missingPoints: number | null;
}

export interface Categoria {
  code: string;
  label: string;
  min: number | null;
  max: number | null;
}

export interface FormPerfil {
  /** Campo "version" del perfil: sube solo al guardar si el perfil cambió. */
  version: number | null;
  empresa: { nombre: string; descripcion: string; propuesta: string };
  servicios: Servicio[];
  /** Cargos (uno por línea) y niveles de Apollo por prioridad. */
  cargos: Record<Prioridad, { titulos: string; niveles: string[] }>;
  sectores: Record<Prioridad, Sector[]>;
  /** Rango de Apollo ("51,200") -> prioridad; '' = sin prioridad (no suma ni resta). */
  tamanos: Record<string, Prioridad | ''>;
  /** Ubicaciones (una por línea) por prioridad. */
  ubicaciones: Record<Prioridad, string>;
  senalesPositivas: string;
  senalesNegativas: string;
  exclusiones: {
    competidores: string;
    excluidas: string;
    propios: string;
    gratuitos: string;
    diasRecontacto: number | null;
  };
  puntaje: {
    criterios: Criterio[];
    excludedPoints: number | null;
    maxPenalty: number | null;
    categorias: Categoria[];
  };
}

type Json = Record<string, unknown>;

// ---------------------------------------------------------------- JSON -> formulario

/** Lee el texto del perfil. Vacío = objeto vacío; texto que no es un objeto JSON = error. */
export function leerPerfil(texto: string | null | undefined): { json: Json; error: string | null } {
  if (!texto || !texto.trim()) {
    return { json: {}, error: null };
  }
  try {
    const valor = JSON.parse(texto);
    if (!esObjeto(valor)) {
      return { json: {}, error: 'El perfil guardado no es un objeto JSON.' };
    }
    return { json: valor, error: null };
  } catch (e) {
    return { json: {}, error: `El perfil guardado no es JSON válido: ${(e as Error).message}` };
  }
}

export function aFormulario(p: Json, rangosConocidos: string[]): FormPerfil {
  const company = obj(p['company']);
  const titles = obj(p['titles']);
  const sectors = obj(p['sectors']);
  const sizes = obj(p['companySizes']);
  const locations = obj(p['locations']);
  const exclusions = obj(p['exclusions']);
  const scoring = obj(p['scoring']);

  const tamanos: Record<string, Prioridad | ''> = {};
  rangosConocidos.forEach((r) => (tamanos[r] = ''));
  NIVELES.forEach((n) => textos(sizes[n]).forEach((r) => (tamanos[r] = n)));

  return {
    version: entero(p['version']),
    empresa: { nombre: texto(company['name']), descripcion: texto(company['description']), propuesta: texto(company['valueProposition']) },
    servicios: lista(company['services']).map((s) => ({ name: texto(s['name']), solves: texto(s['solves']), bestFor: texto(s['bestFor']) })),
    cargos: porNivel((n) => {
      const nivel = obj(titles[n]);
      return { titulos: lineas(textos(nivel['titles'])), niveles: textos(nivel['seniorities']) };
    }),
    sectores: porNivel((n) => lista(sectors[n]).map((s) => ({ name: texto(s['name']), industrias: lineas(textos(s['apolloIndustries'])) }))),
    tamanos,
    ubicaciones: porNivel((n) => lineas(textos(locations[n]))),
    senalesPositivas: lineas(textos(p['positiveSignals'])),
    senalesNegativas: lineas(textos(p['negativeSignals'])),
    exclusiones: {
      competidores: lineas(textos(exclusions['competitorDomains'])),
      excluidas: lineas(textos(exclusions['excludedCompanyDomains'])),
      propios: lineas(textos(exclusions['ownDomains'])),
      gratuitos: lineas(textos(exclusions['freeEmailDomains'])),
      diasRecontacto: entero(exclusions['recontactAfterDays']),
    },
    puntaje: {
      criterios: lista(scoring['criteria']).map((c) => ({
        key: texto(c['key']),
        label: texto(c['label']),
        maxPoints: entero(c['maxPoints']),
        high: par(c['high']),
        medium: par(c['medium']),
        low: par(c['low']),
        missingPoints: entero(c['missingPoints']),
      })),
      excludedPoints: entero(scoring['excludedPoints']),
      maxPenalty: entero(scoring['maxPenalty']),
      categorias: lista(scoring['categories']).map((c) => ({
        code: texto(c['code']), label: texto(c['label']), min: entero(c['min']), max: entero(c['max']),
      })),
    },
  };
}

// ---------------------------------------------------------------- formulario -> JSON

/**
 * Arma el perfil desde el formulario sobre una copia del original (conserva las claves que el formulario no conoce).
 * La versión no se toca aquí: la sube quien guarda, y solo si el perfil cambió.
 */
export function aPerfil(f: FormPerfil, original: Json): Json {
  const p = structuredClone(original);
  if (f.version != null) {
    p['version'] = f.version;
  }
  const company = obj(p['company']);
  company['name'] = f.empresa.nombre.trim();
  company['description'] = f.empresa.descripcion.trim();
  company['valueProposition'] = f.empresa.propuesta.trim();
  company['services'] = f.servicios
    .filter((s) => s.name.trim() || s.solves.trim() || s.bestFor.trim())
    .map((s) => ({ name: s.name.trim(), solves: s.solves.trim(), bestFor: s.bestFor.trim() }));
  p['company'] = company;

  p['titles'] = Object.fromEntries(NIVELES.map((n) => [n, {
    ...obj(obj(original['titles'])[n]),
    seniorities: [...f.cargos[n].niveles],
    titles: deLineas(f.cargos[n].titulos),
  }]));
  p['sectors'] = Object.fromEntries(NIVELES.map((n) => [n, f.sectores[n]
    .filter((s) => s.name.trim() || s.industrias.trim())
    .map((s) => ({ name: s.name.trim(), apolloIndustries: deLineas(s.industrias) }))]));
  p['companySizes'] = Object.fromEntries(NIVELES.map((n) => [n,
    Object.entries(f.tamanos).filter(([, nivel]) => nivel === n).map(([rango]) => rango)]));
  p['locations'] = Object.fromEntries(NIVELES.map((n) => [n, deLineas(f.ubicaciones[n])]));
  p['positiveSignals'] = deLineas(f.senalesPositivas);
  p['negativeSignals'] = deLineas(f.senalesNegativas);

  const exclusions = obj(p['exclusions']);
  exclusions['competitorDomains'] = dominios(f.exclusiones.competidores);
  exclusions['excludedCompanyDomains'] = dominios(f.exclusiones.excluidas);
  const propios = dominios(f.exclusiones.propios);
  if (propios.length || 'ownDomains' in exclusions) {
    exclusions['ownDomains'] = propios;
  }
  exclusions['freeEmailDomains'] = dominios(f.exclusiones.gratuitos);
  exclusions['recontactAfterDays'] = f.exclusiones.diasRecontacto;
  p['exclusions'] = exclusions;

  const scoring = obj(p['scoring']);
  const criteriosOriginales = lista(scoring['criteria']);
  scoring['criteria'] = f.puntaje.criterios.map((c, i) => ({
    ...(criteriosOriginales[i] ?? {}),
    key: c.key,
    label: c.label.trim(),
    maxPoints: c.maxPoints,
    high: [...c.high],
    medium: [...c.medium],
    low: [...c.low],
    missingPoints: c.missingPoints,
  }));
  scoring['excludedPoints'] = f.puntaje.excludedPoints;
  scoring['maxPenalty'] = f.puntaje.maxPenalty;
  scoring['categories'] = f.puntaje.categorias.map((c) => ({ code: c.code.trim(), label: c.label.trim(), min: c.min, max: c.max }));
  p['scoring'] = scoring;
  return p;
}

// ---------------------------------------------------------------- validación

export interface Problema {
  /** Sección del formulario (id del ancla) donde está el problema. */
  seccion: string;
  texto: string;
}

const DOMINIO = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** Lo que impide guardar. Gemini lee el perfil tal cual: un rango roto o un dominio mal escrito califica mal. */
export function validarPerfil(f: FormPerfil): Problema[] {
  const problemas: Problema[] = [];
  const agregar = (seccion: string, texto: string) => problemas.push({ seccion, texto });

  if (!f.empresa.nombre.trim()) {
    agregar('pia-cfg-empresa', 'Falta el nombre de la empresa.');
  }
  if (!f.servicios.some((s) => s.name.trim())) {
    agregar('pia-cfg-empresa', 'Agregue al menos un servicio con nombre: Gemini elige de ahí qué ofrecer.');
  }
  f.servicios.forEach((s, i) => {
    if (!s.name.trim() && (s.solves.trim() || s.bestFor.trim())) {
      agregar('pia-cfg-empresa', `El servicio ${i + 1} no tiene nombre.`);
    }
  });
  if (!deLineas(f.cargos.high.titulos).length && !f.cargos.high.niveles.length) {
    agregar('pia-cfg-cargos', 'La prioridad alta de cargos está vacía: agregue cargos o niveles.');
  }
  NIVELES.forEach((n) => f.sectores[n].forEach((s, i) => {
    if (!s.name.trim() && s.industrias.trim()) {
      agregar('pia-cfg-sectores', `Un sector (${i + 1} de su prioridad) no tiene nombre.`);
    }
  }));

  const listas: [string, string][] = [
    [f.exclusiones.competidores, 'Dominios de competidores'],
    [f.exclusiones.excluidas, 'Empresas excluidas'],
    [f.exclusiones.propios, 'Dominios propios'],
    [f.exclusiones.gratuitos, 'Correos personales'],
  ];
  listas.forEach(([valor, nombre]) => {
    const malos = dominios(valor).filter((d) => !DOMINIO.test(d));
    if (malos.length) {
      agregar('pia-cfg-exclusiones', `${nombre}: ${malos.slice(0, 3).join(', ')}${malos.length > 3 ? '…' : ''} no parece un dominio (ej.: empresa.com.co).`);
    }
  });
  const dias = f.exclusiones.diasRecontacto;
  if (dias == null || !Number.isInteger(dias) || dias < 0 || dias > 3650) {
    agregar('pia-cfg-exclusiones', 'Los días para volver a contactar una empresa deben ser un número entre 0 y 3.650.');
  }

  let suma = 0;
  f.puntaje.criterios.forEach((c) => {
    const max = c.maxPoints;
    if (max == null || !Number.isInteger(max) || max < 0) {
      agregar('pia-cfg-puntaje', `${c.label || c.key}: el máximo debe ser un número entero.`);
      return;
    }
    suma += max;
    const rangos: [string, [number | null, number | null]][] = [['alta', c.high], ['media', c.medium], ['baja', c.low]];
    rangos.forEach(([nombre, [desde, hasta]]) => {
      if (desde == null || hasta == null || desde > hasta || desde < 0 || hasta > max) {
        agregar('pia-cfg-puntaje', `${c.label || c.key}: el rango de prioridad ${nombre} debe ir de menor a mayor, entre 0 y ${max}.`);
      }
    });
    if (c.missingPoints == null || c.missingPoints < 0 || c.missingPoints > max) {
      agregar('pia-cfg-puntaje', `${c.label || c.key}: los puntos por dato faltante deben estar entre 0 y ${max}.`);
    }
  });
  if (f.puntaje.criterios.length && suma !== 100) {
    agregar('pia-cfg-puntaje', `Los máximos de los criterios suman ${suma}: deben sumar 100.`);
  }
  if (f.puntaje.maxPenalty == null || f.puntaje.maxPenalty < 0 || f.puntaje.maxPenalty > 100) {
    agregar('pia-cfg-puntaje', 'La penalización máxima debe estar entre 0 y 100.');
  }
  f.puntaje.categorias.forEach((c) => {
    if (c.min == null || c.max == null || c.min > c.max || c.min < 0 || c.max > 100) {
      agregar('pia-cfg-puntaje', `Categoría ${c.code || '?'}: el rango debe ir de menor a mayor, entre 0 y 100.`);
    }
  });
  if (!categoriasCubren(f.puntaje.categorias)) {
    agregar('pia-cfg-puntaje', 'Las categorías deben cubrir de 0 a 100 sin huecos ni cruces.');
  }
  return problemas;
}

/** Las categorías van de 0 a 100 sin huecos ni cruces (ej.: D 0-39, C 40-59, B 60-79, A 80-100). */
export function categoriasCubren(categorias: Categoria[]): boolean {
  if (!categorias.length) {
    return true;
  }
  if (categorias.some((c) => c.min == null || c.max == null)) {
    return false;
  }
  const orden = [...categorias].sort((a, b) => a.min! - b.min!);
  if (orden[0].min !== 0 || orden[orden.length - 1].max !== 100) {
    return false;
  }
  return orden.every((c, i) => i === 0 || c.min === orden[i - 1].max! + 1);
}

/** Suma de los máximos de los criterios (debe dar 100). */
export function sumaMaximos(f: FormPerfil): number {
  return f.puntaje.criterios.reduce((total, c) => total + (c.maxPoints ?? 0), 0);
}

// ---------------------------------------------------------------- utilidades

/** Una por línea, sin vacías ni repetidas (sin distinguir mayúsculas). */
export function deLineas(valor: string): string[] {
  return unicos(valor.split(/\r?\n/));
}

/** Dominios en minúscula, sin "@", "http(s)://" ni "www.". */
function dominios(valor: string): string[] {
  return unicos(valor.split(/[\s,;]+/).map((d) => d.trim().toLowerCase()
    .replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^@/, '').replace(/\/.*$/, '')));
}

function unicos(valores: string[]): string[] {
  const vistos = new Set<string>();
  return valores.map((v) => v.trim()).filter((v) => {
    const clave = v.toLowerCase();
    if (!v || vistos.has(clave)) {
      return false;
    }
    vistos.add(clave);
    return true;
  });
}

function lineas(valores: string[]): string {
  return valores.join('\n');
}

function porNivel<T>(crear: (n: Prioridad) => T): Record<Prioridad, T> {
  return { high: crear('high'), medium: crear('medium'), low: crear('low'), excluded: crear('excluded') };
}

function esObjeto(valor: unknown): valor is Json {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function obj(valor: unknown): Json {
  return esObjeto(valor) ? { ...valor } : {};
}

function lista(valor: unknown): Json[] {
  return Array.isArray(valor) ? valor.filter(esObjeto) : [];
}

function textos(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.filter((v) => typeof v === 'string' || typeof v === 'number').map(String) : [];
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor : valor == null ? '' : String(valor);
}

function entero(valor: unknown): number | null {
  const n = typeof valor === 'number' ? valor : typeof valor === 'string' && valor.trim() ? Number(valor) : NaN;
  return Number.isFinite(n) ? n : null;
}

function par(valor: unknown): [number | null, number | null] {
  const v = Array.isArray(valor) ? valor : [];
  return [entero(v[0]), entero(v[1])];
}
