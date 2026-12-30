import { decode } from "jpeg-js";

export type RespuestaOMR = "A" | "B" | "C" | "D" | "MULTIPLE" | null;

type ImagenGris = {
  width: number;
  height: number;
  data: Uint8Array;
};

type ComponenteNegro = {
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centroX: number;
  centroY: number;
};

type PuntoHomografia = {
  x: number;
  y: number;
  u: number;
  v: number;
};

const ALFABETO_BASE64 =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const convertirBase64ABytes = (base64: string) => {
  const limpio = base64
    .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "")
    .replace(/\s/g, "");

  const padding = limpio.endsWith("==") ? 2 : limpio.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array(Math.floor((limpio.length * 3) / 4) - padding);

  let buffer = 0;
  let bits = 0;
  let indiceSalida = 0;

  for (let indice = 0; indice < limpio.length; indice += 1) {
    const caracter = limpio[indice];

    if (caracter === "=") {
      break;
    }

    const valor = ALFABETO_BASE64.indexOf(caracter);

    if (valor < 0) {
      continue;
    }

    buffer = ((buffer << 6) | valor) & 0xffff;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      bytes[indiceSalida] = (buffer >> bits) & 0xff;
      indiceSalida += 1;
      buffer &= (1 << bits) - 1;
    }
  }

  return indiceSalida === bytes.length
    ? bytes
    : bytes.subarray(0, indiceSalida);
};

const convertirImagenAGris = (imagen: {
  width: number;
  height: number;
  data: Uint8Array;
}): ImagenGris => {
  const totalPixeles = imagen.width * imagen.height;
  const gris = new Uint8Array(totalPixeles);

  for (let indice = 0; indice < totalPixeles; indice += 1) {
    const posicion = indice * 4;
    const rojo = imagen.data[posicion];
    const verde = imagen.data[posicion + 1];
    const azul = imagen.data[posicion + 2];

    // Aproximación entera de luminancia: evita operaciones de coma flotante
    // en cada píxel y conserva una escala de grises adecuada para OMR.
    gris[indice] = (77 * rojo + 150 * verde + 29 * azul) >> 8;
  }

  return {
    width: imagen.width,
    height: imagen.height,
    data: gris,
  };
};

