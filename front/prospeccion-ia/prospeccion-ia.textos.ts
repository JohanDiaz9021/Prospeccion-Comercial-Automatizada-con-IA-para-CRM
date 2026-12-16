/**
 * Textos fijos de Prospección IA. Las claves lbl* son las que responde msa-prospeccion; si el tenant no las tiene en
 * sus etiquetas, se muestra este texto.
 */
import { ApiResult } from './prospeccion-ia.models';

export const MENSAJES: Record<string, string> = {
  lblValidationError: 'Revise los datos enviados.',
  lblNotFound: 'No se encontró el registro.',
  lblAccessDenied: 'No tiene permiso para esta operación. Pídalo al administrador de Seguridad Interna.',
  lblUnauthorized: 'La sesión venció. Vuelva a iniciar sesión.',
  lblTenantNotAllowed: 'Prospección IA no está habilitada para esta empresa.',
  lblUserNotFound: 'Su usuario no existe en esta empresa.',
  lblExternalServiceError: 'Un servicio externo no respondió. Intente de nuevo en unos minutos.',
  lblUnexpectedError: 'Ocurrió un error inesperado. Intente de nuevo.',
  lblConflict: 'Otra persona cambió este borrador mientras usted lo editaba. Recárguelo e intente de nuevo.',
  lblProfileMissing: 'Falta configurar el perfil de interés.',
  lblBaseMessageMissing: 'Falta configurar el mensaje base.',
  lblDraftNotValid: 'No se logró un borrador que cumpla las reglas del mensaje base. Intente de nuevo.',
  lblDraftAlreadyApproved: 'Este contacto ya tiene un borrador aprobado.',
  lblDraftNotPending: 'Este borrador ya fue aprobado, descartado o venció. Recargue la bandeja.',
  lblContactWithoutEmail: 'El contacto no tiene un correo de trabajo verificado. No se puede enviar.',
  lblContactSuppressed: 'Este contacto pidió no recibir más correos (o su correo rebotó). No se le puede escribir.',
  lblCreditLimit: 'Se alcanzó el tope de créditos de la campaña o del mes.',
  lblConfigMissing: 'Falta la configuración de la prospección (perfil de interés, umbral y mensaje base).',
  lblSearchNotUnderstood: 'No se entendió a quién buscar. Escriba el cargo, el sector o la ciudad, por ejemplo: gerentes de TI de clínicas en Bogotá.',
  lblSearchFiltersEmpty: 'Agregue al menos un cargo, un nivel, un sector o una palabra clave antes de buscar.',
  lblProfileInvalid: 'El perfil de interés no es válido. Revise las secciones marcadas.',
  lblPendingValidation: 'El perfil o el mensaje base tienen marcas [validar] sin resolver. Quítelas antes de guardar.',
};

/** Niveles de prioridad del perfil de interés, en el orden en que se muestran. */
export const PRIORIDADES: [Prioridad, string][] = [['high', 'Alta'], ['medium', 'Media'], ['low', 'Baja'], ['excluded', 'Excluidos']];

export type Prioridad = 'high' | 'medium' | 'low' | 'excluded';

/** Texto para el usuario de una respuesta fallida. */
export function textoError(res: ApiResult<unknown>): string {
  if (res.status === 0) {
    return 'No hay conexión con Prospección IA. Revise su red e intente de nuevo.';
  }
  if (res.messageKey && MENSAJES[res.messageKey]) {
    return MENSAJES[res.messageKey];
  }
  return res.detail || MENSAJES['lblUnexpectedError'];
}

export const ESTADOS_BORRADOR: Record<string, { clase: string; texto: string }> = {
  '1': { clase: 'warning', texto: 'Por Revisar' },
  '2': { clase: 'success', texto: 'Aprobado' },
  '3': { clase: 'error', texto: 'Descartado' },
  '4': { clase: '', texto: 'Vencido' },
};

export const ESTADOS_BUSQUEDA: Record<string, string> = {
  '1': 'Pendiente',
  '2': 'En Curso',
  '3': 'Terminada',
  '4': 'Fallida',
};

export const CLASES_BUSQUEDA: Record<string, string> = { '1': 'info', '2': 'warning', '3': 'success', '4': 'error' };

export const RESULTADOS_BUSQUEDA: Record<string, { clase: string; texto: string }> = {
  CREADO: { clase: 'success', texto: 'Contacto con Borrador' },
  DESCARTADO_IA: { clase: '', texto: 'Descartado por la IA' },
  SIN_CORREO: { clase: 'warning', texto: 'Sin Correo' },
  EXCLUIDO: { clase: 'error', texto: 'Excluido' },
  PENDIENTE: { clase: 'info', texto: 'Por Decidir' },
  EN_PROCESO: { clase: 'warning', texto: 'Desbloqueando' },
  DESCARTADO_PM: { clase: '', texto: 'Descartado' },
};

export const FRECUENCIAS: Record<string, string> = { DAILY: 'Diaria', WEEKLY: 'Semanal' };

