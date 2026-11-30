import {
  actualizarRegistroSalida,
  actualizarSolicitudEspera,
  asegurarEsquemaSalidas,
  eliminarPermisoSalida,
  eliminarRegistroSalida,
  eliminarSolicitudEspera,
  guardarPermisoSalida,
  obtenerFilaEspera,
  obtenerPermisosSalida,
  obtenerRegistrosSalidas,
  obtenerSalidaAbiertaAlumno,
  obtenerSalidasAbiertas,
  obtenerSolicitudEsperaAlumno,
  registrarEscaneoSalida,
  registrarRegresoSalida,
  type AlumnoSalida,
  type PermisoSalida,
  type RegistroSalida,
  type SolicitudEspera,
} from "@/lib/salidas";
import {
  faArrowLeft,
  faDoorOpen,
  faMoon,
  faSun,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";
import * as Print from "expo-print";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import * as Speech from "expo-speech";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import QRCode from "qrcode";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

type ParametrosSalidas = {
  id?: string | string[];
  nombreClase?: string | string[];
  escuela?: string | string[];
  grupo?: string | string[];
  descripcion?: string | string[];
};

type EtapaEscaneo = "alumno" | "permiso";
type FormatoExportacionQR = "pdf" | "imagen";

const formatearFechaHoraParaEditar = (valor: string | null) => {
  if (!valor) return "";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "";
  const dos = (numero: number) => String(numero).padStart(2, "0");
  return (
    `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())} ` +
    `${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`
  );
};

const convertirFechaHoraAISO = (valor: string): string | null => {
  if (!valor.trim()) return null;
  const normalizado = valor.trim().replace(" ", "T");
  const texto = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalizado)
    ? `${normalizado}:00`
    : normalizado;
  const fecha = new Date(texto);
  return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString();
};

const formatearFechaRegistro = (valor: string) => {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "Fecha no disponible";
  return fecha.toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
};

const formatearHoraRegistro = (valor: string | null) => {
  if (!valor) return "Pendiente";
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "No disponible";
  return fecha.toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
  });
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

type CodigoQRVisualProps = {
  value: string;
  size?: number;
};

function CodigoQRVisual({ value, size = 150 }: CodigoQRVisualProps) {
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

const normalizarNombreArchivoQR = (valor: string) => {
  const nombre = valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 45);

  return nombre || "clase";
};

const crearSvgCodigoQR = (valor: string, tamano = 145, x = 0, y = 0) => {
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
  permisos: PermisoSalida[],
  nombreClase: string,
  escuela: string,
  grupo: string,
) => {
  const filas: string[] = [];

  for (let indice = 0; indice < permisos.length; indice += 2) {
    const grupoPermisos = permisos.slice(indice, indice + 2);
    const celdas = grupoPermisos.map((permiso) => {
      return (
        '<td class="qr-cell"><div class="qr-card">' +
        '<div class="permission-name">' +
        escaparTextoQR(permiso.nombre) +
        "</div>" +
        '<div class="permission-description">' +
        escaparTextoQR(permiso.descripcion || "Permiso para salir del salón") +
        "</div>" +
        crearSvgCodigoQR(permiso.id, 145) +
        '<div class="permission-id">' +
        escaparTextoQR(permiso.id) +
        "</div></div></td>"
      );
    });

    while (celdas.length < 2) {
      celdas.push('<td class="qr-cell"></td>');
    }

    filas.push("<tr>" + celdas.join("") + "</tr>");
  }

  return (
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/>' +
    "<title>Códigos QR de permisos - " +
    escaparTextoQR(nombreClase) +
    "</title><style>" +
    "@page{size:A4;margin:12mm;}" +
    "body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:0;}" +
    "h1{font-size:23px;text-align:center;margin:0 0 5px;color:#1d4ed8;}" +
    ".subtitle{text-align:center;font-size:12px;color:#475569;margin:0 0 5px;}" +
    ".qr-table{width:100%;border-collapse:separate;border-spacing:9px;table-layout:fixed;}" +
    ".qr-cell{width:50%;vertical-align:top;text-align:center;}" +
    ".qr-card{border:1px solid #cbd5e1;border-radius:10px;padding:10px 6px;min-height:235px;text-align:center;page-break-inside:avoid;break-inside:avoid;}" +
    ".permission-name{font-size:14px;font-weight:700;min-height:20px;overflow-wrap:anywhere;}" +
    ".permission-description{font-size:10px;color:#475569;margin:4px 0 7px;min-height:24px;overflow-wrap:anywhere;}" +
    ".qr-card svg{display:block;width:145px;height:145px;margin:0 auto 5px;}" +
    ".permission-id{font-size:7px;color:#64748b;overflow-wrap:anywhere;}" +
    "tr{page-break-inside:avoid;break-inside:avoid;}" +
    "</style></head><body>" +
    "<h1>Dory Teacher</h1>" +
    '<p class="subtitle">' +
    escaparTextoQR(nombreClase) +
    " · Salidas · " +
    escaparTextoQR(escuela) +
    " · Grupo " +
    escaparTextoQR(grupo) +
    '</p><p class="subtitle">Códigos QR de permisos · ' +
    permisos.length +
    ' permisos</p><table class="qr-table"><tbody>' +
    filas.join("") +
    "</tbody></table></body></html>"
  );
};

const crearDocumentoSvgCodigosQR = (
  permisos: PermisoSalida[],
  nombreClase: string,
  escuela: string,
  grupo: string,
) => {
  const columnas = 2;
  const ancho = 900;
  const margen = 30;
  const anchoTarjeta = 400;
  const altoTarjeta = 260;
  const espacioHorizontal = 20;
  const espacioVertical = 18;
  const encabezado = 125;
  const filas = Math.ceil(permisos.length / columnas);
  const alto = encabezado + margen + filas * (altoTarjeta + espacioVertical);

  let contenido =
    `<rect x="0" y="0" width="${ancho}" height="${alto}" fill="#f8fafc"/>` +
    `<text x="${ancho / 2}" y="42" text-anchor="middle" ` +
    'font-family="Arial,sans-serif" font-size="28" font-weight="700" ' +
    'fill="#1d4ed8">Dory Teacher</text>' +
    `<text x="${ancho / 2}" y="72" text-anchor="middle" ` +
    'font-family="Arial,sans-serif" font-size="18" fill="#334155">' +
    escaparTextoQR(nombreClase) +
    " · Salidas · " +
    escaparTextoQR(escuela) +
    " · Grupo " +
    escaparTextoQR(grupo) +
    "</text>";

  permisos.forEach((permiso, indice) => {
    const columna = indice % columnas;
    const fila = Math.floor(indice / columnas);
    const x = margen + columna * (anchoTarjeta + espacioHorizontal);
    const y = encabezado + margen + fila * (altoTarjeta + espacioVertical);

    contenido +=
      `<rect x="${x}" y="${y}" width="${anchoTarjeta}" ` +
      `height="${altoTarjeta}" rx="14" fill="#ffffff" ` +
      'stroke="#cbd5e1" stroke-width="2"/>' +
      `<text x="${x + anchoTarjeta / 2}" y="${y + 28}" ` +
      'text-anchor="middle" font-family="Arial,sans-serif" ' +
      'font-size="18" font-weight="700" fill="#0f172a">' +
      escaparTextoQR(permiso.nombre) +
      "</text>" +
      `<text x="${x + anchoTarjeta / 2}" y="${y + 48}" ` +
      'text-anchor="middle" font-family="Arial,sans-serif" ' +
      'font-size="11" fill="#475569">' +
      escaparTextoQR(permiso.descripcion || "Permiso para salir del salón") +
      "</text>" +
      crearSvgCodigoQR(permiso.id, 155, x + 122, y + 58) +
      `<text x="${x + anchoTarjeta / 2}" y="${y + 235}" ` +
      'text-anchor="middle" font-family="Arial,sans-serif" ' +
      'font-size="9" fill="#64748b">' +
      escaparTextoQR(permiso.id) +
      "</text>";
  });

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" ` +
    `height="${alto}" viewBox="0 0 ${ancho} ${alto}">` +
    contenido +
    "</svg>"
  );
};

