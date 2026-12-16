/**
 * Sectores de Apollo en español. La persona escribe "salud" o "tecnología" y se traduce al nombre exacto que Apollo
 * entiende (inglés y minúsculas): si el nombre no coincide, Apollo no devuelve a nadie.
 *
 * [nombre de Apollo, nombre en español, otras formas de decirlo separadas por coma (sin tildes)]
 */
export const SECTORES_APOLLO: [string, string, string][] = [
  ['information technology & services', 'Tecnología y Servicios de TI', 'tecnologia, tecnologico, ti, it, sistemas, informatica, tecnologias de la informacion'],
  ['computer software', 'Software', 'software, desarrollo de software, aplicaciones, tecnologia, tecnologico'],
  ['internet', 'Internet', 'internet, plataformas digitales, digital'],
  ['telecommunications', 'Telecomunicaciones', 'telecomunicaciones, telecom, telefonia, tecnologia, tecnologico'],
  ['computer & network security', 'Ciberseguridad', 'ciberseguridad, seguridad informatica'],
  ['hospital & health care', 'Salud (Hospitales y Clínicas)', 'salud, clinicas, hospitales, medicina, medico, ips, eps, sector salud'],
  ['medical practice', 'Consultorios Médicos', 'consultorios, consultorios medicos, salud, medicos'],
  ['pharmaceuticals', 'Farmacéutico', 'farmaceutico, farmacia, farmacias, laboratorios, salud'],
  ['medical devices', 'Equipos Médicos', 'equipos medicos, dispositivos medicos, salud'],
  ['health, wellness & fitness', 'Bienestar', 'bienestar, gimnasios, fitness, salud'],
  ['financial services', 'Servicios Financieros', 'financiero, financieros, finanzas, servicios financieros'],
  ['banking', 'Banca', 'banca, banco, bancos, bancario'],
  ['insurance', 'Seguros', 'seguros, aseguradora, aseguradoras'],
  ['accounting', 'Contabilidad', 'contabilidad, contable, contadores'],
  ['retail', 'Comercio (Retail)', 'comercio, retail, tiendas, almacenes, venta minorista'],
  ['wholesale', 'Comercio Mayorista', 'mayorista, mayoristas, distribucion, distribuidores'],
  ['consumer goods', 'Consumo Masivo', 'consumo masivo, bienes de consumo, consumo'],
  ['food & beverages', 'Alimentos y Bebidas', 'alimentos, bebidas, alimentos y bebidas'],
  ['food production', 'Producción de Alimentos', 'produccion de alimentos, alimenticio, alimentos'],
  ['restaurants', 'Restaurantes', 'restaurantes, gastronomia'],
  ['hospitality', 'Hotelería', 'hoteleria, hoteles, hotel'],
  ['leisure, travel & tourism', 'Turismo', 'turismo, viajes, turistico'],
  ['construction', 'Construcción', 'construccion, constructoras, constructora, obras'],
  ['real estate', 'Inmobiliario', 'inmobiliario, inmobiliaria, bienes raices, finca raiz'],
  ['civil engineering', 'Ingeniería Civil', 'ingenieria civil, infraestructura, ingenieria'],
  ['architecture & planning', 'Arquitectura', 'arquitectura, arquitectos, diseno arquitectonico'],
  ['mechanical or industrial engineering', 'Ingeniería Industrial', 'ingenieria industrial, industrial, ingenieria mecanica, ingenieria'],
  ['machinery', 'Maquinaria', 'maquinaria, equipos industriales'],
  ['automotive', 'Automotriz', 'automotriz, automoviles, carros, vehiculos, concesionarios'],
  ['oil & energy', 'Petróleo y Energía', 'petroleo, energia, hidrocarburos, gas, petrolero'],
  ['renewables & environment', 'Energías Renovables', 'renovables, energias renovables, solar, ambiental, medio ambiente'],
  ['utilities', 'Servicios Públicos', 'servicios publicos, acueducto, electricidad'],
  ['mining & metals', 'Minería', 'mineria, minero, metales, minas'],
  ['chemicals', 'Químicos', 'quimicos, quimica, quimico'],
  ['plastics', 'Plásticos', 'plasticos, plastico'],
  ['textiles', 'Textil', 'textil, textiles, telas, confecciones'],
  ['apparel & fashion', 'Moda', 'moda, ropa, prendas, vestuario'],
  ['logistics & supply chain', 'Logística', 'logistica, cadena de suministro, bodegas'],
  ['transportation/trucking/railroad', 'Transporte', 'transporte, transportadora, carga, camiones'],
  ['airlines/aviation', 'Aviación', 'aviacion, aerolineas, aereo'],
  ['farming', 'Agro', 'agro, agricultura, agropecuario, agricola, campo'],
  ['education management', 'Educación', 'educacion, colegios, educativo, academico'],
  ['higher education', 'Universidades', 'universidades, universidad, educacion superior'],
  ['e-learning', 'Educación Virtual', 'educacion virtual, e-learning, cursos en linea'],
  ['marketing & advertising', 'Mercadeo y Publicidad', 'mercadeo, marketing, publicidad, agencias'],
  ['media production', 'Medios', 'medios, produccion audiovisual, comunicaciones'],
  ['management consulting', 'Consultoría', 'consultoria, consultores, consultora, asesoria'],
  ['legal services', 'Servicios Legales', 'servicios legales, legal, juridico'],
  ['law practice', 'Firmas de Abogados', 'abogados, firmas de abogados, derecho'],
  ['human resources', 'Recursos Humanos', 'recursos humanos, rrhh, talento humano'],
  ['staffing & recruiting', 'Selección de Personal', 'seleccion de personal, reclutamiento, temporales'],
  ['security & investigations', 'Seguridad Privada', 'seguridad privada, vigilancia, seguridad'],
  ['facilities services', 'Servicios de Instalaciones', 'servicios de instalaciones, mantenimiento, aseo'],
  ['government administration', 'Gobierno', 'gobierno, publico, sector publico, alcaldias, entidades publicas'],
  ['nonprofit organization management', 'Sin Ánimo de Lucro', 'sin animo de lucro, fundaciones, ong'],
  ['electrical/electronic manufacturing', 'Electrónica y Eléctricos', 'electronica, electricos, electrico, fabricacion electronica'],
  ['packaging & containers', 'Empaques', 'empaques, empaque, envases, embalaje'],
  ['printing', 'Imprentas', 'imprenta, imprentas, impresion, artes graficas'],
  ['paper & forest products', 'Papel y Forestal', 'papel, forestal, madera, carton'],
  ['building materials', 'Materiales de Construcción', 'materiales de construccion, cemento, ferreteria'],
  ['furniture', 'Muebles', 'muebles, mobiliario'],
  ['cosmetics', 'Cosméticos', 'cosmeticos, belleza, cuidado personal'],
  ['consumer electronics', 'Electrónica de Consumo', 'electrodomesticos, electronica de consumo'],
  ['supermarkets', 'Supermercados', 'supermercados, supermercado, grandes superficies'],
  ['dairy', 'Lácteos', 'lacteos, leche, lacteo'],
  ['fishery', 'Pesca', 'pesca, pesquero, acuicultura'],
  ['ranching', 'Ganadería', 'ganaderia, ganado, ganadero'],
  ['veterinary', 'Veterinaria', 'veterinaria, veterinarios, mascotas'],
  ['biotechnology', 'Biotecnología', 'biotecnologia, biotech'],
  ['mental health care', 'Salud Mental', 'salud mental, psicologia, psiquiatria'],
  ['investment management', 'Inversiones', 'inversiones, fondos, gestion de activos'],
  ['venture capital & private equity', 'Capital de Riesgo', 'capital de riesgo, capital privado'],
  ['information services', 'Servicios de Información', 'servicios de informacion, datos'],
  ['outsourcing/offshoring', 'Outsourcing', 'outsourcing, tercerizacion, bpo, call center, contact center'],
  ['events services', 'Eventos', 'eventos, organizacion de eventos'],
  ['entertainment', 'Entretenimiento', 'entretenimiento, espectaculos'],
  ['sports', 'Deportes', 'deportes, deportivo, clubes'],
  ['import & export', 'Importación y Exportación', 'importacion, exportacion, comercio exterior'],
  ['maritime', 'Marítimo y Puertos', 'maritimo, puertos, naviera, navieras'],
  ['package/freight delivery', 'Mensajería y Carga', 'mensajeria, paqueteria, carga, envios'],
  ['warehousing', 'Bodegaje', 'bodegaje, almacenamiento, bodegas'],
  ['public safety', 'Seguridad Pública', 'seguridad publica'],
  ['religious institutions', 'Instituciones Religiosas', 'iglesias, religiosas, religioso'],
  ['primary/secondary education', 'Colegios', 'colegios, escuelas, educacion basica'],
  ['research', 'Investigación', 'investigacion, centros de investigacion'],
];