/** Niveles de cargo de Apollo (sy_mastertable 605). */
export const NIVELES_APOLLO: [string, string][] = [['owner', 'Dueño'], ['founder', 'Fundador'], ['c_suite', 'Alta Dirección'],
  ['partner', 'Socio'], ['vp', 'Vicepresidente'], ['head', 'Jefe de Área'], ['director', 'Director'], ['manager', 'Gerente'],
  ['senior', 'Profesional Sénior'], ['entry', 'Nivel Inicial'], ['intern', 'Practicante']];

/** Tamaños de empresa de Apollo (sy_mastertable 606). */
export const TAMANOS_APOLLO: [string, string][] = [['1,10', '1 a 10'], ['11,50', '11 a 50'], ['51,200', '51 a 200'],
  ['201,500', '201 a 500'], ['501,1000', '501 a 1.000'], ['1001,5000', '1.001 a 5.000'], ['5001,10000', '5.001 a 10.000'],
  ['10001,', 'Más de 10.000']];

export const ESTADOS_CREDITO: Record<string, { clase: string; texto: string }> = {
  OK: { clase: 'ok', texto: 'OK' },
  WARNING: { clase: 'medio', texto: 'Alerta' },
  EXCEEDED: { clase: 'mal', texto: 'Sin Cupo' },
};

/** Avisos de las reglas del mensaje base (DraftRules del servicio). */
export const AVISOS_BORRADOR: Record<string, string> = {
  SUBJECT_TOO_LONG: 'El asunto pasa de 60 caracteres.',
  TOO_SHORT: 'El cuerpo tiene menos de 90 palabras.',
  TOO_LONG: 'El cuerpo pasa de 160 palabras.',
  NUMBER_NOT_IN_DATA: 'Tiene un número que no está en el mensaje base ni en los datos: puede ser inventado.',
  EXCLAMATIONS: 'Tiene signos de exclamación seguidos.',
  EMOJI: 'Tiene emojis.',
  SHOUTING: 'Tiene palabras seguidas en mayúsculas.',
  SIGNATURE_MISSING: 'No está la firma del mensaje base.',
  MARKS_LEFT: 'Quedó una marca {{...}} o [[...]] sin llenar.',
  EMPTY_SUBJECT: 'El asunto está vacío.',
  EMPTY_BODY: 'El cuerpo está vacío.',
  SUBJECT_UNUSABLE: 'El asunto pasa de 150 caracteres.',
};

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** "2026-11-24T07:00:00" -> fecha DD/MM/AAAA, hora HH:mm y día (estándar 6.5). */
export function partesFecha(iso: string | null | undefined): { fecha: string; hora: string; dia: string } {
  if (!iso) {
    return { fecha: '—', hora: '—', dia: '' };
  }
  const [f, h = '00:00'] = iso.split('T');
  const [a, m, d] = f.split('-');
  return { fecha: `${d}/${m}/${a}`, hora: h.slice(0, 5), dia: DIAS[new Date(`${f}T12:00:00`).getDay()] };
}

export function numero(valor: number | null | undefined, decimales = 0): string {
  if (valor == null) {
    return '—';
  }
  return Number(valor).toLocaleString('es-CO', { maximumFractionDigits: decimales });
}

export function porcentaje(valor: number | null | undefined): string {
  return valor == null ? '—' : `${String(valor).replace('.', ',')} %`;
}

/** Hoy en Colombia, AAAA-MM-DD. */
export function hoyColombia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
}

/** Cargos para elegir en la búsqueda: el nombre en español y cómo se busca en Apollo (español e inglés). */
export const CARGOS_COMUNES: { texto: string; valores: string[] }[] = [
  { texto: 'Gerente General', valores: ['Gerente General', 'CEO'] },
  { texto: 'Gerente de TI', valores: ['Gerente de TI', 'IT Manager'] },
  { texto: 'Director de Tecnología', valores: ['Director de Tecnología', 'CTO'] },
  { texto: 'Jefe de Sistemas', valores: ['Jefe de Sistemas', 'Head of IT'] },
  { texto: 'Director Financiero', valores: ['Director Financiero', 'CFO'] },
  { texto: 'Gerente Financiero', valores: ['Gerente Financiero', 'Finance Manager'] },
  { texto: 'Gerente de Operaciones', valores: ['Gerente de Operaciones', 'Operations Manager'] },
  { texto: 'Gerente Comercial', valores: ['Gerente Comercial', 'Sales Manager'] },
  { texto: 'Director Comercial', valores: ['Director Comercial', 'Sales Director'] },
  { texto: 'Gerente de Compras', valores: ['Gerente de Compras', 'Purchasing Manager'] },
  { texto: 'Gerente de Recursos Humanos', valores: ['Gerente de Recursos Humanos', 'HR Manager'] },
  { texto: 'Gerente de Logística', valores: ['Gerente de Logística', 'Logistics Manager'] },
  { texto: 'Gerente de Mercadeo', valores: ['Gerente de Mercadeo', 'Marketing Manager'] },
  { texto: 'Gerente Administrativo', valores: ['Gerente Administrativo', 'Administrative Manager'] },
  { texto: 'Gerente de Proyectos', valores: ['Gerente de Proyectos', 'Project Manager'] },
  { texto: 'Contador', valores: ['Contador', 'Accountant'] },
];