export default function PantallaSalidas() {
  const router = useRouter();
  const parametros = useLocalSearchParams<ParametrosSalidas>();
  const { colorScheme, toggleColorScheme } = useColorScheme();
  const [permisoCamara, solicitarPermisoCamara] = useCameraPermissions();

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
  const escuela = obtenerParametro(
    parametros.escuela,
    "Escuela no especificada",
  );
  const grupo = obtenerParametro(parametros.grupo, "Grupo no especificado");
  const descripcion = obtenerParametro(
    parametros.descripcion,
    "Sin descripción",
  );

  const modoOscuro = colorScheme === "dark";
  const colorTexto = modoOscuro ? "#ffffff" : "#0f172a";
  const colorSecundario = modoOscuro ? "#cbd5e1" : "#64748b";
  const colorBorde = modoOscuro ? "#334155" : "#dbeafe";
  const colorFondo = modoOscuro ? "#0f172a" : "#ffffff";

  const [permisos, setPermisos] = useState<PermisoSalida[]>([]);
  const [cargandoPermisos, setCargandoPermisos] = useState(true);
  const [registros, setRegistros] = useState<RegistroSalida[]>([]);
  const [filaEspera, setFilaEspera] = useState<SolicitudEspera[]>([]);
  const [cargandoRegistros, setCargandoRegistros] = useState(true);
  const [mostrarModalRegistro, setMostrarModalRegistro] = useState(false);
  const [registroEditando, setRegistroEditando] =
    useState<RegistroSalida | null>(null);
  const [nombreAlumnoRegistro, setNombreAlumnoRegistro] = useState("");
  const [nombrePermisoRegistro, setNombrePermisoRegistro] = useState("");
  const [fechaSalidaRegistro, setFechaSalidaRegistro] = useState("");
  const [fechaRegresoRegistro, setFechaRegresoRegistro] = useState("");
  const [guardandoRegistro, setGuardandoRegistro] = useState(false);
  const [mostrarModalPermiso, setMostrarModalPermiso] = useState(false);
  const [permisoEditando, setPermisoEditando] = useState<PermisoSalida | null>(
    null,
  );
  const [nombrePermiso, setNombrePermiso] = useState("");
  const [descripcionPermiso, setDescripcionPermiso] = useState("");
  const [guardandoPermiso, setGuardandoPermiso] = useState(false);

  const [mostrarModalSolicitudEspera, setMostrarModalSolicitudEspera] =
    useState(false);
  const [solicitudEditando, setSolicitudEditando] =
    useState<SolicitudEspera | null>(null);
  const [nombreAlumnoEspera, setNombreAlumnoEspera] = useState("");
  const [permisoEsperaId, setPermisoEsperaId] = useState("");
  const [guardandoSolicitudEspera, setGuardandoSolicitudEspera] =
    useState(false);

  const [mostrarModalQR, setMostrarModalQR] = useState(false);
  const [permisosModalQR, setPermisosModalQR] = useState<PermisoSalida[]>([]);
  const [modoTodosQR, setModoTodosQR] = useState(false);
  const [exportandoQR, setExportandoQR] = useState(false);

  const [mostrarEscaner, setMostrarEscaner] = useState(false);
  const [etapaEscaneo, setEtapaEscaneo] = useState<EtapaEscaneo>("alumno");
  const [alumnoEscaneado, setAlumnoEscaneado] = useState<AlumnoSalida | null>(
    null,
  );
  const [procesando, setProcesando] = useState(false);
  const [mensajeEscaneo, setMensajeEscaneo] = useState(
    "Primero escanea el código QR del alumno. Después escanea el código QR del permiso.",
  );

  const procesandoRef = useRef(false);
  const inicioAutomaticoRef = useRef(false);
  const temporizadorEscaneoRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const alumnosFuera = registros.filter(
    (registro) => registro.fecha_regreso === null,
  );

  const cargarPermisos = useCallback(async () => {
    if (!idClase) {
      setCargandoPermisos(false);
      return;
    }

    try {
      const permisosGuardados = await obtenerPermisosSalida(idClase);
      setPermisos(permisosGuardados);
    } catch (error) {
      console.error("Error al cargar los permisos de salida:", error);
      Alert.alert(
        "Error",
        "No fue posible cargar los permisos para salir del salón.",
      );
    } finally {
      setCargandoPermisos(false);
    }
  }, [idClase]);

  const cargarHistorial = useCallback(async () => {
    if (!idClase) {
      setCargandoRegistros(false);
      return;
    }
    try {
      const [registrosGuardados, filaGuardada] = await Promise.all([
        obtenerRegistrosSalidas(idClase),
        obtenerFilaEspera(idClase),
      ]);
      setRegistros(registrosGuardados);
      setFilaEspera(filaGuardada);
    } catch (error) {
      console.error("Error al cargar el historial de salidas:", error);
      Alert.alert("Error", "No fue posible cargar el historial de salidas.");
    } finally {
      setCargandoRegistros(false);
    }
  }, [idClase]);

  useEffect(() => {
    void cargarPermisos();
    void cargarHistorial();
  }, [cargarPermisos, cargarHistorial]);

  const reproducirResultado = useCallback((correcto: boolean) => {
    void Haptics.notificationAsync(
      correcto
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Error,
    ).catch(() => undefined);

    const mensaje = correcto ? "Correcto" : "Incorrecto";

    void Speech.stop()
      .then(() => {
        Speech.speak(mensaje, {
          language: "es-MX",
          rate: 1,
          pitch: correcto ? 1.15 : 0.85,
        });
      })
      .catch(() => {
        Speech.speak(mensaje, {
          language: "es-MX",
        });
      });
  }, []);

  const reproducirAvisoEspera = useCallback(() => {
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Error,
    ).catch(() => undefined);
    void Speech.stop()
      .then(() => {
        Speech.speak(
          "No puedes salir del salón porque otro alumno salió, espera tu turno.",
          { language: "es-MX", rate: 0.95, pitch: 0.9 },
        );
      })
      .catch(() => undefined);
  }, []);

  const abrirEscaner = useCallback(async () => {
    if (!idClase) {
      Alert.alert("Error", "No se encontró el identificador de la clase.");
      return;
    }

    if (permisos.length === 0) {
      Alert.alert(
        "Primero crea un permiso",
        "Agrega al menos un permiso para salir del salón antes de iniciar el escáner.",
      );
      return;
    }

    try {
      const permiso =
        permisoCamara?.granted === true
          ? permisoCamara
          : await solicitarPermisoCamara();

      if (!permiso.granted) {
        Alert.alert(
          "Permiso de cámara",
          "Debes permitir el acceso a la cámara para escanear los códigos QR.",
        );
        return;
      }

      if (temporizadorEscaneoRef.current) {
        clearTimeout(temporizadorEscaneoRef.current);
        temporizadorEscaneoRef.current = null;
      }

      procesandoRef.current = false;
      setProcesando(false);
      setEtapaEscaneo("alumno");
      setAlumnoEscaneado(null);
      setMensajeEscaneo(
        "Para salir, escanea primero el QR del alumno y después el QR del permiso. Para registrar su regreso, basta con escanear nuevamente el QR del alumno.",
      );
      setMostrarEscaner(true);
    } catch (error) {
      console.error("Error al solicitar permiso de cámara:", error);
      Alert.alert("Error", "No fue posible activar la cámara.");
    }
  }, [idClase, permisoCamara, permisos.length, solicitarPermisoCamara]);

  useEffect(() => {
    if (cargandoPermisos || inicioAutomaticoRef.current) {
      return;
    }

    inicioAutomaticoRef.current = true;

    if (permisos.length === 0) {
      Alert.alert(
        "Sin permisos registrados",
        "Primero agrega un permiso para salir del salón. Después podrás escanear los códigos QR.",
      );
      return;
    }

    void abrirEscaner();
  }, [abrirEscaner, cargandoPermisos, permisos.length]);

  const cerrarEscaner = () => {
    if (temporizadorEscaneoRef.current) {
      clearTimeout(temporizadorEscaneoRef.current);
      temporizadorEscaneoRef.current = null;
    }

    procesandoRef.current = false;
    setProcesando(false);
    setMostrarEscaner(false);
    setEtapaEscaneo("alumno");
    setAlumnoEscaneado(null);
    void Speech.stop();
  };

  const procesarCodigoQR = useCallback(
    async (contenido: string) => {
      if (procesandoRef.current || !mostrarEscaner) {
        return;
      }

      procesandoRef.current = true;
      setProcesando(true);
      setMensajeEscaneo("");

      try {
        const idQR = contenido.trim().toLowerCase();

        if (!UUID_REGEX.test(idQR)) {
          reproducirResultado(false);
          setMensajeEscaneo(
            etapaEscaneo === "alumno"
              ? "Código incorrecto. Primero debes escanear el QR de un alumno válido de esta clase."
              : "Código incorrecto. Ahora debes escanear el QR de un permiso válido de esta clase.",
          );
          return;
        }

        const db = await asegurarEsquemaSalidas();

        if (etapaEscaneo === "alumno") {
          const alumno = await db.getFirstAsync<AlumnoSalida>(
            `
              SELECT id, nombre, clase, posicion
              FROM alumnos
              WHERE id = ?
                AND clase = ?
              LIMIT 1;
            `,
            [idQR, idClase],
          );

          if (!alumno) {
            reproducirResultado(false);
            setMensajeEscaneo(
              "Alumno no encontrado. El código QR no pertenece a un alumno de esta clase.",
            );
            return;
          }

          // Si el alumno ya está fuera, escanear solamente su QR registra el regreso.
          const salidaAbierta = await obtenerSalidaAbiertaAlumno(
            idClase,
            alumno.id,
          );
          if (salidaAbierta) {
            const resultadoRegreso = await registrarRegresoSalida({
              idClase,
              idAlumno: alumno.id,
            });

            if (resultadoRegreso) {
              reproducirResultado(true);
              let mensaje = `Regreso registrado: ${alumno.nombre}.`;
              if (resultadoRegreso.siguiente) {
                mensaje += ` Siguiente en la fila de espera: ${resultadoRegreso.siguiente.alumno_nombre}.`;
                mensaje += resultadoRegreso.puedeSalirSiguiente
                  ? " Ya puede acercarse para escanear su código QR y el permiso."
                  : " Debe esperar a que haya espacio para salir.";
              } else {
                mensaje += " No hay alumnos en la fila de espera.";
              }
              setAlumnoEscaneado(null);
              setEtapaEscaneo("alumno");
              setMensajeEscaneo(mensaje);
              void cargarHistorial();
              return;
            }
          }

          const [solicitudEspera, alumnosActualmenteFuera] = await Promise.all([
            obtenerSolicitudEsperaAlumno(idClase, alumno.id),
            obtenerSalidasAbiertas(idClase),
          ]);

          const nombresAlumnosFuera = alumnosActualmenteFuera
            .map((registro) => registro.alumno_nombre)
            .join(", ");

          reproducirResultado(true);
          setAlumnoEscaneado(alumno);
          setEtapaEscaneo("permiso");

          if (solicitudEspera) {
            setMensajeEscaneo(
              `Alumno identificado: ${alumno.nombre}. Ya está en la fila de espera, posición ${solicitudEspera.posicion}. ${
                nombresAlumnosFuera
                  ? `Actualmente fuera del salón: ${nombresAlumnosFuera}. `
                  : ""
              }Escanea el permiso para comprobar si ya puede salir.`,
            );
          } else if (alumnosActualmenteFuera.length > 0) {
            setMensajeEscaneo(
              `${
                alumnosActualmenteFuera.length === 1
                  ? "Otro alumno ya salió del salón"
                  : "Otros alumnos ya salieron del salón"
              }: ${nombresAlumnosFuera}. ${alumno.nombre}, espera tu turno. Escanea el QR del permiso para registrar tu solicitud y comprobar si existe un lugar disponible.`,
            );
          } else {
            setMensajeEscaneo(
              `Alumno identificado: ${alumno.nombre}. No hay alumnos fuera del salón. Ahora escanea el código QR del permiso para registrar la salida.`,
            );
          }
          return;
        }

        if (!alumnoEscaneado) {
          setEtapaEscaneo("alumno");
          setMensajeEscaneo("Primero escanea el código QR del alumno.");
          return;
        }

        const permiso = await db.getFirstAsync<PermisoSalida>(
          `
            SELECT
              p.id,
              p.clase_id,
              p.nombre,
              p.descripcion,
              p.created_at,
              p.updated_at,
              p.activo,
              p.es_urgencia
            FROM permisos_salida AS p
            WHERE p.id = ?
              AND p.clase_id = ?
              AND p.activo = 1
            LIMIT 1;
          `,
          [idQR, idClase],
        );

        if (!permiso) {
          reproducirResultado(false);
          setMensajeEscaneo(
            "Permiso no encontrado. Escanea el código QR de un permiso creado para esta clase.",
          );
          return;
        }

        const resultado = await registrarEscaneoSalida({
          idClase,
          idAlumno: alumnoEscaneado.id,
          nombreAlumno: alumnoEscaneado.nombre,
          idPermiso: permiso.id,
          nombrePermiso: permiso.nombre,
        });

        if (resultado.tipo === "espera") {
          reproducirAvisoEspera();
          const alumnosActualmenteFuera = await obtenerSalidasAbiertas(idClase);
          const nombresAlumnosFuera = alumnosActualmenteFuera
            .map((registro) => registro.alumno_nombre)
            .join(", ");

          setMensajeEscaneo(
            `No puedes salir todavía. ${
              nombresAlumnosFuera
                ? `Actualmente fuera del salón: ${nombresAlumnosFuera}. `
                : "Hay otro alumno que tiene el turno de salida. "
            }Espera tu turno. Tu posición en la fila es ${resultado.posicion}.`,
          );
        } else if (resultado.tipo === "ya_fuera") {
          reproducirResultado(false);
          setMensajeEscaneo(
            `${alumnoEscaneado.nombre} ya tiene una salida registrada. Escanea su código QR para registrar su regreso.`,
          );
        } else {
          reproducirResultado(true);
          setMensajeEscaneo(
            resultado.limite === 2
              ? `Salida de urgencia registrada: ${alumnoEscaneado.nombre} · ${permiso.nombre}. Con este permiso pueden estar fuera hasta dos alumnos.`
              : `Salida registrada: ${alumnoEscaneado.nombre} · ${permiso.nombre}. Para registrar su regreso, escanea solamente el QR del alumno.`,
          );
        }

        void cargarHistorial();
        setAlumnoEscaneado(null);
        setEtapaEscaneo("alumno");
      } catch (error) {
        console.error("Error al procesar el código QR de salida:", error);
        reproducirResultado(false);
        setMensajeEscaneo(
          "No fue posible validar o guardar el escaneo. Inténtalo nuevamente.",
        );
      } finally {
        if (temporizadorEscaneoRef.current) {
          clearTimeout(temporizadorEscaneoRef.current);
        }

        temporizadorEscaneoRef.current = setTimeout(() => {
          procesandoRef.current = false;
          setProcesando(false);
          temporizadorEscaneoRef.current = null;
        }, 1000);
      }
    },
    [
      alumnoEscaneado,
      etapaEscaneo,
      idClase,
      mostrarEscaner,
      reproducirAvisoEspera,
      reproducirResultado,
      cargarHistorial,
    ],
  );

  const abrirNuevoPermiso = () => {
    setPermisoEditando(null);
    setNombrePermiso("");
    setDescripcionPermiso("");
    setMostrarModalPermiso(true);
  };

  const abrirEdicionPermiso = (permiso: PermisoSalida) => {
    setPermisoEditando(permiso);
    setNombrePermiso(permiso.nombre);
    setDescripcionPermiso(permiso.descripcion ?? "");
    setMostrarModalPermiso(true);
  };

  const cerrarModalPermiso = () => {
    if (guardandoPermiso) {
      return;
    }

    setMostrarModalPermiso(false);
    setPermisoEditando(null);
    setNombrePermiso("");
    setDescripcionPermiso("");
  };

  const guardarPermiso = async () => {
    const nombre = nombrePermiso.trim();
    const descripcionLimpia = descripcionPermiso.trim();

    if (!nombre) {
      Alert.alert("Falta el nombre", "Escribe el nombre del permiso.");
      return;
    }

    if (!idClase) {
      Alert.alert("Error", "No se encontró la clase actual.");
      return;
    }

    setGuardandoPermiso(true);

    try {
      await guardarPermisoSalida(
        idClase,
        permisoEditando?.id ?? null,
        nombre,
        descripcionLimpia,
      );

      await cargarPermisos();
      setMostrarModalPermiso(false);
      setPermisoEditando(null);
      setNombrePermiso("");
      setDescripcionPermiso("");
    } catch (error) {
      console.error("Error al guardar el permiso:", error);
      Alert.alert("Error", "No fue posible guardar el permiso.");
    } finally {
      setGuardandoPermiso(false);
    }
  };

  const confirmarEliminarPermiso = (permiso: PermisoSalida) => {
    Alert.alert(
      "Eliminar permiso",
      `¿Deseas eliminar el permiso "${permiso.nombre}"? Se ocultará de la lista y se conservarán los registros históricos.`,
      [
        {
          text: "Cancelar",
          style: "cancel",
        },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                await eliminarPermisoSalida(idClase, permiso.id);
                await cargarPermisos();
              } catch (error) {
                console.error("Error al eliminar el permiso:", error);
                Alert.alert("Error", "No fue posible eliminar el permiso.");
              }
            })();
          },
        },
      ],
    );
  };

  const abrirEdicionSolicitudEspera = (solicitud: SolicitudEspera) => {
    setSolicitudEditando(solicitud);
    setNombreAlumnoEspera(solicitud.alumno_nombre);
    const permisoActual = permisos.find(
      (permiso) => permiso.id === solicitud.permiso_id,
    );
    setPermisoEsperaId(permisoActual?.id ?? permisos[0]?.id ?? "");
    setMostrarModalSolicitudEspera(true);
  };

  const cerrarModalSolicitudEspera = () => {
    if (guardandoSolicitudEspera) {
      return;
    }

    setMostrarModalSolicitudEspera(false);
    setSolicitudEditando(null);
    setNombreAlumnoEspera("");
    setPermisoEsperaId("");
  };

  const guardarCambiosSolicitudEspera = async () => {
    if (!solicitudEditando) {
      return;
    }

    const nombre = nombreAlumnoEspera.trim();
    const permisoSeleccionado = permisos.find(
      (permiso) => permiso.id === permisoEsperaId,
    );

    if (!nombre) {
      Alert.alert("Falta el nombre", "Escribe el nombre del alumno.");
      return;
    }

    if (!permisoSeleccionado) {
      Alert.alert(
        "Falta el permiso",
        "Selecciona un permiso activo para esta solicitud.",
      );
      return;
    }

    setGuardandoSolicitudEspera(true);

    try {
      await actualizarSolicitudEspera(idClase, solicitudEditando.id, {
        alumnoNombre: nombre,
        permisoId: permisoSeleccionado.id,
        permisoNombre: permisoSeleccionado.nombre,
      });

      await cargarHistorial();
      setMostrarModalSolicitudEspera(false);
      setSolicitudEditando(null);
      setNombreAlumnoEspera("");
      setPermisoEsperaId("");
    } catch (error) {
      console.error("Error al editar la solicitud de espera:", error);
      Alert.alert("Error", "No fue posible actualizar al alumno en la fila.");
    } finally {
      setGuardandoSolicitudEspera(false);
    }
  };

  const confirmarEliminarSolicitudEspera = (solicitud: SolicitudEspera) => {
    Alert.alert(
      "Eliminar de la fila de espera",
      `¿Deseas quitar a ${solicitud.alumno_nombre} de la fila de espera?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                await eliminarSolicitudEspera(idClase, solicitud.id);
                await cargarHistorial();
              } catch (error) {
                console.error(
                  "Error al eliminar la solicitud de espera:",
                  error,
                );
                Alert.alert(
                  "Error",
                  "No fue posible eliminar al alumno de la fila de espera.",
                );
              }
            })();
          },
        },
      ],
    );
  };

  const abrirEdicionRegistro = (registro: RegistroSalida) => {
    setRegistroEditando(registro);
    setNombreAlumnoRegistro(registro.alumno_nombre);
    setNombrePermisoRegistro(registro.permiso_nombre);
    setFechaSalidaRegistro(formatearFechaHoraParaEditar(registro.fecha_salida));
    setFechaRegresoRegistro(
      formatearFechaHoraParaEditar(registro.fecha_regreso),
    );
    setMostrarModalRegistro(true);
  };

  const cerrarModalRegistro = () => {
    if (guardandoRegistro) return;
    setMostrarModalRegistro(false);
    setRegistroEditando(null);
    setNombreAlumnoRegistro("");
    setNombrePermisoRegistro("");
    setFechaSalidaRegistro("");
    setFechaRegresoRegistro("");
  };

  const guardarCambiosRegistro = async () => {
    if (!registroEditando) return;
    const nombreAlumno = nombreAlumnoRegistro.trim();
    const nombrePermiso = nombrePermisoRegistro.trim();
    const fechaSalida = convertirFechaHoraAISO(fechaSalidaRegistro);
    const fechaRegreso = fechaRegresoRegistro.trim()
      ? convertirFechaHoraAISO(fechaRegresoRegistro)
      : null;

    if (!nombreAlumno || !nombrePermiso) {
      Alert.alert("Faltan datos", "Escribe el nombre del alumno y el permiso.");
      return;
    }
    if (!fechaSalida) {
      Alert.alert(
        "Fecha incorrecta",
        "La hora de salida debe tener el formato AAAA-MM-DD HH:mm.",
      );
      return;
    }
    if (fechaRegresoRegistro.trim() && !fechaRegreso) {
      Alert.alert(
        "Fecha incorrecta",
        "La hora de entrada debe tener el formato AAAA-MM-DD HH:mm o dejarse vacía si aún no regresa.",
      );
      return;
    }
    if (
      fechaRegreso &&
      new Date(fechaRegreso).getTime() < new Date(fechaSalida).getTime()
    ) {
      Alert.alert(
        "Fechas incorrectas",
        "La hora de entrada no puede ser anterior a la hora de salida.",
      );
      return;
    }

    setGuardandoRegistro(true);
    try {
      await actualizarRegistroSalida(idClase, registroEditando.id, {
        alumnoNombre: nombreAlumno,
        permisoNombre: nombrePermiso,
        fechaSalida,
        fechaRegreso,
      });
      await cargarHistorial();
      setMostrarModalRegistro(false);
      setRegistroEditando(null);
    } catch (error) {
      console.error("Error al editar el registro de salida:", error);
      Alert.alert("Error", "No fue posible actualizar el registro.");
    } finally {
      setGuardandoRegistro(false);
    }
  };

  const confirmarEliminarRegistro = (registro: RegistroSalida) => {
    Alert.alert(
      "Eliminar registro",
      `¿Deseas eliminar el registro de salida de ${registro.alumno_nombre}?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                await eliminarRegistroSalida(idClase, registro.id);
                await cargarHistorial();
              } catch (error) {
                console.error(
                  "Error al eliminar el registro de salida:",
                  error,
                );
                Alert.alert("Error", "No fue posible eliminar el registro.");
              }
            })();
          },
        },
      ],
    );
  };

  const abrirCodigoQRPermiso = (permiso: PermisoSalida) => {
    setPermisosModalQR([permiso]);
    setModoTodosQR(false);
    setMostrarModalQR(true);
  };

  const abrirTodosLosCodigosQR = () => {
    if (permisos.length === 0) {
      Alert.alert(
        "No hay permisos",
        "Primero crea al menos un permiso para generar sus códigos QR.",
      );
      return;
    }

    setPermisosModalQR(permisos);
    setModoTodosQR(true);
    setMostrarModalQR(true);
  };

  const cerrarModalQR = () => {
    if (exportandoQR) {
      return;
    }

    setMostrarModalQR(false);
    setPermisosModalQR([]);
    setModoTodosQR(false);
  };

  const exportarCodigosQR = async (formato: FormatoExportacionQR) => {
    if (exportandoQR || permisosModalQR.length === 0) {
      return;
    }

    setExportandoQR(true);

    try {
      const disponible = await Sharing.isAvailableAsync();

      if (!disponible) {
        throw new Error(
          "La función para compartir archivos no está disponible.",
        );
      }

      const nombreBase =
        "codigos_qr_permisos_" +
        normalizarNombreArchivoQR(nombreClase) +
        "_" +
        permisosModalQR.length;

      if (formato === "pdf") {
        const html = crearHtmlCodigosQR(
          permisosModalQR,
          nombreClase,
          escuela,
          grupo,
        );
        const archivoPDF = await Print.printToFileAsync({
          html,
          width: 595,
          height: 842,
        });

        await Sharing.shareAsync(archivoPDF.uri, {
          mimeType: "application/pdf",
          dialogTitle: modoTodosQR
            ? "Compartir todos los códigos QR en PDF"
            : "Compartir código QR en PDF",
        });
        return;
      }

      const directorio =
        FileSystem.cacheDirectory ?? FileSystem.documentDirectory;

      if (!directorio) {
        throw new Error("No se encontró una carpeta para guardar el archivo.");
      }

      const svg = crearDocumentoSvgCodigosQR(
        permisosModalQR,
        nombreClase,
        escuela,
        grupo,
      );
      const rutaArchivo = directorio + nombreBase + ".svg";

      await FileSystem.writeAsStringAsync(rutaArchivo, svg, {
        encoding: "utf8",
      });

      await Sharing.shareAsync(rutaArchivo, {
        mimeType: "image/svg+xml",
        dialogTitle: modoTodosQR
          ? "Compartir todos los códigos QR como imagen"
          : "Compartir código QR como imagen",
      });
    } catch (error) {
      console.error("Error al exportar los códigos QR de permisos:", error);
      Alert.alert(
        "Error al exportar",
        "No fue posible generar o compartir el archivo. Inténtalo nuevamente.",
      );
    } finally {
      setExportandoQR(false);
    }
  };

  useEffect(() => {
    return () => {
      if (temporizadorEscaneoRef.current) {
        clearTimeout(temporizadorEscaneoRef.current);
      }
      void Speech.stop();
    };
  }, []);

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

        <ScrollView
          className="flex-1"
          contentContainerStyle={{ flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-1 px-5 pb-8 pt-2">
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
              <Text className="mt-3 text-center text-2xl font-extrabold text-blue-600 dark:text-blue-400">
                Salidas
              </Text>
            </View>

            <View className="mt-5 rounded-2xl border border-blue-100 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
              <View>
                <Text className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                  Escuela
                </Text>
                <Text className="mt-1 text-base text-black dark:text-slate-200">
                  {escuela}
                </Text>
              </View>

              <View className="mt-4">
                <Text className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                  Grupo
                </Text>
                <Text className="mt-1 text-base text-black dark:text-slate-200">
                  {grupo}
                </Text>
              </View>

              <View className="mt-4">
                <Text className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                  Descripción
                </Text>
                <Text className="mt-1 text-base leading-6 text-black dark:text-slate-200">
                  {descripcion}
                </Text>
              </View>
            </View>

            <Pressable
              onPress={abrirNuevoPermiso}
              accessibilityRole="button"
              className="mt-5 min-h-14 w-full flex-row items-center justify-center rounded-xl bg-blue-600 px-4 py-4 active:opacity-70 dark:bg-blue-500"
            >
              <Text className="text-center text-base font-bold text-white">
                + Agregar permiso para salir del salón
              </Text>
            </Pressable>

            <Pressable
              onPress={() => void abrirEscaner()}
              accessibilityRole="button"
              className="mt-3 min-h-12 w-full flex-row items-center justify-center rounded-xl bg-emerald-600 px-4 py-3 active:opacity-70"
            >
              <FontAwesomeIcon icon={faDoorOpen} size={18} color="#ffffff" />
              <Text className="ml-2 text-base font-bold text-white">
                Escanear salidas
              </Text>
            </Pressable>

            <Pressable
              onPress={abrirTodosLosCodigosQR}
              accessibilityRole="button"
              disabled={permisos.length === 0}
              className="mt-3 min-h-12 w-full items-center justify-center rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 active:opacity-70 dark:border-blue-800 dark:bg-blue-950"
              style={{ opacity: permisos.length === 0 ? 0.5 : 1 }}
            >
              <Text className="text-center text-sm font-bold text-blue-700 dark:text-blue-200">
                Exportar todos los códigos QR de los permisos
              </Text>
            </Pressable>

            <View className="mt-7">
              <Text className="text-lg font-extrabold text-black dark:text-white">
                Permisos para salir del salón
              </Text>
              <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Los códigos QR contienen el UUID único de cada permiso.
              </Text>
            </View>

            {cargandoPermisos ? (
              <View className="py-8">
                <ActivityIndicator color="#2563eb" size="large" />
              </View>
            ) : permisos.length === 0 ? (
              <View className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 dark:border-slate-700 dark:bg-slate-800">
                <Text className="text-center text-sm font-semibold text-slate-600 dark:text-slate-300">
                  Todavía no hay permisos para esta clase.
                </Text>
                <Text className="mt-2 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">
                  Presiona “Agregar permiso para salir del salón” para crear el
                  primero.
                </Text>
              </View>
            ) : (
              <View className="mt-3 gap-3">
                {permisos.map((permiso) => (
                  <View
                    key={permiso.id}
                    className="rounded-2xl border border-blue-100 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    <Text className="text-base font-extrabold text-slate-900 dark:text-white">
                      {permiso.nombre}
                    </Text>
                    <Text className="mt-1 text-sm leading-5 text-slate-600 dark:text-slate-300">
                      {permiso.descripcion || "Sin descripción"}
                    </Text>
                    {permiso.es_urgencia === 1 ? (
                      <Text className="mt-2 text-xs font-extrabold text-amber-600 dark:text-amber-300">
                        PERMISO PRECARGADO · HASTA 2 ALUMNOS FUERA
                      </Text>
                    ) : null}
                    <Text
                      selectable
                      className="mt-2 text-[10px] text-slate-400 dark:text-slate-500"
                    >
                      UUID: {permiso.id}
                    </Text>

                    <View className="mt-4 flex-row flex-wrap gap-2">
                      {permiso.es_urgencia !== 1 ? (
                        <Pressable
                          onPress={() => abrirEdicionPermiso(permiso)}
                          accessibilityRole="button"
                          className="min-h-10 flex-1 items-center justify-center rounded-lg bg-blue-600 px-3 py-2 active:opacity-70"
                        >
                          <Text className="text-xs font-bold text-white">
                            Editar
                          </Text>
                        </Pressable>
                      ) : null}
                      {permiso.es_urgencia !== 1 ? (
                        <Pressable
                          onPress={() => confirmarEliminarPermiso(permiso)}
                          accessibilityRole="button"
                          className="min-h-10 flex-1 items-center justify-center rounded-lg bg-red-600 px-3 py-2 active:opacity-70"
                        >
                          <Text className="text-xs font-bold text-white">
                            Eliminar
                          </Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        onPress={() => abrirCodigoQRPermiso(permiso)}
                        accessibilityRole="button"
                        className="min-h-10 flex-1 items-center justify-center rounded-lg bg-emerald-600 px-3 py-2 active:opacity-70"
                      >
                        <Text className="text-xs font-bold text-white">
                          Código QR
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            )}

            <View className="mt-8">
              <Text className="text-lg font-extrabold text-black dark:text-white">
                Alumnos fuera del salón
              </Text>
              <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Esta lista se conserva al cerrar la pantalla o la aplicación.
              </Text>

              {cargandoRegistros ? (
                <ActivityIndicator
                  color="#2563eb"
                  size="small"
                  style={{ marginTop: 16 }}
                />
              ) : alumnosFuera.length === 0 ? (
                <View className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
                  <Text className="text-center text-sm text-slate-500 dark:text-slate-400">
                    No hay alumnos fuera del salón en este momento.
                  </Text>
                </View>
              ) : (
                <View className="mt-3 gap-2">
                  {alumnosFuera
                    .slice()
                    .sort(
                      (a, b) =>
                        new Date(a.fecha_salida).getTime() -
                        new Date(b.fecha_salida).getTime(),
                    )
                    .map((registro) => (
                      <View
                        key={registro.id}
                        className="rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950"
                      >
                        <View className="flex-row items-center justify-between">
                          <Text className="flex-1 text-sm font-extrabold text-red-900 dark:text-red-100">
                            {registro.alumno_nombre}
                          </Text>
                          <Text className="ml-2 rounded-full bg-red-200 px-2 py-1 text-[10px] font-extrabold text-red-800 dark:bg-red-900 dark:text-red-100">
                            FUERA
                          </Text>
                        </View>
                        <Text className="mt-1 text-xs text-red-800 dark:text-red-200">
                          Permiso: {registro.permiso_nombre}
                        </Text>
                        <Text className="mt-1 text-xs text-red-700 dark:text-red-300">
                          Salió: {formatearHoraRegistro(registro.fecha_salida)}
                        </Text>
                      </View>
                    ))}
                </View>
              )}
            </View>

            <View className="mt-8">
              <Text className="text-lg font-extrabold text-black dark:text-white">
                Fila de espera
              </Text>
              <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Los alumnos aparecen en el orden en que solicitaron salir.
              </Text>
              {!cargandoRegistros && filaEspera.length > 0 ? (
                <View className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950">
                  <Text className="text-xs font-extrabold text-emerald-800 dark:text-emerald-200">
                    SIGUIENTE EN TURNO
                  </Text>
                  <Text className="mt-1 text-base font-extrabold text-emerald-950 dark:text-emerald-100">
                    {filaEspera[0].alumno_nombre}
                  </Text>
                  <Text className="mt-1 text-xs text-emerald-800 dark:text-emerald-200">
                    Permiso: {filaEspera[0].permiso_nombre}
                  </Text>
                </View>
              ) : null}
              {cargandoRegistros ? (
                <ActivityIndicator
                  color="#2563eb"
                  size="small"
                  style={{ marginTop: 16 }}
                />
              ) : filaEspera.length === 0 ? (
                <View className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
                  <Text className="text-center text-sm text-slate-500 dark:text-slate-400">
                    No hay alumnos esperando.
                  </Text>
                </View>
              ) : (
                <View className="mt-3 gap-2">
                  {filaEspera.map((solicitud, indice) => (
                    <View
                      key={solicitud.id}
                      className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950"
                    >
                      <Text className="text-sm font-extrabold text-amber-900 dark:text-amber-100">
                        {indice + 1}. {solicitud.alumno_nombre}
                      </Text>
                      <Text className="mt-1 text-xs text-amber-800 dark:text-amber-200">
                        Permiso: {solicitud.permiso_nombre}
                        {solicitud.es_urgencia === 1 ? " · Urgencia" : ""}
                      </Text>
                      <Text className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                        Solicitud:{" "}
                        {formatearFechaRegistro(solicitud.fecha_solicitud)} ·{" "}
                        {formatearHoraRegistro(solicitud.fecha_solicitud)}
                      </Text>
                      <View className="mt-3 flex-row gap-2">
                        <Pressable
                          onPress={() => abrirEdicionSolicitudEspera(solicitud)}
                          accessibilityRole="button"
                          className="min-h-9 flex-1 items-center justify-center rounded-lg bg-blue-600 px-3 py-2 active:opacity-70"
                        >
                          <Text className="text-xs font-bold text-white">
                            Editar
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            confirmarEliminarSolicitudEspera(solicitud)
                          }
                          accessibilityRole="button"
                          className="min-h-9 flex-1 items-center justify-center rounded-lg bg-red-600 px-3 py-2 active:opacity-70"
                        >
                          <Text className="text-xs font-bold text-white">
                            Eliminar
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            <View className="mt-8">
              <Text className="text-lg font-extrabold text-black dark:text-white">
                Registro de salidas
              </Text>
              <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Historial ordenado por fecha, mes y día.
              </Text>
              {cargandoRegistros ? (
                <ActivityIndicator
                  color="#2563eb"
                  size="large"
                  style={{ marginTop: 18 }}
                />
              ) : registros.length === 0 ? (
                <View className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
                  <Text className="text-center text-sm text-slate-500 dark:text-slate-400">
                    Todavía no hay alumnos registrados en las salidas.
                  </Text>
                </View>
              ) : (
                <View className="mt-3 gap-3">
                  {registros.map((registro, indice) => (
                    <View
                      key={registro.id}
                      className="rounded-2xl border border-blue-100 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-extrabold text-blue-700 dark:text-blue-300">
                          NP: {indice + 1}
                        </Text>
                        <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {formatearFechaRegistro(registro.fecha_salida)}
                        </Text>
                      </View>
                      <Text className="mt-2 text-base font-extrabold text-slate-900 dark:text-white">
                        {registro.alumno_nombre}
                      </Text>
                      <Text className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                        Permiso: {registro.permiso_nombre}
                      </Text>
                      <Text className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                        Hora de salida:{" "}
                        {formatearHoraRegistro(registro.fecha_salida)}
                      </Text>
                      <Text className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                        Hora de entrada:{" "}
                        {formatearHoraRegistro(registro.fecha_regreso)}
                      </Text>
                      <View className="mt-4 flex-row gap-2">
                        <Pressable
                          onPress={() => abrirEdicionRegistro(registro)}
                          accessibilityRole="button"
                          className="min-h-10 flex-1 items-center justify-center rounded-lg bg-blue-600 px-3 py-2 active:opacity-70"
                        >
                          <Text className="text-xs font-bold text-white">
                            Editar
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => confirmarEliminarRegistro(registro)}
                          accessibilityRole="button"
                          className="min-h-10 flex-1 items-center justify-center rounded-lg bg-red-600 px-3 py-2 active:opacity-70"
                        >
                          <Text className="text-xs font-bold text-white">
                            Eliminar
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>

      <Modal
        visible={mostrarModalSolicitudEspera}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarModalSolicitudEspera}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 18,
            backgroundColor: "rgba(0,0,0,0.60)",
          }}
        >
          <View
            style={{
              maxHeight: "88%",
              borderRadius: 20,
              backgroundColor: colorFondo,
              padding: 19,
            }}
          >
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text
                style={{
                  color: colorTexto,
                  fontSize: 20,
                  fontWeight: "800",
                  textAlign: "center",
                }}
              >
                Editar alumno en fila de espera
              </Text>

              <Text
                style={{
                  marginTop: 15,
                  marginBottom: 6,
                  color: colorTexto,
                  fontSize: 13,
                  fontWeight: "700",
                }}
              >
                Nombre del alumno
              </Text>
              <TextInput
                value={nombreAlumnoEspera}
                onChangeText={setNombreAlumnoEspera}
                maxLength={150}
                placeholder="Nombre del alumno"
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: colorBorde,
                  borderRadius: 10,
                  backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                  color: colorTexto,
                  paddingHorizontal: 11,
                }}
              />

              <Text
                style={{
                  marginTop: 14,
                  marginBottom: 7,
                  color: colorTexto,
                  fontSize: 13,
                  fontWeight: "700",
                }}
              >
                Permiso solicitado
              </Text>

              <View style={{ gap: 8 }}>
                {permisos.map((permiso) => {
                  const seleccionado = permisoEsperaId === permiso.id;

                  return (
                    <Pressable
                      key={permiso.id}
                      onPress={() => setPermisoEsperaId(permiso.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: seleccionado }}
                      style={{
                        minHeight: 44,
                        borderWidth: 1,
                        borderColor: seleccionado ? "#2563eb" : colorBorde,
                        borderRadius: 10,
                        backgroundColor: seleccionado
                          ? modoOscuro
                            ? "#1e3a8a"
                            : "#eff6ff"
                          : modoOscuro
                            ? "#1e293b"
                            : "#ffffff",
                        paddingHorizontal: 11,
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          color: seleccionado
                            ? modoOscuro
                              ? "#dbeafe"
                              : "#1d4ed8"
                            : colorTexto,
                          fontSize: 13,
                          fontWeight: "700",
                        }}
                      >
                        {permiso.nombre}
                        {permiso.es_urgencia === 1 ? " · Urgencia" : ""}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text
                style={{
                  marginTop: 10,
                  color: colorSecundario,
                  fontSize: 11,
                  lineHeight: 16,
                }}
              >
                La posición del alumno en la fila se conservará. El código QR
                seguirá vinculado al alumno original.
              </Text>

              <Pressable
                onPress={() => void guardarCambiosSolicitudEspera()}
                disabled={guardandoSolicitudEspera}
                className="mt-5 min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 py-3 active:opacity-70"
                style={{ opacity: guardandoSolicitudEspera ? 0.6 : 1 }}
              >
                {guardandoSolicitudEspera ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text className="text-sm font-extrabold text-white">
                    Guardar cambios
                  </Text>
                )}
              </Pressable>

              <Pressable
                onPress={cerrarModalSolicitudEspera}
                disabled={guardandoSolicitudEspera}
                className="mt-2 min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-600"
              >
                <Text
                  style={{
                    color: colorTexto,
                    fontSize: 14,
                    fontWeight: "700",
                  }}
                >
                  Cancelar
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={mostrarModalRegistro}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarModalRegistro}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 18,
            backgroundColor: "rgba(0,0,0,0.60)",
          }}
        >
          <View
            style={{
              maxHeight: "90%",
              borderRadius: 20,
              backgroundColor: colorFondo,
              padding: 19,
            }}
          >
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text
                style={{
                  color: colorTexto,
                  fontSize: 20,
                  fontWeight: "800",
                  textAlign: "center",
                }}
              >
                Editar registro de salida
              </Text>

              <Text
                style={{
                  marginTop: 15,
                  marginBottom: 6,
                  color: colorTexto,
                  fontSize: 13,
                  fontWeight: "700",
                }}
              >
                Nombre del alumno
              </Text>
              <TextInput
                value={nombreAlumnoRegistro}
                onChangeText={setNombreAlumnoRegistro}
                maxLength={150}
                placeholder="Nombre del alumno"
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: colorBorde,
                  borderRadius: 10,
                  backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                  color: colorTexto,
                  paddingHorizontal: 11,
                }}
              />

              <Text
                style={{
                  marginTop: 13,
                  marginBottom: 6,
                  color: colorTexto,
                  fontSize: 13,
                  fontWeight: "700",
                }}
              >
                Permiso
              </Text>
              <TextInput
                value={nombrePermisoRegistro}
                onChangeText={setNombrePermisoRegistro}
                maxLength={100}
                placeholder="Nombre del permiso"
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: colorBorde,
                  borderRadius: 10,
                  backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                  color: colorTexto,
                  paddingHorizontal: 11,
                }}
              />

              <Text
                style={{
                  marginTop: 13,
                  marginBottom: 6,
                  color: colorTexto,
                  fontSize: 13,
                  fontWeight: "700",
                }}
              >
                Hora de salida (AAAA-MM-DD HH:mm)
              </Text>
              <TextInput
                value={fechaSalidaRegistro}
                onChangeText={setFechaSalidaRegistro}
                autoCapitalize="none"
                placeholder="2026-11-30 08:30"
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: colorBorde,
                  borderRadius: 10,
                  backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                  color: colorTexto,
                  paddingHorizontal: 11,
                }}
              />

              <Text
                style={{
                  marginTop: 13,
                  marginBottom: 6,
                  color: colorTexto,
                  fontSize: 13,
                  fontWeight: "700",
                }}
              >
                Hora de entrada (dejar vacía si no ha regresado)
              </Text>
              <TextInput
                value={fechaRegresoRegistro}
                onChangeText={setFechaRegresoRegistro}
                autoCapitalize="none"
                placeholder="2026-11-30 08:45"
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                style={{
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: colorBorde,
                  borderRadius: 10,
                  backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                  color: colorTexto,
                  paddingHorizontal: 11,
                }}
              />

              <Pressable
                onPress={() => void guardarCambiosRegistro()}
                disabled={guardandoRegistro}
                className="mt-5 min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 py-3 active:opacity-70"
                style={{ opacity: guardandoRegistro ? 0.6 : 1 }}
              >
                {guardandoRegistro ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text className="text-sm font-extrabold text-white">
                    Guardar cambios
                  </Text>
                )}
              </Pressable>
              <Pressable
                onPress={cerrarModalRegistro}
                disabled={guardandoRegistro}
                className="mt-2 min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-600"
              >
                <Text
                  style={{ color: colorTexto, fontSize: 14, fontWeight: "700" }}
                >
                  Cancelar
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={mostrarModalPermiso}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarModalPermiso}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 18,
            backgroundColor: "rgba(0,0,0,0.60)",
          }}
        >
          <View
            style={{
              borderRadius: 20,
              backgroundColor: colorFondo,
              padding: 19,
            }}
          >
            <Text
              style={{
                color: colorTexto,
                fontSize: 20,
                fontWeight: "800",
                textAlign: "center",
              }}
            >
              {permisoEditando ? "Editar permiso" : "Agregar permiso"}
            </Text>

            <Text
              style={{
                marginTop: 17,
                marginBottom: 7,
                color: colorTexto,
                fontSize: 13,
                fontWeight: "700",
              }}
            >
              Nombre del permiso
            </Text>
            <TextInput
              value={nombrePermiso}
              onChangeText={setNombrePermiso}
              placeholder="Ej. Permiso para ir al baño"
              placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
              autoCapitalize="sentences"
              maxLength={100}
              style={{
                minHeight: 48,
                borderWidth: 1,
                borderColor: colorBorde,
                borderRadius: 11,
                backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                color: colorTexto,
                paddingHorizontal: 12,
                fontSize: 14,
              }}
            />

            <Text
              style={{
                marginTop: 14,
                marginBottom: 7,
                color: colorTexto,
                fontSize: 13,
                fontWeight: "700",
              }}
            >
              Descripción
            </Text>
            <TextInput
              value={descripcionPermiso}
              onChangeText={setDescripcionPermiso}
              placeholder="Descripción opcional del permiso"
              placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
              multiline
              textAlignVertical="top"
              maxLength={500}
              style={{
                minHeight: 92,
                borderWidth: 1,
                borderColor: colorBorde,
                borderRadius: 11,
                backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                color: colorTexto,
                paddingHorizontal: 12,
                paddingVertical: 10,
                fontSize: 14,
              }}
            />

            <Pressable
              onPress={() => void guardarPermiso()}
              disabled={guardandoPermiso}
              className="mt-5 min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 py-3 active:opacity-70"
              style={{ opacity: guardandoPermiso ? 0.6 : 1 }}
            >
              {guardandoPermiso ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text className="text-sm font-extrabold text-white">
                  {permisoEditando
                    ? "Guardar cambios"
                    : "Crear permiso y código QR"}
                </Text>
              )}
            </Pressable>

            <Pressable
              onPress={cerrarModalPermiso}
              disabled={guardandoPermiso}
              className="mt-2 min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-600"
            >
              <Text
                style={{
                  color: colorTexto,
                  fontSize: 14,
                  fontWeight: "700",
                }}
              >
                Cancelar
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={mostrarModalQR}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarModalQR}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 15,
            backgroundColor: "rgba(0,0,0,0.65)",
          }}
        >
          <View
            style={{
              maxHeight: "90%",
              borderRadius: 20,
              backgroundColor: colorFondo,
              padding: 17,
            }}
          >
            <ScrollView
              showsVerticalScrollIndicator
              contentContainerStyle={{ paddingBottom: 4 }}
            >
              <Text
                style={{
                  color: colorTexto,
                  fontSize: 20,
                  fontWeight: "800",
                  textAlign: "center",
                }}
              >
                {modoTodosQR
                  ? "Códigos QR de los permisos"
                  : "Código QR del permiso"}
              </Text>

              <Text
                style={{
                  marginTop: 6,
                  color: colorSecundario,
                  fontSize: 12,
                  textAlign: "center",
                }}
              >
                {permisosModalQR.length}{" "}
                {permisosModalQR.length === 1 ? "permiso" : "permisos"}{" "}
                preparado{permisosModalQR.length === 1 ? "" : "s"} para
                exportar.
              </Text>

              {modoTodosQR ? (
                <Text
                  style={{
                    marginTop: 5,
                    color: colorSecundario,
                    fontSize: 11,
                    textAlign: "center",
                  }}
                >
                  Vista previa de los primeros{" "}
                  {Math.min(4, permisosModalQR.length)}. La exportación incluirá
                  todos.
                </Text>
              ) : null}

              <View
                style={{
                  marginTop: 15,
                  flexDirection: "row",
                  flexWrap: "wrap",
                  justifyContent: "center",
                }}
              >
                {permisosModalQR
                  .slice(0, modoTodosQR ? 4 : 1)
                  .map((permiso) => (
                    <View
                      key={permiso.id}
                      style={{
                        width: modoTodosQR ? "47%" : "100%",
                        margin: "1%",
                        padding: 10,
                        borderWidth: 1,
                        borderColor: colorBorde,
                        borderRadius: 12,
                        backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                        alignItems: "center",
                      }}
                    >
                      <Text
                        numberOfLines={2}
                        style={{
                          minHeight: 30,
                          color: colorTexto,
                          fontSize: 12,
                          fontWeight: "800",
                          textAlign: "center",
                        }}
                      >
                        {permiso.nombre}
                      </Text>
                      <CodigoQRVisual
                        value={permiso.id}
                        size={modoTodosQR ? 116 : 210}
                      />
                      {!modoTodosQR ? (
                        <Text
                          selectable
                          style={{
                            marginTop: 6,
                            color: colorSecundario,
                            fontSize: 9,
                            textAlign: "center",
                          }}
                        >
                          {permiso.id}
                        </Text>
                      ) : null}
                    </View>
                  ))}
              </View>

              <Text
                style={{
                  marginTop: 10,
                  marginBottom: 4,
                  color: colorSecundario,
                  fontSize: 12,
                  textAlign: "center",
                }}
              >
                Selecciona el formato de exportación:
              </Text>

              <Pressable
                onPress={() => void exportarCodigosQR("pdf")}
                disabled={exportandoQR}
                className="mt-2 min-h-12 items-center justify-center rounded-xl bg-red-600 px-4 py-3 active:opacity-70"
                style={{ opacity: exportandoQR ? 0.6 : 1 }}
              >
                {exportandoQR ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text className="text-sm font-extrabold text-white">
                    Exportar PDF
                  </Text>
                )}
              </Pressable>

              <Pressable
                onPress={() => void exportarCodigosQR("imagen")}
                disabled={exportandoQR}
                className="mt-2 min-h-12 items-center justify-center rounded-xl bg-emerald-600 px-4 py-3 active:opacity-70"
                style={{ opacity: exportandoQR ? 0.6 : 1 }}
              >
                <Text className="text-sm font-extrabold text-white">
                  Exportar imagen (SVG)
                </Text>
              </Pressable>

              <Text
                style={{
                  marginTop: 8,
                  color: colorSecundario,
                  fontSize: 10,
                  lineHeight: 15,
                  textAlign: "center",
                }}
              >
                La imagen SVG es vectorial y puede ampliarse sin perder calidad.
              </Text>

              <Pressable
                onPress={cerrarModalQR}
                disabled={exportandoQR}
                className="mt-3 min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-600"
                style={{ opacity: exportandoQR ? 0.5 : 1 }}
              >
                <Text
                  style={{
                    color: colorTexto,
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

      <Modal
        visible={mostrarEscaner}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={cerrarEscaner}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "#020617",
            paddingTop: 52,
            paddingHorizontal: 18,
            paddingBottom: 24,
          }}
        >
          <Text
            style={{
              color: "#ffffff",
              fontSize: 24,
              fontWeight: "800",
              textAlign: "center",
            }}
          >
            Escáner de salidas
          </Text>

          <Text
            style={{
              marginTop: 9,
              color: "#cbd5e1",
              fontSize: 13,
              lineHeight: 20,
              textAlign: "center",
            }}
          >
            Para registrar una salida, escanea el QR del alumno y después el QR
            del permiso. Para registrar su regreso, basta con escanear
            nuevamente el QR del alumno.
          </Text>

          <View
            style={{
              flex: 1,
              marginTop: 20,
              marginBottom: 15,
              overflow: "hidden",
              borderWidth: 2,
              borderColor: etapaEscaneo === "alumno" ? "#3b82f6" : "#22c55e",
              borderRadius: 22,
            }}
          >
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{
                barcodeTypes: ["qr"],
              }}
              onBarcodeScanned={
                procesando
                  ? undefined
                  : ({ data }) => {
                      void procesarCodigoQR(data);
                    }
              }
            />

            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                right: 0,
                bottom: 0,
                left: 0,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <View
                style={{
                  width: 240,
                  height: 240,
                  borderWidth: 3,
                  borderColor:
                    etapaEscaneo === "alumno" ? "#3b82f6" : "#22c55e",
                  borderRadius: 22,
                }}
              />
            </View>

            {procesando ? (
              <View
                style={{
                  position: "absolute",
                  right: 0,
                  bottom: 0,
                  left: 0,
                  minHeight: 58,
                  backgroundColor: "rgba(2,6,23,0.85)",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <ActivityIndicator color="#ffffff" />
                <Text
                  style={{
                    marginLeft: 10,
                    color: "#ffffff",
                    fontWeight: "700",
                  }}
                >
                  Validando código QR...
                </Text>
              </View>
            ) : null}
          </View>

          <View
            style={{
              marginBottom: 12,
              borderRadius: 13,
              backgroundColor:
                etapaEscaneo === "alumno" ? "#172554" : "#052e16",
              padding: 12,
            }}
          >
            <Text
              style={{
                color: etapaEscaneo === "alumno" ? "#bfdbfe" : "#bbf7d0",
                fontSize: 12,
                fontWeight: "800",
                textAlign: "center",
              }}
            >
              {etapaEscaneo === "alumno"
                ? "PASO 1 · ESCANEA AL ALUMNO"
                : "PASO 2 · ESCANEA EL PERMISO"}
            </Text>
            <Text
              style={{
                marginTop: 4,
                color: "#ffffff",
                fontSize: 13,
                fontWeight: "700",
                textAlign: "center",
              }}
            >
              {etapaEscaneo === "alumno"
                ? "Coloca el QR del alumno dentro del recuadro."
                : `Alumno: ${alumnoEscaneado?.nombre ?? "Identificado"}. Ahora coloca el QR del permiso.`}
            </Text>
          </View>

          <Text
            style={{
              color:
                mensajeEscaneo.includes("incorrecto") ||
                mensajeEscaneo.includes("no encontrado") ||
                mensajeEscaneo.includes("No fue") ||
                mensajeEscaneo.includes("No puedes salir") ||
                mensajeEscaneo.includes("espera tu turno")
                  ? "#fca5a5"
                  : "#cbd5e1",
              fontSize: 12,
              lineHeight: 18,
              textAlign: "center",
              marginBottom: 12,
            }}
          >
            {mensajeEscaneo}
          </Text>

          <Pressable
            onPress={cerrarEscaner}
            className="min-h-12 items-center justify-center rounded-xl bg-slate-700 px-4 py-3 active:opacity-70"
          >
            <Text className="text-base font-bold text-white">
              Cerrar escáner
            </Text>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}
