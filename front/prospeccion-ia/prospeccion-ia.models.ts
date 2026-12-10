/**
 * Contratos de msa-prospeccion (Prospección IA). Solo los campos que usan las pantallas.
 */

/** Respuesta de cualquier llamada: ok o el motivo (messageKey lbl* del servicio). */
export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  messageKey?: string;
  detail?: string;
}

export interface Page<T> {
  content: T[];
  totalElements: number;
  number: number;
  size: number;
  first: boolean;
  last: boolean;
}

// ---------- Panel (6.1) ----------

export interface Funnel {
  processed: number;
  qualified: number;
  contacts: number;
  drafted: number;
  approved: number;
  sent: number;
  replied: number;
  /** 5.6: pasaron al vendedor con su tarea en el CRM. */
  handedOff: number;
}

export interface Outcomes {
  discardedByAi: number;
  withoutEmail: number;
  excluded: number;
  draftsToReview: number;
  draftsDiscarded: number;
  draftsExpired: number;
  queued: number;
  failed: number;
  cancelled: number;
  bounced: number;
  unsubscribed: number;
  /** Envíos con apertura por píxel: dato aproximado (5.4), apagado por defecto. */
  opened: number;
}

export interface Rates {
  qualification: number | null;
  approval: number | null;
  reply: number | null;
  bounce: number | null;
  unsubscribe: number | null;
}

export interface LastRun {
  id: number;
  naturalQuery: string | null;
  statusCode: string;
  createdDate: string | null;
}

export interface Pending {
  draftsToReview: number;
  queued: number;
  nextScheduled: string | null;
  activeCampaigns: number;
  lastRun: LastRun | null;
}

export interface Dashboard {
  from: string;
  to: string;
  searchRunId: number | null;
  searchRuns: number;
  funnel: Funnel;
  outcomes: Outcomes;
  rates: Rates;
  pending: Pending;
}

export interface CreditSummary {
  provider: string;
  period: string;
  credits: number;
  monthlyBudget: number;
  percentUsed: number | null;
  perSearchRunLimit: number;
  costUsd: number | null;
  providerRemaining: number | null;
  providerNote: string | null;
  status: 'OK' | 'WARNING' | 'EXCEEDED' | string;
}

export interface SearchRun {
  id: number;
  naturalQuery: string | null;
  filtersJson: string | null;
  statusCode: string;
  status: string | null;
  errorDetail: string | null;
  foundCount: number;
  newCount: number;
  qualifiedCount: number;
  scheduled: boolean;
  /** DAILY o WEEKLY. */
  frequency: string | null;
  parentSearchRunId: number | null;
  createdDate: string | null;
  /** Resultado de la_apolloseen -> cantidad (CREADO, DESCARTADO_IA, SIN_CORREO, EXCLUIDO). */
  results: Record<string, number> | null;
}

// ---------- Búsqueda (3.2) ----------

export interface SearchFilters {
  personTitles: string[];
  personSeniorities: string[];
  organizationLocations: string[];
  organizationIndustries: string[];
  organizationNumEmployeesRanges: string[];
  keywords: string[];
  /** Solo en la respuesta de interpret. */
  model?: string | null;
}

export interface PreviewPerson {
  firstName: string | null;
  lastNameObfuscated: string | null;
  title: string | null;
  organizationName: string | null;
  hasEmail: boolean | null;
  alreadySeen: boolean;
}

export interface SearchPreview {
  totalEntries: number;
  newInSample: number;
  filters: SearchFilters;
  sample: PreviewPerson[];
}

export interface SearchResultRow {
  /** Identifica a la persona para desbloquearla o descartarla (la_apolloseen.ID). */
  id: number;
  /** PENDIENTE (por decidir), EN_PROCESO, CREADO, DESCARTADO_PM, DESCARTADO_IA, SIN_CORREO o EXCLUIDO. */
  result: 'PENDIENTE' | 'EN_PROCESO' | 'CREADO' | 'DESCARTADO_PM' | 'DESCARTADO_IA' | 'SIN_CORREO' | 'EXCLUIDO' | string;
  score: number | null;
  pmLeafletContactId: number | null;
  firstName: string | null;
  /** Apollo solo da el apellido ofuscado ("Ba***s") hasta desbloquear. */
  lastName: string | null;
  title: string | null;
  organizationName: string | null;
  hasEmail: boolean | null;
}

/** Respuesta de desbloquear a una persona: dice si quedó el contacto y el borrador en Por Aprobar. */
export interface UnlockResult {
  id: number;
  result: string;
  pmLeafletContactId: number | null;
  drafted: boolean;
  message: string;
}

// ---------- Bandeja (5.1) ----------

export interface Draft {
  id: number;
  pmLeafletContactId: number;
  subject: string;
  body: string;
  bodyText: string;
  version: number;
  statusCode: string;
  editedByHuman: boolean;
  model: string | null;
  promptVersion: string | null;
  words: number | null;
  warnings: string[] | null;
  contactName: string | null;
  contactTitle: string | null;
  contactEmail: string | null;
  organizationName: string | null;
  createdDate: string | null;
  discardReason: string | null;
  scheduledAt: string | null;
  versions: number | null;
}

// ---------- Configuración (6.2) ----------

/** Configuración vigente del tenant (la_tenantconfig). El perfil viaja como texto JSON. */
export interface TenantConfig {
  id: number | null;
  profileOfInterest: string | null;
  baseMessage: string | null;
  scoreThreshold: number | null;
  dailySendLimit: number | null;
  minSpacingSeconds: number | null;
  companyLinkedinUrl: string | null;
}

/** Una fila del historial de versiones. */
export interface TenantConfigVersion {
  id: number;
  active: boolean;
  createdDate: string | null;
  createdBy: string | null;
  profileVersion: number | null;
  companyName: string | null;
  scoreThreshold: number | null;
  dailySendLimit: number | null;
  minSpacingSeconds: number | null;
  hasBaseMessage: boolean;
}
