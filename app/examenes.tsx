import {
  eliminarExamen,
  enviarResultadosACalificaciones,
  guardarExamen,
  guardarResultadoExamen,
  obtenerAlumnosParaExamen,
  obtenerExamenesClase,
  obtenerResultadosExamen,
  type AlumnoExamen,
  type ExamenGuardado,
  type LetraOpcionExamen,
  type PreguntaExamen,
  type ResultadoExamenGuardado,
} from "@/lib/examenes";
import { leerHojaRespuestasOMR, type RespuestaOMR } from "@/lib/omr";
import {
  faArrowLeft,
  faBolt,
  faCamera,
  faCheck,
  faFilePdf,
  faMoon,
  faPen,
  faPlus,
  faSun,
  faTrash,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";
import * as Print from "expo-print";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import QRCode from "qrcode";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as XLSX from "xlsx";

type ParametrosExamenes = {
  id?: string | string[];
  nombreClase?: string | string[];
  escuela?: string | string[];
  grupo?: string | string[];
  descripcion?: string | string[];
};

type DetallePreguntaResultado = {
  numero: number;
  texto: string;
  opciones: PreguntaExamen["opciones"];
  respuesta: RespuestaOMR;
  correcta: LetraOpcionExamen;
  estado: "correcta" | "incorrecta" | "sin_respuesta" | "multiple";
};

type ResultadoDetalle = {
  alumnoNombre: string;
  aciertos: number;
  total: number;
  porcentaje: number;
  fecha: string;
  detalles: DetallePreguntaResultado[];
};

type FormatoExportacionResultados = "pdf" | "word" | "excel";

type QRExamen = {
  v: number;
  e: string;
  c: string;
  a: string;
};

const LETRAS_OPCIONES: LetraOpcionExamen[] = ["A", "B", "C", "D"];

const obtenerParametro = (
  parametro: string | string[] | undefined,
  valorPredeterminado: string,
) => {
  if (Array.isArray(parametro)) {
    return parametro[0] ?? valorPredeterminado;
  }

  return parametro ?? valorPredeterminado;
};

const crearPreguntaVacia = (): PreguntaExamen => ({
  id: Crypto.randomUUID(),
  texto: "",
  opciones: LETRAS_OPCIONES.map((letra) => ({ letra, texto: "" })),
  respuestaCorrecta: "A",
});

const leerPreguntasExamen = (examen: ExamenGuardado): PreguntaExamen[] => {
  try {
    const contenido = JSON.parse(examen.preguntas_json) as unknown;

    if (!Array.isArray(contenido)) {
      return [];
    }

    return contenido.map((elemento, indice) => {
      const pregunta = elemento as Partial<PreguntaExamen>;
      const opcionesOriginales = Array.isArray(pregunta.opciones)
        ? (pregunta.opciones as PreguntaExamen["opciones"])
        : [];

      const opciones = LETRAS_OPCIONES.map((letra) => {
        const opcion = opcionesOriginales.find(
          (elementoOpcion) => elementoOpcion?.letra === letra,
        );

        return {
          letra,
          texto: String(opcion?.texto ?? ""),
        };
      });

      const respuestaCorrecta = LETRAS_OPCIONES.includes(
        pregunta.respuestaCorrecta as LetraOpcionExamen,
      )
        ? (pregunta.respuestaCorrecta as LetraOpcionExamen)
        : "A";

      return {
        id: String(pregunta.id ?? `pregunta-${indice + 1}`),
        texto: String(pregunta.texto ?? ""),
        opciones,
        respuestaCorrecta,
      };
    });
  } catch (error) {
    console.error("No fue posible leer las preguntas del examen:", error);
    return [];
  }
};

const escaparHTML = (valor: string) => {
  return valor
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

const crearSvgQR = (valor: string) => {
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

  const tamanoVista = tamano + 8;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${tamanoVista} ${tamanoVista}" ` +
    `width="40mm" height="40mm">` +
    `<rect x="0" y="0" width="${tamanoVista}" ` +
    `height="${tamanoVista}" fill="#ffffff"/>` +
    `<path d="${ruta}" fill="#000000"/>` +
    `</svg>`
  );
};

const crearHTMLExamenPDF = (
  examen: ExamenGuardado,
  nombreClase: string,
  escuela: string,
  grupo: string,
  idClase: string,
) => {
  const preguntas = leerPreguntasExamen(examen);

  const preguntasHTML = preguntas
    .map((pregunta, indice) => {
      const opcionesHTML = pregunta.opciones
        .map(
          (opcion) =>
            `<div class="opcion"><strong>${opcion.letra})</strong> ` +
            `${escaparHTML(opcion.texto)}</div>`,
        )
        .join("");

      return (
        '<article class="pregunta">' +
        `<div class="enunciado">${indice + 1}. ${escaparHTML(pregunta.texto)}</div>` +
        `<div class="opciones">${opcionesHTML}</div>` +
        "</article>"
      );
    })
    .join("");

  const contenidoQR: QRExamen = {
    v: 1,
    e: examen.id,
    c: idClase,
    a: "",
  };
  const qr = crearSvgQR(JSON.stringify(contenidoQR));

  // La cuadrícula de respuestas comparte la misma página A4 con las preguntas.
  // Los marcadores inferiores se colocan debajo de la última fila de círculos,
  // por lo que su posición se adapta al número real de preguntas.
  const centrosOpciones = [143, 153, 163, 173];
  const centroYInicial = 78;
  const separacionPreguntas = 3.7;
  const centroYUltimaPregunta =
    centroYInicial + (preguntas.length - 1) * separacionPreguntas;
  // Mantiene una separación geométrica mínima para que el lector pueda
  // localizar las cuatro esquinas incluso en exámenes con pocas preguntas.
  const centroYMarcadorInferior = Math.max(centroYUltimaPregunta + 8, 150);
  const etiquetasOpciones = centrosOpciones
    .map(
      (centro, indice) =>
        `<div class="letra" style="left:${centro - 132 - 1.5}mm;">${LETRAS_OPCIONES[indice]}</div>`,
    )
    .join("");

  const circulos = preguntas
    .map((_, indicePregunta) => {
      const centroY = centroYInicial + indicePregunta * separacionPreguntas;
      const numero =
        `<div class="numero-pregunta" ` +
        `style="left:0mm;top:${centroY - 62 - 1.7}mm;">` +
        `${indicePregunta + 1}.</div>`;

      const opciones = centrosOpciones
        .map(
          (centroX) =>
            `<div class="burbuja" ` +
            `style="left:${centroX - 132 - 1.8}mm;top:${centroY - 62 - 1.8}mm;"></div>`,
        )
        .join("");

      return numero + opciones;
    })
    .join("");

  const copiaExamen =
    '<section class="examen-copia">' +
    '<div class="marcador superior-izquierdo"></div>' +
    '<div class="marcador superior-derecho"></div>' +
    `<div class="marcador inferior-izquierdo" style="top:${centroYMarcadorInferior - 4}mm;"></div>` +
    `<div class="marcador inferior-derecho" style="top:${centroYMarcadorInferior - 4}mm;"></div>` +
    '<div class="encabezado-examen">' +
    "<h1>Dory Teacher</h1>" +
    `<h2>${escaparHTML(examen.titulo)}</h2>` +
    `<p><strong>Asignatura:</strong> ${escaparHTML(nombreClase)}</p>` +
    `<p><strong>Escuela:</strong> ${escaparHTML(escuela)} &nbsp; ` +
    `<strong>Grupo:</strong> ${escaparHTML(grupo)}</p>` +
    (examen.instrucciones
      ? `<div class="instrucciones"><strong>Instrucciones:</strong> ${escaparHTML(examen.instrucciones)}</div>`
      : "") +
    "</div>" +
    '<div class="alumno-hoja"><strong>NOMBRE COMPLETO DEL ALUMNO:</strong><div class="linea-nombre"></div></div>' +
    `<div class="codigo-qr">${qr}</div>` +
    '<div class="texto-qr">Identificación del examen</div>' +
    '<div class="lista-preguntas">' +
    '<div class="subtitulo-preguntas">PREGUNTAS</div>' +
    preguntasHTML +
    "</div>" +
    `<aside class="panel-respuestas" style="height:${centroYMarcadorInferior + 4 - 62}mm;">` +
    '<div class="titulo-hoja">HOJA DE RESPUESTAS</div>' +
    '<div class="instruccion-hoja">Rellena un solo círculo por pregunta.</div>' +
    etiquetasOpciones +
    circulos +
    "</aside>" +
    '<div class="pie-hoja">Mantén visibles los cuatro cuadros negros. No dobles ni recortes esta hoja.</div>' +
    "</section>";

  return (
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/>' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0"/>' +
    `<title>${escaparHTML(examen.titulo)}</title>` +
    "<style>" +
    "@page{size:210mm 297mm;margin:0;}" +
    "*{box-sizing:border-box;}" +
    "html,body{margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;color:#111827;}" +
    ".examen-copia{width:210mm;min-height:297mm;padding:15mm 16mm;position:relative;background:#fff;overflow:visible;}" +
    ".marcador{position:absolute;width:8mm;height:8mm;background:#000;z-index:2;}" +
    // Los cuatro marcadores ahora delimitan exclusivamente la hoja de respuestas.
    ".superior-izquierdo{left:132mm;top:62mm;}" +
    ".superior-derecho{left:186mm;top:62mm;}" +
    // La fila inferior se posiciona dinámicamente debajo del último reactivo.
    ".inferior-izquierdo{left:132mm;}" +
    ".inferior-derecho{left:186mm;}" +
    ".encabezado-examen{width:100%;border-bottom:1.5px solid #2563eb;padding-bottom:3mm;margin-bottom:3mm;padding-right:48mm;}" +
    ".encabezado-examen h1{font-size:16pt;color:#2563eb;text-align:left;margin:0 0 1mm;font-weight:800;}" +
    ".encabezado-examen h2{font-size:13pt;text-align:left;margin:0 0 2mm;}" +
    ".encabezado-examen p{font-size:8pt;margin:1mm 0;}" +
    ".instrucciones{font-size:7.5pt;line-height:1.25;margin-top:2mm;padding:1.5mm;background:#eff6ff;border-radius:1mm;}" +
    ".alumno-hoja{position:absolute;left:16mm;top:53mm;width:105mm;font-size:7.5pt;font-weight:700;}" +
    ".linea-nombre{height:7mm;border-bottom:0.35mm solid #111;margin-top:1mm;width:100%;}" +
    ".codigo-qr{position:absolute;right:18mm;top:18mm;width:27mm;height:27mm;}" +
    ".codigo-qr svg{display:block;width:27mm;height:27mm;}" +
    ".texto-qr{position:absolute;right:16mm;top:46mm;width:31mm;text-align:center;font-size:6pt;color:#475569;}" +
    ".lista-preguntas{width:101mm;margin-top:17mm;padding-right:2mm;}" +
    ".subtitulo-preguntas{font-size:9pt;font-weight:800;color:#1d4ed8;border-bottom:1px solid #cbd5e1;padding-bottom:1.5mm;margin-bottom:2mm;}" +
    ".pregunta{display:block;break-inside:auto;page-break-inside:auto;margin:0 0 2.5mm;min-width:0;overflow:visible;}" +
    ".enunciado{display:block;font-size:7.6pt;font-weight:700;line-height:1.35;margin-bottom:0.8mm;white-space:normal;overflow-wrap:anywhere;word-break:normal;}" +
    ".opciones{display:block;padding-left:2mm;min-width:0;}" +
    ".opcion{display:block;font-size:7pt;line-height:1.3;margin:0 0 0.8mm;white-space:normal;overflow-wrap:anywhere;word-break:normal;}" +
    ".panel-respuestas{position:absolute;left:132mm;top:62mm;width:62mm;height:207mm;border-left:0.3mm solid #cbd5e1;}" +
    // El encabezado queda centrado en el espacio libre entre los marcadores superiores.
    ".titulo-hoja{position:absolute;left:8.5mm;top:0mm;width:45mm;text-align:center;font-size:8.5pt;line-height:3.5mm;font-weight:800;color:#111827;margin:0;}" +
    ".instruccion-hoja{position:absolute;left:8.5mm;top:4mm;width:45mm;text-align:center;font-size:6.2pt;line-height:2.8mm;color:#334155;margin:0;}" +
    ".letra{position:absolute;top:12mm;width:3mm;text-align:center;font-size:6pt;font-weight:700;}" +
    ".numero-pregunta{position:absolute;width:9mm;height:3.4mm;font-size:6.3pt;font-weight:700;text-align:right;padding-right:1mm;line-height:3.4mm;}" +
    ".burbuja{position:absolute;width:3.6mm;height:3.6mm;border:0.35mm solid #111;border-radius:50%;background:#fff;}" +
    ".pie-hoja{position:absolute;left:16mm;bottom:12mm;width:178mm;font-size:6.5pt;color:#475569;text-align:center;border-top:0.25mm solid #cbd5e1;padding-top:2mm;}" +
    "</style></head><body>" +
    copiaExamen +
    "</body></html>"
  );
};

const crearDetalleResultado = (
  alumnoNombre: string,
  preguntas: PreguntaExamen[],
  respuestas: RespuestaOMR[],
  fecha: string,
): ResultadoDetalle => {
  const detalles: DetallePreguntaResultado[] = preguntas.map(
    (pregunta, indice) => {
      const respuesta = respuestas[indice] ?? null;
      let estado: DetallePreguntaResultado["estado"];

      if (respuesta === "MULTIPLE") {
        estado = "multiple";
      } else if (respuesta === null) {
        estado = "sin_respuesta";
      } else if (respuesta === pregunta.respuestaCorrecta) {
        estado = "correcta";
      } else {
        estado = "incorrecta";
      }

      return {
        numero: indice + 1,
        texto: pregunta.texto,
        opciones: pregunta.opciones,
        respuesta,
        correcta: pregunta.respuestaCorrecta,
        estado,
      };
    },
  );

  const aciertos = detalles.filter(
    (detalle) => detalle.estado === "correcta",
  ).length;
  const total = preguntas.length;

  return {
    alumnoNombre,
    aciertos,
    total,
    porcentaje: total > 0 ? Math.round((aciertos / total) * 100) : 0,
    fecha,
    detalles,
  };
};

const formatearFecha = (fecha: string) => {
  const valor = new Date(fecha);

  if (Number.isNaN(valor.getTime())) {
    return fecha;
  }

  return valor.toLocaleString("es-MX", {
    dateStyle: "medium",
    timeStyle: "short",
  });
};

export default function PantallaExamenes() {
  const router = useRouter();
  const parametros = useLocalSearchParams<ParametrosExamenes>();
  const { colorScheme, toggleColorScheme } = useColorScheme();
  const modoOscuro = colorScheme === "dark";
  const [permisoCamara, solicitarPermisoCamara] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);

  const idClase = obtenerParametro(parametros.id, "");
  const nombreClase = obtenerParametro(parametros.nombreClase, "Clase");
  const escuela = obtenerParametro(
    parametros.escuela,
    "Escuela no especificada",
  );
  const grupo = obtenerParametro(parametros.grupo, "Grupo no especificado");
  const descripcion = obtenerParametro(
    parametros.descripcion,
    "Sin descripción",
  );

  const [examenes, setExamenes] = useState<ExamenGuardado[]>([]);
  const [alumnos, setAlumnos] = useState<AlumnoExamen[]>([]);
  const [cargando, setCargando] = useState(true);

  const [modalEditorVisible, setModalEditorVisible] = useState(false);
  const [examenEditando, setExamenEditando] = useState<ExamenGuardado | null>(
    null,
  );
  const [titulo, setTitulo] = useState("");
  const [instrucciones, setInstrucciones] = useState("");
  const [preguntas, setPreguntas] = useState<PreguntaExamen[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [exportandoId, setExportandoId] = useState<string | null>(null);

  const [modalEscanerVisible, setModalEscanerVisible] = useState(false);
  const [examenEscaneando, setExamenEscaneando] =
    useState<ExamenGuardado | null>(null);
  const [qrProcesado, setQrProcesado] = useState(false);
  const [qrError, setQrError] = useState("");
  const [autoEscaneoPendiente, setAutoEscaneoPendiente] = useState(false);
  const [alumnoSeleccionadoId, setAlumnoSeleccionadoId] = useState("");
  const [selectorAlumnoVisible, setSelectorAlumnoVisible] = useState(false);
  const [linterna, setLinterna] = useState(false);
  const [camaraLista, setCamaraLista] = useState(false);
  const [procesando, setProcesando] = useState(false);

  const [modalHistorialVisible, setModalHistorialVisible] = useState(false);
  const [examenHistorial, setExamenHistorial] = useState<ExamenGuardado | null>(
    null,
  );
  const [resultados, setResultados] = useState<ResultadoExamenGuardado[]>([]);
  const [cargandoResultados, setCargandoResultados] = useState(false);
  const [exportandoResultados, setExportandoResultados] = useState(false);
  const [enviandoCalificaciones, setEnviandoCalificaciones] = useState(false);

  const [modalDetalleVisible, setModalDetalleVisible] = useState(false);
  const [resultadoDetalle, setResultadoDetalle] =
    useState<ResultadoDetalle | null>(null);

  const alumnoSeleccionado = useMemo(
    () => alumnos.find((alumno) => alumno.id === alumnoSeleccionadoId) ?? null,
    [alumnos, alumnoSeleccionadoId],
  );

  const preguntasEscaneando = useMemo(
    () => (examenEscaneando ? leerPreguntasExamen(examenEscaneando) : []),
    [examenEscaneando],
  );

  const cargarDatos = useCallback(async () => {
    if (!idClase) {
      setExamenes([]);
      setAlumnos([]);
      setCargando(false);
      return;
    }

    setCargando(true);

    try {
      const [examenesGuardados, alumnosGuardados] = await Promise.all([
        obtenerExamenesClase(idClase),
        obtenerAlumnosParaExamen(idClase),
      ]);

      setExamenes(examenesGuardados);
      setAlumnos(alumnosGuardados);
    } catch (error) {
      console.error("Error al cargar los exámenes:", error);
      Alert.alert(
        "Error",
        error instanceof Error
          ? error.message
          : "No fue posible cargar los exámenes de esta clase.",
      );
    } finally {
      setCargando(false);
    }
  }, [idClase]);

  useEffect(() => {
    void cargarDatos();
  }, [cargarDatos]);

  const abrirNuevoExamen = () => {
    setExamenEditando(null);
    setTitulo("");
    setInstrucciones("");
    setPreguntas([crearPreguntaVacia()]);
    setModalEditorVisible(true);
  };

  const abrirEditarExamen = (examen: ExamenGuardado) => {
    setExamenEditando(examen);
    setTitulo(examen.titulo);
    setInstrucciones(examen.instrucciones);
    setPreguntas(leerPreguntasExamen(examen));
    setModalEditorVisible(true);
  };

  const actualizarTextoPregunta = (idPregunta: string, texto: string) => {
    setPreguntas((actuales) =>
      actuales.map((pregunta) =>
        pregunta.id === idPregunta ? { ...pregunta, texto } : pregunta,
      ),
    );
  };

  const actualizarTextoOpcion = (
    idPregunta: string,
    letra: LetraOpcionExamen,
    texto: string,
  ) => {
    setPreguntas((actuales) =>
      actuales.map((pregunta) =>
        pregunta.id === idPregunta
          ? {
              ...pregunta,
              opciones: pregunta.opciones.map((opcion) =>
                opcion.letra === letra ? { ...opcion, texto } : opcion,
              ),
            }
          : pregunta,
      ),
    );
  };

  const seleccionarRespuestaCorrecta = (
    idPregunta: string,
    letra: LetraOpcionExamen,
  ) => {
    setPreguntas((actuales) =>
      actuales.map((pregunta) =>
        pregunta.id === idPregunta
          ? { ...pregunta, respuestaCorrecta: letra }
          : pregunta,
      ),
    );
  };

  const agregarPregunta = () => {
    if (preguntas.length >= 50) {
      Alert.alert(
        "Límite de preguntas",
        "Cada hoja de respuestas admite hasta 50 preguntas para su lectura automática.",
      );
      return;
    }

    setPreguntas((actuales) => [...actuales, crearPreguntaVacia()]);
  };

  const eliminarPregunta = (idPregunta: string) => {
    Alert.alert("Eliminar pregunta", "¿Deseas eliminar esta pregunta?", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Eliminar",
        style: "destructive",
        onPress: () =>
          setPreguntas((actuales) =>
            actuales.filter((pregunta) => pregunta.id !== idPregunta),
          ),
      },
    ]);
  };

  const guardarExamenActual = async () => {
    const tituloLimpio = titulo.trim();

    if (!tituloLimpio) {
      Alert.alert("Falta el título", "Escribe el nombre del examen.");
      return;
    }

    if (preguntas.length === 0) {
      Alert.alert(
        "Faltan preguntas",
        "Agrega al menos una pregunta para guardar el examen.",
      );
      return;
    }

    if (preguntas.length > 50) {
      Alert.alert(
        "Demasiadas preguntas",
        "El examen admite un máximo de 50 preguntas para poder escanear la hoja.",
      );
      return;
    }

    for (let indice = 0; indice < preguntas.length; indice += 1) {
      const pregunta = preguntas[indice];

      if (!pregunta.texto.trim()) {
        Alert.alert(
          "Pregunta incompleta",
          `Escribe el enunciado de la pregunta ${indice + 1}.`,
        );
        return;
      }

      const opcionIncompleta = pregunta.opciones.find(
        (opcion) => !opcion.texto.trim(),
      );

      if (opcionIncompleta) {
        Alert.alert(
          "Inciso incompleto",
          `Completa el inciso ${opcionIncompleta.letra} de la pregunta ${indice + 1}.`,
        );
        return;
      }
    }

    if (!idClase) {
      Alert.alert("Clase no identificada", "Regresa a la pantalla de clases.");
      return;
    }

    setGuardando(true);

    try {
      const ahora = new Date().toISOString();

      await guardarExamen({
        id: examenEditando?.id ?? Crypto.randomUUID(),
        clase: idClase,
        titulo: tituloLimpio,
        instrucciones: instrucciones.trim(),
        preguntas_json: JSON.stringify(preguntas),
        fecha_creacion: examenEditando?.fecha_creacion ?? ahora,
        fecha_actualizacion: ahora,
      });

      setModalEditorVisible(false);
      setExamenEditando(null);
      await cargarDatos();
    } catch (error) {
      console.error("Error al guardar el examen:", error);
      Alert.alert(
        "Error",
        error instanceof Error
          ? error.message
          : "No fue posible guardar el examen.",
      );
    } finally {
      setGuardando(false);
    }
  };

  const confirmarEliminarExamen = (examen: ExamenGuardado) => {
    Alert.alert(
      "Eliminar examen",
      `¿Deseas eliminar "${examen.titulo}"? También se eliminarán los resultados guardados de este examen.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                await eliminarExamen(examen.id);
                await cargarDatos();
              } catch (error) {
                console.error("Error al eliminar el examen:", error);
                Alert.alert("Error", "No fue posible eliminar el examen.");
              }
            })();
          },
        },
      ],
    );
  };

  const exportarExamenPDF = async (examen: ExamenGuardado) => {
    if (exportandoId !== null) {
      return;
    }

    const preguntasDelExamen = leerPreguntasExamen(examen);

    if (preguntasDelExamen.length === 0) {
      Alert.alert("Examen vacío", "Este examen no contiene preguntas.");
      return;
    }

    if (preguntasDelExamen.length > 50) {
      Alert.alert(
        "Demasiadas preguntas",
        "La hoja de respuestas automática admite un máximo de 50 preguntas.",
      );
      return;
    }

    setExportandoId(examen.id);

    try {
      // Primero se construye el documento. No se debe comprobar la disponibilidad
      // de Sharing antes de crear el archivo, porque eso puede impedir la exportación.
      const html = crearHTMLExamenPDF(
        examen,
        nombreClase,
        escuela,
        grupo,
        idClase,
      );

      if (!html || html.trim().length === 0) {
        throw new Error("No fue posible preparar el contenido del examen.");
      }

      // printToFileAsync genera el PDF en el almacenamiento temporal de la app.
      const archivo = await Print.printToFileAsync({
        html,
        width: 595,
        height: 842,
        margins: {
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
        },
      });

      if (!archivo?.uri || !archivo.uri.toLowerCase().endsWith(".pdf")) {
        throw new Error(
          "El documento no se generó correctamente. Intenta nuevamente.",
        );
      }

      // La creación del PDF y la apertura del menú para compartir se manejan
      // por separado: un fallo al compartir no debe indicar que falló el PDF.
      try {
        await Sharing.shareAsync(archivo.uri, {
          mimeType: "application/pdf",
          dialogTitle: `Examen ${examen.titulo}`,
          UTI: "com.adobe.pdf",
        });
      } catch (errorCompartir) {
        console.error(
          "El PDF se creó, pero no se pudo compartir:",
          errorCompartir,
        );

        Alert.alert(
          "PDF creado",
          `El examen se generó correctamente, pero no se pudo abrir el menú para compartirlo. Intenta nuevamente.\n\nDetalle: ${
            errorCompartir instanceof Error
              ? errorCompartir.message
              : "No fue posible compartir el archivo."
          }`,
        );
      }
    } catch (error) {
      console.error("Error al generar el PDF del examen:", error);
      Alert.alert(
        "Error de exportación",
        error instanceof Error
          ? error.message
          : "No fue posible generar el PDF del examen. Cierra otras ventanas e inténtalo nuevamente.",
      );
    } finally {
      setExportandoId(null);
    }
  };

  const abrirEscaner = async (examen: ExamenGuardado) => {
    const totalPreguntas = leerPreguntasExamen(examen).length;

    if (totalPreguntas < 1 || totalPreguntas > 50) {
      Alert.alert(
        "No se puede escanear",
        "El examen debe contener entre 1 y 50 preguntas.",
      );
      return;
    }

    if (!permisoCamara?.granted) {
      const permisoSolicitado = await solicitarPermisoCamara();

      if (!permisoSolicitado.granted) {
        Alert.alert(
          "Permiso de cámara",
          "DoryTeacher necesita permiso para usar la cámara y revisar la hoja de respuestas.",
        );
        return;
      }
    }

    setExamenEscaneando(examen);
    setQrProcesado(false);
    setQrError("");
    setAlumnoSeleccionadoId("");
    setSelectorAlumnoVisible(false);
    setAutoEscaneoPendiente(false);
    setLinterna(false);
    setCamaraLista(false);
    setModalEscanerVisible(true);
  };

  const cerrarEscaner = () => {
    if (procesando) {
      return;
    }

    setModalEscanerVisible(false);
    setExamenEscaneando(null);
    setQrProcesado(false);
    setQrError("");
    setAlumnoSeleccionadoId("");
    setSelectorAlumnoVisible(false);
    setAutoEscaneoPendiente(false);
    setCamaraLista(false);
  };

  const manejarCodigoQR = ({ data }: { data: string }) => {
    if (qrProcesado || !examenEscaneando) {
      return;
    }

    setQrProcesado(true);

    try {
      const contenido = JSON.parse(data) as Partial<QRExamen>;

      if (
        contenido.v !== 1 ||
        contenido.e !== examenEscaneando.id ||
        contenido.c !== idClase
      ) {
        throw new Error(
          "Este código QR no pertenece al examen o a la clase seleccionada.",
        );
      }

      // El QR identifica el examen. El alumno se selecciona antes de acercar
      // la cámara a la sección de respuestas, porque el nombre queda fuera del encuadre.
      setAlumnoSeleccionadoId("");
      setSelectorAlumnoVisible(true);
      setQrError(
        "Examen identificado. Selecciona al alumno y después enfoca únicamente la hoja de respuestas.",
      );
      setAutoEscaneoPendiente(false);
    } catch (error) {
      setQrProcesado(false);
      setQrError(
        error instanceof Error
          ? error.message
          : "No fue posible identificar el código QR.",
      );
    }
  };

  const seleccionarAlumnoManual = (idAlumno: string) => {
    setAlumnoSeleccionadoId(idAlumno);
    setSelectorAlumnoVisible(false);
    setQrProcesado(true);
    setQrError("");
    setAutoEscaneoPendiente(true);
  };

  const capturarYCalificar = async () => {
    if (!examenEscaneando || !camaraLista || !cameraRef.current) {
      return;
    }

    if (preguntasEscaneando.length === 0) {
      Alert.alert(
        "Examen vacío",
        "Este examen no tiene preguntas para revisar.",
      );
      setAutoEscaneoPendiente(false);
      return;
    }

    const alumno = alumnos.find(
      (elemento) => elemento.id === alumnoSeleccionadoId,
    );

    if (!alumno) {
      setAutoEscaneoPendiente(false);
      setSelectorAlumnoVisible(true);
      setQrError(
        "Selecciona al alumno para comenzar el escaneo de respuestas.",
      );
      return;
    }

    setAutoEscaneoPendiente(false);
    setProcesando(true);

    try {
      // El usuario coloca únicamente la sección de respuestas dentro del marco.
      // Los cuatro marcadores de referencia están impresos alrededor de ese panel.
      const fotografia = await cameraRef.current.takePictureAsync({
        quality: 0.85,
        skipProcessing: false,
      });

      if (!fotografia?.uri) {
        throw new Error("No fue posible capturar la hoja de respuestas.");
      }

      // Mantiene el límite de megapíxeles para evitar que jpeg-js exceda memoria.
      const anchoOriginal = fotografia.width || 1;
      const altoOriginal = fotografia.height || 1;
      // Para una hoja encuadrada de cerca, 1.8 MP conserva detalle suficiente
      // en los círculos y reduce notablemente el tiempo de decodificación OMR.
      const maxPixeles = 1_800_000;
      const factorReduccion = Math.min(
        1,
        Math.sqrt(maxPixeles / (anchoOriginal * altoOriginal)),
      );
      const anchoReducido = Math.max(
        1,
        Math.round(anchoOriginal * factorReduccion),
      );
      const altoReducido = Math.max(
        1,
        Math.round(altoOriginal * factorReduccion),
      );

      const imagenReducida = await ImageManipulator.manipulateAsync(
        fotografia.uri,
        [
          {
            resize: {
              width: anchoReducido,
              height: altoReducido,
            },
          },
        ],
        {
          compress: 0.82,
          format: ImageManipulator.SaveFormat.JPEG,
          base64: true,
        },
      );

      if (!imagenReducida.base64) {
        throw new Error("No fue posible preparar la imagen para su lectura.");
      }

      const respuestas = leerHojaRespuestasOMR(
        imagenReducida.base64,
        preguntasEscaneando.length,
      );

      // Una lectura completamente vacía suele indicar que el panel no quedó
      // dentro del encuadre; se reintenta en lugar de guardar una calificación falsa.
      const respuestasDetectadas = respuestas.filter(
        (respuesta) => respuesta !== null,
      ).length;

      if (respuestasDetectadas === 0) {
        throw new Error(
          "No se detectaron respuestas. Centra los cuatro marcadores negros de la hoja de respuestas dentro del marco.",
        );
      }

      const aciertos = respuestas.reduce(
        (total, respuesta, indice) =>
          total +
          (respuesta === preguntasEscaneando[indice].respuestaCorrecta ? 1 : 0),
        0,
      );

      const fecha = new Date().toISOString();

      await guardarResultadoExamen({
        id: Crypto.randomUUID(),
        examen: examenEscaneando.id,
        clase: idClase,
        alumno: alumno.id,
        respuestas_json: JSON.stringify(respuestas),
        preguntas_json: JSON.stringify(preguntasEscaneando),
        aciertos,
        total_preguntas: preguntasEscaneando.length,
        fecha,
      });

      setResultadoDetalle(
        crearDetalleResultado(
          alumno.nombre,
          preguntasEscaneando,
          respuestas,
          fecha,
        ),
      );

      setAutoEscaneoPendiente(false);
      setModalEscanerVisible(false);
      setTimeout(() => setModalDetalleVisible(true), 250);
    } catch (error) {
      console.warn(
        "Lectura OMR no válida; se reintentará automáticamente:",
        error,
      );
      setQrError(
        error instanceof Error
          ? `${error.message} Reintentando automáticamente...`
          : "No se pudo leer la hoja. Reintentando automáticamente...",
      );
      // El efecto de abajo vuelve a capturar automáticamente mientras el
      // escáner permanezca abierto y el alumno esté seleccionado.
      setAutoEscaneoPendiente(true);
    } finally {
      setProcesando(false);
    }
  };

  useEffect(() => {
    if (
      autoEscaneoPendiente &&
      modalEscanerVisible &&
      camaraLista &&
      !procesando
    ) {
      const temporizador = setTimeout(() => {
        void capturarYCalificar();
      }, 1100);

      return () => clearTimeout(temporizador);
    }
    return undefined;
  }, [
    autoEscaneoPendiente,
    modalEscanerVisible,
    camaraLista,
    procesando,
    alumnoSeleccionadoId,
    capturarYCalificar,
  ]);

  const abrirHistorialResultados = async (examen: ExamenGuardado) => {
    setExamenHistorial(examen);
    setResultados([]);
    setCargandoResultados(true);
    setModalHistorialVisible(true);

    try {
      const guardados = await obtenerResultadosExamen(examen.id);
      setResultados(guardados);
    } catch (error) {
      console.error("Error al cargar resultados:", error);
      Alert.alert("Error", "No fue posible cargar los resultados del examen.");
    } finally {
      setCargandoResultados(false);
    }
  };

  const verResultadoGuardado = (resultado: ResultadoExamenGuardado) => {
    if (!examenHistorial) {
      return;
    }

    let respuestas: RespuestaOMR[] = [];

    try {
      const contenido = JSON.parse(resultado.respuestas_json) as unknown;
      if (Array.isArray(contenido)) {
        respuestas = contenido as RespuestaOMR[];
      }
    } catch (error) {
      console.error("Error al leer las respuestas guardadas:", error);
    }

    let preguntasGuardadas = leerPreguntasExamen(examenHistorial);

    try {
      const preguntasDeLaRevision = JSON.parse(
        resultado.preguntas_json || "[]",
      ) as unknown;

      if (
        Array.isArray(preguntasDeLaRevision) &&
        preguntasDeLaRevision.length > 0
      ) {
        preguntasGuardadas = preguntasDeLaRevision as PreguntaExamen[];
      }
    } catch (error) {
      console.error(
        "No fue posible leer la copia de preguntas del resultado:",
        error,
      );
    }

    setResultadoDetalle(
      crearDetalleResultado(
        resultado.alumno_nombre,
        preguntasGuardadas,
        respuestas,
        resultado.fecha,
      ),
    );

    setModalHistorialVisible(false);
    setTimeout(() => setModalDetalleVisible(true), 250);
  };

  const exportarResultadosExamen = async (
    formato: FormatoExportacionResultados,
  ) => {
    if (!examenHistorial || exportandoResultados) return;
    if (resultados.length === 0) {
      Alert.alert("Sin resultados", "Todavía no hay resultados para exportar.");
      return;
    }

    setExportandoResultados(true);
    try {
      const disponible = await Sharing.isAvailableAsync();
      if (!disponible)
        throw new Error(
          "La función para compartir archivos no está disponible.",
        );

      const preguntasBase = leerPreguntasExamen(examenHistorial);
      const filasResumen = resultados.map((resultado, indice) => {
        const total = Number(resultado.total_preguntas || 0);
        const aciertos = Number(resultado.aciertos || 0);
        const porcentaje = total > 0 ? (aciertos / total) * 100 : 0;
        return {
          numero: indice + 1,
          alumno: resultado.alumno_nombre,
          aciertos,
          errores: Math.max(0, total - aciertos),
          total,
          porcentaje,
          fecha: formatearFecha(resultado.fecha),
        };
      });

      const promedio = filasResumen.length
        ? filasResumen.reduce((suma, fila) => suma + fila.porcentaje, 0) /
          filasResumen.length
        : 0;
      const mayor = filasResumen.length
        ? Math.max(...filasResumen.map((fila) => fila.porcentaje))
        : 0;
      const menor = filasResumen.length
        ? Math.min(...filasResumen.map((fila) => fila.porcentaje))
        : 0;

      const detallesPorAlumno = resultados.map((resultado) => {
        let preguntas = preguntasBase;
        let respuestas: RespuestaOMR[] = [];
        try {
          const guardadas = JSON.parse(
            resultado.preguntas_json || "[]",
          ) as unknown;
          if (Array.isArray(guardadas) && guardadas.length)
            preguntas = guardadas as PreguntaExamen[];
        } catch (error) {
          console.warn(
            "No se pudieron leer las preguntas guardadas del resultado",
            error,
          );
        }
        try {
          const guardadas = JSON.parse(
            resultado.respuestas_json || "[]",
          ) as unknown;
          if (Array.isArray(guardadas))
            respuestas = guardadas as RespuestaOMR[];
        } catch (error) {
          console.warn(
            "No se pudieron leer las respuestas guardadas del resultado",
            error,
          );
        }
        const detalle = crearDetalleResultado(
          resultado.alumno_nombre,
          preguntas,
          respuestas,
          resultado.fecha,
        );
        return { resultado, detalle };
      });

      const preguntasParaEstadistica =
        detallesPorAlumno[0]?.detalle.detalles ?? [];
      const estadisticasPreguntas = preguntasParaEstadistica.map(
        (preguntaBase, indice) => {
          let correctas = 0;
          let incorrectas = 0;
          let sinRespuesta = 0;
          detallesPorAlumno.forEach(({ detalle }) => {
            const preguntaAlumno = detalle.detalles[indice];
            if (!preguntaAlumno) return;
            if (preguntaAlumno.estado === "correcta") correctas += 1;
            else if (
              preguntaAlumno.estado === "sin_respuesta" ||
              preguntaAlumno.estado === "multiple"
            )
              sinRespuesta += 1;
            else incorrectas += 1;
          });
          return {
            numero: indice + 1,
            pregunta: preguntaBase.texto,
            correcta: preguntaBase.correcta,
            correctas,
            incorrectas,
            sinRespuesta,
          };
        },
      );

      const escape = escaparHTML;
      const htmlResumen = filasResumen
        .map(
          (fila) =>
            `<tr><td>${fila.numero}</td><td>${escape(fila.alumno)}</td><td>${fila.aciertos}</td><td>${fila.errores}</td><td>${fila.total}</td><td>${fila.porcentaje.toFixed(1)}%</td><td>${escape(fila.fecha)}</td></tr>`,
        )
        .join("");
      const htmlPreguntas = estadisticasPreguntas
        .map(
          (fila) =>
            `<tr><td>${fila.numero}</td><td>${escape(fila.pregunta)}</td><td>${fila.correcta}</td><td>${fila.correctas}</td><td>${fila.incorrectas}</td><td>${fila.sinRespuesta}</td></tr>`,
        )
        .join("");
      const htmlDetalles = detallesPorAlumno
        .map(({ detalle }) => {
          const filas = detalle.detalles
            .map((item) => {
              const respuesta =
                item.respuesta === "MULTIPLE"
                  ? "Varias opciones"
                  : (item.respuesta ?? "Sin respuesta");
              const textoRespuesta =
                item.respuesta && item.respuesta !== "MULTIPLE"
                  ? (item.opciones.find(
                      (opcion) => opcion.letra === item.respuesta,
                    )?.texto ?? "")
                  : "";
              const textoCorrecta =
                item.opciones.find((opcion) => opcion.letra === item.correcta)
                  ?.texto ?? "";
              const estado =
                item.estado === "correcta"
                  ? "Correcta"
                  : item.estado === "incorrecta"
                    ? "Incorrecta"
                    : item.estado === "multiple"
                      ? "Respuesta múltiple"
                      : "Sin respuesta";
              return `<tr><td>${item.numero}</td><td>${escape(item.texto)}</td><td>${escape(respuesta)}${textoRespuesta ? `) ${escape(textoRespuesta)}` : ""}</td><td>${item.correcta}) ${escape(textoCorrecta)}</td><td>${estado}</td></tr>`;
            })
            .join("");
          return `<section class="alumno"><h3>${escape(detalle.alumnoNombre)} — ${detalle.aciertos}/${detalle.total} (${detalle.porcentaje}%)</h3><p>Fecha: ${escape(formatearFecha(detalle.fecha))}</p><table><thead><tr><th>N.º</th><th>Pregunta</th><th>Respuesta del alumno</th><th>Correcta</th><th>Resultado</th></tr></thead><tbody>${filas}</tbody></table></section>`;
        })
        .join("");

      const fecha = new Date().toLocaleDateString("es-MX", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/><title>Resultados ${escape(examenHistorial.titulo)}</title><style>
        @page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#172033;font-size:9pt}h1{color:#1d4ed8;text-align:center;margin:0 0 4px;font-size:20pt}h2{text-align:center;margin:0 0 5px;font-size:15pt}h3{font-size:12pt;color:#1d4ed8;margin:0 0 4px}p.meta{text-align:center;color:#64748b;margin:0 0 15px} .stats{display:flex;gap:8px;margin:12px 0 18px}.stat{flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:8px;text-align:center}.stat b{display:block;font-size:15pt;color:#1d4ed8}table{width:100%;border-collapse:collapse;margin:8px 0 18px;table-layout:auto}th,td{border:1px solid #cbd5e1;padding:5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#dbeafe;color:#1e3a8a}td:first-child,th:first-child{text-align:center;width:35px}.alumno{margin-top:18px;break-before:page;page-break-before:always}.alumno table{font-size:8pt}.alumno th:nth-child(2){width:48%}</style></head><body>
        <h1>Dory Teacher</h1><h2>Resultados: ${escape(examenHistorial.titulo)}</h2><p class="meta">Clase: ${escape(nombreClase)} · Exportado: ${escape(fecha)} · ${resultados.length} alumnos evaluados</p>
        <div class="stats"><div class="stat"><b>${resultados.length}</b>Alumnos evaluados</div><div class="stat"><b>${promedio.toFixed(1)}%</b>Promedio grupal</div><div class="stat"><b>${mayor.toFixed(1)}%</b>Resultado más alto</div><div class="stat"><b>${menor.toFixed(1)}%</b>Resultado más bajo</div></div>
        <h3>Resumen global por alumno</h3><table><thead><tr><th>N.º</th><th>Alumno</th><th>Aciertos</th><th>Errores / sin acierto</th><th>Preguntas</th><th>Porcentaje</th><th>Fecha</th></tr></thead><tbody>${htmlResumen}</tbody></table>
        <h3>Estadística por pregunta</h3><table><thead><tr><th>N.º</th><th>Pregunta</th><th>Correcta</th><th>Aciertos</th><th>Incorrectas</th><th>Sin respuesta / múltiple</th></tr></thead><tbody>${htmlPreguntas}</tbody></table>
        <h3>Detalle individual de respuestas</h3>${htmlDetalles}
        </body></html>`;

      const fechaArchivo = new Date().toISOString().slice(0, 10);
      const nombreBase = `resultados_${examenHistorial.id.replace(/[^a-zA-Z0-9_-]/g, "_")}_${fechaArchivo}`;
      if (formato === "pdf") {
        const archivo = await Print.printToFileAsync({
          html,
          width: 842,
          height: 595,
        });
        await Sharing.shareAsync(archivo.uri, {
          mimeType: "application/pdf",
          dialogTitle: "Compartir resultados en PDF",
        });
      } else {
        const directorio =
          FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
        if (!directorio)
          throw new Error(
            "No se encontró una carpeta para guardar el archivo.",
          );
        if (formato === "word") {
          const ruta = `${directorio}${nombreBase}.doc`;
          await FileSystem.writeAsStringAsync(ruta, html, { encoding: "utf8" });
          await Sharing.shareAsync(ruta, {
            mimeType: "application/msword",
            dialogTitle: "Compartir resultados en Word",
          });
        } else {
          const filasDetalle: (string | number)[][] = [
            [
              "Alumno",
              "N.º",
              "Pregunta",
              "Respuesta del alumno",
              "Respuesta correcta",
              "Estado",
              "Aciertos",
              "Total",
              "Porcentaje",
            ],
          ];
          detallesPorAlumno.forEach(({ detalle }) =>
            detalle.detalles.forEach((item) => {
              filasDetalle.push([
                detalle.alumnoNombre,
                item.numero,
                item.texto,
                item.respuesta === "MULTIPLE"
                  ? "Varias opciones"
                  : item.respuesta
                    ? `${item.respuesta}) ${item.opciones.find((opcion) => opcion.letra === item.respuesta)?.texto ?? ""}`
                    : "Sin respuesta",
                `${item.correcta}) ${item.opciones.find((opcion) => opcion.letra === item.correcta)?.texto ?? ""}`,
                item.estado === "correcta"
                  ? "Correcta"
                  : item.estado === "incorrecta"
                    ? "Incorrecta"
                    : item.estado === "multiple"
                      ? "Respuesta múltiple"
                      : "Sin respuesta",
                detalle.aciertos,
                detalle.total,
                `${detalle.porcentaje}%`,
              ]);
            }),
          );
          const libro = XLSX.utils.book_new();
          const hojaResumen = XLSX.utils.aoa_to_sheet([
            ["Dory Teacher · Resultados de examen"],
            ["Examen", examenHistorial.titulo],
            ["Clase", nombreClase],
            ["Fecha de exportación", fecha],
            [],
            ["Alumnos evaluados", resultados.length],
            ["Promedio grupal", `${promedio.toFixed(1)}%`],
            ["Resultado más alto", `${mayor.toFixed(1)}%`],
            ["Resultado más bajo", `${menor.toFixed(1)}%`],
            [],
            [
              "N.º",
              "Alumno",
              "Aciertos",
              "Errores / sin acierto",
              "Preguntas",
              "Porcentaje",
              "Fecha",
            ],
            ...filasResumen.map((fila) => [
              fila.numero,
              fila.alumno,
              fila.aciertos,
              fila.errores,
              fila.total,
              `${fila.porcentaje.toFixed(1)}%`,
              fila.fecha,
            ]),
          ]);
          hojaResumen["!cols"] = [
            { wch: 8 },
            { wch: 32 },
            { wch: 12 },
            { wch: 20 },
            { wch: 12 },
            { wch: 14 },
            { wch: 24 },
          ];
          const hojaPreguntas = XLSX.utils.aoa_to_sheet([
            [
              "N.º",
              "Pregunta",
              "Respuesta correcta",
              "Aciertos",
              "Incorrectas",
              "Sin respuesta / múltiple",
            ],
            ...estadisticasPreguntas.map((fila) => [
              fila.numero,
              fila.pregunta,
              fila.correcta,
              fila.correctas,
              fila.incorrectas,
              fila.sinRespuesta,
            ]),
          ]);
          hojaPreguntas["!cols"] = [
            { wch: 8 },
            { wch: 60 },
            { wch: 18 },
            { wch: 12 },
            { wch: 14 },
            { wch: 25 },
          ];
          const hojaDetalle = XLSX.utils.aoa_to_sheet(filasDetalle);
          hojaDetalle["!cols"] = [
            { wch: 30 },
            { wch: 8 },
            { wch: 60 },
            { wch: 25 },
            { wch: 20 },
            { wch: 22 },
            { wch: 10 },
            { wch: 10 },
            { wch: 12 },
          ];
          XLSX.utils.book_append_sheet(libro, hojaResumen, "Resumen global");
          XLSX.utils.book_append_sheet(libro, hojaPreguntas, "Por pregunta");
          XLSX.utils.book_append_sheet(
            libro,
            hojaDetalle,
            "Detalle individual",
          );
          const base64 = XLSX.write(libro, {
            bookType: "xlsx",
            type: "base64",
          });
          const ruta = `${directorio}${nombreBase}.xlsx`;
          await FileSystem.writeAsStringAsync(ruta, base64, {
            encoding: FileSystem.EncodingType.Base64,
          });
          await Sharing.shareAsync(ruta, {
            mimeType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            dialogTitle: "Compartir resultados en Excel",
          });
        }
      }
    } catch (error) {
      console.error("Error al exportar los resultados del examen:", error);
      Alert.alert(
        "Error al exportar",
        error instanceof Error
          ? error.message
          : "No fue posible generar o compartir los resultados.",
      );
    } finally {
      setExportandoResultados(false);
    }
  };

  const enviarCalificacionesDelExamen = async () => {
    if (!examenHistorial || enviandoCalificaciones) return;
    if (resultados.length === 0) {
      Alert.alert("Sin resultados", "No hay calificaciones para enviar.");
      return;
    }
    setEnviandoCalificaciones(true);
    try {
      const respuesta = await enviarResultadosACalificaciones(
        examenHistorial,
        resultados,
      );
      Alert.alert(
        "Calificaciones enviadas",
        `Se enviaron ${respuesta.guardados} calificaciones a la sección Calificaciones, en la columna "Examen: ${examenHistorial.titulo}". La escala utilizada fue ${respuesta.minimo} a ${respuesta.maximo}. El peso inicial de la columna es 0%; puedes ajustarlo en Configurar total.`,
      );
    } catch (error) {
      console.error("Error al enviar las calificaciones del examen:", error);
      Alert.alert(
        "No fue posible enviar las calificaciones",
        error instanceof Error ? error.message : "Inténtalo nuevamente.",
      );
    } finally {
      setEnviandoCalificaciones(false);
    }
  };

  const cerrarEditor = () => {
    if (guardando) {
      return;
    }

    setModalEditorVisible(false);
    setExamenEditando(null);
  };

  const colorFondo = modoOscuro ? "#020617" : "#f8fafc";
  const colorSecundario = modoOscuro ? "#cbd5e1" : "#64748b";

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      <SafeAreaView
        edges={["top", "left", "right", "bottom"]}
        style={{ flex: 1, backgroundColor: colorFondo }}
      >
        <StatusBar
          style={modoOscuro ? "light" : "dark"}
          backgroundColor={colorFondo}
          translucent={false}
        />

        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 30 }}
        >
          <View className="flex-1 px-5 pt-2">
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

            <View className="mt-4 items-center">
              <Text className="text-center text-3xl font-bold text-blue-600 dark:text-blue-400">
                Dory Teacher
              </Text>
              <Text className="mt-2 text-center text-xl font-bold text-black dark:text-white">
                {nombreClase}
              </Text>
              <Text className="mt-1 text-center text-base font-semibold text-slate-600 dark:text-slate-300">
                Exámenes
              </Text>
            </View>

            <View className="mt-5 rounded-2xl border border-blue-100 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <Text className="text-xs font-bold uppercase text-blue-600 dark:text-blue-400">
                Escuela
              </Text>
              <Text className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                {escuela}
              </Text>
              <Text className="mt-3 text-xs font-bold uppercase text-blue-600 dark:text-blue-400">
                Grupo
              </Text>
              <Text className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                {grupo}
              </Text>
              <Text className="mt-3 text-xs font-bold uppercase text-blue-600 dark:text-blue-400">
                Descripción
              </Text>
              <Text className="mt-1 text-sm leading-5 text-slate-800 dark:text-slate-200">
                {descripcion}
              </Text>
            </View>

            <Pressable
              onPress={abrirNuevoExamen}
              accessibilityRole="button"
              className="mt-5 min-h-14 flex-row items-center justify-center rounded-xl bg-blue-600 px-4 py-4 active:opacity-70 dark:bg-blue-500"
            >
              <FontAwesomeIcon icon={faPlus} size={18} color="#ffffff" />
              <Text className="ml-2 text-base font-bold text-white">
                Crear examen
              </Text>
            </Pressable>

            <View className="mt-7 flex-row items-center justify-between">
              <Text className="text-lg font-extrabold text-black dark:text-white">
                Mis exámenes
              </Text>
              <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {examenes.length} registrados
              </Text>
            </View>

            {cargando ? (
              <View className="py-12">
                <ActivityIndicator size="large" color="#2563eb" />
                <Text className="mt-3 text-center text-sm text-slate-500 dark:text-slate-400">
                  Cargando exámenes...
                </Text>
              </View>
            ) : examenes.length === 0 ? (
              <View className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 dark:border-slate-700 dark:bg-slate-900">
                <Text className="text-center text-base font-bold text-slate-700 dark:text-slate-200">
                  Todavía no hay exámenes
                </Text>
                <Text className="mt-2 text-center text-sm leading-5 text-slate-500 dark:text-slate-400">
                  Crea tu primer examen, agrega preguntas de opción múltiple y
                  define la respuesta correcta.
                </Text>
              </View>
            ) : (
              <View className="mt-4 gap-3">
                {examenes.map((examen) => {
                  const totalPreguntas = leerPreguntasExamen(examen).length;

                  return (
                    <View
                      key={examen.id}
                      className="rounded-2xl border border-blue-100 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900"
                    >
                      <Text className="text-base font-extrabold text-slate-900 dark:text-white">
                        {examen.titulo}
                      </Text>
                      <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {totalPreguntas} preguntas · Actualizado{" "}
                        {formatearFecha(examen.fecha_actualizacion)}
                      </Text>
                      {examen.instrucciones ? (
                        <Text
                          numberOfLines={2}
                          className="mt-2 text-sm text-slate-600 dark:text-slate-300"
                        >
                          {examen.instrucciones}
                        </Text>
                      ) : null}

                      <View className="mt-4 flex-row flex-wrap gap-2">
                        <Pressable
                          onPress={() => abrirEditarExamen(examen)}
                          className="min-h-10 flex-1 flex-row items-center justify-center rounded-lg bg-blue-600 px-3 py-2 active:opacity-70"
                          accessibilityRole="button"
                        >
                          <FontAwesomeIcon
                            icon={faPen}
                            size={13}
                            color="#fff"
                          />
                          <Text className="ml-2 text-xs font-bold text-white">
                            Editar
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => void exportarExamenPDF(examen)}
                          disabled={
                            exportandoId !== null || totalPreguntas === 0
                          }
                          className="min-h-10 flex-1 flex-row items-center justify-center rounded-lg bg-indigo-600 px-3 py-2 active:opacity-70"
                          style={{
                            opacity:
                              exportandoId !== null || totalPreguntas === 0
                                ? 0.55
                                : 1,
                          }}
                          accessibilityRole="button"
                        >
                          {exportandoId === examen.id ? (
                            <ActivityIndicator size="small" color="#fff" />
                          ) : (
                            <FontAwesomeIcon
                              icon={faFilePdf}
                              size={14}
                              color="#fff"
                            />
                          )}
                          <Text className="ml-2 text-xs font-bold text-white">
                            PDF
                          </Text>
                        </Pressable>
                      </View>

                      <View className="mt-2 flex-row flex-wrap gap-2">
                        <Pressable
                          onPress={() => void abrirEscaner(examen)}
                          disabled={totalPreguntas === 0 || procesando}
                          className="min-h-10 flex-1 flex-row items-center justify-center rounded-lg bg-emerald-600 px-3 py-2 active:opacity-70"
                          style={{ opacity: totalPreguntas === 0 ? 0.5 : 1 }}
                          accessibilityRole="button"
                        >
                          <FontAwesomeIcon
                            icon={faCamera}
                            size={14}
                            color="#fff"
                          />
                          <Text className="ml-2 text-xs font-bold text-white">
                            Escanear
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => void abrirHistorialResultados(examen)}
                          className="min-h-10 flex-1 flex-row items-center justify-center rounded-lg bg-slate-700 px-3 py-2 active:opacity-70 dark:bg-slate-600"
                          accessibilityRole="button"
                        >
                          <FontAwesomeIcon
                            icon={faCheck}
                            size={14}
                            color="#fff"
                          />
                          <Text className="ml-2 text-xs font-bold text-white">
                            Resultados
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => confirmarEliminarExamen(examen)}
                          className="min-h-10 w-11 items-center justify-center rounded-lg bg-red-600 px-2 py-2 active:opacity-70"
                          accessibilityRole="button"
                          accessibilityLabel={`Eliminar ${examen.titulo}`}
                        >
                          <FontAwesomeIcon
                            icon={faTrash}
                            size={14}
                            color="#fff"
                          />
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            <View className="mt-6 rounded-xl bg-blue-50 p-3 dark:bg-slate-900">
              <Text className="text-xs leading-5 text-blue-800 dark:text-blue-200">
                El PDF genera un solo examen para toda la clase. Cada alumno
                escribe su nombre en la hoja de respuestas; al escanear el QR,
                DoryTeacher reconoce el nombre y califica automáticamente.
              </Text>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>

      {/* Editor de exámenes */}
      <Modal
        visible={modalEditorVisible}
        animationType="slide"
        onRequestClose={cerrarEditor}
      >
        <SafeAreaView
          edges={["top", "left", "right", "bottom"]}
          style={{ flex: 1, backgroundColor: colorFondo }}
        >
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View className="flex-row items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
              <Pressable
                onPress={cerrarEditor}
                disabled={guardando}
                className="h-10 w-10 items-center justify-center rounded-full bg-blue-100 dark:bg-slate-800"
              >
                <FontAwesomeIcon
                  icon={faArrowLeft}
                  size={18}
                  color={modoOscuro ? "#60a5fa" : "#2563eb"}
                />
              </Pressable>
              <Text className="text-lg font-extrabold text-slate-900 dark:text-white">
                {examenEditando ? "Editar examen" : "Crear examen"}
              </Text>
              <View className="h-10 w-10" />
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ padding: 18, paddingBottom: 40 }}
            >
              <Text className="mb-2 text-sm font-bold text-slate-800 dark:text-slate-200">
                Nombre del examen
              </Text>
              <TextInput
                value={titulo}
                onChangeText={setTitulo}
                placeholder="Ej. Examen del segundo trimestre"
                placeholderTextColor={colorSecundario}
                maxLength={120}
                className="min-h-12 rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-black dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />

              <Text className="mb-2 mt-4 text-sm font-bold text-slate-800 dark:text-slate-200">
                Instrucciones (opcional)
              </Text>
              <TextInput
                value={instrucciones}
                onChangeText={setInstrucciones}
                placeholder="Lee cada pregunta y marca una sola respuesta."
                placeholderTextColor={colorSecundario}
                multiline
                textAlignVertical="top"
                maxLength={1000}
                className="min-h-20 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-black dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />

              <View className="mt-7 flex-row items-center justify-between">
                <View>
                  <Text className="text-lg font-extrabold text-slate-900 dark:text-white">
                    Preguntas
                  </Text>
                  <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {preguntas.length} de 50 · Cuatro incisos por pregunta
                  </Text>
                </View>
                <Pressable
                  onPress={agregarPregunta}
                  disabled={preguntas.length >= 50}
                  className="flex-row items-center rounded-lg bg-blue-600 px-3 py-2 active:opacity-70"
                  style={{ opacity: preguntas.length >= 50 ? 0.5 : 1 }}
                >
                  <FontAwesomeIcon icon={faPlus} size={13} color="#fff" />
                  <Text className="ml-2 text-xs font-bold text-white">
                    Agregar
                  </Text>
                </Pressable>
              </View>

              {preguntas.map((pregunta, indice) => (
                <View
                  key={pregunta.id}
                  className="mt-4 rounded-2xl border border-blue-100 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
                >
                  <View className="mb-3 flex-row items-center justify-between">
                    <Text className="text-base font-extrabold text-blue-700 dark:text-blue-300">
                      Pregunta {indice + 1}
                    </Text>
                    <Pressable
                      onPress={() => eliminarPregunta(pregunta.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Eliminar pregunta ${indice + 1}`}
                      className="h-9 w-9 items-center justify-center rounded-lg bg-red-50 dark:bg-red-950"
                    >
                      <FontAwesomeIcon
                        icon={faTrash}
                        size={14}
                        color="#dc2626"
                      />
                    </Pressable>
                  </View>

                  <TextInput
                    value={pregunta.texto}
                    onChangeText={(texto) =>
                      actualizarTextoPregunta(pregunta.id, texto)
                    }
                    placeholder="Escribe el enunciado de la pregunta..."
                    placeholderTextColor={colorSecundario}
                    multiline
                    textAlignVertical="top"
                    className="min-h-20 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-black dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />

                  <Text className="mb-2 mt-4 text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                    Incisos · Selecciona la respuesta correcta
                  </Text>

                  {pregunta.opciones.map((opcion) => {
                    const esCorrecta =
                      pregunta.respuestaCorrecta === opcion.letra;

                    return (
                      <View
                        key={`${pregunta.id}-${opcion.letra}`}
                        className="mb-2 flex-row items-center gap-2"
                      >
                        <Pressable
                          onPress={() =>
                            seleccionarRespuestaCorrecta(
                              pregunta.id,
                              opcion.letra,
                            )
                          }
                          accessibilityRole="button"
                          accessibilityLabel={`Marcar inciso ${opcion.letra} como respuesta correcta`}
                          className={`h-10 w-10 items-center justify-center rounded-full border ${
                            esCorrecta
                              ? "border-green-600 bg-green-600"
                              : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800"
                          }`}
                        >
                          <Text
                            className={`font-extrabold ${
                              esCorrecta
                                ? "text-white"
                                : "text-slate-700 dark:text-slate-200"
                            }`}
                          >
                            {opcion.letra}
                          </Text>
                        </Pressable>

                        <TextInput
                          value={opcion.texto}
                          onChangeText={(texto) =>
                            actualizarTextoOpcion(
                              pregunta.id,
                              opcion.letra,
                              texto,
                            )
                          }
                          placeholder={`Texto del inciso ${opcion.letra}`}
                          placeholderTextColor={colorSecundario}
                          className={`min-h-10 flex-1 rounded-lg border px-3 py-2 text-sm text-black dark:text-white ${
                            esCorrecta
                              ? "border-green-500 bg-green-50 dark:border-green-700 dark:bg-green-950/40"
                              : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                          }`}
                        />

                        {esCorrecta ? (
                          <FontAwesomeIcon
                            icon={faCheck}
                            size={15}
                            color="#16a34a"
                          />
                        ) : null}
                      </View>
                    );
                  })}

                  <Text className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    La opción marcada en verde será la respuesta que se
                    calificará como correcta.
                  </Text>
                </View>
              ))}

              <Pressable
                onPress={agregarPregunta}
                disabled={preguntas.length >= 50}
                className="mt-4 min-h-12 flex-row items-center justify-center rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 dark:border-blue-800 dark:bg-blue-950"
                style={{ opacity: preguntas.length >= 50 ? 0.5 : 1 }}
              >
                <FontAwesomeIcon
                  icon={faPlus}
                  size={15}
                  color={modoOscuro ? "#93c5fd" : "#1d4ed8"}
                />
                <Text className="ml-2 font-bold text-blue-700 dark:text-blue-200">
                  Agregar otra pregunta
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void guardarExamenActual()}
                disabled={guardando}
                className="mt-6 min-h-14 items-center justify-center rounded-xl bg-green-600 px-4 py-4 active:opacity-70"
                style={{ opacity: guardando ? 0.6 : 1 }}
              >
                {guardando ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text className="text-base font-extrabold text-white">
                    Guardar examen
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* Escáner de hojas de respuestas */}
      <Modal
        visible={modalEscanerVisible}
        animationType="slide"
        onRequestClose={cerrarEscaner}
      >
        <SafeAreaView
          edges={["top", "left", "right", "bottom"]}
          style={{ flex: 1, backgroundColor: "#020617" }}
        >
          <View className="flex-row items-center justify-between px-4 py-3">
            <Pressable
              onPress={cerrarEscaner}
              disabled={procesando}
              className="h-10 w-10 items-center justify-center rounded-full bg-slate-800"
            >
              <FontAwesomeIcon icon={faXmark} size={19} color="#ffffff" />
            </Pressable>
            <View className="flex-1 px-3">
              <Text className="text-center text-base font-extrabold text-white">
                Escanear examen
              </Text>
              <Text
                numberOfLines={1}
                className="mt-1 text-center text-xs text-slate-300"
              >
                {examenEscaneando?.titulo ?? ""}
              </Text>
            </View>
            <Pressable
              onPress={() => setLinterna((actual) => !actual)}
              className="h-10 w-10 items-center justify-center rounded-full bg-slate-800"
              accessibilityRole="button"
              accessibilityLabel="Activar o desactivar linterna"
            >
              <FontAwesomeIcon
                icon={faBolt}
                size={17}
                color={linterna ? "#facc15" : "#ffffff"}
              />
            </Pressable>
          </View>

          <View className="flex-1 overflow-hidden bg-black">
            {!permisoCamara ? (
              <View className="flex-1 items-center justify-center px-6">
                <ActivityIndicator color="#ffffff" size="large" />
                <Text className="mt-3 text-center text-sm text-white">
                  Comprobando permiso de cámara...
                </Text>
              </View>
            ) : !permisoCamara.granted ? (
              <View className="flex-1 items-center justify-center px-6">
                <Text className="text-center text-base font-bold text-white">
                  Se necesita acceso a la cámara
                </Text>
                <Pressable
                  onPress={() => void solicitarPermisoCamara()}
                  className="mt-4 rounded-xl bg-blue-600 px-5 py-3"
                >
                  <Text className="font-bold text-white">Permitir cámara</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <CameraView
                  ref={cameraRef}
                  style={{ flex: 1 }}
                  facing="back"
                  enableTorch={linterna}
                  onCameraReady={() => setCamaraLista(true)}
                  onBarcodeScanned={qrProcesado ? undefined : manejarCodigoQR}
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                />
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: qrProcesado ? "23%" : 8,
                    right: qrProcesado ? "23%" : 8,
                    top: qrProcesado ? 18 : 24,
                    bottom: qrProcesado ? 18 : 24,
                    borderWidth: 2,
                    borderColor: qrProcesado
                      ? "rgba(52,211,153,0.95)"
                      : "rgba(255,255,255,0.8)",
                    borderRadius: 16,
                  }}
                />
                <View className="absolute left-5 right-5 top-8 rounded-xl bg-black/75 px-3 py-2">
                  <Text className="text-center text-xs font-semibold text-white">
                    {qrProcesado
                      ? alumnoSeleccionado
                        ? "Acerca el celular y encuadra ÚNICAMENTE la hoja de respuestas. Mantén visibles sus cuatro cuadros negros. El escaneo se repetirá automáticamente hasta leerla."
                        : "Primero selecciona al alumno en la parte inferior para comenzar a escanear únicamente la hoja de respuestas."
                      : "Primero enfoca el código QR del examen para identificarlo. Después seleccionarás al alumno y acercarás la cámara a la hoja de respuestas."}
                  </Text>
                </View>
              </>
            )}
          </View>

          <View className="bg-slate-950 px-4 pb-4 pt-3">
            {qrError ? (
              <Text className="mb-2 text-center text-xs font-semibold text-red-300">
                {qrError}
              </Text>
            ) : null}

            {alumnoSeleccionado ? (
              <View className="mb-3 rounded-xl bg-emerald-950 px-3 py-2">
                <Text className="text-center text-xs text-emerald-200">
                  Alumno identificado por nombre
                </Text>
                <Text className="mt-1 text-center text-sm font-extrabold text-white">
                  {alumnoSeleccionado.nombre}
                </Text>
              </View>
            ) : (
              <Text className="mb-3 text-center text-xs text-slate-300">
                {qrProcesado
                  ? "Selecciona al alumno para iniciar el escaneo automático de la sección de respuestas."
                  : "Escanea el QR del examen. Después selecciona al alumno para enfocar únicamente la hoja de respuestas."}
              </Text>
            )}

            {selectorAlumnoVisible ? (
              <View className="mb-3 max-h-44 rounded-xl border border-slate-700 bg-slate-900 p-2">
                <ScrollView nestedScrollEnabled>
                  {alumnos.map((alumno) => (
                    <Pressable
                      key={alumno.id}
                      onPress={() => seleccionarAlumnoManual(alumno.id)}
                      className="border-b border-slate-800 px-2 py-3"
                    >
                      <Text className="text-sm font-semibold text-white">
                        {alumno.nombre}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <Pressable
                  onPress={() => setSelectorAlumnoVisible(false)}
                  className="mt-2 items-center rounded-lg bg-slate-800 py-2"
                >
                  <Text className="text-xs font-bold text-white">
                    Cerrar lista
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {!alumnoSeleccionado ? (
              <Pressable
                onPress={() => setSelectorAlumnoVisible((actual) => !actual)}
                disabled={procesando}
                className="min-h-12 flex-row items-center justify-center rounded-xl border border-slate-600 px-3 py-3"
              >
                <Text className="text-center text-xs font-bold text-white">
                  {selectorAlumnoVisible
                    ? "Ocultar alumnos"
                    : "Seleccionar alumno manualmente"}
                </Text>
              </Pressable>
            ) : null}

            {procesando ? (
              <View className="mt-3 min-h-12 flex-row items-center justify-center rounded-xl bg-emerald-700 px-4 py-3">
                <ActivityIndicator color="#ffffff" />
                <Text className="ml-2 font-extrabold text-white">
                  Reconociendo nombre y calificando...
                </Text>
              </View>
            ) : null}
          </View>
        </SafeAreaView>
      </Modal>

      {/* Historial de resultados */}
      <Modal
        visible={modalHistorialVisible}
        animationType="slide"
        onRequestClose={() => setModalHistorialVisible(false)}
      >
        <SafeAreaView
          edges={["top", "left", "right", "bottom"]}
          style={{ flex: 1, backgroundColor: colorFondo }}
        >
          <View className="flex-row items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
            <Pressable
              onPress={() => setModalHistorialVisible(false)}
              className="h-10 w-10 items-center justify-center rounded-full bg-blue-100 dark:bg-slate-800"
            >
              <FontAwesomeIcon
                icon={faArrowLeft}
                size={18}
                color={modoOscuro ? "#60a5fa" : "#2563eb"}
              />
            </Pressable>
            <Text className="flex-1 px-3 text-center text-base font-extrabold text-slate-900 dark:text-white">
              Resultados del examen
            </Text>
            <View className="h-10 w-10" />
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 18, paddingBottom: 35 }}
          >
            <Text className="mb-4 text-center text-lg font-bold text-slate-900 dark:text-white">
              {examenHistorial?.titulo ?? ""}
            </Text>

            {!cargandoResultados && resultados.length > 0 ? (
              <View className="mb-4 gap-2">
                <Text className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                  Exportar informe completo y compartir
                </Text>
                <View className="flex-row gap-2">
                  {(
                    ["pdf", "word", "excel"] as FormatoExportacionResultados[]
                  ).map((formato) => (
                    <Pressable
                      key={formato}
                      disabled={exportandoResultados}
                      onPress={() => void exportarResultadosExamen(formato)}
                      className="min-h-11 flex-1 items-center justify-center rounded-xl bg-indigo-600 px-2 py-2 active:opacity-70"
                      style={{ opacity: exportandoResultados ? 0.55 : 1 }}
                    >
                      {exportandoResultados ? (
                        <ActivityIndicator color="#fff" size="small" />
                      ) : (
                        <Text className="text-xs font-extrabold uppercase text-white">
                          {formato}
                        </Text>
                      )}
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  disabled={enviandoCalificaciones}
                  onPress={() => void enviarCalificacionesDelExamen()}
                  className="min-h-12 flex-row items-center justify-center rounded-xl bg-emerald-700 px-4 py-3 active:opacity-70"
                  style={{ opacity: enviandoCalificaciones ? 0.6 : 1 }}
                >
                  {enviandoCalificaciones ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <FontAwesomeIcon icon={faCheck} size={15} color="#fff" />
                  )}
                  <Text className="ml-2 text-center text-sm font-extrabold text-white">
                    Enviar calificaciones a Calificaciones
                  </Text>
                </Pressable>
                <Text className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                  El informe incluye resumen grupal, estadísticas por pregunta y
                  revisión individual de respuestas. La columna del examen se
                  crea con peso inicial de 0% para que no cambie tus
                  ponderaciones actuales.
                </Text>
              </View>
            ) : null}

            {cargandoResultados ? (
              <View className="py-12">
                <ActivityIndicator size="large" color="#2563eb" />
                <Text className="mt-3 text-center text-sm text-slate-500 dark:text-slate-400">
                  Cargando resultados...
                </Text>
              </View>
            ) : resultados.length === 0 ? (
              <View className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 dark:border-slate-700 dark:bg-slate-900">
                <Text className="text-center font-semibold text-slate-600 dark:text-slate-300">
                  Todavía no hay exámenes revisados.
                </Text>
              </View>
            ) : (
              <View className="gap-3">
                {resultados.map((resultado) => {
                  const porcentaje =
                    resultado.total_preguntas > 0
                      ? Math.round(
                          (resultado.aciertos / resultado.total_preguntas) *
                            100,
                        )
                      : 0;

                  return (
                    <Pressable
                      key={resultado.id}
                      onPress={() => verResultadoGuardado(resultado)}
                      className="rounded-xl border border-slate-200 bg-white p-4 active:opacity-70 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <View className="flex-row items-center justify-between">
                        <View className="flex-1 pr-3">
                          <Text className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {resultado.alumno_nombre}
                          </Text>
                          <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {formatearFecha(resultado.fecha)}
                          </Text>
                        </View>
                        <View className="items-end">
                          <Text className="text-lg font-extrabold text-blue-700 dark:text-blue-300">
                            {resultado.aciertos}/{resultado.total_preguntas}
                          </Text>
                          <Text className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            {porcentaje}%
                          </Text>
                        </View>
                      </View>
                      <Text className="mt-2 text-xs font-bold text-blue-600 dark:text-blue-400">
                        Toca para ver las respuestas
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* Detalle de calificación */}
      <Modal
        visible={modalDetalleVisible}
        animationType="slide"
        onRequestClose={() => setModalDetalleVisible(false)}
      >
        <SafeAreaView
          edges={["top", "left", "right", "bottom"]}
          style={{ flex: 1, backgroundColor: colorFondo }}
        >
          <View className="flex-row items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
            <Pressable
              onPress={() => setModalDetalleVisible(false)}
              className="h-10 w-10 items-center justify-center rounded-full bg-blue-100 dark:bg-slate-800"
            >
              <FontAwesomeIcon
                icon={faArrowLeft}
                size={18}
                color={modoOscuro ? "#60a5fa" : "#2563eb"}
              />
            </Pressable>
            <Text className="flex-1 px-3 text-center text-base font-extrabold text-slate-900 dark:text-white">
              Revisión del examen
            </Text>
            <View className="h-10 w-10" />
          </View>

          {resultadoDetalle ? (
            <ScrollView
              contentContainerStyle={{ padding: 18, paddingBottom: 40 }}
            >
              <View className="items-center rounded-2xl bg-blue-600 px-5 py-6">
                <Text className="text-center text-sm font-semibold text-blue-100">
                  Resultado de
                </Text>
                <Text className="mt-1 text-center text-xl font-extrabold text-white">
                  {resultadoDetalle.alumnoNombre}
                </Text>
                <Text className="mt-4 text-5xl font-black text-white">
                  {resultadoDetalle.aciertos}/{resultadoDetalle.total}
                </Text>
                <Text className="mt-2 text-base font-bold text-blue-100">
                  {resultadoDetalle.porcentaje}% de aciertos
                </Text>
                <Text className="mt-2 text-xs text-blue-100">
                  {formatearFecha(resultadoDetalle.fecha)}
                </Text>
              </View>

              <View className="mt-5 flex-row gap-2">
                <View className="flex-1 rounded-xl bg-green-50 p-3 dark:bg-green-950/50">
                  <Text className="text-center text-xl font-extrabold text-green-700 dark:text-green-300">
                    {
                      resultadoDetalle.detalles.filter(
                        (detalle) => detalle.estado === "correcta",
                      ).length
                    }
                  </Text>
                  <Text className="mt-1 text-center text-xs font-bold text-green-700 dark:text-green-300">
                    Correctas
                  </Text>
                </View>
                <View className="flex-1 rounded-xl bg-red-50 p-3 dark:bg-red-950/50">
                  <Text className="text-center text-xl font-extrabold text-red-700 dark:text-red-300">
                    {
                      resultadoDetalle.detalles.filter(
                        (detalle) => detalle.estado === "incorrecta",
                      ).length
                    }
                  </Text>
                  <Text className="mt-1 text-center text-xs font-bold text-red-700 dark:text-red-300">
                    Incorrectas
                  </Text>
                </View>
                <View className="flex-1 rounded-xl bg-amber-50 p-3 dark:bg-amber-950/50">
                  <Text className="text-center text-xl font-extrabold text-amber-700 dark:text-amber-300">
                    {
                      resultadoDetalle.detalles.filter(
                        (detalle) =>
                          detalle.estado === "sin_respuesta" ||
                          detalle.estado === "multiple",
                      ).length
                    }
                  </Text>
                  <Text className="mt-1 text-center text-xs font-bold text-amber-700 dark:text-amber-300">
                    Sin validar
                  </Text>
                </View>
              </View>

              <Text className="mb-3 mt-7 text-lg font-extrabold text-slate-900 dark:text-white">
                Revisión por pregunta
              </Text>

              <View className="gap-3">
                {resultadoDetalle.detalles.map((detalle) => {
                  const correcta = detalle.estado === "correcta";
                  const incorrecta = detalle.estado === "incorrecta";
                  const estadoTexto = correcta
                    ? "Correcta"
                    : incorrecta
                      ? "Incorrecta"
                      : detalle.estado === "multiple"
                        ? "Marcaste varias opciones"
                        : "Sin respuesta";
                  const colorEstado = correcta
                    ? "text-green-700 dark:text-green-300"
                    : incorrecta
                      ? "text-red-700 dark:text-red-300"
                      : "text-amber-700 dark:text-amber-300";
                  const respuestaTexto =
                    detalle.respuesta === "MULTIPLE"
                      ? "Varias opciones"
                      : (detalle.respuesta ?? "Sin respuesta");

                  return (
                    <View
                      key={`resultado-${detalle.numero}`}
                      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <View className="flex-row items-start justify-between">
                        <Text className="flex-1 pr-3 text-sm font-bold text-slate-900 dark:text-white">
                          {detalle.numero}. {detalle.texto}
                        </Text>
                        <Text
                          className={`text-xs font-extrabold ${colorEstado}`}
                        >
                          {estadoTexto}
                        </Text>
                      </View>
                      <Text className="mt-3 text-xs text-slate-600 dark:text-slate-300">
                        Tu respuesta: {respuestaTexto}
                        {detalle.respuesta && detalle.respuesta !== "MULTIPLE"
                          ? `) ${detalle.opciones.find((opcion) => opcion.letra === detalle.respuesta)?.texto ?? ""}`
                          : ""}
                      </Text>
                      <Text className="mt-1 text-xs font-bold text-blue-700 dark:text-blue-300">
                        Respuesta correcta: {detalle.correcta}){" "}
                        {detalle.opciones.find(
                          (opcion) => opcion.letra === detalle.correcta,
                        )?.texto ?? ""}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          ) : null}
        </SafeAreaView>
      </Modal>
    </>
  );
}