const encontrarMarcadores = (imagen: ImagenGris) => {
  const { width, height, data } = imagen;
  const totalPixeles = width * height;
  const visitados = new Uint8Array(totalPixeles);
  const cola = new Int32Array(totalPixeles);
  const componentes: ComponenteNegro[] = [];
  const umbralNegro = 92;
  const areaMinima = Math.max(180, Math.round(totalPixeles * 0.00025));
  const areaMaxima = Math.round(totalPixeles * 0.025);
  const ladoMinimo = Math.max(10, Math.round(Math.min(width, height) * 0.008));
  const ladoMaximo = Math.round(Math.min(width, height) * 0.18);

  for (let inicio = 0; inicio < totalPixeles; inicio += 1) {
    if (visitados[inicio]) {
      continue;
    }

    visitados[inicio] = 1;

    if (data[inicio] >= umbralNegro) {
      continue;
    }

    let cabeza = 0;
    let final = 0;
    cola[final] = inicio;
    final += 1;

    let area = 0;
    let minX = inicio % width;
    let maxX = minX;
    let minY = Math.floor(inicio / width);
    let maxY = minY;

    while (cabeza < final) {
      const posicion = cola[cabeza];
      cabeza += 1;
      area += 1;

      const x = posicion % width;
      const y = Math.floor(posicion / width);

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const vecino = posicion - 1;
        if (!visitados[vecino]) {
          visitados[vecino] = 1;
          if (data[vecino] < umbralNegro) {
            cola[final] = vecino;
            final += 1;
          }
        }
      }

      if (x + 1 < width) {
        const vecino = posicion + 1;
        if (!visitados[vecino]) {
          visitados[vecino] = 1;
          if (data[vecino] < umbralNegro) {
            cola[final] = vecino;
            final += 1;
          }
        }
      }

      if (y > 0) {
        const vecino = posicion - width;
        if (!visitados[vecino]) {
          visitados[vecino] = 1;
          if (data[vecino] < umbralNegro) {
            cola[final] = vecino;
            final += 1;
          }
        }
      }

      if (y + 1 < height) {
        const vecino = posicion + width;
        if (!visitados[vecino]) {
          visitados[vecino] = 1;
          if (data[vecino] < umbralNegro) {
            cola[final] = vecino;
            final += 1;
          }
        }
      }
    }

    const ancho = maxX - minX + 1;
    const alto = maxY - minY + 1;
    const proporcion = ancho / alto;
    const relleno = area / (ancho * alto);

    if (
      area >= areaMinima &&
      area <= areaMaxima &&
      ancho >= ladoMinimo &&
      alto >= ladoMinimo &&
      ancho <= ladoMaximo &&
      alto <= ladoMaximo &&
      proporcion >= 0.68 &&
      proporcion <= 1.32 &&
      relleno >= 0.62
    ) {
      componentes.push({
        area,
        minX,
        minY,
        maxX,
        maxY,
        centroX: (minX + maxX) / 2,
        centroY: (minY + maxY) / 2,
      });
    }
  }

  componentes.sort((a, b) => b.area - a.area);

  if (componentes.length < 4) {
    throw new Error(
      "No se encontraron los cuatro cuadros negros de la hoja de respuestas. Acerca la cámara al panel y mantén visibles sus cuatro esquinas.",
    );
  }

  const cuatroMayores = componentes.slice(0, 4);
  const ordenadosPorY = [...cuatroMayores].sort(
    (a, b) => a.centroY - b.centroY,
  );
  const superiores = ordenadosPorY
    .slice(0, 2)
    .sort((a, b) => a.centroX - b.centroX);
  const inferiores = ordenadosPorY
    .slice(2, 4)
    .sort((a, b) => a.centroX - b.centroX);

  const [superiorIzquierdo, superiorDerecho] = superiores;
  const [inferiorIzquierdo, inferiorDerecho] = inferiores;

  if (
    superiorDerecho.centroX - superiorIzquierdo.centroX < width * 0.25 ||
    inferiorDerecho.centroX - inferiorIzquierdo.centroX < width * 0.25 ||
    inferiorIzquierdo.centroY - superiorIzquierdo.centroY < height * 0.25 ||
    inferiorDerecho.centroY - superiorDerecho.centroY < height * 0.25
  ) {
    throw new Error(
      "No fue posible ubicar correctamente las esquinas de la hoja. Vuelve a tomar la fotografía desde arriba.",
    );
  }

  return {
    superiorIzquierdo,
    superiorDerecho,
    inferiorIzquierdo,
    inferiorDerecho,
  };
};

const resolverSistemaLineal = (matriz: number[][]) => {
  const tamano = matriz.length;

  for (let columna = 0; columna < tamano; columna += 1) {
    let filaPivote = columna;

    for (let fila = columna + 1; fila < tamano; fila += 1) {
      if (
        Math.abs(matriz[fila][columna]) > Math.abs(matriz[filaPivote][columna])
      ) {
        filaPivote = fila;
      }
    }

    if (Math.abs(matriz[filaPivote][columna]) < 1e-9) {
      throw new Error(
        "La fotografía está demasiado inclinada o incompleta. Intenta escanearla nuevamente.",
      );
    }

    if (filaPivote !== columna) {
      const temporal = matriz[columna];
      matriz[columna] = matriz[filaPivote];
      matriz[filaPivote] = temporal;
    }

    const pivote = matriz[columna][columna];

    for (let elemento = columna; elemento <= tamano; elemento += 1) {
      matriz[columna][elemento] /= pivote;
    }

    for (let fila = 0; fila < tamano; fila += 1) {
      if (fila === columna) {
        continue;
      }

      const factor = matriz[fila][columna];

      for (let elemento = columna; elemento <= tamano; elemento += 1) {
        matriz[fila][elemento] -= factor * matriz[columna][elemento];
      }
    }
  }

  return matriz.map((fila) => fila[tamano]);
};

const calcularHomografia = (puntos: PuntoHomografia[]) => {
  const matriz: number[][] = [];

  for (const punto of puntos) {
    matriz.push([
      punto.x,
      punto.y,
      1,
      0,
      0,
      0,
      -punto.u * punto.x,
      -punto.u * punto.y,
      punto.u,
    ]);

    matriz.push([
      0,
      0,
      0,
      punto.x,
      punto.y,
      1,
      -punto.v * punto.x,
      -punto.v * punto.y,
      punto.v,
    ]);
  }

  return resolverSistemaLineal(matriz);
};

const transformarPunto = (homografia: number[], x: number, y: number) => {
  const denominador = homografia[6] * x + homografia[7] * y + 1;

  return {
    x: (homografia[0] * x + homografia[1] * y + homografia[2]) / denominador,
    y: (homografia[3] * x + homografia[4] * y + homografia[5]) / denominador,
  };
};