/** Países y sus ciudades principales, con el nombre que entiende Apollo ("Ciudad, País"). */
export const PAISES_APOLLO: { texto: string; valor: string; ciudades: [string, string][] }[] = [
  { texto: 'Colombia', valor: 'Colombia', ciudades: [['Bogotá', 'Bogota, Colombia'], ['Medellín', 'Medellin, Colombia'], ['Cali', 'Cali, Colombia'], ['Barranquilla', 'Barranquilla, Colombia'], ['Cartagena', 'Cartagena, Colombia'], ['Bucaramanga', 'Bucaramanga, Colombia'], ['Pereira', 'Pereira, Colombia'], ['Manizales', 'Manizales, Colombia'], ['Cúcuta', 'Cucuta, Colombia'], ['Ibagué', 'Ibague, Colombia'], ['Santa Marta', 'Santa Marta, Colombia'], ['Villavicencio', 'Villavicencio, Colombia'], ['Pasto', 'Pasto, Colombia'], ['Neiva', 'Neiva, Colombia'], ['Armenia', 'Armenia, Colombia'], ['Montería', 'Monteria, Colombia'], ['Tunja', 'Tunja, Colombia'], ['Valledupar', 'Valledupar, Colombia'], ['Popayán', 'Popayan, Colombia']] },
  { texto: 'México', valor: 'Mexico', ciudades: [['Ciudad de México', 'Mexico City, Mexico'], ['Guadalajara', 'Guadalajara, Mexico'], ['Monterrey', 'Monterrey, Mexico'], ['Puebla', 'Puebla, Mexico'], ['Querétaro', 'Queretaro, Mexico'], ['Tijuana', 'Tijuana, Mexico'], ['Mérida', 'Merida, Mexico'], ['León', 'Leon, Mexico']] },
  { texto: 'Perú', valor: 'Peru', ciudades: [['Lima', 'Lima, Peru'], ['Arequipa', 'Arequipa, Peru'], ['Trujillo', 'Trujillo, Peru'], ['Cusco', 'Cusco, Peru'], ['Chiclayo', 'Chiclayo, Peru'], ['Piura', 'Piura, Peru']] },
  { texto: 'Chile', valor: 'Chile', ciudades: [['Santiago', 'Santiago, Chile'], ['Valparaíso', 'Valparaiso, Chile'], ['Concepción', 'Concepcion, Chile'], ['Antofagasta', 'Antofagasta, Chile'], ['Viña del Mar', 'Vina del Mar, Chile']] },
  { texto: 'Ecuador', valor: 'Ecuador', ciudades: [['Quito', 'Quito, Ecuador'], ['Guayaquil', 'Guayaquil, Ecuador'], ['Cuenca', 'Cuenca, Ecuador'], ['Manta', 'Manta, Ecuador']] },
  { texto: 'Panamá', valor: 'Panama', ciudades: [['Ciudad de Panamá', 'Panama City, Panama'], ['Colón', 'Colon, Panama'], ['David', 'David, Panama']] },
  { texto: 'Costa Rica', valor: 'Costa Rica', ciudades: [['San José', 'San Jose, Costa Rica'], ['Alajuela', 'Alajuela, Costa Rica'], ['Heredia', 'Heredia, Costa Rica'], ['Cartago', 'Cartago, Costa Rica']] },
  { texto: 'Argentina', valor: 'Argentina', ciudades: [['Buenos Aires', 'Buenos Aires, Argentina'], ['Córdoba', 'Cordoba, Argentina'], ['Rosario', 'Rosario, Argentina'], ['Mendoza', 'Mendoza, Argentina']] },
  { texto: 'República Dominicana', valor: 'Dominican Republic', ciudades: [['Santo Domingo', 'Santo Domingo, Dominican Republic'], ['Santiago de los Caballeros', 'Santiago de los Caballeros, Dominican Republic'], ['Punta Cana', 'Punta Cana, Dominican Republic']] },
  { texto: 'Guatemala', valor: 'Guatemala', ciudades: [['Ciudad de Guatemala', 'Guatemala City, Guatemala'], ['Quetzaltenango', 'Quetzaltenango, Guatemala']] },
  { texto: 'Estados Unidos', valor: 'United States', ciudades: [['Miami', 'Miami, United States'], ['Nueva York', 'New York, United States'], ['Houston', 'Houston, United States'], ['Los Ángeles', 'Los Angeles, United States'], ['Chicago', 'Chicago, United States'], ['Dallas', 'Dallas, United States'], ['Orlando', 'Orlando, United States']] },
  { texto: 'España', valor: 'Spain', ciudades: [['Madrid', 'Madrid, Spain'], ['Barcelona', 'Barcelona, Spain'], ['Valencia', 'Valencia, Spain'], ['Sevilla', 'Seville, Spain'], ['Bilbao', 'Bilbao, Spain'], ['Málaga', 'Malaga, Spain']] },
];