/** Minúsculas, sin tildes y con espacios simples: así "Tecnología" y "tecnologia" son lo mismo. */
export function sinTildes(texto: string): string {
  return String(texto).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
}

export interface SectoresTraducidos {
  /** Nombres exactos de Apollo, sin repetir. */
  apollo: string[];
  /** Los mismos, en español, para mostrarle a la persona qué se va a buscar. */
  entendidos: string[];
  /** Lo que no se pudo traducir. */
  noReconocidos: string[];
}

/** Traduce lo que escribió la persona (español, uno por línea o con comas) a los sectores de Apollo. */
export function traducirSectores(texto: string | null | undefined): SectoresTraducidos {
  const resultado: SectoresTraducidos = { apollo: [], entendidos: [], noReconocidos: [] };
  String(texto ?? '').split(/[\n,;]/).map((t) => t.trim()).filter(Boolean).forEach((termino) => {
    const q = sinTildes(termino);
    const formas = (fila: [string, string, string]) => fila[2].split(',').map(sinTildes);
    // Ya es un nombre de Apollo (por ejemplo lo propuso la IA): se respeta tal cual.
    let encontrados = SECTORES_APOLLO.filter((fila) => fila[0] === q);
    if (!encontrados.length) {
      encontrados = SECTORES_APOLLO.filter((fila) => sinTildes(fila[1]) === q || formas(fila).includes(q));
    }
    if (!encontrados.length && q.length >= 4) {
      encontrados = SECTORES_APOLLO.filter((fila) => sinTildes(fila[1]).includes(q) || formas(fila).some((f) => f.includes(q)));
    }
    if (!encontrados.length) {
      resultado.noReconocidos.push(termino);
      return;
    }
    encontrados.forEach(([apollo, nombre]) => {
      if (!resultado.apollo.includes(apollo)) {
        resultado.apollo.push(apollo);
        resultado.entendidos.push(nombre);
      }
    });
  });
  return resultado;
}

/** Nombre en español de un sector de Apollo; si no está en la lista, el mismo texto. */
export function nombreSectorEs(apollo: string): string {
  return SECTORES_APOLLO.find((fila) => fila[0] === apollo)?.[1] ?? apollo;
}