const obtenerPromedioGris = (
  imagen: ImagenGris,
  homografia: number[],
  centroX: number,
  centroY: number,
  radioMm: number,
) => {
  const desplazamientos = [-0.7, 0, 0.7];
  let suma = 0;
  let muestras = 0;

  for (const dx of desplazamientos) {
    for (const dy of desplazamientos) {
      if (dx * dx + dy * dy > radioMm * radioMm) {
        continue;
      }

      const punto = transformarPunto(homografia, centroX + dx, centroY + dy);
      const x = Math.round(punto.x);
      const y = Math.round(punto.y);

      if (x < 0 || y < 0 || x >= imagen.width || y >= imagen.height) {
        continue;
      }

      suma += imagen.data[y * imagen.width + x];
      muestras += 1;
    }
  }

  return muestras > 0 ? suma / muestras : 255;
};

/**
 * Lee una hoja de respuestas A-D generada por DoryTeacher.
 * La hoja utiliza cuatro cuadros de referencia y una cuadrícula fija de 50 reactivos.
 */
export const leerHojaRespuestasOMR = (
  base64: string,
  totalPreguntas: number,
): RespuestaOMR[] => {
  if (totalPreguntas < 1 || totalPreguntas > 50) {
    throw new Error("El examen debe contener entre 1 y 50 preguntas.");
  }

  const bytes = convertirBase64ABytes(base64);

  if (bytes.length < 1000) {
    throw new Error("La fotografía no contiene una imagen válida.");
  }

  const decodificada = decode(bytes, {
    useTArray: true,
    maxResolutionInMP: 2,
    maxMemoryUsageInMB: 64,
  });

  const imagen = convertirImagenAGris(decodificada);
  const marcadores = encontrarMarcadores(imagen);

  // Los centros de los marcadores impresos están en las coordenadas A4 del panel de respuestas (mm).
  const homografia = calcularHomografia([
    {
      // Coordenadas físicas de los centros de los marcadores del panel:
      // Centros superiores: x=136/190 mm, y=66 mm en el PDF A4.
      x: 136,
      y: 66,
      u: marcadores.superiorIzquierdo.centroX,
      v: marcadores.superiorIzquierdo.centroY,
    },
    {
      x: 190,
      y: 66,
      u: marcadores.superiorDerecho.centroX,
      v: marcadores.superiorDerecho.centroY,
    },
    {
      x: 136,
      y: Math.max(78 + (totalPreguntas - 1) * 3.7 + 8, 150),
      u: marcadores.inferiorIzquierdo.centroX,
      v: marcadores.inferiorIzquierdo.centroY,
    },
    {
      x: 190,
      y: Math.max(78 + (totalPreguntas - 1) * 3.7 + 8, 150),
      u: marcadores.inferiorDerecho.centroX,
      v: marcadores.inferiorDerecho.centroY,
    },
  ]);

  const respuestas: RespuestaOMR[] = [];
  const letras: Array<"A" | "B" | "C" | "D"> = ["A", "B", "C", "D"];

  for (let pregunta = 0; pregunta < totalPreguntas; pregunta += 1) {
    // Distribución vertical: coincide con las filas del PDF.
    const centroY = 78 + pregunta * 3.7;
    const centrosX = [143, 153, 163, 173];
    const opcionesMarcadas: Array<"A" | "B" | "C" | "D"> = [];

    for (let opcion = 0; opcion < 4; opcion += 1) {
      const centroX = centrosX[opcion];
      const promedioCirculo = obtenerPromedioGris(
        imagen,
        homografia,
        centroX,
        centroY,
        0.95,
      );
      const promedioPapel = obtenerPromedioGris(
        imagen,
        homografia,
        centroX + 4.5,
        centroY,
        0.8,
      );

      const umbralRelleno = Math.max(105, Math.min(190, promedioPapel - 45));

      if (
        promedioCirculo < umbralRelleno &&
        promedioPapel - promedioCirculo > 42
      ) {
        opcionesMarcadas.push(letras[opcion]);
      }
    }

    if (opcionesMarcadas.length === 1) {
      respuestas.push(opcionesMarcadas[0]);
    } else if (opcionesMarcadas.length > 1) {
      respuestas.push("MULTIPLE");
    } else {
      respuestas.push(null);
    }
  }

  return respuestas;
};
