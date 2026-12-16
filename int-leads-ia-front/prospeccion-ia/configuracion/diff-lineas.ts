/**
 * Comparación línea a línea entre dos textos, al estilo de GitHub: lo quitado en rojo (−), lo agregado en verde (+).
 * Se usa en el historial de la configuración para ver qué cambió una versión respecto a la anterior.
 */
export type TipoLinea = 'igual' | 'agregada' | 'quitada' | 'pliegue';

export interface LineaDiff {
  tipo: TipoLinea;
  texto: string;
}

/** Por encima de este tamaño (líneas × líneas) no se calcula el LCS: se muestra todo lo de antes como quitado y lo nuevo como agregado. */
const MAXIMO_CELDAS = 4_000_000;

const lineas = (texto: string | null | undefined): string[] => (texto ? texto.split(/\r?\n/) : []);

/** Diferencias por líneas (subsecuencia común más larga). */
export function diffLineas(antes: string | null | undefined, despues: string | null | undefined): LineaDiff[] {
  const a = lineas(antes);
  const b = lineas(despues);
  const n = a.length;
  const m = b.length;
  if (n * m > MAXIMO_CELDAS) {
    return [...a.map((texto): LineaDiff => ({ tipo: 'quitada', texto })), ...b.map((texto): LineaDiff => ({ tipo: 'agregada', texto }))];
  }
  // dp[i][j] = largo de la subsecuencia común de a[i..] y b[j..].
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const salida: LineaDiff[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      salida.push({ tipo: 'igual', texto: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      salida.push({ tipo: 'quitada', texto: a[i++] });
    } else {
      salida.push({ tipo: 'agregada', texto: b[j++] });
    }
  }
  while (i < n) {
    salida.push({ tipo: 'quitada', texto: a[i++] });
  }
  while (j < m) {
    salida.push({ tipo: 'agregada', texto: b[j++] });
  }
  return salida;
}

/**
 * Pliega los tramos largos sin cambios (como GitHub): deja `contexto` líneas iguales antes y después de cada cambio
 * y reemplaza el resto por una línea "N líneas sin cambios".
 */
export function plegar(diff: LineaDiff[], contexto = 3): LineaDiff[] {
  const cerca = diff.map(() => false);
  diff.forEach((l, k) => {
    if (l.tipo !== 'igual') {
      for (let d = Math.max(0, k - contexto); d <= Math.min(diff.length - 1, k + contexto); d++) {
        cerca[d] = true;
      }
    }
  });
  const salida: LineaDiff[] = [];
  let ocultas = 0;
  const cerrarPliegue = () => {
    if (ocultas > 0) {
      salida.push({ tipo: 'pliegue', texto: ocultas === 1 ? '1 línea sin cambios' : `${ocultas} líneas sin cambios` });
      ocultas = 0;
    }
  };
  diff.forEach((l, k) => {
    if (l.tipo === 'igual' && !cerca[k]) {
      ocultas++;
    } else {
      cerrarPliegue();
      salida.push(l);
    }
  });
  cerrarPliegue();
  return salida;
}

/** Cuántas líneas se agregaron y cuántas se quitaron. */
export function resumenDiff(diff: LineaDiff[]): { agregadas: number; quitadas: number } {
  return {
    agregadas: diff.filter((l) => l.tipo === 'agregada').length,
    quitadas: diff.filter((l) => l.tipo === 'quitada').length,
  };
}
