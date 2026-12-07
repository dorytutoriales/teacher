import EscanearTrabajo from "@/components/EscanearTrabajo";
import { ejecutarConTiempoMaximo, obtenerBaseDatos } from "@/lib/database";
import {
  faArrowLeft,
  faMoon,
  faPlus,
  faSun,
  faTrash,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path, Rect } from "react-native-svg";
import * as XLSX from "xlsx";

type ParametrosCalificaciones = {
  id?: string | string[];
  nombreClase?: string | string[];
  escuela?: string | string[];
  grupo?: string | string[];
  descripcion?: string | string[];
};

type Alumno = {
  id: string;
  nombre: string;
  clase: string;
  posicion: number;
};

type TipoEvaluacion = "numerica" | "rubrica" | "verdadero_falso";

type RubroEvaluacion = {
  id: string;
  nombre: string;
  puntaje: number;
};

type RubroConfiguracion = {
  id: string;
  nombre: string;
  puntaje: string;
};

type TrabajoCalificacion = {
  id: string;
  clase: string;
  nombre: string;
  posicion: number;
  valor: number;
  calificacion_minima: number;
  calificacion_maxima: number;
  tipo_evaluacion: TipoEvaluacion;
  rubrica_json: string;
};

type RegistroCalificacion = {
  alumno: string;
  trabajo: string;
  calificacion: string;
};

type SeleccionCalificacion = {
  alumno: Alumno;
  trabajo: TrabajoCalificacion;
};

type ConfiguracionTotalGuardada = {
  clase: string;
  calificacion_minima: number;
  calificacion_maxima: number;
};

type ValorTrabajoTotalConfigurando = {
  id: string;
  nombre: string;
  valor: string;
};

type PasoGeneracionQR = "tipo" | "seleccion" | "exportar";
type FormatoExportacionQR = "pdf" | "word" | "imagen";
type FormatoExportacionCalificaciones = "pdf" | "word" | "excel";

const normalizarTexto = (texto: string) => {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
};

const crearClaveCalificacion = (idAlumno: string, idTrabajo: string) => {
  return `${idAlumno}__${idTrabajo}`;
};

const convertirTextoANumero = (texto: string) => {
  const textoLimpio = texto.trim().replace(",", ".");

  if (!textoLimpio) {
    return null;
  }

  const numero = Number(textoLimpio);

  if (!Number.isFinite(numero)) {
    return null;
  }

  return numero;
};

const formatearValor = (valor: number) => {
  if (!Number.isFinite(valor)) {
    return "0";
  }

  if (Number.isInteger(valor)) {
    return String(valor);
  }

  return valor.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
};

const limitarEntreCeroYUno = (valor: number) => {
  if (!Number.isFinite(valor)) {
    return 0;
  }

  return Math.min(1, Math.max(0, valor));
};

const normalizarTipoEvaluacion = (tipo: unknown): TipoEvaluacion => {
  if (tipo === "rubrica" || tipo === "verdadero_falso") {
    return tipo;
  }

  return "numerica";
};

const crearRubricaPredeterminada = (
  calificacionMinima: number,
  calificacionMaxima: number,
): RubroEvaluacion[] => {
  const minimo = Number.isFinite(calificacionMinima) ? calificacionMinima : 0;
  const maximo =
    Number.isFinite(calificacionMaxima) && calificacionMaxima > minimo
      ? calificacionMaxima
      : 10;

  const rango = maximo - minimo;
  const insuficiente = minimo + rango * 0.5;
  const suficiente = minimo + rango * 0.7;

  return [
    {
      id: "insuficiente",
      nombre: "Insuficiente",
      puntaje: Number(insuficiente.toFixed(2)),
    },
    {
      id: "suficiente",
      nombre: "Suficiente",
      puntaje: Number(suficiente.toFixed(2)),
    },
    {
      id: "excelente",
      nombre: "Excelente",
      puntaje: Number(maximo.toFixed(2)),
    },
  ];
};

const obtenerRubricaTrabajo = (trabajo: TrabajoCalificacion) => {
  try {
    const rubrica = JSON.parse(trabajo.rubrica_json || "[]") as unknown;

    if (Array.isArray(rubrica)) {
      const rubrosValidos = rubrica
        .map((rubro) => {
          if (!rubro || typeof rubro !== "object") {
            return null;
          }

          const rubroObjeto = rubro as Record<string, unknown>;
          const id = String(rubroObjeto.id ?? "").trim();
          const nombre = String(rubroObjeto.nombre ?? "").trim();
          const puntaje = Number(rubroObjeto.puntaje);

          if (!id || !nombre || !Number.isFinite(puntaje)) {
            return null;
          }

          return {
            id,
            nombre,
            puntaje,
          } satisfies RubroEvaluacion;
        })
        .filter((rubro): rubro is RubroEvaluacion => rubro !== null);

      if (rubrosValidos.length > 0) {
        return rubrosValidos;
      }
    }
  } catch (error) {
    console.error("Error al leer la rúbrica del trabajo:", error);
  }

  return crearRubricaPredeterminada(
    Number(trabajo.calificacion_minima ?? 0),
    Number(trabajo.calificacion_maxima ?? 10),
  );
};

const obtenerPuntajeCalificacion = (
  trabajo: TrabajoCalificacion,
  calificacionGuardada: string,
) => {
  const valor = calificacionGuardada.trim();

  if (!valor) {
    return null;
  }

  if (valor === "verdadero") {
    return Number(trabajo.calificacion_maxima ?? 10);
  }

  if (valor === "falso") {
    return Number(trabajo.calificacion_minima ?? 0);
  }

  if (valor.startsWith("rubrica:")) {
    const idRubro = valor.slice("rubrica:".length);
    const rubro = obtenerRubricaTrabajo(trabajo).find(
      (elemento) => elemento.id === idRubro,
    );

    if (rubro) {
      return rubro.puntaje;
    }

    return null;
  }

  return convertirTextoANumero(valor);
};

const obtenerTextoEntradaNumerica = (
  trabajo: TrabajoCalificacion,
  calificacionGuardada: string,
) => {
  const valor = calificacionGuardada.trim();

  if (!valor) {
    return "";
  }

  if (
    valor === "verdadero" ||
    valor === "falso" ||
    valor.startsWith("rubrica:")
  ) {
    const puntaje = obtenerPuntajeCalificacion(trabajo, valor);
    return puntaje === null ? "" : formatearValor(puntaje);
  }

  return valor;
};

const obtenerTextoCalificacion = (
  trabajo: TrabajoCalificacion,
  calificacionGuardada: string,
) => {
  const valor = calificacionGuardada.trim();

  if (!valor) {
    return "";
  }

  if (trabajo.tipo_evaluacion === "verdadero_falso") {
    if (valor === "verdadero") {
      return "Verdadero";
    }

    if (valor === "falso") {
      return "Falso";
    }
  }

  if (trabajo.tipo_evaluacion === "rubrica" && valor.startsWith("rubrica:")) {
    const idRubro = valor.slice("rubrica:".length);
    const rubro = obtenerRubricaTrabajo(trabajo).find(
      (elemento) => elemento.id === idRubro,
    );

    if (rubro) {
      return `${rubro.nombre}\n${formatearValor(rubro.puntaje)}`;
    }
  }

  return valor;
};

const obtenerDescripcionTipoEvaluacion = (trabajo: TrabajoCalificacion) => {
  const minimo = formatearValor(Number(trabajo.calificacion_minima ?? 0));
  const maximo = formatearValor(Number(trabajo.calificacion_maxima ?? 10));

  if (trabajo.tipo_evaluacion === "rubrica") {
    return `Rúbrica · ${minimo}-${maximo}`;
  }

  if (trabajo.tipo_evaluacion === "verdadero_falso") {
    return `V/F · ${minimo}-${maximo}`;
  }

  return `${minimo}-${maximo}`;
};

type CodigoQRVisualProps = {
  value: string;
  size?: number;
};

const crearMatrizCodigoQR = (valor: string) => {
  const codigo = QRCode.create(valor, {
    errorCorrectionLevel: "M",
  });
  const tamano = codigo.modules.size;
  const datos = codigo.modules.data;
  let ruta = "";

  for (let fila = 0; fila < tamano; fila += 1) {
    for (let columna = 0; columna < tamano; columna += 1) {
      if (datos[fila * tamano + columna]) {
        ruta += `M${columna + 4} ${fila + 4}h1v1h-1z`;
      }
    }
  }

  return {
    viewBoxSize: tamano + 8,
    path: ruta,
  };
};

function CodigoQRVisual({ value, size = 116 }: CodigoQRVisualProps) {
  const matriz = useMemo(() => crearMatrizCodigoQR(value), [value]);

  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${matriz.viewBoxSize} ${matriz.viewBoxSize}`}
    >
      <Rect
        x={0}
        y={0}
        width={matriz.viewBoxSize}
        height={matriz.viewBoxSize}
        fill="#ffffff"
      />
      <Path d={matriz.path} fill="#000000" />
    </Svg>
  );
}

const escaparTextoQR = (valor: string) => {
  return valor
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

const crearSvgCodigoQR = (valor: string, tamano = 132, x = 0, y = 0) => {
  const matriz = crearMatrizCodigoQR(valor);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" x="${x}" y="${y}" ` +
    `width="${tamano}" height="${tamano}" ` +
    `viewBox="0 0 ${matriz.viewBoxSize} ${matriz.viewBoxSize}">` +
    `<rect x="0" y="0" width="${matriz.viewBoxSize}" ` +
    `height="${matriz.viewBoxSize}" fill="#ffffff"/>` +
    `<path d="${matriz.path}" fill="#000000"/>` +
    "</svg>"
  );
};

const crearHtmlCodigosQR = (
  alumnosQR: Alumno[],
  nombreClaseQR: string,
  numeroPorAlumnoQR: Map<string, number>,
) => {
  const filas: string[] = [];

  for (let indice = 0; indice < alumnosQR.length; indice += 3) {
    const grupo = alumnosQR.slice(indice, indice + 3);
    const celdas = grupo.map((alumno, indiceGrupo) => {
      const numero =
        numeroPorAlumnoQR.get(alumno.id) ?? indice + indiceGrupo + 1;

      return (
        '<td class="qr-cell">' +
        '<div class="qr-card">' +
        '<div class="student-name">' +
        escaparTextoQR(alumno.nombre) +
        "</div>" +
        '<div class="student-number">Alumno N.º ' +
        numero +
        "</div>" +
        crearSvgCodigoQR(alumno.id, 132) +
        '<div class="student-id">' +
        escaparTextoQR(alumno.id) +
        "</div>" +
        "</div>" +
        "</td>"
      );
    });

    while (celdas.length < 3) {
      celdas.push('<td class="qr-cell"></td>');
    }

    filas.push("<tr>" + celdas.join("") + "</tr>");
  }

  return (
    '<!DOCTYPE html><html lang="es">' +
    "<head>" +
    '<meta charset="utf-8"/>' +
    "<title>Códigos QR - " +
    escaparTextoQR(nombreClaseQR) +
    "</title>" +
    "<style>" +
    "@page{size:A4;margin:12mm;}" +
    "body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:0;}" +
    "h1{font-size:22px;text-align:center;margin:0 0 5px 0;color:#1d4ed8;}" +
    ".subtitle{text-align:center;font-size:12px;color:#475569;margin:0 0 14px 0;}" +
    ".qr-table{width:100%;border-collapse:separate;border-spacing:7px;table-layout:fixed;}" +
    ".qr-cell{width:33.333%;vertical-align:top;text-align:center;}" +
    ".qr-card{border:1px solid #cbd5e1;border-radius:10px;padding:9px 5px;min-height:190px;text-align:center;page-break-inside:avoid;break-inside:avoid;}" +
    ".student-name{font-size:12px;font-weight:700;min-height:28px;overflow-wrap:anywhere;}" +
    ".student-number{font-size:10px;color:#475569;margin:3px 0 5px 0;}" +
    ".qr-card svg{display:block;width:132px;height:132px;margin:0 auto 4px auto;}" +
    ".student-id{font-size:7px;color:#64748b;overflow-wrap:anywhere;}" +
    "tr{page-break-inside:avoid;break-inside:avoid;}" +
    "</style>" +
    "</head><body>" +
    "<h1>Dory Teacher</h1>" +
    '<p class="subtitle">' +
    escaparTextoQR(nombreClaseQR) +
    " · Códigos QR de alumnos · " +
    alumnosQR.length +
    " alumnos</p>" +
    '<table class="qr-table"><tbody>' +
    filas.join("") +
    "</tbody></table>" +
    "</body></html>"
  );
};

const crearDocumentoSvgCodigosQR = (
  alumnosQR: Alumno[],
  nombreClaseQR: string,
  numeroPorAlumnoQR: Map<string, number>,
) => {
  const columnas = 3;
  const ancho = 1000;
  const margen = 30;
  const anchoTarjeta = 300;
  const altoTarjeta = 230;
  const espacioHorizontal = 20;
  const espacioVertical = 18;
  const encabezado = 115;
  const filas = Math.ceil(alumnosQR.length / columnas);
  const alto = encabezado + margen + filas * (altoTarjeta + espacioVertical);

  let contenido =
    `<rect x="0" y="0" width="${ancho}" height="${alto}" fill="#f8fafc"/>` +
    `<text x="${ancho / 2}" y="43" text-anchor="middle" ` +
    'font-family="Arial,sans-serif" font-size="28" font-weight="700" ' +
    'fill="#1d4ed8">Dory Teacher</text>' +
    `<text x="${ancho / 2}" y="72" text-anchor="middle" ` +
    'font-family="Arial,sans-serif" font-size="17" fill="#334155">' +
    escaparTextoQR(nombreClaseQR) +
    " · Códigos QR de alumnos · " +
    alumnosQR.length +
    " alumnos</text>";

  alumnosQR.forEach((alumno, indice) => {
    const columna = indice % columnas;
    const fila = Math.floor(indice / columnas);
    const x = margen + columna * (anchoTarjeta + espacioHorizontal);
    const y = encabezado + fila * (altoTarjeta + espacioVertical);
    const numero = numeroPorAlumnoQR.get(alumno.id) ?? indice + 1;

    contenido +=
      `<rect x="${x}" y="${y}" width="${anchoTarjeta}" ` +
      `height="${altoTarjeta}" rx="14" fill="#ffffff" ` +
      'stroke="#cbd5e1" stroke-width="2"/>' +
      `<text x="${x + anchoTarjeta / 2}" y="${y + 27}" ` +
      'text-anchor="middle" font-family="Arial,sans-serif" ' +
      'font-size="13" font-weight="700" fill="#0f172a">' +
      escaparTextoQR(alumno.nombre) +
      "</text>" +
      `<text x="${x + anchoTarjeta / 2}" y="${y + 45}" ` +
      'text-anchor="middle" font-family="Arial,sans-serif" ' +
      'font-size="11" fill="#475569">Alumno N.º ' +
      numero +
      "</text>" +
      crearSvgCodigoQR(alumno.id, 128, x + 86, y + 51) +
      `<text x="${x + anchoTarjeta / 2}" y="${y + 211}" ` +
      'text-anchor="middle" font-family="Arial,sans-serif" ' +
      'font-size="8" fill="#64748b">' +
      escaparTextoQR(alumno.id) +
      "</text>";
  });

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" ` +
    `height="${alto}" viewBox="0 0 ${ancho} ${alto}">` +
    contenido +
    "</svg>"
  );
};

const normalizarNombreArchivoQR = (valor: string) => {
  return (
    normalizarTexto(valor)
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "clase"
  );
};

const escaparTextoExportacion = (valor: string) => {
  return valor
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

export default function PantallaCalificaciones() {
  const router = useRouter();
  const parametros = useLocalSearchParams<ParametrosCalificaciones>();
  const { colorScheme, toggleColorScheme } = useColorScheme();
  const modoOscuro = colorScheme === "dark";

  const obtenerParametro = (
    parametro: string | string[] | undefined,
    valorPredeterminado: string,
  ) => {
    if (Array.isArray(parametro)) {
      return parametro[0] ?? valorPredeterminado;
    }

    return parametro ?? valorPredeterminado;
  };

  const idClase = obtenerParametro(parametros.id, "");
  const nombreClase = obtenerParametro(parametros.nombreClase, "Clase");

  const [alumnos, setAlumnos] = useState<Alumno[]>([]);
  const [trabajos, setTrabajos] = useState<TrabajoCalificacion[]>([]);
  const [calificaciones, setCalificaciones] = useState<Record<string, string>>(
    {},
  );

  const [busquedaAlumno, setBusquedaAlumno] = useState("");
  const [idAlumnoSeleccionado, setIdAlumnoSeleccionado] = useState<
    string | null
  >(null);
  const [cargando, setCargando] = useState(true);
  const [agregandoTrabajo, setAgregandoTrabajo] = useState(false);

  const [celdasGuardando, setCeldasGuardando] = useState<
    Record<string, boolean>
  >({});

  const [trabajoConfigurando, setTrabajoConfigurando] =
    useState<TrabajoCalificacion | null>(null);

  const [nombreTrabajoConfigurando, setNombreTrabajoConfigurando] =
    useState("");

  const [calificacionMinimaConfigurando, setCalificacionMinimaConfigurando] =
    useState("0");

  const [calificacionMaximaConfigurando, setCalificacionMaximaConfigurando] =
    useState("10");

  const [tipoEvaluacionConfigurando, setTipoEvaluacionConfigurando] =
    useState<TipoEvaluacion>("numerica");

  const [rubrosTrabajoConfigurando, setRubrosTrabajoConfigurando] = useState<
    RubroConfiguracion[]
  >([]);

  const [seleccionCalificacion, setSeleccionCalificacion] =
    useState<SeleccionCalificacion | null>(null);

  const [guardandoConfiguracion, setGuardandoConfiguracion] = useState(false);
  const [eliminandoTrabajo, setEliminandoTrabajo] = useState(false);
  const [moviendoTrabajo, setMoviendoTrabajo] = useState(false);

  const indiceTrabajoConfigurando = trabajoConfigurando
    ? trabajos.findIndex((trabajo) => trabajo.id === trabajoConfigurando.id)
    : -1;

  const [calificacionMinimaTotal, setCalificacionMinimaTotal] = useState(0);
  const [calificacionMaximaTotal, setCalificacionMaximaTotal] = useState(10);
  const [configurandoTotal, setConfigurandoTotal] = useState(false);
  const [
    calificacionMinimaTotalConfigurando,
    setCalificacionMinimaTotalConfigurando,
  ] = useState("0");
  const [
    calificacionMaximaTotalConfigurando,
    setCalificacionMaximaTotalConfigurando,
  ] = useState("10");
  const [
    valoresTrabajosTotalConfigurando,
    setValoresTrabajosTotalConfigurando,
  ] = useState<ValorTrabajoTotalConfigurando[]>([]);
  const [guardandoConfiguracionTotal, setGuardandoConfiguracionTotal] =
    useState(false);

  const [mostrarModalCodigosQR, setMostrarModalCodigosQR] = useState(false);
  const [pasoGeneracionQR, setPasoGeneracionQR] =
    useState<PasoGeneracionQR>("tipo");
  const [idsSeleccionadosQR, setIdsSeleccionadosQR] = useState<string[]>([]);
  const [busquedaSeleccionQR, setBusquedaSeleccionQR] = useState("");
  const [exportandoCodigosQR, setExportandoCodigosQR] = useState(false);

  const [
    mostrarModalExportarCalificaciones,
    setMostrarModalExportarCalificaciones,
  ] = useState(false);
  const [exportandoCalificaciones, setExportandoCalificaciones] =
    useState(false);

  useEffect(() => {
    let componenteActivo = true;

    const cargarDatos = async () => {
      setCargando(true);
      setIdAlumnoSeleccionado(null);

      try {
        if (!idClase) {
          if (componenteActivo) {
            setAlumnos([]);
            setTrabajos([]);
            setCalificaciones({});
            setCalificacionMinimaTotal(0);
            setCalificacionMaximaTotal(10);
          }

          return;
        }

        const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

        await ejecutarConTiempoMaximo(
          db.execAsync(`
            CREATE TABLE IF NOT EXISTS alumnos (
              id TEXT PRIMARY KEY NOT NULL,
              nombre TEXT NOT NULL,
              clase TEXT NOT NULL,
              posicion INTEGER NOT NULL DEFAULT 0,
              FOREIGN KEY (clase)
                REFERENCES clase(id)
                ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS indice_alumnos_clase
            ON alumnos(clase);

            CREATE TABLE IF NOT EXISTS trabajos_calificaciones (
              id TEXT PRIMARY KEY NOT NULL,
              clase TEXT NOT NULL,
              nombre TEXT NOT NULL,
              posicion INTEGER NOT NULL DEFAULT 0,
              valor REAL NOT NULL DEFAULT 0,
              calificacion_minima REAL NOT NULL DEFAULT 0,
              calificacion_maxima REAL NOT NULL DEFAULT 10,
              tipo_evaluacion TEXT NOT NULL DEFAULT 'numerica',
              rubrica_json TEXT NOT NULL DEFAULT '[]',
              FOREIGN KEY (clase)
                REFERENCES clase(id)
                ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS indice_trabajos_calificaciones_clase
            ON trabajos_calificaciones(clase, posicion);

            CREATE TABLE IF NOT EXISTS calificaciones (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              alumno TEXT NOT NULL,
              clase TEXT NOT NULL,
              trabajo TEXT NOT NULL,
              calificacion TEXT NOT NULL DEFAULT '',
              UNIQUE(alumno, trabajo),
              FOREIGN KEY (alumno)
                REFERENCES alumnos(id)
                ON DELETE CASCADE,
              FOREIGN KEY (clase)
                REFERENCES clase(id)
                ON DELETE CASCADE,
              FOREIGN KEY (trabajo)
                REFERENCES trabajos_calificaciones(id)
                ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS indice_calificaciones_clase
            ON calificaciones(clase);

            CREATE INDEX IF NOT EXISTS indice_calificaciones_alumno
            ON calificaciones(alumno);

            CREATE INDEX IF NOT EXISTS indice_calificaciones_trabajo
            ON calificaciones(trabajo);

            CREATE TABLE IF NOT EXISTS configuracion_total_calificaciones (
              clase TEXT PRIMARY KEY NOT NULL,
              calificacion_minima REAL NOT NULL DEFAULT 0,
              calificacion_maxima REAL NOT NULL DEFAULT 10,
              FOREIGN KEY (clase)
                REFERENCES clase(id)
                ON DELETE CASCADE
            );
          `),
        );

        const columnasAlumnos = await ejecutarConTiempoMaximo(
          db.getAllAsync<{ name: string }>("PRAGMA table_info(alumnos);"),
        );

        const existeColumnaPosicion = columnasAlumnos.some(
          (columna) => columna.name === "posicion",
        );

        if (!existeColumnaPosicion) {
          await ejecutarConTiempoMaximo(
            db.execAsync(`
              ALTER TABLE alumnos
              ADD COLUMN posicion INTEGER NOT NULL DEFAULT 0;
            `),
          );
        }

        const columnasTrabajos = await ejecutarConTiempoMaximo(
          db.getAllAsync<{ name: string }>(
            "PRAGMA table_info(trabajos_calificaciones);",
          ),
        );

        const existeColumnaValor = columnasTrabajos.some(
          (columna) => columna.name === "valor",
        );

        if (!existeColumnaValor) {
          await ejecutarConTiempoMaximo(
            db.execAsync(`
              ALTER TABLE trabajos_calificaciones
              ADD COLUMN valor REAL NOT NULL DEFAULT 0;
            `),
          );
        }

        const existeColumnaCalificacionMinima = columnasTrabajos.some(
          (columna) => columna.name === "calificacion_minima",
        );

        if (!existeColumnaCalificacionMinima) {
          await ejecutarConTiempoMaximo(
            db.execAsync(`
              ALTER TABLE trabajos_calificaciones
              ADD COLUMN calificacion_minima REAL NOT NULL DEFAULT 0;
            `),
          );
        }
        const existeColumnaCalificacionMaxima = columnasTrabajos.some(
          (columna) => columna.name === "calificacion_maxima",
        );

        if (!existeColumnaCalificacionMaxima) {
          await ejecutarConTiempoMaximo(
            db.execAsync(`
              ALTER TABLE trabajos_calificaciones
              ADD COLUMN calificacion_maxima REAL NOT NULL DEFAULT 10;
            `),
          );
        }

        const existeColumnaTipoEvaluacion = columnasTrabajos.some(
          (columna) => columna.name === "tipo_evaluacion",
        );

        if (!existeColumnaTipoEvaluacion) {
          await ejecutarConTiempoMaximo(
            db.execAsync(`
              ALTER TABLE trabajos_calificaciones
              ADD COLUMN tipo_evaluacion TEXT NOT NULL DEFAULT 'numerica';
            `),
          );
        }

        const existeColumnaRubricaJson = columnasTrabajos.some(
          (columna) => columna.name === "rubrica_json",
        );

        if (!existeColumnaRubricaJson) {
          await ejecutarConTiempoMaximo(
            db.execAsync(`
              ALTER TABLE trabajos_calificaciones
              ADD COLUMN rubrica_json TEXT NOT NULL DEFAULT '[]';
            `),
          );
        }

        const alumnosGuardados = await ejecutarConTiempoMaximo(
          db.getAllAsync<Alumno>(
            `
              SELECT
                id,
                nombre,
                clase,
                posicion
              FROM alumnos
              WHERE clase = ?
              ORDER BY
                CASE
                  WHEN posicion > 0 THEN 0
                  ELSE 1
                END ASC,
                CASE
                  WHEN posicion > 0 THEN posicion
                  ELSE NULL
                END ASC,
                nombre COLLATE NOCASE ASC
              LIMIT 2000;
            `,
            [idClase],
          ),
        );

        const trabajosGuardados = await ejecutarConTiempoMaximo(
          db.getAllAsync<TrabajoCalificacion>(
            `
              SELECT
                id,
                clase,
                nombre,
                posicion,
                valor,
                calificacion_minima,
                calificacion_maxima,
                tipo_evaluacion,
                rubrica_json
              FROM trabajos_calificaciones
              WHERE clase = ?
              ORDER BY posicion ASC, rowid ASC;
            `,
            [idClase],
          ),
        );

        const registrosGuardados = await ejecutarConTiempoMaximo(
          db.getAllAsync<RegistroCalificacion>(
            `
              SELECT
                alumno,
                trabajo,
                calificacion
              FROM calificaciones
              WHERE clase = ?;
            `,
            [idClase],
          ),
        );

        const configuracionTotalGuardada = await ejecutarConTiempoMaximo(
          db.getAllAsync<ConfiguracionTotalGuardada>(
            `
              SELECT
                clase,
                calificacion_minima,
                calificacion_maxima
              FROM configuracion_total_calificaciones
              WHERE clase = ?
              LIMIT 1;
            `,
            [idClase],
          ),
        );

        const calificacionesCargadas: Record<string, string> = {};

        registrosGuardados.forEach((registro) => {
          const clave = crearClaveCalificacion(
            registro.alumno,
            registro.trabajo,
          );

          calificacionesCargadas[clave] = registro.calificacion;
        });

        const configuracionTotal = configuracionTotalGuardada[0];
        const minimaTotal = Number(
          configuracionTotal?.calificacion_minima ?? 0,
        );
        const maximaTotal = Number(
          configuracionTotal?.calificacion_maxima ?? 10,
        );

        if (componenteActivo) {
          setAlumnos(alumnosGuardados);
          setTrabajos(
            trabajosGuardados.map((trabajo) => ({
              ...trabajo,
              valor: Number(trabajo.valor ?? 0),
              calificacion_minima: Number(trabajo.calificacion_minima ?? 0),
              calificacion_maxima: Number(trabajo.calificacion_maxima ?? 10),
              tipo_evaluacion: normalizarTipoEvaluacion(
                trabajo.tipo_evaluacion,
              ),
              rubrica_json:
                typeof trabajo.rubrica_json === "string"
                  ? trabajo.rubrica_json
                  : "[]",
            })),
          );
          setCalificaciones(calificacionesCargadas);
          setCalificacionMinimaTotal(
            Number.isFinite(minimaTotal) ? minimaTotal : 0,
          );
          setCalificacionMaximaTotal(
            Number.isFinite(maximaTotal) && maximaTotal > minimaTotal
              ? maximaTotal
              : 10,
          );
        }
      } catch (error) {
        console.error("Error al cargar calificaciones:", error);

        if (componenteActivo) {
          setAlumnos([]);
          setTrabajos([]);
          setCalificaciones({});
          setCalificacionMinimaTotal(0);
          setCalificacionMaximaTotal(10);
        }

        Alert.alert(
          "Error",
          "No fue posible cargar los alumnos y las calificaciones.",
        );
      } finally {
        if (componenteActivo) {
          setCargando(false);
        }
      }
    };

    void cargarDatos();

    return () => {
      componenteActivo = false;
    };
  }, [idClase]);

  const numeroPorAlumno = useMemo(() => {
    const numeros = new Map<string, number>();

    alumnos.forEach((alumno, indice) => {
      numeros.set(
        alumno.id,
        alumno.posicion > 0 ? alumno.posicion : indice + 1,
      );
    });

    return numeros;
  }, [alumnos]);

  const alumnoSeleccionado = useMemo(
    () => alumnos.find((alumno) => alumno.id === idAlumnoSeleccionado) ?? null,
    [alumnos, idAlumnoSeleccionado],
  );

  const alumnosFiltrados = useMemo(() => {
    const texto = normalizarTexto(busquedaAlumno);

    if (!texto) {
      return alumnos;
    }

    return alumnos.filter((alumno) => {
      const numeroAlumno = numeroPorAlumno.get(alumno.id) ?? 0;

      return (
        normalizarTexto(alumno.nombre).includes(texto) ||
        String(numeroAlumno).includes(texto)
      );
    });
  }, [alumnos, busquedaAlumno, numeroPorAlumno]);

  const alumnosFiltradosQR = useMemo(() => {
    const texto = normalizarTexto(busquedaSeleccionQR);

    if (!texto) {
      return alumnos;
    }

    return alumnos.filter((alumno) => {
      const numeroAlumno = numeroPorAlumno.get(alumno.id) ?? 0;
      return (
        normalizarTexto(alumno.nombre).includes(texto) ||
        String(numeroAlumno).includes(texto)
      );
    });
  }, [alumnos, busquedaSeleccionQR, numeroPorAlumno]);

  const alumnosSeleccionadosQR = useMemo(() => {
    const ids = new Set(idsSeleccionadosQR);
    return alumnos.filter((alumno) => ids.has(alumno.id));
  }, [alumnos, idsSeleccionadosQR]);

  const totalesPorAlumno = useMemo(() => {
    const totales = new Map<string, number>();
    const hayValoresConfigurados = trabajos.some(
      (trabajo) => Number(trabajo.valor ?? 0) > 0,
    );
    const rangoTotal = calificacionMaximaTotal - calificacionMinimaTotal;

    alumnos.forEach((alumno) => {
      let sumaPonderada = 0;
      let sumaPesosEvaluados = 0;

      trabajos.forEach((trabajo) => {
        const clave = crearClaveCalificacion(alumno.id, trabajo.id);
        const calificacionGuardada = calificaciones[clave] ?? "";
        const puntaje = obtenerPuntajeCalificacion(
          trabajo,
          calificacionGuardada,
        );

        if (puntaje === null || !Number.isFinite(puntaje)) {
          return;
        }

        const minimaTrabajo = Number(trabajo.calificacion_minima ?? 0);
        const maximaTrabajo = Number(trabajo.calificacion_maxima ?? 10);
        const rangoTrabajo = maximaTrabajo - minimaTrabajo;

        if (
          !Number.isFinite(minimaTrabajo) ||
          !Number.isFinite(maximaTrabajo) ||
          rangoTrabajo <= 0
        ) {
          return;
        }

        const porcentajeTrabajo = limitarEntreCeroYUno(
          (puntaje - minimaTrabajo) / rangoTrabajo,
        );

        const peso = hayValoresConfigurados
          ? Math.max(0, Number(trabajo.valor ?? 0))
          : 1;

        if (!Number.isFinite(peso) || peso <= 0) {
          return;
        }

        sumaPonderada += porcentajeTrabajo * peso;
        sumaPesosEvaluados += peso;
      });

      if (
        sumaPesosEvaluados <= 0 ||
        !Number.isFinite(rangoTotal) ||
        rangoTotal <= 0
      ) {
        totales.set(alumno.id, calificacionMinimaTotal);
        return;
      }

      const porcentajeTotal = sumaPonderada / sumaPesosEvaluados;
      const total = calificacionMinimaTotal + porcentajeTotal * rangoTotal;

      totales.set(alumno.id, total);
    });

    return totales;
  }, [
    alumnos,
    trabajos,
    calificaciones,
    calificacionMinimaTotal,
    calificacionMaximaTotal,
  ]);

  const sumaValoresTotalConfigurando = useMemo(() => {
    return valoresTrabajosTotalConfigurando.reduce((suma, trabajo) => {
      const valor = convertirTextoANumero(trabajo.valor);
      return suma + (valor !== null && valor >= 0 ? valor : 0);
    }, 0);
  }, [valoresTrabajosTotalConfigurando]);

  const agregarTrabajo = async () => {
    if (!idClase || agregandoTrabajo) {
      return;
    }

    setAgregandoTrabajo(true);

    const posicionNueva =
      trabajos.reduce(
        (posicionMayor, trabajo) =>
          Math.max(posicionMayor, trabajo.posicion || 0),
        0,
      ) + 1;

    const rubricaPredeterminada = crearRubricaPredeterminada(0, 10);

    const nuevoTrabajo: TrabajoCalificacion = {
      id: Crypto.randomUUID(),
      clase: idClase,
      nombre: `Trabajo ${posicionNueva}`,
      posicion: posicionNueva,
      valor: 0,
      calificacion_minima: 0,
      calificacion_maxima: 10,
      tipo_evaluacion: "numerica",
      rubrica_json: JSON.stringify(rubricaPredeterminada),
    };

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      await ejecutarConTiempoMaximo(
        db.runAsync(
          `
            INSERT INTO trabajos_calificaciones (
              id,
              clase,
              nombre,
              posicion,
              valor,
              calificacion_minima,
              calificacion_maxima,
              tipo_evaluacion,
              rubrica_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
          `,
          [
            nuevoTrabajo.id,
            nuevoTrabajo.clase,
            nuevoTrabajo.nombre,
            nuevoTrabajo.posicion,
            nuevoTrabajo.valor,
            nuevoTrabajo.calificacion_minima,
            nuevoTrabajo.calificacion_maxima,
            nuevoTrabajo.tipo_evaluacion,
            nuevoTrabajo.rubrica_json,
          ],
        ),
      );

      setTrabajos((trabajosActuales) => [...trabajosActuales, nuevoTrabajo]);
    } catch (error) {
      console.error("Error al agregar trabajo o proyecto:", error);

      Alert.alert(
        "Error",
        "No fue posible agregar una nueva columna de calificación.",
      );
    } finally {
      setAgregandoTrabajo(false);
    }
  };

  const abrirConfiguracionTrabajo = (trabajo: TrabajoCalificacion) => {
    if (
      guardandoConfiguracion ||
      eliminandoTrabajo ||
      moviendoTrabajo ||
      guardandoConfiguracionTotal
    ) {
      return;
    }

    setTrabajoConfigurando(trabajo);
    setNombreTrabajoConfigurando(trabajo.nombre);
    setCalificacionMinimaConfigurando(
      formatearValor(Number(trabajo.calificacion_minima ?? 0)),
    );
    setCalificacionMaximaConfigurando(
      formatearValor(Number(trabajo.calificacion_maxima ?? 10)),
    );
    setTipoEvaluacionConfigurando(
      normalizarTipoEvaluacion(trabajo.tipo_evaluacion),
    );
    setRubrosTrabajoConfigurando(
      obtenerRubricaTrabajo(trabajo).map((rubro) => ({
        id: rubro.id,
        nombre: rubro.nombre,
        puntaje: formatearValor(rubro.puntaje),
      })),
    );
  };

  const limpiarConfiguracionTrabajo = () => {
    setTrabajoConfigurando(null);
    setNombreTrabajoConfigurando("");
    setCalificacionMinimaConfigurando("0");
    setCalificacionMaximaConfigurando("10");
    setTipoEvaluacionConfigurando("numerica");
    setRubrosTrabajoConfigurando([]);
  };

  const cerrarConfiguracionTrabajo = () => {
    if (guardandoConfiguracion || eliminandoTrabajo || moviendoTrabajo) {
      return;
    }

    limpiarConfiguracionTrabajo();
  };

  const moverTrabajo = async (
    direccion: -1 | 1,
    idTrabajoOpcional?: string,
  ) => {
    const idTrabajoMover = idTrabajoOpcional ?? trabajoConfigurando?.id;

    if (
      !idTrabajoMover ||
      moviendoTrabajo ||
      guardandoConfiguracion ||
      eliminandoTrabajo
    ) {
      return;
    }

    const indiceActual = trabajos.findIndex(
      (trabajo) => trabajo.id === idTrabajoMover,
    );
    const indiceDestino = indiceActual + direccion;

    if (
      indiceActual < 0 ||
      indiceDestino < 0 ||
      indiceDestino >= trabajos.length
    ) {
      return;
    }

    const trabajosReordenados = [...trabajos];
    const trabajoMovido = trabajosReordenados[indiceActual];

    if (!trabajoMovido) {
      return;
    }

    trabajosReordenados.splice(indiceActual, 1);
    trabajosReordenados.splice(indiceDestino, 0, trabajoMovido);

    const trabajosConPosicion = trabajosReordenados.map((trabajo, indice) => ({
      ...trabajo,
      posicion: indice + 1,
    }));

    setMoviendoTrabajo(true);

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      await ejecutarConTiempoMaximo(
        db.withTransactionAsync(async () => {
          for (const trabajo of trabajosConPosicion) {
            await db.runAsync(
              `
                UPDATE trabajos_calificaciones
                SET posicion = ?
                WHERE id = ?
                  AND clase = ?;
              `,
              [trabajo.posicion, trabajo.id, idClase],
            );
          }
        }),
      );

      setTrabajos(trabajosConPosicion);

      const trabajoActualizado = trabajosConPosicion.find(
        (trabajo) => trabajo.id === idTrabajoMover,
      );

      if (trabajoActualizado && trabajoConfigurando?.id === idTrabajoMover) {
        setTrabajoConfigurando(trabajoActualizado);
      }
    } catch (error) {
      console.error("Error al cambiar el orden de los trabajos:", error);
      Alert.alert(
        "Error",
        "No fue posible cambiar la posición del trabajo o proyecto.",
      );
    } finally {
      setMoviendoTrabajo(false);
    }
  };

  const agregarRubro = () => {
    if (guardandoConfiguracion || eliminandoTrabajo) {
      return;
    }

    setRubrosTrabajoConfigurando((rubrosActuales) => [
      ...rubrosActuales,
      {
        id: Crypto.randomUUID(),
        nombre: `Rubro ${rubrosActuales.length + 1}`,
        puntaje: calificacionMaximaConfigurando || "10",
      },
    ]);
  };

  const editarNombreRubro = (idRubro: string, nombre: string) => {
    setRubrosTrabajoConfigurando((rubrosActuales) =>
      rubrosActuales.map((rubro) =>
        rubro.id === idRubro
          ? {
              ...rubro,
              nombre,
            }
          : rubro,
      ),
    );
  };

  const editarPuntajeRubro = (idRubro: string, puntaje: string) => {
    setRubrosTrabajoConfigurando((rubrosActuales) =>
      rubrosActuales.map((rubro) =>
        rubro.id === idRubro
          ? {
              ...rubro,
              puntaje,
            }
          : rubro,
      ),
    );
  };

  const eliminarRubro = (idRubro: string) => {
    if (guardandoConfiguracion || eliminandoTrabajo) {
      return;
    }

    setRubrosTrabajoConfigurando((rubrosActuales) =>
      rubrosActuales.filter((rubro) => rubro.id !== idRubro),
    );
  };

  const guardarConfiguracionTrabajo = async () => {
    if (
      !trabajoConfigurando ||
      guardandoConfiguracion ||
      eliminandoTrabajo ||
      moviendoTrabajo
    ) {
      return;
    }

    const nombreLimpio = nombreTrabajoConfigurando.trim();
    const nombreFinal =
      nombreLimpio || `Trabajo ${trabajoConfigurando.posicion}`;

    let minima = Number(trabajoConfigurando.calificacion_minima ?? 0);
    let maxima = Number(trabajoConfigurando.calificacion_maxima ?? 10);

    if (!Number.isFinite(minima)) {
      minima = 0;
    }

    if (!Number.isFinite(maxima) || maxima <= minima) {
      maxima = minima + 10;
    }

    if (tipoEvaluacionConfigurando === "numerica") {
      const minimaEscrita = convertirTextoANumero(
        calificacionMinimaConfigurando,
      );
      const maximaEscrita = convertirTextoANumero(
        calificacionMaximaConfigurando,
      );

      if (minimaEscrita === null || maximaEscrita === null) {
        Alert.alert(
          "Escala no válida",
          "Escribe números válidos para la calificación mínima y máxima.",
        );
        return;
      }

      if (minimaEscrita < 0) {
        Alert.alert(
          "Escala no válida",
          "La calificación mínima no puede ser menor que 0.",
        );
        return;
      }

      if (maximaEscrita <= minimaEscrita) {
        Alert.alert(
          "Escala no válida",
          "La calificación máxima debe ser mayor que la calificación mínima.",
        );
        return;
      }

      minima = minimaEscrita;
      maxima = maximaEscrita;
    }

    const rubrosFinales: RubroEvaluacion[] = [];

    for (
      let indice = 0;
      indice < rubrosTrabajoConfigurando.length;
      indice += 1
    ) {
      const rubro = rubrosTrabajoConfigurando[indice];
      const nombreRubro = rubro.nombre.trim();
      const puntajeRubro = convertirTextoANumero(rubro.puntaje);

      if (!nombreRubro) {
        Alert.alert(
          "Rúbrica no válida",
          `Escribe un nombre para el rubro ${indice + 1}.`,
        );
        return;
      }

      if (puntajeRubro === null) {
        Alert.alert(
          "Rúbrica no válida",
          `Escribe un puntaje válido para el rubro "${nombreRubro}".`,
        );
        return;
      }

      if (puntajeRubro < minima || puntajeRubro > maxima) {
        Alert.alert(
          "Rúbrica no válida",
          `El puntaje de "${nombreRubro}" debe estar entre ${formatearValor(
            minima,
          )} y ${formatearValor(maxima)}.`,
        );
        return;
      }

      rubrosFinales.push({
        id: rubro.id || Crypto.randomUUID(),
        nombre: nombreRubro,
        puntaje: puntajeRubro,
      });
    }

    if (
      tipoEvaluacionConfigurando === "rubrica" &&
      rubrosFinales.length === 0
    ) {
      Alert.alert(
        "Rúbrica vacía",
        "Agrega al menos un rubro para poder evaluar mediante rúbrica.",
      );
      return;
    }

    const rubricaJson = JSON.stringify(rubrosFinales);

    setGuardandoConfiguracion(true);

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      await ejecutarConTiempoMaximo(
        db.runAsync(
          `
            UPDATE trabajos_calificaciones
            SET
              nombre = ?,
              calificacion_minima = ?,
              calificacion_maxima = ?,
              tipo_evaluacion = ?,
              rubrica_json = ?
            WHERE id = ?
              AND clase = ?;
          `,
          [
            nombreFinal,
            minima,
            maxima,
            tipoEvaluacionConfigurando,
            rubricaJson,
            trabajoConfigurando.id,
            idClase,
          ],
        ),
      );

      setTrabajos((trabajosActuales) =>
        trabajosActuales.map((trabajo) =>
          trabajo.id === trabajoConfigurando.id
            ? {
                ...trabajo,
                nombre: nombreFinal,
                calificacion_minima: minima,
                calificacion_maxima: maxima,
                tipo_evaluacion: tipoEvaluacionConfigurando,
                rubrica_json: rubricaJson,
              }
            : trabajo,
        ),
      );

      limpiarConfiguracionTrabajo();
    } catch (error) {
      console.error("Error al guardar la configuración del trabajo:", error);

      Alert.alert(
        "Error",
        "No fue posible guardar la configuración del trabajo o proyecto.",
      );
    } finally {
      setGuardandoConfiguracion(false);
    }
  };

  const eliminarTrabajo = async (trabajo: TrabajoCalificacion) => {
    if (eliminandoTrabajo || guardandoConfiguracion || moviendoTrabajo) {
      return;
    }

    setEliminandoTrabajo(true);

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      await ejecutarConTiempoMaximo(
        db.runAsync(
          `
            DELETE FROM trabajos_calificaciones
            WHERE id = ?
              AND clase = ?;
          `,
          [trabajo.id, idClase],
        ),
      );

      setTrabajos((trabajosActuales) =>
        trabajosActuales.filter(
          (trabajoActual) => trabajoActual.id !== trabajo.id,
        ),
      );

      setCalificaciones((calificacionesActuales) => {
        const nuevasCalificaciones = {
          ...calificacionesActuales,
        };
        const terminacionClave = `__${trabajo.id}`;

        Object.keys(nuevasCalificaciones).forEach((clave) => {
          if (clave.endsWith(terminacionClave)) {
            delete nuevasCalificaciones[clave];
          }
        });

        return nuevasCalificaciones;
      });

      limpiarConfiguracionTrabajo();
    } catch (error) {
      console.error("Error al eliminar trabajo o proyecto:", error);
      Alert.alert("Error", "No fue posible eliminar el trabajo o proyecto.");
    } finally {
      setEliminandoTrabajo(false);
    }
  };

  const confirmarEliminarTrabajo = (
    trabajoSolicitado?: TrabajoCalificacion,
  ) => {
    if (eliminandoTrabajo || guardandoConfiguracion) {
      return;
    }

    const trabajo = trabajoSolicitado ?? trabajoConfigurando;

    if (!trabajo) {
      return;
    }

    Alert.alert(
      "Eliminar trabajo",
      `¿Seguro que deseas eliminar "${trabajo.nombre}"? También se eliminarán las calificaciones capturadas en este trabajo.`,
      [
        {
          text: "Cancelar",
          style: "cancel",
        },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void eliminarTrabajo(trabajo);
          },
        },
      ],
    );
  };

  const abrirConfiguracionTotal = () => {
    if (
      guardandoConfiguracionTotal ||
      guardandoConfiguracion ||
      eliminandoTrabajo
    ) {
      return;
    }

    setCalificacionMinimaTotalConfigurando(
      formatearValor(calificacionMinimaTotal),
    );
    setCalificacionMaximaTotalConfigurando(
      formatearValor(calificacionMaximaTotal),
    );
    setValoresTrabajosTotalConfigurando(
      trabajos.map((trabajo) => ({
        id: trabajo.id,
        nombre: trabajo.nombre,
        valor: formatearValor(Number(trabajo.valor ?? 0)),
      })),
    );
    setConfigurandoTotal(true);
  };

  const cerrarConfiguracionTotal = () => {
    if (guardandoConfiguracionTotal) {
      return;
    }

    setConfigurandoTotal(false);
    setValoresTrabajosTotalConfigurando([]);
  };

  const cambiarValorTrabajoTotal = (idTrabajo: string, valor: string) => {
    setValoresTrabajosTotalConfigurando((valoresActuales) =>
      valoresActuales.map((trabajo) =>
        trabajo.id === idTrabajo
          ? {
              ...trabajo,
              valor,
            }
          : trabajo,
      ),
    );
  };

  const guardarConfiguracionTotal = async () => {
    if (!configurandoTotal || guardandoConfiguracionTotal || !idClase) {
      return;
    }

    const minima = convertirTextoANumero(calificacionMinimaTotalConfigurando);
    const maxima = convertirTextoANumero(calificacionMaximaTotalConfigurando);

    if (minima === null || maxima === null) {
      Alert.alert(
        "Escala total no válida",
        "Escribe números válidos para la calificación total mínima y máxima.",
      );
      return;
    }

    if (minima < 0) {
      Alert.alert(
        "Escala total no válida",
        "La calificación total más baja no puede ser menor que 0.",
      );
      return;
    }

    if (maxima <= minima) {
      Alert.alert(
        "Escala total no válida",
        "La calificación total más alta debe ser mayor que la más baja.",
      );
      return;
    }

    const valoresFinales = new Map<string, number>();
    let sumaValores = 0;

    for (const trabajo of valoresTrabajosTotalConfigurando) {
      const valor = convertirTextoANumero(trabajo.valor);

      if (valor === null || valor < 0 || valor > 100) {
        Alert.alert(
          "Valor no válido",
          `El valor de "${trabajo.nombre}" debe ser un número entre 0 y 100.`,
        );
        return;
      }

      valoresFinales.set(trabajo.id, valor);
      sumaValores += valor;
    }

    if (
      valoresTrabajosTotalConfigurando.length > 0 &&
      Math.abs(sumaValores - 100) > 0.01
    ) {
      Alert.alert(
        "Los valores deben sumar 100%",
        `Actualmente los trabajos suman ${formatearValor(sumaValores)}%. Ajusta los valores para que el total sea 100%.`,
      );
      return;
    }

    setGuardandoConfiguracionTotal(true);

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      for (const trabajo of trabajos) {
        const valor = valoresFinales.get(trabajo.id) ?? 0;

        await ejecutarConTiempoMaximo(
          db.runAsync(
            `
              UPDATE trabajos_calificaciones
              SET valor = ?
              WHERE id = ?
                AND clase = ?;
            `,
            [valor, trabajo.id, idClase],
          ),
        );
      }

      await ejecutarConTiempoMaximo(
        db.runAsync(
          `
            INSERT INTO configuracion_total_calificaciones (
              clase,
              calificacion_minima,
              calificacion_maxima
            )
            VALUES (?, ?, ?)
            ON CONFLICT(clase)
            DO UPDATE SET
              calificacion_minima = excluded.calificacion_minima,
              calificacion_maxima = excluded.calificacion_maxima;
          `,
          [idClase, minima, maxima],
        ),
      );

      setTrabajos((trabajosActuales) =>
        trabajosActuales.map((trabajo) => ({
          ...trabajo,
          valor: valoresFinales.get(trabajo.id) ?? 0,
        })),
      );
      setCalificacionMinimaTotal(minima);
      setCalificacionMaximaTotal(maxima);
      setConfigurandoTotal(false);
      setValoresTrabajosTotalConfigurando([]);
    } catch (error) {
      console.error("Error al guardar la configuración del total:", error);
      Alert.alert(
        "Error",
        "No fue posible guardar la configuración del total.",
      );
    } finally {
      setGuardandoConfiguracionTotal(false);
    }
  };

  const cambiarCalificacionLocal = (
    idAlumno: string,
    idTrabajo: string,
    calificacion: string,
  ) => {
    const clave = crearClaveCalificacion(idAlumno, idTrabajo);

    setCalificaciones((calificacionesActuales) => ({
      ...calificacionesActuales,
      [clave]: calificacion,
    }));
  };

  const guardarCalificacion = async (
    idAlumno: string,
    idTrabajo: string,
    calificacion: string,
  ): Promise<boolean> => {
    const clave = crearClaveCalificacion(idAlumno, idTrabajo);

    if (celdasGuardando[clave]) {
      return false;
    }

    const calificacionLimpia = calificacion.trim();

    setCeldasGuardando((estadoActual) => ({
      ...estadoActual,
      [clave]: true,
    }));

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      if (!calificacionLimpia) {
        await ejecutarConTiempoMaximo(
          db.runAsync(
            `
            DELETE FROM calificaciones
            WHERE alumno = ?
              AND clase = ?
              AND trabajo = ?;
          `,
            [idAlumno, idClase, idTrabajo],
          ),
        );

        setCalificaciones((calificacionesActuales) => {
          const nuevasCalificaciones = {
            ...calificacionesActuales,
          };

          delete nuevasCalificaciones[clave];
          return nuevasCalificaciones;
        });

        return true;
      }

      await ejecutarConTiempoMaximo(
        db.runAsync(
          `
          INSERT INTO calificaciones (
            alumno,
            clase,
            trabajo,
            calificacion
          )
          VALUES (?, ?, ?, ?)
          ON CONFLICT(alumno, trabajo)
          DO UPDATE SET
            clase = excluded.clase,
            calificacion = excluded.calificacion;
        `,
          [idAlumno, idClase, idTrabajo, calificacionLimpia],
        ),
      );

      setCalificaciones((calificacionesActuales) => ({
        ...calificacionesActuales,
        [clave]: calificacionLimpia,
      }));

      return true;
    } catch (error) {
      console.error("Error al guardar calificación:", error);

      Alert.alert(
        "Error",
        "No fue posible guardar la calificación. Inténtalo nuevamente.",
      );

      return false;
    } finally {
      setCeldasGuardando((estadoActual) => {
        const nuevoEstado = {
          ...estadoActual,
        };

        delete nuevoEstado[clave];
        return nuevoEstado;
      });
    }
  };

  const guardarCalificacionNumerica = async (
    alumno: Alumno,
    trabajo: TrabajoCalificacion,
  ) => {
    const clave = crearClaveCalificacion(alumno.id, trabajo.id);
    const texto = calificaciones[clave] ?? "";
    const textoLimpio = texto.trim();

    if (!textoLimpio) {
      await guardarCalificacion(alumno.id, trabajo.id, "");
      return;
    }

    const numero = obtenerPuntajeCalificacion(trabajo, textoLimpio);
    const minima = Number(trabajo.calificacion_minima ?? 0);
    const maxima = Number(trabajo.calificacion_maxima ?? 10);

    if (numero === null) {
      Alert.alert(
        "Calificación no válida",
        `Escribe un número entre ${formatearValor(minima)} y ${formatearValor(
          maxima,
        )}.`,
      );
      return;
    }

    if (numero < minima || numero > maxima) {
      Alert.alert(
        "Calificación fuera de rango",
        `La calificación debe estar entre ${formatearValor(
          minima,
        )} y ${formatearValor(maxima)}.`,
      );
      return;
    }

    await guardarCalificacion(alumno.id, trabajo.id, formatearValor(numero));
  };

  const seleccionarRubro = async (rubro: RubroEvaluacion) => {
    if (!seleccionCalificacion) {
      return;
    }

    const { alumno, trabajo } = seleccionCalificacion;
    setSeleccionCalificacion(null);
    await guardarCalificacion(alumno.id, trabajo.id, `rubrica:${rubro.id}`);
  };

  const seleccionarVerdaderoFalso = async (valor: "verdadero" | "falso") => {
    if (!seleccionCalificacion) {
      return;
    }

    const { alumno, trabajo } = seleccionCalificacion;
    setSeleccionCalificacion(null);
    await guardarCalificacion(alumno.id, trabajo.id, valor);
  };

  const limpiarCalificacionSeleccionada = async () => {
    if (!seleccionCalificacion) {
      return;
    }

    const { alumno, trabajo } = seleccionCalificacion;
    setSeleccionCalificacion(null);
    await guardarCalificacion(alumno.id, trabajo.id, "");
  };

  const abrirGeneradorCodigosQR = () => {
    if (alumnos.length === 0) {
      Alert.alert(
        "No hay alumnos",
        "Agrega alumnos a esta clase antes de generar sus códigos QR.",
      );
      return;
    }

    setIdsSeleccionadosQR([]);
    setBusquedaSeleccionQR("");
    setPasoGeneracionQR("tipo");
    setMostrarModalCodigosQR(true);
  };

  const cerrarModalCodigosQR = () => {
    if (exportandoCodigosQR) {
      return;
    }

    setMostrarModalCodigosQR(false);
    setPasoGeneracionQR("tipo");
    setIdsSeleccionadosQR([]);
    setBusquedaSeleccionQR("");
  };

  const seleccionarTodosLosAlumnosQR = () => {
    setIdsSeleccionadosQR(alumnos.map((alumno) => alumno.id));
    setPasoGeneracionQR("exportar");
  };

  const abrirSeleccionAlumnosQR = () => {
    setIdsSeleccionadosQR([]);
    setBusquedaSeleccionQR("");
    setPasoGeneracionQR("seleccion");
  };

  const alternarAlumnoSeleccionadoQR = (idAlumno: string) => {
    setIdsSeleccionadosQR((seleccionActual) =>
      seleccionActual.includes(idAlumno)
        ? seleccionActual.filter((id) => id !== idAlumno)
        : [...seleccionActual, idAlumno],
    );
  };

  const alternarTodosLosAlumnosQR = () => {
    setIdsSeleccionadosQR((seleccionActual) =>
      seleccionActual.length === alumnos.length
        ? []
        : alumnos.map((alumno) => alumno.id),
    );
  };

  const continuarConSeleccionQR = () => {
    if (idsSeleccionadosQR.length === 0) {
      Alert.alert(
        "Selecciona alumnos",
        "Debes seleccionar al menos un alumno para continuar.",
      );
      return;
    }

    setPasoGeneracionQR("exportar");
  };

  const exportarCodigosQR = async (formato: FormatoExportacionQR) => {
    if (exportandoCodigosQR) {
      return;
    }

    const alumnosParaExportar = alumnos.filter((alumno) =>
      idsSeleccionadosQR.includes(alumno.id),
    );

    if (alumnosParaExportar.length === 0) {
      Alert.alert(
        "Sin alumnos seleccionados",
        "Selecciona al menos un alumno para generar los códigos QR.",
      );
      return;
    }

    setExportandoCodigosQR(true);

    try {
      const disponible = await Sharing.isAvailableAsync();

      if (!disponible) {
        throw new Error(
          "La función para compartir archivos no está disponible.",
        );
      }

      const nombreBase =
        "codigos_qr_" +
        normalizarNombreArchivoQR(nombreClase) +
        "_" +
        alumnosParaExportar.length;

      if (formato === "pdf") {
        const html = crearHtmlCodigosQR(
          alumnosParaExportar,
          nombreClase,
          numeroPorAlumno,
        );
        const archivoPDF = await Print.printToFileAsync({
          html,
          width: 595,
          height: 842,
        });

        await Sharing.shareAsync(archivoPDF.uri, {
          mimeType: "application/pdf",
          dialogTitle: "Compartir códigos QR en PDF",
        });
        return;
      }

      const directorio =
        FileSystem.cacheDirectory ?? FileSystem.documentDirectory;

      if (!directorio) {
        throw new Error("No se encontró una carpeta para guardar el archivo.");
      }

      if (formato === "word") {
        const html = crearHtmlCodigosQR(
          alumnosParaExportar,
          nombreClase,
          numeroPorAlumno,
        );
        const rutaArchivo = directorio + nombreBase + ".doc";

        await FileSystem.writeAsStringAsync(rutaArchivo, html, {
          encoding: "utf8",
        });

        await Sharing.shareAsync(rutaArchivo, {
          mimeType: "application/msword",
          dialogTitle: "Compartir documento de Word",
        });
        return;
      }

      const svg = crearDocumentoSvgCodigosQR(
        alumnosParaExportar,
        nombreClase,
        numeroPorAlumno,
      );
      const rutaArchivo = directorio + nombreBase + ".svg";

      await FileSystem.writeAsStringAsync(rutaArchivo, svg, {
        encoding: "utf8",
      });

      await Sharing.shareAsync(rutaArchivo, {
        mimeType: "image/svg+xml",
        dialogTitle: "Compartir imagen de códigos QR",
      });
    } catch (error) {
      console.error("Error al exportar los códigos QR:", error);
      Alert.alert(
        "Error al exportar",
        "No fue posible generar o compartir el archivo. Inténtalo nuevamente.",
      );
    } finally {
      setExportandoCodigosQR(false);
    }
  };

  const exportarCalificaciones = async (
    formato: FormatoExportacionCalificaciones,
  ) => {
    if (exportandoCalificaciones) {
      return;
    }

    if (alumnos.length === 0) {
      Alert.alert("Sin alumnos", "No hay alumnos registrados para exportar.");
      return;
    }

    setExportandoCalificaciones(true);

    try {
      const disponible = await Sharing.isAvailableAsync();
      if (!disponible) {
        throw new Error(
          "La función para compartir archivos no está disponible.",
        );
      }

      const fechaExportacion = new Date().toLocaleDateString("es-MX", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });

      const filas = alumnos.map((alumno, indice) => {
        const numero = numeroPorAlumno.get(alumno.id) ?? indice + 1;
        const calificacionesAlumno = trabajos.map((trabajo) => {
          const clave = crearClaveCalificacion(alumno.id, trabajo.id);
          const valorGuardado = calificaciones[clave] ?? "";
          return valorGuardado
            ? obtenerTextoCalificacion(trabajo, valorGuardado)
            : "—";
        });
        const total = totalesPorAlumno.get(alumno.id);

        return {
          numero,
          nombre: alumno.nombre,
          calificaciones: calificacionesAlumno,
          total: total === undefined ? "" : formatearValor(total),
        };
      });

      const encabezadosHtml = trabajos
        .map(
          (trabajo) =>
            `<th>${escaparTextoExportacion(trabajo.nombre)}<br/><small>${escaparTextoExportacion(obtenerDescripcionTipoEvaluacion(trabajo))}</small></th>`,
        )
        .join("");

      const filasHtml = filas
        .map((fila) => {
          const celdasCalificaciones = fila.calificaciones
            .map(
              (valor) =>
                `<td>${escaparTextoExportacion(valor).replace(/\n/g, "<br/>")}</td>`,
            )
            .join("");

          return (
            `<tr><td>${fila.numero}</td><td>${escaparTextoExportacion(fila.nombre)}</td>` +
            celdasCalificaciones +
            `<td class="total">${escaparTextoExportacion(fila.total)}</td></tr>`
          );
        })
        .join("");

      const html =
        '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/><title>Calificaciones</title>' +
        "<style>" +
        "@page{size:A4 landscape;margin:10mm;}body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:0;}h1{font-size:22px;text-align:center;color:#1d4ed8;margin:0 0 5px;}h2{font-size:17px;text-align:center;margin:0 0 7px;}p{font-size:10px;text-align:center;color:#475569;margin:3px 0 12px;}table{width:100%;border-collapse:collapse;table-layout:auto;}th,td{border:1px solid #cbd5e1;padding:5px 4px;text-align:center;font-size:9px;overflow-wrap:anywhere;}th{background:#dbeafe;color:#1e3a8a;font-weight:700;}th small{display:block;margin-top:3px;font-size:7px;font-weight:400;color:#475569;}td:nth-child(2){text-align:left;min-width:100px;}td.total{font-weight:700;background:#eff6ff;color:#1d4ed8;}tr{page-break-inside:avoid;break-inside:avoid;}" +
        "</style></head><body><h1>Dory Teacher</h1><h2>" +
        escaparTextoExportacion(nombreClase) +
        " · Calificaciones</h2><p>Exportado el " +
        escaparTextoExportacion(fechaExportacion) +
        " · " +
        alumnos.length +
        " alumnos · " +
        trabajos.length +
        " trabajos/proyectos</p><table><thead><tr><th>N.º</th><th>Alumno</th>" +
        encabezadosHtml +
        "<th>Total</th></tr></thead><tbody>" +
        filasHtml +
        "</tbody></table></body></html>";

      const fechaArchivo = new Date().toISOString().slice(0, 10);
      const nombreBase =
        "calificaciones_" +
        normalizarNombreArchivoQR(nombreClase) +
        "_" +
        fechaArchivo;

      if (formato === "pdf") {
        const archivoPDF = await Print.printToFileAsync({
          html,
          width: 842,
          height: 595,
        });

        await Sharing.shareAsync(archivoPDF.uri, {
          mimeType: "application/pdf",
          dialogTitle: "Compartir calificaciones en PDF",
        });
        setMostrarModalExportarCalificaciones(false);
        return;
      }

      const directorio =
        FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
      if (!directorio) {
        throw new Error("No se encontró una carpeta para guardar el archivo.");
      }

      if (formato === "word") {
        const rutaArchivo = directorio + nombreBase + ".doc";
        await FileSystem.writeAsStringAsync(rutaArchivo, html, {
          encoding: "utf8",
        });

        await Sharing.shareAsync(rutaArchivo, {
          mimeType: "application/msword",
          dialogTitle: "Compartir calificaciones en Word",
        });
        setMostrarModalExportarCalificaciones(false);
        return;
      }

      const filasExcel: (string | number)[][] = [
        ["Dory Teacher"],
        ["Clase", nombreClase],
        ["Fecha de exportación", fechaExportacion],
        [
          "Escala total",
          `${formatearValor(calificacionMinimaTotal)}-${formatearValor(calificacionMaximaTotal)}`,
        ],
        [],
        [
          "N.º",
          "Alumno",
          ...trabajos.map((trabajo) => trabajo.nombre),
          "Total",
        ],
      ];

      filas.forEach((fila) => {
        filasExcel.push([
          fila.numero,
          fila.nombre,
          ...fila.calificaciones,
          fila.total,
        ]);
      });

      const hoja = XLSX.utils.aoa_to_sheet(filasExcel);
      hoja["!cols"] = [
        { wch: 8 },
        { wch: 30 },
        ...trabajos.map(() => ({ wch: 18 })),
        { wch: 14 },
      ];
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, hoja, "Calificaciones");
      const contenidoBase64 = XLSX.write(libro, {
        bookType: "xlsx",
        type: "base64",
      });
      const rutaArchivo = directorio + nombreBase + ".xlsx";

      await FileSystem.writeAsStringAsync(rutaArchivo, contenidoBase64, {
        encoding: FileSystem.EncodingType.Base64,
      });

      await Sharing.shareAsync(rutaArchivo, {
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        dialogTitle: "Compartir calificaciones en Excel",
      });
      setMostrarModalExportarCalificaciones(false);
    } catch (error) {
      console.error("Error al exportar calificaciones:", error);
      Alert.alert(
        "Error al exportar",
        "No fue posible generar o compartir las calificaciones. Inténtalo nuevamente.",
      );
    } finally {
      setExportandoCalificaciones(false);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
        }}
      />

      <SafeAreaView
        edges={["top", "left", "right", "bottom"]}
        style={{
          flex: 1,
          backgroundColor: modoOscuro ? "#020617" : "#f8fafc",
        }}
      >
        <StatusBar
          style={modoOscuro ? "light" : "dark"}
          backgroundColor={modoOscuro ? "#020617" : "#f8fafc"}
          translucent={false}
        />

        <View className="flex-1 px-5 pb-4 pt-2">
          <View className="flex-row items-center justify-between">
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Regresar a la clase"
              className="h-11 w-11 items-center justify-center rounded-full bg-blue-100 active:opacity-70 dark:bg-slate-800"
            >
              <FontAwesomeIcon
                icon={faArrowLeft}
                size={20}
                color={modoOscuro ? "#60a5fa" : "#2563eb"}
              />
            </Pressable>

            <Pressable
              onPress={toggleColorScheme}
              accessibilityRole="button"
              accessibilityLabel="Cambiar modo de color"
              className="h-11 w-11 items-center justify-center rounded-full bg-blue-100 active:opacity-70 dark:bg-slate-800"
            >
              <FontAwesomeIcon
                icon={modoOscuro ? faSun : faMoon}
                size={20}
                color={modoOscuro ? "#facc15" : "#2563eb"}
              />
            </Pressable>
          </View>

          <View className="mt-3 items-center">
            <Text className="text-center text-3xl font-bold text-blue-600 dark:text-blue-400">
              Dory Teacher
            </Text>

            <Text className="mt-2 text-center text-xl font-bold text-black dark:text-white">
              {nombreClase}
            </Text>

            <Text className="mt-1 text-center text-base font-semibold text-slate-600 dark:text-slate-300">
              Calificaciones
            </Text>
          </View>

          {alumnoSeleccionado ? (
            <View className="mt-4 rounded-2xl border border-blue-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <View className="flex-row items-center">
                <Pressable
                  onPress={() => setIdAlumnoSeleccionado(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Volver a la lista de alumnos"
                  className="mr-3 min-h-10 flex-row items-center justify-center rounded-xl bg-blue-100 px-3 active:opacity-70 dark:bg-slate-800"
                >
                  <Text className="font-bold text-blue-700 dark:text-blue-300">
                    ← Alumnos
                  </Text>
                </Pressable>

                <View className="mr-3 h-11 w-11 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-950">
                  <Text className="text-base font-bold text-blue-700 dark:text-blue-300">
                    {numeroPorAlumno.get(alumnoSeleccionado.id) ?? "—"}
                  </Text>
                </View>

                <View className="min-w-0 flex-1">
                  <Text className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                    NP {numeroPorAlumno.get(alumnoSeleccionado.id) ?? "—"}
                  </Text>
                  <Text
                    numberOfLines={2}
                    className="text-base font-bold text-black dark:text-white"
                  >
                    {alumnoSeleccionado.nombre}
                  </Text>
                </View>

                <View className="ml-2 items-end">
                  <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Total
                  </Text>
                  <Text className="text-lg font-bold text-blue-700 dark:text-blue-300">
                    {(
                      totalesPorAlumno.get(alumnoSeleccionado.id) ??
                      calificacionMinimaTotal
                    ).toFixed(2)}
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <TextInput
              value={busquedaAlumno}
              onChangeText={setBusquedaAlumno}
              placeholder="Buscar alumno por NP o nombre..."
              placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Buscar alumnos"
              className="mt-5 min-h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-base text-black dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          )}

          <View className="mt-3 items-end">
            <Pressable
              onPress={() => void agregarTrabajo()}
              disabled={agregandoTrabajo}
              accessibilityRole="button"
              accessibilityLabel="Agregar trabajo o proyecto"
              className="min-h-11 flex-row items-center justify-center rounded-xl bg-blue-600 px-4 active:opacity-70 disabled:opacity-60 dark:bg-blue-500"
            >
              {agregandoTrabajo ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <FontAwesomeIcon icon={faPlus} size={16} color="#ffffff" />
              )}

              <Text className="ml-2 font-bold text-white">
                Agregar trabajo/proyecto
              </Text>
            </Pressable>

            <Pressable
              onPress={abrirGeneradorCodigosQR}
              accessibilityRole="button"
              accessibilityLabel="Imprimir códigos QR de alumnos"
              className="mt-2 min-h-11 flex-row items-center justify-center rounded-xl bg-emerald-600 px-4 active:opacity-70 dark:bg-emerald-500"
            >
              <Text className="font-bold text-white">
                Imprimir códigos QR de alumnos
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setMostrarModalExportarCalificaciones(true)}
              disabled={cargando || alumnos.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Exportar calificaciones de todos los alumnos"
              className={`mt-2 min-h-11 flex-row items-center justify-center rounded-xl bg-indigo-600 px-4 active:opacity-70 ${cargando || alumnos.length === 0 ? "opacity-50" : ""}`}
            >
              <Text className="font-bold text-white">
                Exportar calificaciones
              </Text>
            </Pressable>

            <EscanearTrabajo
              idClase={idClase}
              trabajos={trabajos}
              modoOscuro={modoOscuro}
              onGuardar={guardarCalificacion}
            />
          </View>

          <View className="mt-4 flex-1">
            {cargando ? (
              <View className="flex-1 items-center justify-center">
                <ActivityIndicator
                  size="large"
                  color={modoOscuro ? "#60a5fa" : "#2563eb"}
                />
              </View>
            ) : alumnos.length === 0 ? (
              <View className="flex-1 items-center justify-center px-5">
                <Text className="text-center text-lg font-bold text-black dark:text-white">
                  No hay alumnos registrados
                </Text>

                <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
                  Agrega alumnos desde la pantalla Alumnos para capturar sus
                  calificaciones.
                </Text>
              </View>
            ) : alumnoSeleccionado ? (
              <>
                <View className="mb-3 flex-row items-center justify-between">
                  <View className="flex-1 pr-2">
                    <Text className="text-lg font-bold text-black dark:text-white">
                      Trabajos y proyectos
                    </Text>
                    <Text className="text-xs text-slate-500 dark:text-slate-400">
                      Cada bloque conserva la calificación de este alumno.
                    </Text>
                  </View>

                  <Pressable
                    onPress={abrirConfiguracionTotal}
                    accessibilityRole="button"
                    accessibilityLabel="Configurar calificación total y ponderaciones"
                    className="min-h-10 items-center justify-center rounded-xl border border-blue-200 bg-white px-3 active:opacity-70 dark:border-slate-700 dark:bg-slate-900"
                  >
                    <Text className="text-xs font-bold text-blue-700 dark:text-blue-300">
                      Configurar total
                    </Text>
                  </Pressable>
                </View>

                {trabajos.length === 0 ? (
                  <View className="flex-1 items-center justify-center rounded-2xl border border-dashed border-slate-300 px-5 dark:border-slate-700">
                    <Text className="text-center text-lg font-bold text-black dark:text-white">
                      Todavía no hay bloques
                    </Text>
                    <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
                      Agrega un trabajo o proyecto para comenzar a registrar las
                      calificaciones de este alumno.
                    </Text>
                  </View>
                ) : (
                  <ScrollView
                    style={{ flex: 1 }}
                    contentContainerStyle={{ paddingBottom: 18 }}
                    showsVerticalScrollIndicator
                    keyboardShouldPersistTaps="handled"
                  >
                    {trabajos.map((trabajo, indiceTrabajo) => {
                      const clave = crearClaveCalificacion(
                        alumnoSeleccionado.id,
                        trabajo.id,
                      );
                      const calificacionGuardada = calificaciones[clave] ?? "";
                      const puntaje = obtenerPuntajeCalificacion(
                        trabajo,
                        calificacionGuardada,
                      );
                      const indiceUltimo = trabajos.length - 1;

                      return (
                        <View
                          key={trabajo.id}
                          className="mb-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
                        >
                          <View className="flex-row items-start justify-between">
                            <View className="min-w-0 flex-1 pr-2">
                              <Text className="text-xs font-bold uppercase text-blue-600 dark:text-blue-400">
                                Bloque {indiceTrabajo + 1}
                              </Text>
                              <Text className="mt-1 text-base font-bold text-black dark:text-white">
                                {trabajo.nombre}
                              </Text>
                              <Text className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                                {obtenerDescripcionTipoEvaluacion(trabajo)}
                              </Text>
                            </View>

                            <View className="flex-row items-center">
                              <Pressable
                                onPress={() =>
                                  abrirConfiguracionTrabajo(trabajo)
                                }
                                accessibilityRole="button"
                                accessibilityLabel={`Editar bloque ${trabajo.nombre}`}
                                className="min-h-9 items-center justify-center rounded-lg bg-blue-100 px-3 active:opacity-70 dark:bg-slate-800"
                              >
                                <Text className="text-xs font-bold text-blue-700 dark:text-blue-300">
                                  Editar
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() =>
                                  confirmarEliminarTrabajo(trabajo)
                                }
                                accessibilityRole="button"
                                accessibilityLabel={`Eliminar bloque ${trabajo.nombre}`}
                                className="ml-2 min-h-9 items-center justify-center rounded-lg bg-red-100 px-3 active:opacity-70 dark:bg-red-950"
                              >
                                <Text className="text-xs font-bold text-red-700 dark:text-red-300">
                                  Eliminar
                                </Text>
                              </Pressable>
                            </View>
                          </View>

                          <View className="mt-4 flex-row items-center">
                            <View className="min-w-0 flex-1">
                              <Text className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                                Calificación del alumno
                              </Text>

                              {trabajo.tipo_evaluacion === "numerica" ? (
                                <View className="flex-row items-center">
                                  <TextInput
                                    value={obtenerTextoEntradaNumerica(
                                      trabajo,
                                      calificacionGuardada,
                                    )}
                                    onChangeText={(texto) =>
                                      cambiarCalificacionLocal(
                                        alumnoSeleccionado.id,
                                        trabajo.id,
                                        texto,
                                      )
                                    }
                                    onBlur={() =>
                                      void guardarCalificacionNumerica(
                                        alumnoSeleccionado,
                                        trabajo,
                                      )
                                    }
                                    placeholder={`${formatearValor(
                                      Number(trabajo.calificacion_minima ?? 0),
                                    )}-${formatearValor(
                                      Number(trabajo.calificacion_maxima ?? 10),
                                    )}`}
                                    placeholderTextColor={
                                      modoOscuro ? "#64748b" : "#94a3b8"
                                    }
                                    keyboardType="decimal-pad"
                                    autoCorrect={false}
                                    maxLength={12}
                                    accessibilityLabel={`Calificación de ${alumnoSeleccionado.nombre} en ${trabajo.nombre}`}
                                    className="min-h-12 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-center text-lg font-bold text-black dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                                  />
                                  {celdasGuardando[clave] ? (
                                    <ActivityIndicator
                                      style={{ marginLeft: 8 }}
                                      size="small"
                                      color={modoOscuro ? "#60a5fa" : "#2563eb"}
                                    />
                                  ) : null}
                                </View>
                              ) : (
                                <View className="flex-row items-center">
                                  <Pressable
                                    onPress={() =>
                                      setSeleccionCalificacion({
                                        alumno: alumnoSeleccionado,
                                        trabajo,
                                      })
                                    }
                                    accessibilityRole="button"
                                    accessibilityLabel={`Capturar calificación de ${alumnoSeleccionado.nombre} en ${trabajo.nombre}`}
                                    className="min-h-12 flex-1 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 active:opacity-70 dark:border-slate-600 dark:bg-slate-800"
                                  >
                                    <Text className="text-center text-base font-bold text-black dark:text-white">
                                      {obtenerTextoCalificacion(
                                        trabajo,
                                        calificacionGuardada,
                                      ) || "Tocar para calificar"}
                                    </Text>
                                  </Pressable>
                                  {celdasGuardando[clave] ? (
                                    <ActivityIndicator
                                      style={{ marginLeft: 8 }}
                                      size="small"
                                      color={modoOscuro ? "#60a5fa" : "#2563eb"}
                                    />
                                  ) : null}
                                </View>
                              )}
                            </View>

                            <View className="ml-3 min-w-20 items-end">
                              <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                Valor
                              </Text>
                              <Text className="mt-1 text-base font-bold text-blue-700 dark:text-blue-300">
                                {formatearValor(Number(trabajo.valor ?? 0))}%
                              </Text>
                              <Text className="mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                                Puntaje
                              </Text>
                              <Text className="mt-1 text-sm font-bold text-black dark:text-white">
                                {puntaje === null
                                  ? "Pendiente"
                                  : `${formatearValor(puntaje)} / ${formatearValor(
                                      Number(trabajo.calificacion_maxima ?? 10),
                                    )}`}
                              </Text>
                            </View>
                          </View>

                          <View className="mt-4 flex-row items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                            <Text className="text-xs text-slate-500 dark:text-slate-400">
                              Posición {indiceTrabajo + 1} de {trabajos.length}
                            </Text>
                            <View className="flex-col items-center">
                              <Pressable
                                onPress={() =>
                                  void moverTrabajo(-1, trabajo.id)
                                }
                                disabled={
                                  moviendoTrabajo ||
                                  guardandoConfiguracion ||
                                  eliminandoTrabajo ||
                                  indiceTrabajo === 0
                                }
                                accessibilityRole="button"
                                accessibilityLabel={`Mover ${trabajo.nombre} hacia arriba`}
                                className={`min-h-9 min-w-10 items-center justify-center rounded-lg bg-slate-100 px-3 dark:bg-slate-800 ${indiceTrabajo === 0 || moviendoTrabajo ? "opacity-40" : "active:opacity-70"}`}
                              >
                                <Text className="text-lg font-bold text-slate-700 dark:text-slate-200">
                                  ↑
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => void moverTrabajo(1, trabajo.id)}
                                disabled={
                                  moviendoTrabajo ||
                                  guardandoConfiguracion ||
                                  eliminandoTrabajo ||
                                  indiceTrabajo === indiceUltimo
                                }
                                accessibilityRole="button"
                                accessibilityLabel={`Mover ${trabajo.nombre} hacia abajo`}
                                className={`mt-2 min-h-9 min-w-10 items-center justify-center rounded-lg bg-slate-100 px-3 dark:bg-slate-800 ${indiceTrabajo === indiceUltimo || moviendoTrabajo ? "opacity-40" : "active:opacity-70"}`}
                              >
                                <Text className="text-lg font-bold text-slate-700 dark:text-slate-200">
                                  ↓
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                        </View>
                      );
                    })}

                    <View className="rounded-2xl border border-blue-200 bg-blue-50 p-4 dark:border-slate-700 dark:bg-slate-800">
                      <View className="flex-row items-center justify-between">
                        <View className="flex-1">
                          <Text className="text-sm font-bold text-blue-800 dark:text-blue-200">
                            Calificación total
                          </Text>
                          <Text className="mt-1 text-xs text-blue-700 dark:text-blue-300">
                            Escala de {formatearValor(calificacionMinimaTotal)}{" "}
                            a {formatearValor(calificacionMaximaTotal)}
                          </Text>
                        </View>
                        <Text className="text-2xl font-bold text-blue-800 dark:text-blue-200">
                          {(
                            totalesPorAlumno.get(alumnoSeleccionado.id) ??
                            calificacionMinimaTotal
                          ).toFixed(2)}
                        </Text>
                      </View>
                      <Pressable
                        onPress={abrirConfiguracionTotal}
                        accessibilityRole="button"
                        className="mt-3 min-h-10 items-center justify-center rounded-xl border border-blue-300 bg-white px-3 active:opacity-70 dark:border-slate-600 dark:bg-slate-900"
                      >
                        <Text className="text-sm font-bold text-blue-700 dark:text-blue-300">
                          Editar ponderaciones y escala total
                        </Text>
                      </Pressable>
                    </View>
                  </ScrollView>
                )}
              </>
            ) : alumnosFiltrados.length === 0 ? (
              <View className="flex-1 items-center justify-center px-5">
                <Text className="text-center text-lg font-bold text-black dark:text-white">
                  Sin resultados
                </Text>
                <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
                  No se encontraron alumnos con esa búsqueda.
                </Text>
              </View>
            ) : (
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 18 }}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="handled"
              >
                <Text className="mb-3 text-sm font-semibold text-slate-600 dark:text-slate-300">
                  Selecciona una tarjeta para consultar y capturar sus
                  calificaciones.
                </Text>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                  }}
                >
                  {alumnosFiltrados.map((alumno, indiceFiltrado) => {
                    const numeroAlumno =
                      numeroPorAlumno.get(alumno.id) ?? indiceFiltrado + 1;
                    const totalAlumno =
                      totalesPorAlumno.get(alumno.id) ??
                      calificacionMinimaTotal;

                    return (
                      <Pressable
                        key={alumno.id}
                        onPress={() => setIdAlumnoSeleccionado(alumno.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Abrir calificaciones del alumno ${alumno.nombre}, NP ${numeroAlumno}`}
                        style={{
                          width: "48.5%",
                          minHeight: 142,
                          marginBottom: 12,
                          borderRadius: 16,
                          borderWidth: 1,
                          borderColor: modoOscuro ? "#334155" : "#dbeafe",
                          backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
                          padding: 13,
                        }}
                      >
                        <View className="flex-row items-center">
                          <View className="h-10 w-10 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-950">
                            <Text className="font-bold text-blue-700 dark:text-blue-300">
                              {numeroAlumno}
                            </Text>
                          </View>
                          <View className="ml-2 min-w-0 flex-1">
                            <Text className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                              NP {numeroAlumno}
                            </Text>
                            <Text
                              numberOfLines={3}
                              className="mt-1 text-sm font-bold text-black dark:text-white"
                            >
                              {alumno.nombre}
                            </Text>
                          </View>
                        </View>

                        <View className="mt-4 border-t border-slate-100 pt-2 dark:border-slate-800">
                          <Text className="text-xs text-slate-500 dark:text-slate-400">
                            Calificación total
                          </Text>
                          <Text className="mt-1 text-base font-bold text-blue-700 dark:text-blue-300">
                            {totalAlumno.toFixed(2)} /{" "}
                            {formatearValor(calificacionMaximaTotal)}
                          </Text>
                        </View>

                        <Text className="mt-2 text-right text-xs font-bold text-blue-600 dark:text-blue-400">
                          Ver trabajos →
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </SafeAreaView>

      <Modal
        visible={trabajoConfigurando !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarConfiguracionTrabajo}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 22,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
          }}
        >
          <View
            style={{
              maxHeight: "90%",
              backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
              borderRadius: 20,
            }}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 20 }}
              showsVerticalScrollIndicator
            >
              <Text
                style={{
                  color: modoOscuro ? "#ffffff" : "#0f172a",
                  fontSize: 21,
                  fontWeight: "700",
                  textAlign: "center",
                }}
              >
                Configurar trabajo
              </Text>

              {trabajoConfigurando ? (
                <View
                  style={{
                    marginTop: 16,
                    padding: 12,
                    borderWidth: 1,
                    borderColor: modoOscuro ? "#334155" : "#dbeafe",
                    borderRadius: 12,
                    backgroundColor: modoOscuro ? "#1e293b" : "#eff6ff",
                  }}
                >
                  <Text
                    style={{
                      marginBottom: 9,
                      color: modoOscuro ? "#bfdbfe" : "#1d4ed8",
                      fontSize: 13,
                      fontWeight: "700",
                      textAlign: "center",
                    }}
                  >
                    Posición: {indiceTrabajoConfigurando + 1} de{" "}
                    {trabajos.length}
                  </Text>

                  <View style={{ flexDirection: "column" }}>
                    <Pressable
                      onPress={() => void moverTrabajo(-1)}
                      disabled={
                        moviendoTrabajo ||
                        guardandoConfiguracion ||
                        eliminandoTrabajo ||
                        indiceTrabajoConfigurando <= 0
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Mover trabajo hacia arriba"
                      style={{
                        width: "100%",
                        minHeight: 42,
                        marginBottom: 5,
                        borderRadius: 9,
                        backgroundColor: modoOscuro ? "#334155" : "#dbeafe",
                        alignItems: "center",
                        justifyContent: "center",
                        opacity:
                          moviendoTrabajo || indiceTrabajoConfigurando <= 0
                            ? 0.45
                            : 1,
                      }}
                    >
                      <Text
                        style={{
                          color: modoOscuro ? "#e2e8f0" : "#1e40af",
                          fontSize: 12,
                          fontWeight: "700",
                        }}
                      >
                        ↑ Mover hacia arriba
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => void moverTrabajo(1)}
                      disabled={
                        moviendoTrabajo ||
                        guardandoConfiguracion ||
                        eliminandoTrabajo ||
                        indiceTrabajoConfigurando < 0 ||
                        indiceTrabajoConfigurando >= trabajos.length - 1
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Mover trabajo hacia abajo"
                      style={{
                        width: "100%",
                        minHeight: 42,
                        marginTop: 5,
                        borderRadius: 9,
                        backgroundColor: modoOscuro ? "#334155" : "#dbeafe",
                        alignItems: "center",
                        justifyContent: "center",
                        opacity:
                          moviendoTrabajo ||
                          indiceTrabajoConfigurando >= trabajos.length - 1
                            ? 0.45
                            : 1,
                      }}
                    >
                      <Text
                        style={{
                          color: modoOscuro ? "#e2e8f0" : "#1e40af",
                          fontSize: 12,
                          fontWeight: "700",
                        }}
                      >
                        ↓ Mover hacia abajo
                      </Text>
                    </Pressable>
                  </View>

                  {moviendoTrabajo ? (
                    <ActivityIndicator
                      style={{ marginTop: 8 }}
                      size="small"
                      color={modoOscuro ? "#93c5fd" : "#2563eb"}
                    />
                  ) : null}
                </View>
              ) : null}

              <Text
                style={{
                  marginTop: 20,
                  marginBottom: 7,
                  color: modoOscuro ? "#e2e8f0" : "#334155",
                  fontSize: 14,
                  fontWeight: "600",
                }}
              >
                Nombre del trabajo
              </Text>

              <TextInput
                value={nombreTrabajoConfigurando}
                onChangeText={setNombreTrabajoConfigurando}
                placeholder="Nombre del trabajo o proyecto"
                placeholderTextColor={modoOscuro ? "#64748b" : "#94a3b8"}
                autoCapitalize="sentences"
                autoCorrect
                editable={!guardandoConfiguracion && !eliminandoTrabajo}
                selectTextOnFocus
                style={{
                  minHeight: 48,
                  borderWidth: 1,
                  borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                  borderRadius: 12,
                  paddingHorizontal: 13,
                  paddingVertical: 10,
                  color: modoOscuro ? "#ffffff" : "#000000",
                  backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                  fontSize: 16,
                }}
              />

              <Text
                style={{
                  marginTop: 17,
                  marginBottom: 8,
                  color: modoOscuro ? "#e2e8f0" : "#334155",
                  fontSize: 14,
                  fontWeight: "600",
                }}
              >
                Tipo de evaluación
              </Text>

              <View>
                <Pressable
                  onPress={() => setTipoEvaluacionConfigurando("numerica")}
                  disabled={
                    guardandoConfiguracion ||
                    eliminandoTrabajo ||
                    moviendoTrabajo
                  }
                  style={{
                    minHeight: 48,
                    borderWidth: 1,
                    borderColor:
                      tipoEvaluacionConfigurando === "numerica"
                        ? "#2563eb"
                        : modoOscuro
                          ? "#475569"
                          : "#cbd5e1",
                    backgroundColor:
                      tipoEvaluacionConfigurando === "numerica"
                        ? modoOscuro
                          ? "#172554"
                          : "#eff6ff"
                        : modoOscuro
                          ? "#1e293b"
                          : "#ffffff",
                    borderRadius: 12,
                    justifyContent: "center",
                    paddingHorizontal: 13,
                  }}
                >
                  <Text
                    style={{
                      color:
                        tipoEvaluacionConfigurando === "numerica"
                          ? modoOscuro
                            ? "#93c5fd"
                            : "#1d4ed8"
                          : modoOscuro
                            ? "#e2e8f0"
                            : "#334155",
                      fontSize: 15,
                      fontWeight: "700",
                    }}
                  >
                    Números
                  </Text>
                  <Text
                    style={{
                      marginTop: 2,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 12,
                    }}
                  >
                    Ejemplo: de 0 a 10, de 0 a 100, etc.
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setTipoEvaluacionConfigurando("rubrica")}
                  disabled={
                    guardandoConfiguracion ||
                    eliminandoTrabajo ||
                    moviendoTrabajo
                  }
                  style={{
                    marginTop: 8,
                    minHeight: 48,
                    borderWidth: 1,
                    borderColor:
                      tipoEvaluacionConfigurando === "rubrica"
                        ? "#2563eb"
                        : modoOscuro
                          ? "#475569"
                          : "#cbd5e1",
                    backgroundColor:
                      tipoEvaluacionConfigurando === "rubrica"
                        ? modoOscuro
                          ? "#172554"
                          : "#eff6ff"
                        : modoOscuro
                          ? "#1e293b"
                          : "#ffffff",
                    borderRadius: 12,
                    justifyContent: "center",
                    paddingHorizontal: 13,
                  }}
                >
                  <Text
                    style={{
                      color:
                        tipoEvaluacionConfigurando === "rubrica"
                          ? modoOscuro
                            ? "#93c5fd"
                            : "#1d4ed8"
                          : modoOscuro
                            ? "#e2e8f0"
                            : "#334155",
                      fontSize: 15,
                      fontWeight: "700",
                    }}
                  >
                    Rúbrica
                  </Text>
                  <Text
                    style={{
                      marginTop: 2,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 12,
                    }}
                  >
                    Insuficiente, suficiente, excelente o los rubros que tú
                    definas.
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() =>
                    setTipoEvaluacionConfigurando("verdadero_falso")
                  }
                  disabled={
                    guardandoConfiguracion ||
                    eliminandoTrabajo ||
                    moviendoTrabajo
                  }
                  style={{
                    marginTop: 8,
                    minHeight: 48,
                    borderWidth: 1,
                    borderColor:
                      tipoEvaluacionConfigurando === "verdadero_falso"
                        ? "#2563eb"
                        : modoOscuro
                          ? "#475569"
                          : "#cbd5e1",
                    backgroundColor:
                      tipoEvaluacionConfigurando === "verdadero_falso"
                        ? modoOscuro
                          ? "#172554"
                          : "#eff6ff"
                        : modoOscuro
                          ? "#1e293b"
                          : "#ffffff",
                    borderRadius: 12,
                    justifyContent: "center",
                    paddingHorizontal: 13,
                  }}
                >
                  <Text
                    style={{
                      color:
                        tipoEvaluacionConfigurando === "verdadero_falso"
                          ? modoOscuro
                            ? "#93c5fd"
                            : "#1d4ed8"
                          : modoOscuro
                            ? "#e2e8f0"
                            : "#334155",
                      fontSize: 15,
                      fontWeight: "700",
                    }}
                  >
                    Verdadero / Falso
                  </Text>
                  <Text
                    style={{
                      marginTop: 2,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 12,
                    }}
                  >
                    Verdadero = entregó el trabajo. Falso = no lo entregó.
                  </Text>
                </Pressable>
              </View>

              {tipoEvaluacionConfigurando === "numerica" ? (
                <>
                  <Text
                    style={{
                      marginTop: 17,
                      marginBottom: 7,
                      color: modoOscuro ? "#e2e8f0" : "#334155",
                      fontSize: 14,
                      fontWeight: "600",
                    }}
                  >
                    Escala de calificación
                  </Text>

                  <View style={{ flexDirection: "row" }}>
                    <View style={{ flex: 1, marginRight: 7 }}>
                      <Text
                        style={{
                          marginBottom: 6,
                          color: modoOscuro ? "#94a3b8" : "#64748b",
                          fontSize: 12,
                          fontWeight: "600",
                        }}
                      >
                        Calificación más baja
                      </Text>

                      <TextInput
                        value={calificacionMinimaConfigurando}
                        onChangeText={setCalificacionMinimaConfigurando}
                        placeholder="0"
                        placeholderTextColor={
                          modoOscuro ? "#64748b" : "#94a3b8"
                        }
                        keyboardType="decimal-pad"
                        autoCorrect={false}
                        editable={!guardandoConfiguracion && !eliminandoTrabajo}
                        selectTextOnFocus
                        maxLength={10}
                        style={{
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                          borderRadius: 12,
                          paddingHorizontal: 13,
                          paddingVertical: 10,
                          color: modoOscuro ? "#ffffff" : "#000000",
                          backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                          fontSize: 16,
                        }}
                      />
                    </View>

                    <View style={{ flex: 1, marginLeft: 7 }}>
                      <Text
                        style={{
                          marginBottom: 6,
                          color: modoOscuro ? "#94a3b8" : "#64748b",
                          fontSize: 12,
                          fontWeight: "600",
                        }}
                      >
                        Calificación más alta
                      </Text>

                      <TextInput
                        value={calificacionMaximaConfigurando}
                        onChangeText={setCalificacionMaximaConfigurando}
                        placeholder="10"
                        placeholderTextColor={
                          modoOscuro ? "#64748b" : "#94a3b8"
                        }
                        keyboardType="decimal-pad"
                        autoCorrect={false}
                        editable={!guardandoConfiguracion && !eliminandoTrabajo}
                        selectTextOnFocus
                        maxLength={10}
                        style={{
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                          borderRadius: 12,
                          paddingHorizontal: 13,
                          paddingVertical: 10,
                          color: modoOscuro ? "#ffffff" : "#000000",
                          backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                          fontSize: 16,
                        }}
                      />
                    </View>
                  </View>

                  <Text
                    style={{
                      marginTop: 10,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 12,
                      lineHeight: 17,
                    }}
                  >
                    En cada alumno podrás escribir únicamente una calificación
                    comprendida entre la mínima y la máxima configuradas.
                  </Text>
                </>
              ) : null}

              {tipoEvaluacionConfigurando === "verdadero_falso" ? (
                <Text
                  style={{
                    marginTop: 10,
                    color: modoOscuro ? "#94a3b8" : "#64748b",
                    fontSize: 12,
                    lineHeight: 17,
                  }}
                >
                  Verdadero asignará la calificación más alta configurada y
                  Falso asignará la calificación más baja.
                </Text>
              ) : null}

              {tipoEvaluacionConfigurando === "rubrica" ? (
                <View style={{ marginTop: 16 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text
                      style={{
                        color: modoOscuro ? "#e2e8f0" : "#334155",
                        fontSize: 14,
                        fontWeight: "700",
                      }}
                    >
                      Rubros de evaluación
                    </Text>

                    <Pressable
                      onPress={agregarRubro}
                      disabled={
                        guardandoConfiguracion ||
                        eliminandoTrabajo ||
                        moviendoTrabajo
                      }
                      style={{
                        minHeight: 38,
                        borderRadius: 10,
                        backgroundColor: "#2563eb",
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        paddingHorizontal: 12,
                        opacity:
                          guardandoConfiguracion ||
                          eliminandoTrabajo ||
                          moviendoTrabajo
                            ? 0.6
                            : 1,
                      }}
                    >
                      <FontAwesomeIcon
                        icon={faPlus}
                        size={13}
                        color="#ffffff"
                      />
                      <Text
                        style={{
                          marginLeft: 6,
                          color: "#ffffff",
                          fontSize: 13,
                          fontWeight: "700",
                        }}
                      >
                        Agregar rubro
                      </Text>
                    </Pressable>
                  </View>

                  <Text
                    style={{
                      marginTop: 7,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 12,
                      lineHeight: 17,
                    }}
                  >
                    Puedes cambiar el nombre y puntaje de cada rubro, agregar
                    nuevos o eliminar los que no necesites.
                  </Text>

                  {rubrosTrabajoConfigurando.map((rubro, indice) => (
                    <View
                      key={rubro.id}
                      style={{
                        marginTop: 10,
                        borderWidth: 1,
                        borderColor: modoOscuro ? "#334155" : "#e2e8f0",
                        borderRadius: 12,
                        padding: 10,
                        backgroundColor: modoOscuro ? "#1e293b" : "#f8fafc",
                      }}
                    >
                      <Text
                        style={{
                          marginBottom: 7,
                          color: modoOscuro ? "#94a3b8" : "#64748b",
                          fontSize: 12,
                          fontWeight: "700",
                        }}
                      >
                        Rubro {indice + 1}
                      </Text>

                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                        }}
                      >
                        <TextInput
                          value={rubro.nombre}
                          onChangeText={(texto) =>
                            editarNombreRubro(rubro.id, texto)
                          }
                          placeholder="Nombre del rubro"
                          placeholderTextColor={
                            modoOscuro ? "#64748b" : "#94a3b8"
                          }
                          editable={
                            !guardandoConfiguracion && !eliminandoTrabajo
                          }
                          style={{
                            flex: 1,
                            minHeight: 44,
                            borderWidth: 1,
                            borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                            borderRadius: 10,
                            paddingHorizontal: 10,
                            color: modoOscuro ? "#ffffff" : "#000000",
                            backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
                            fontSize: 14,
                          }}
                        />

                        <TextInput
                          value={rubro.puntaje}
                          onChangeText={(texto) =>
                            editarPuntajeRubro(rubro.id, texto)
                          }
                          placeholder="Puntos"
                          placeholderTextColor={
                            modoOscuro ? "#64748b" : "#94a3b8"
                          }
                          keyboardType="decimal-pad"
                          autoCorrect={false}
                          editable={
                            !guardandoConfiguracion && !eliminandoTrabajo
                          }
                          selectTextOnFocus
                          maxLength={10}
                          style={{
                            width: 82,
                            minHeight: 44,
                            marginLeft: 7,
                            borderWidth: 1,
                            borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                            borderRadius: 10,
                            paddingHorizontal: 8,
                            textAlign: "center",
                            color: modoOscuro ? "#ffffff" : "#000000",
                            backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
                            fontSize: 14,
                          }}
                        />

                        <Pressable
                          onPress={() => eliminarRubro(rubro.id)}
                          disabled={
                            guardandoConfiguracion ||
                            eliminandoTrabajo ||
                            moviendoTrabajo
                          }
                          accessibilityRole="button"
                          accessibilityLabel={`Eliminar rubro ${rubro.nombre}`}
                          style={{
                            width: 42,
                            height: 42,
                            marginLeft: 7,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: modoOscuro ? "#7f1d1d" : "#fecaca",
                            backgroundColor: modoOscuro ? "#450a0a" : "#fef2f2",
                            alignItems: "center",
                            justifyContent: "center",
                            opacity:
                              guardandoConfiguracion || eliminandoTrabajo
                                ? 0.6
                                : 1,
                          }}
                        >
                          <FontAwesomeIcon
                            icon={faTrash}
                            size={15}
                            color="#dc2626"
                          />
                        </Pressable>
                      </View>
                    </View>
                  ))}

                  {rubrosTrabajoConfigurando.length === 0 ? (
                    <Text
                      style={{
                        marginTop: 10,
                        color: modoOscuro ? "#94a3b8" : "#64748b",
                        fontSize: 12,
                        textAlign: "center",
                      }}
                    >
                      No hay rubros. Presiona “Agregar rubro”.
                    </Text>
                  ) : null}
                </View>
              ) : null}

              <Pressable
                onPress={confirmarEliminarTrabajo}
                disabled={
                  guardandoConfiguracion || eliminandoTrabajo || moviendoTrabajo
                }
                style={{
                  marginTop: 22,
                  minHeight: 46,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: modoOscuro ? "#7f1d1d" : "#fecaca",
                  backgroundColor: modoOscuro ? "#450a0a" : "#fef2f2",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity:
                    guardandoConfiguracion ||
                    eliminandoTrabajo ||
                    moviendoTrabajo
                      ? 0.6
                      : 1,
                }}
              >
                {eliminandoTrabajo ? (
                  <ActivityIndicator size="small" color="#dc2626" />
                ) : (
                  <FontAwesomeIcon icon={faTrash} size={16} color="#dc2626" />
                )}

                <Text
                  style={{
                    marginLeft: 8,
                    color: "#dc2626",
                    fontSize: 15,
                    fontWeight: "700",
                  }}
                >
                  Eliminar trabajo
                </Text>
              </Pressable>

              <View style={{ marginTop: 18, flexDirection: "row" }}>
                <Pressable
                  onPress={cerrarConfiguracionTrabajo}
                  disabled={
                    guardandoConfiguracion ||
                    eliminandoTrabajo ||
                    moviendoTrabajo
                  }
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                    alignItems: "center",
                    justifyContent: "center",
                    marginRight: 7,
                    opacity:
                      guardandoConfiguracion ||
                      eliminandoTrabajo ||
                      moviendoTrabajo
                        ? 0.6
                        : 1,
                  }}
                >
                  <Text
                    style={{
                      color: modoOscuro ? "#e2e8f0" : "#334155",
                      fontSize: 15,
                      fontWeight: "700",
                    }}
                  >
                    Cancelar
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void guardarConfiguracionTrabajo()}
                  disabled={
                    guardandoConfiguracion ||
                    eliminandoTrabajo ||
                    moviendoTrabajo
                  }
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 12,
                    backgroundColor: "#2563eb",
                    alignItems: "center",
                    justifyContent: "center",
                    marginLeft: 7,
                    opacity:
                      guardandoConfiguracion ||
                      eliminandoTrabajo ||
                      moviendoTrabajo
                        ? 0.6
                        : 1,
                  }}
                >
                  {guardandoConfiguracion ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text
                      style={{
                        color: "#ffffff",
                        fontSize: 15,
                        fontWeight: "700",
                      }}
                    >
                      Guardar
                    </Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={configurandoTotal}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarConfiguracionTotal}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 22,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
          }}
        >
          <View
            style={{
              maxHeight: "90%",
              backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
              borderRadius: 20,
            }}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 20 }}
              showsVerticalScrollIndicator
            >
              <Text
                style={{
                  color: modoOscuro ? "#ffffff" : "#0f172a",
                  fontSize: 21,
                  fontWeight: "700",
                  textAlign: "center",
                }}
              >
                Configurar total
              </Text>

              <Text
                style={{
                  marginTop: 7,
                  color: modoOscuro ? "#94a3b8" : "#64748b",
                  fontSize: 12,
                  lineHeight: 17,
                  textAlign: "center",
                }}
              >
                Define cuánto vale cada trabajo dentro del total y la escala
                final de calificación.
              </Text>

              <Text
                style={{
                  marginTop: 20,
                  marginBottom: 8,
                  color: modoOscuro ? "#e2e8f0" : "#334155",
                  fontSize: 14,
                  fontWeight: "700",
                }}
              >
                Valor de cada trabajo
              </Text>

              {valoresTrabajosTotalConfigurando.length === 0 ? (
                <Text
                  style={{
                    color: modoOscuro ? "#94a3b8" : "#64748b",
                    fontSize: 13,
                    textAlign: "center",
                    paddingVertical: 12,
                  }}
                >
                  Todavía no hay trabajos para configurar.
                </Text>
              ) : (
                valoresTrabajosTotalConfigurando.map((trabajo) => (
                  <View
                    key={trabajo.id}
                    style={{
                      minHeight: 56,
                      marginBottom: 9,
                      borderWidth: 1,
                      borderColor: modoOscuro ? "#334155" : "#e2e8f0",
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      backgroundColor: modoOscuro ? "#1e293b" : "#f8fafc",
                      flexDirection: "row",
                      alignItems: "center",
                    }}
                  >
                    <Text
                      numberOfLines={2}
                      style={{
                        flex: 1,
                        color: modoOscuro ? "#ffffff" : "#0f172a",
                        fontSize: 14,
                        fontWeight: "600",
                        paddingRight: 10,
                      }}
                    >
                      {trabajo.nombre}
                    </Text>

                    <View
                      style={{ flexDirection: "row", alignItems: "center" }}
                    >
                      <TextInput
                        value={trabajo.valor}
                        onChangeText={(texto) =>
                          cambiarValorTrabajoTotal(trabajo.id, texto)
                        }
                        placeholder="0"
                        placeholderTextColor={
                          modoOscuro ? "#64748b" : "#94a3b8"
                        }
                        keyboardType="decimal-pad"
                        autoCorrect={false}
                        editable={!guardandoConfiguracionTotal}
                        selectTextOnFocus
                        maxLength={8}
                        style={{
                          width: 74,
                          minHeight: 42,
                          borderWidth: 1,
                          borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                          borderRadius: 10,
                          paddingHorizontal: 8,
                          textAlign: "center",
                          color: modoOscuro ? "#ffffff" : "#000000",
                          backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
                          fontSize: 15,
                          fontWeight: "700",
                        }}
                      />
                      <Text
                        style={{
                          marginLeft: 5,
                          color: modoOscuro ? "#cbd5e1" : "#475569",
                          fontSize: 14,
                          fontWeight: "700",
                        }}
                      >
                        %
                      </Text>
                    </View>
                  </View>
                ))
              )}

              <View
                style={{
                  marginTop: 2,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  backgroundColor:
                    Math.abs(sumaValoresTotalConfigurando - 100) <= 0.01 ||
                    valoresTrabajosTotalConfigurando.length === 0
                      ? modoOscuro
                        ? "#052e16"
                        : "#f0fdf4"
                      : modoOscuro
                        ? "#451a03"
                        : "#fff7ed",
                }}
              >
                <Text
                  style={{
                    textAlign: "center",
                    color:
                      Math.abs(sumaValoresTotalConfigurando - 100) <= 0.01 ||
                      valoresTrabajosTotalConfigurando.length === 0
                        ? modoOscuro
                          ? "#86efac"
                          : "#15803d"
                        : modoOscuro
                          ? "#fdba74"
                          : "#c2410c",
                    fontSize: 13,
                    fontWeight: "700",
                  }}
                >
                  Total asignado: {formatearValor(sumaValoresTotalConfigurando)}
                  %
                </Text>
              </View>

              <Text
                style={{
                  marginTop: 20,
                  marginBottom: 7,
                  color: modoOscuro ? "#e2e8f0" : "#334155",
                  fontSize: 14,
                  fontWeight: "700",
                }}
              >
                Escala de calificación total
              </Text>

              <View style={{ flexDirection: "row" }}>
                <View style={{ flex: 1, marginRight: 7 }}>
                  <Text
                    style={{
                      marginBottom: 6,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    Total más bajo
                  </Text>
                  <TextInput
                    value={calificacionMinimaTotalConfigurando}
                    onChangeText={setCalificacionMinimaTotalConfigurando}
                    placeholder="0"
                    placeholderTextColor={modoOscuro ? "#64748b" : "#94a3b8"}
                    keyboardType="decimal-pad"
                    autoCorrect={false}
                    editable={!guardandoConfiguracionTotal}
                    selectTextOnFocus
                    maxLength={10}
                    style={{
                      minHeight: 48,
                      borderWidth: 1,
                      borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                      borderRadius: 12,
                      paddingHorizontal: 13,
                      paddingVertical: 10,
                      color: modoOscuro ? "#ffffff" : "#000000",
                      backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                      fontSize: 16,
                    }}
                  />
                </View>

                <View style={{ flex: 1, marginLeft: 7 }}>
                  <Text
                    style={{
                      marginBottom: 6,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    Total más alto
                  </Text>
                  <TextInput
                    value={calificacionMaximaTotalConfigurando}
                    onChangeText={setCalificacionMaximaTotalConfigurando}
                    placeholder="10"
                    placeholderTextColor={modoOscuro ? "#64748b" : "#94a3b8"}
                    keyboardType="decimal-pad"
                    autoCorrect={false}
                    editable={!guardandoConfiguracionTotal}
                    selectTextOnFocus
                    maxLength={10}
                    style={{
                      minHeight: 48,
                      borderWidth: 1,
                      borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                      borderRadius: 12,
                      paddingHorizontal: 13,
                      paddingVertical: 10,
                      color: modoOscuro ? "#ffffff" : "#000000",
                      backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                      fontSize: 16,
                    }}
                  />
                </View>
              </View>

              <Text
                style={{
                  marginTop: 10,
                  color: modoOscuro ? "#94a3b8" : "#64748b",
                  fontSize: 12,
                  lineHeight: 17,
                }}
              >
                Los valores de los trabajos deben sumar 100%. El Total utiliza
                esa ponderación y después lo convierte a la escala final que
                configures aquí.
              </Text>

              <View style={{ marginTop: 20, flexDirection: "row" }}>
                <Pressable
                  onPress={cerrarConfiguracionTotal}
                  disabled={guardandoConfiguracionTotal}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                    alignItems: "center",
                    justifyContent: "center",
                    marginRight: 7,
                    opacity: guardandoConfiguracionTotal ? 0.6 : 1,
                  }}
                >
                  <Text
                    style={{
                      color: modoOscuro ? "#e2e8f0" : "#334155",
                      fontSize: 15,
                      fontWeight: "700",
                    }}
                  >
                    Cancelar
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void guardarConfiguracionTotal()}
                  disabled={guardandoConfiguracionTotal}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 12,
                    backgroundColor: "#2563eb",
                    alignItems: "center",
                    justifyContent: "center",
                    marginLeft: 7,
                    opacity: guardandoConfiguracionTotal ? 0.6 : 1,
                  }}
                >
                  {guardandoConfiguracionTotal ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text
                      style={{
                        color: "#ffffff",
                        fontSize: 15,
                        fontWeight: "700",
                      }}
                    >
                      Guardar
                    </Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={seleccionCalificacion !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSeleccionCalificacion(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 22,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
          }}
        >
          <View
            style={{
              maxHeight: "85%",
              backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
              borderRadius: 20,
              padding: 20,
            }}
          >
            <Text
              style={{
                color: modoOscuro ? "#ffffff" : "#0f172a",
                fontSize: 20,
                fontWeight: "700",
                textAlign: "center",
              }}
            >
              {seleccionCalificacion?.trabajo.nombre ?? "Calificación"}
            </Text>

            <Text
              style={{
                marginTop: 5,
                color: modoOscuro ? "#94a3b8" : "#64748b",
                fontSize: 13,
                textAlign: "center",
              }}
            >
              {seleccionCalificacion?.alumno.nombre ?? ""}
            </Text>

            {seleccionCalificacion?.trabajo.tipo_evaluacion === "rubrica" ? (
              <ScrollView
                style={{ marginTop: 16 }}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="handled"
              >
                {obtenerRubricaTrabajo(seleccionCalificacion.trabajo).map(
                  (rubro) => (
                    <Pressable
                      key={rubro.id}
                      onPress={() => void seleccionarRubro(rubro)}
                      style={{
                        minHeight: 52,
                        marginBottom: 9,
                        borderWidth: 1,
                        borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                        borderRadius: 12,
                        backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingHorizontal: 14,
                      }}
                    >
                      <Text
                        style={{
                          flex: 1,
                          color: modoOscuro ? "#ffffff" : "#0f172a",
                          fontSize: 15,
                          fontWeight: "700",
                        }}
                      >
                        {rubro.nombre}
                      </Text>

                      <Text
                        style={{
                          marginLeft: 12,
                          color: modoOscuro ? "#93c5fd" : "#2563eb",
                          fontSize: 15,
                          fontWeight: "700",
                        }}
                      >
                        {formatearValor(rubro.puntaje)}
                      </Text>
                    </Pressable>
                  ),
                )}
              </ScrollView>
            ) : null}

            {seleccionCalificacion?.trabajo.tipo_evaluacion ===
            "verdadero_falso" ? (
              <View style={{ marginTop: 16 }}>
                <Pressable
                  onPress={() => void seleccionarVerdaderoFalso("verdadero")}
                  style={{
                    minHeight: 54,
                    borderWidth: 1,
                    borderColor: modoOscuro ? "#166534" : "#bbf7d0",
                    borderRadius: 12,
                    backgroundColor: modoOscuro ? "#052e16" : "#f0fdf4",
                    justifyContent: "center",
                    paddingHorizontal: 14,
                  }}
                >
                  <Text
                    style={{
                      color: modoOscuro ? "#86efac" : "#15803d",
                      fontSize: 16,
                      fontWeight: "700",
                    }}
                  >
                    Verdadero · Entregó
                  </Text>
                  <Text
                    style={{
                      marginTop: 2,
                      color: modoOscuro ? "#86efac" : "#166534",
                      fontSize: 12,
                    }}
                  >
                    Puntaje:{" "}
                    {formatearValor(
                      Number(
                        seleccionCalificacion.trabajo.calificacion_maxima ?? 10,
                      ),
                    )}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void seleccionarVerdaderoFalso("falso")}
                  style={{
                    marginTop: 10,
                    minHeight: 54,
                    borderWidth: 1,
                    borderColor: modoOscuro ? "#7f1d1d" : "#fecaca",
                    borderRadius: 12,
                    backgroundColor: modoOscuro ? "#450a0a" : "#fef2f2",
                    justifyContent: "center",
                    paddingHorizontal: 14,
                  }}
                >
                  <Text
                    style={{
                      color: modoOscuro ? "#fca5a5" : "#dc2626",
                      fontSize: 16,
                      fontWeight: "700",
                    }}
                  >
                    Falso · No entregó
                  </Text>
                  <Text
                    style={{
                      marginTop: 2,
                      color: modoOscuro ? "#fca5a5" : "#991b1b",
                      fontSize: 12,
                    }}
                  >
                    Puntaje:{" "}
                    {formatearValor(
                      Number(
                        seleccionCalificacion.trabajo.calificacion_minima ?? 0,
                      ),
                    )}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable
              onPress={() => void limpiarCalificacionSeleccionada()}
              style={{
                marginTop: 14,
                minHeight: 44,
                borderWidth: 1,
                borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  color: modoOscuro ? "#e2e8f0" : "#334155",
                  fontSize: 14,
                  fontWeight: "700",
                }}
              >
                Quitar calificación
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setSeleccionCalificacion(null)}
              style={{
                marginTop: 10,
                minHeight: 44,
                borderRadius: 12,
                backgroundColor: "#2563eb",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  color: "#ffffff",
                  fontSize: 14,
                  fontWeight: "700",
                }}
              >
                Cerrar
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={mostrarModalExportarCalificaciones}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!exportandoCalificaciones) {
            setMostrarModalExportarCalificaciones(false);
          }
        }}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 20,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
          }}
        >
          <View className="rounded-3xl bg-white p-5 dark:bg-slate-900">
            <Text className="text-center text-lg font-bold text-black dark:text-white">
              Exportar calificaciones
            </Text>
            <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
              Se incluirán todos los alumnos, los trabajos/proyectos y la
              calificación total de la clase. El buscador no limita la
              exportación.
            </Text>

            <Pressable
              onPress={() => void exportarCalificaciones("pdf")}
              disabled={exportandoCalificaciones}
              className={`mt-5 min-h-12 items-center justify-center rounded-xl bg-red-600 px-4 ${exportandoCalificaciones ? "opacity-50" : ""}`}
            >
              {exportandoCalificaciones ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text className="font-bold text-white">Exportar PDF</Text>
              )}
            </Pressable>
            <Pressable
              onPress={() => void exportarCalificaciones("word")}
              disabled={exportandoCalificaciones}
              className={`mt-2 min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 ${exportandoCalificaciones ? "opacity-50" : ""}`}
            >
              <Text className="font-bold text-white">Exportar Word (.doc)</Text>
            </Pressable>
            <Pressable
              onPress={() => void exportarCalificaciones("excel")}
              disabled={exportandoCalificaciones}
              className={`mt-2 min-h-12 items-center justify-center rounded-xl bg-green-600 px-4 ${exportandoCalificaciones ? "opacity-50" : ""}`}
            >
              <Text className="font-bold text-white">
                Exportar Excel (.xlsx)
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setMostrarModalExportarCalificaciones(false)}
              disabled={exportandoCalificaciones}
              className="mt-3 min-h-11 items-center justify-center rounded-xl bg-slate-100 px-4 dark:bg-slate-800"
            >
              <Text className="font-bold text-slate-700 dark:text-slate-200">
                Cerrar
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={mostrarModalCodigosQR}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarModalCodigosQR}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 16,
            backgroundColor: "rgba(0, 0, 0, 0.58)",
          }}
        >
          <View
            style={{
              maxHeight: "92%",
              borderRadius: 20,
              backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
            }}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
              contentContainerStyle={{ padding: 20 }}
            >
              <Text
                style={{
                  color: modoOscuro ? "#ffffff" : "#0f172a",
                  fontSize: 21,
                  fontWeight: "800",
                  textAlign: "center",
                }}
              >
                Imprimir códigos QR de alumnos
              </Text>

              <Text
                style={{
                  marginTop: 8,
                  color: modoOscuro ? "#cbd5e1" : "#64748b",
                  fontSize: 13,
                  lineHeight: 19,
                  textAlign: "center",
                }}
              >
                Cada código contiene el identificador del alumno que reconoce el
                escáner de trabajos de Dory Teacher.
              </Text>

              {pasoGeneracionQR === "tipo" ? (
                <View style={{ marginTop: 22 }}>
                  <Pressable
                    onPress={seleccionarTodosLosAlumnosQR}
                    style={{
                      minHeight: 58,
                      borderRadius: 13,
                      backgroundColor: "#2563eb",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 14,
                    }}
                  >
                    <Text
                      style={{
                        color: "#ffffff",
                        fontSize: 15,
                        fontWeight: "800",
                      }}
                    >
                      Todos los alumnos ({alumnos.length})
                    </Text>
                    <Text
                      style={{
                        marginTop: 3,
                        color: "#dbeafe",
                        fontSize: 11,
                      }}
                    >
                      Generar un código QR para cada alumno
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={abrirSeleccionAlumnosQR}
                    style={{
                      minHeight: 58,
                      marginTop: 11,
                      borderWidth: 1,
                      borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                      borderRadius: 13,
                      backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 14,
                    }}
                  >
                    <Text
                      style={{
                        color: modoOscuro ? "#ffffff" : "#0f172a",
                        fontSize: 15,
                        fontWeight: "800",
                      }}
                    >
                      Seleccionar alumnos
                    </Text>
                    <Text
                      style={{
                        marginTop: 3,
                        color: modoOscuro ? "#cbd5e1" : "#64748b",
                        fontSize: 11,
                      }}
                    >
                      Elegir individualmente qué códigos generar
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {pasoGeneracionQR === "seleccion" ? (
                <View style={{ marginTop: 18 }}>
                  <TextInput
                    value={busquedaSeleccionQR}
                    onChangeText={setBusquedaSeleccionQR}
                    placeholder="Buscar alumno..."
                    placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                    autoCapitalize="words"
                    autoCorrect={false}
                    style={{
                      minHeight: 46,
                      borderWidth: 1,
                      borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                      borderRadius: 11,
                      backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                      color: modoOscuro ? "#ffffff" : "#0f172a",
                      paddingHorizontal: 12,
                      fontSize: 14,
                    }}
                  />

                  <View
                    style={{
                      marginTop: 11,
                      marginBottom: 8,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text
                      style={{
                        color: modoOscuro ? "#cbd5e1" : "#475569",
                        fontSize: 12,
                        fontWeight: "700",
                      }}
                    >
                      Seleccionados: {idsSeleccionadosQR.length} de{" "}
                      {alumnos.length}
                    </Text>

                    <Pressable
                      onPress={alternarTodosLosAlumnosQR}
                      accessibilityRole="button"
                    >
                      <Text
                        style={{
                          color: modoOscuro ? "#93c5fd" : "#2563eb",
                          fontSize: 12,
                          fontWeight: "800",
                        }}
                      >
                        {idsSeleccionadosQR.length === alumnos.length
                          ? "Quitar selección"
                          : "Seleccionar todos"}
                      </Text>
                    </Pressable>
                  </View>

                  {alumnosFiltradosQR.length === 0 ? (
                    <Text
                      style={{
                        paddingVertical: 20,
                        color: modoOscuro ? "#94a3b8" : "#64748b",
                        textAlign: "center",
                        fontSize: 13,
                      }}
                    >
                      No se encontraron alumnos.
                    </Text>
                  ) : (
                    alumnosFiltradosQR.map((alumno) => {
                      const seleccionado = idsSeleccionadosQR.includes(
                        alumno.id,
                      );
                      const numero = numeroPorAlumno.get(alumno.id) ?? 0;

                      return (
                        <Pressable
                          key={alumno.id}
                          onPress={() =>
                            alternarAlumnoSeleccionadoQR(alumno.id)
                          }
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: seleccionado }}
                          style={{
                            minHeight: 50,
                            marginTop: 6,
                            borderWidth: 1,
                            borderColor: seleccionado
                              ? "#2563eb"
                              : modoOscuro
                                ? "#334155"
                                : "#e2e8f0",
                            borderRadius: 11,
                            backgroundColor: seleccionado
                              ? modoOscuro
                                ? "#172554"
                                : "#eff6ff"
                              : modoOscuro
                                ? "#1e293b"
                                : "#ffffff",
                            paddingHorizontal: 11,
                            flexDirection: "row",
                            alignItems: "center",
                          }}
                        >
                          <View
                            style={{
                              width: 23,
                              height: 23,
                              borderRadius: 6,
                              borderWidth: 2,
                              borderColor: seleccionado
                                ? "#2563eb"
                                : modoOscuro
                                  ? "#64748b"
                                  : "#94a3b8",
                              backgroundColor: seleccionado
                                ? "#2563eb"
                                : "transparent",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            {seleccionado ? (
                              <Text
                                style={{
                                  color: "#ffffff",
                                  fontSize: 15,
                                  fontWeight: "900",
                                }}
                              >
                                ✓
                              </Text>
                            ) : null}
                          </View>

                          <View style={{ flex: 1, marginLeft: 10 }}>
                            <Text
                              numberOfLines={2}
                              style={{
                                color: modoOscuro ? "#ffffff" : "#0f172a",
                                fontSize: 13,
                                fontWeight: "700",
                              }}
                            >
                              {alumno.nombre}
                            </Text>
                            <Text
                              style={{
                                marginTop: 2,
                                color: modoOscuro ? "#94a3b8" : "#64748b",
                                fontSize: 10,
                              }}
                            >
                              Alumno N.º {numero}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })
                  )}

                  <Pressable
                    onPress={continuarConSeleccionQR}
                    disabled={idsSeleccionadosQR.length === 0}
                    style={{
                      minHeight: 48,
                      marginTop: 16,
                      borderRadius: 12,
                      backgroundColor: "#2563eb",
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: idsSeleccionadosQR.length === 0 ? 0.5 : 1,
                    }}
                  >
                    <Text
                      style={{
                        color: "#ffffff",
                        fontSize: 14,
                        fontWeight: "800",
                      }}
                    >
                      Continuar con {idsSeleccionadosQR.length} alumnos
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => setPasoGeneracionQR("tipo")}
                    style={{
                      minHeight: 43,
                      marginTop: 8,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: modoOscuro ? "#cbd5e1" : "#475569",
                        fontSize: 13,
                        fontWeight: "700",
                      }}
                    >
                      Volver
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              {pasoGeneracionQR === "exportar" ? (
                <View style={{ marginTop: 18 }}>
                  <Text
                    style={{
                      color: modoOscuro ? "#ffffff" : "#0f172a",
                      fontSize: 15,
                      fontWeight: "800",
                      textAlign: "center",
                    }}
                  >
                    {alumnosSeleccionadosQR.length} códigos QR preparados
                  </Text>

                  <Text
                    style={{
                      marginTop: 5,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 12,
                      textAlign: "center",
                    }}
                  >
                    Vista previa de los primeros{" "}
                    {Math.min(6, alumnosSeleccionadosQR.length)}. La exportación
                    incluirá todos los alumnos seleccionados.
                  </Text>

                  <View
                    style={{
                      marginTop: 15,
                      flexDirection: "row",
                      flexWrap: "wrap",
                      justifyContent: "center",
                    }}
                  >
                    {alumnosSeleccionadosQR.slice(0, 6).map((alumno) => (
                      <View
                        key={alumno.id}
                        style={{
                          width: "46%",
                          margin: "1%",
                          padding: 9,
                          borderWidth: 1,
                          borderColor: modoOscuro ? "#334155" : "#e2e8f0",
                          borderRadius: 12,
                          backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                          alignItems: "center",
                        }}
                      >
                        <Text
                          numberOfLines={2}
                          style={{
                            minHeight: 32,
                            color: modoOscuro ? "#ffffff" : "#0f172a",
                            fontSize: 11,
                            fontWeight: "700",
                            textAlign: "center",
                          }}
                        >
                          {alumno.nombre}
                        </Text>
                        <CodigoQRVisual value={alumno.id} size={108} />
                      </View>
                    ))}
                  </View>

                  <Text
                    style={{
                      marginTop: 12,
                      marginBottom: 5,
                      color: modoOscuro ? "#cbd5e1" : "#475569",
                      fontSize: 11,
                      textAlign: "center",
                    }}
                  >
                    Selecciona el formato de exportación:
                  </Text>

                  <Pressable
                    onPress={() => void exportarCodigosQR("pdf")}
                    disabled={exportandoCodigosQR}
                    style={{
                      minHeight: 48,
                      marginTop: 7,
                      borderRadius: 12,
                      backgroundColor: "#dc2626",
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: exportandoCodigosQR ? 0.6 : 1,
                    }}
                  >
                    {exportandoCodigosQR ? (
                      <ActivityIndicator color="#ffffff" />
                    ) : (
                      <Text
                        style={{
                          color: "#ffffff",
                          fontSize: 14,
                          fontWeight: "800",
                        }}
                      >
                        Exportar PDF
                      </Text>
                    )}
                  </Pressable>

                  <Pressable
                    onPress={() => void exportarCodigosQR("word")}
                    disabled={exportandoCodigosQR}
                    style={{
                      minHeight: 48,
                      marginTop: 8,
                      borderRadius: 12,
                      backgroundColor: "#2563eb",
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: exportandoCodigosQR ? 0.6 : 1,
                    }}
                  >
                    <Text
                      style={{
                        color: "#ffffff",
                        fontSize: 14,
                        fontWeight: "800",
                      }}
                    >
                      Exportar Word (.doc)
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void exportarCodigosQR("imagen")}
                    disabled={exportandoCodigosQR}
                    style={{
                      minHeight: 48,
                      marginTop: 8,
                      borderRadius: 12,
                      backgroundColor: "#059669",
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: exportandoCodigosQR ? 0.6 : 1,
                    }}
                  >
                    <Text
                      style={{
                        color: "#ffffff",
                        fontSize: 14,
                        fontWeight: "800",
                      }}
                    >
                      Exportar imagen (SVG)
                    </Text>
                  </Pressable>

                  <Text
                    style={{
                      marginTop: 8,
                      color: modoOscuro ? "#94a3b8" : "#64748b",
                      fontSize: 10,
                      lineHeight: 15,
                      textAlign: "center",
                    }}
                  >
                    El archivo SVG es una imagen vectorial que puede ampliarse
                    sin perder calidad. El documento Word se genera en formato
                    .doc compatible con Microsoft Word.
                  </Text>

                  <Pressable
                    onPress={() => setPasoGeneracionQR("seleccion")}
                    disabled={exportandoCodigosQR}
                    style={{
                      minHeight: 43,
                      marginTop: 8,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: modoOscuro ? "#cbd5e1" : "#475569",
                        fontSize: 13,
                        fontWeight: "700",
                      }}
                    >
                      Modificar selección
                    </Text>
                  </Pressable>
                </View>
              ) : null}

              <Pressable
                onPress={cerrarModalCodigosQR}
                disabled={exportandoCodigosQR}
                style={{
                  minHeight: 44,
                  marginTop: 17,
                  borderWidth: 1,
                  borderColor: modoOscuro ? "#475569" : "#cbd5e1",
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: exportandoCodigosQR ? 0.5 : 1,
                }}
              >
                <Text
                  style={{
                    color: modoOscuro ? "#e2e8f0" : "#334155",
                    fontSize: 14,
                    fontWeight: "700",
                  }}
                >
                  Cerrar
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
