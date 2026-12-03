import {
    eliminarPermisoSalidaGlobal,
    guardarPermisoSalidaGlobal,
    obtenerPermisosSalidaGlobales,
} from "@/lib/permisos-globales";
import type { PermisoSalida } from "@/lib/salidas";

import {
    faArrowLeft,
    faMoon,
    faPen,
    faPlus,
    faQrcode,
    faSun,
    faTrash,
} from "@fortawesome/free-solid-svg-icons";

import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import QRCode from "qrcode";
import { useCallback, useEffect, useMemo, useState } from "react";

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

type FormatoQR = "pdf" | "imagen";

/* Crear matriz QR */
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

/* Visualización del código QR */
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

  return nombre || "permisos_salida";
};

const crearSvgCodigoQR = (valor: string, tamano = 145, x = 0, y = 0) => {
  const matriz = crearMatrizCodigoQR(valor);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `x="${x}" y="${y}" ` +
    `width="${tamano}" height="${tamano}" ` +
    `viewBox="0 0 ${matriz.viewBoxSize} ${matriz.viewBoxSize}">` +
    `<rect x="0" y="0" ` +
    `width="${matriz.viewBoxSize}" ` +
    `height="${matriz.viewBoxSize}" fill="#ffffff"/>` +
    `<path d="${matriz.path}" fill="#000000"/>` +
    `</svg>`
  );
};

/* Documento HTML para exportar PDF */
const crearHtmlCodigosQR = (permisos: PermisoSalida[]) => {
  const filas: string[] = [];

  for (let indice = 0; indice < permisos.length; indice += 2) {
    const grupo = permisos.slice(indice, indice + 2);

    const celdas = grupo.map((permiso) => {
      return (
        '<td class="qr-cell">' +
        '<div class="qr-card">' +
        '<div class="permission-name">' +
        escaparTextoQR(permiso.nombre) +
        "</div>" +
        '<div class="permission-description">' +
        escaparTextoQR(permiso.descripcion || "Permiso para salir del salón") +
        "</div>" +
        crearSvgCodigoQR(permiso.id, 145) +
        '<div class="permission-id">' +
        escaparTextoQR(permiso.id) +
        "</div>" +
        "</div>" +
        "</td>"
      );
    });

    if (celdas.length === 1) {
      celdas.push('<td class="qr-cell"></td>');
    }

    filas.push("<tr>" + celdas.join("") + "</tr>");
  }

  return (
    '<!DOCTYPE html><html lang="es">' +
    '<head><meta charset="utf-8"/>' +
    "<title>Permisos de salida Dory Teacher</title>" +
    "<style>" +
    "@page{size:A4;margin:12mm;}" +
    "body{font-family:Arial,sans-serif;color:#0f172a;margin:0;}" +
    "h1{text-align:center;color:#1d4ed8;font-size:24px;}" +
    ".subtitle{text-align:center;font-size:12px;color:#475569;}" +
    ".qr-table{width:100%;border-collapse:separate;border-spacing:9px;table-layout:fixed;}" +
    ".qr-cell{width:50%;vertical-align:top;text-align:center;}" +
    ".qr-card{border:1px solid #cbd5e1;border-radius:10px;padding:10px 6px;min-height:235px;page-break-inside:avoid;}" +
    ".permission-name{font-size:14px;font-weight:700;min-height:20px;}" +
    ".permission-description{font-size:10px;color:#475569;margin:5px 0;min-height:25px;}" +
    ".qr-card svg{display:block;width:145px;height:145px;margin:0 auto;}" +
    ".permission-id{font-size:7px;color:#64748b;overflow-wrap:anywhere;}" +
    "</style></head><body>" +
    "<h1>Dory Teacher</h1>" +
    '<p class="subtitle">Permisos globales para salir del salón</p>' +
    '<p class="subtitle">' +
    permisos.length +
    " permisos registrados</p>" +
    '<table class="qr-table"><tbody>' +
    filas.join("") +
    "</tbody></table></body></html>"
  );
};

/* Documento SVG para exportar como imagen */
const crearDocumentoSvgCodigosQR = (permisos: PermisoSalida[]) => {
  const columnas = 2;
  const ancho = 900;
  const margen = 30;
  const anchoTarjeta = 400;
  const altoTarjeta = 270;
  const espacioHorizontal = 20;
  const espacioVertical = 18;
  const encabezado = 115;

  const filas = Math.ceil(permisos.length / columnas);

  const alto = encabezado + margen + filas * (altoTarjeta + espacioVertical);

  let contenido =
    `<rect x="0" y="0" width="${ancho}" height="${alto}" fill="#f8fafc"/>` +
    `<text x="${ancho / 2}" y="42" text-anchor="middle" ` +
    'font-family="Arial,sans-serif" font-size="28" font-weight="700" ' +
    'fill="#1d4ed8">Dory Teacher</text>' +
    `<text x="${ancho / 2}" y="76" text-anchor="middle" ` +
    'font-family="Arial,sans-serif" font-size="17" fill="#334155">' +
    "Permisos globales para salir del salón</text>";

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
      `<text x="${x + anchoTarjeta / 2}" y="${y + 49}" ` +
      'text-anchor="middle" font-family="Arial,sans-serif" ' +
      'font-size="11" fill="#475569">' +
      escaparTextoQR(permiso.descripcion || "Permiso para salir del salón") +
      "</text>" +
      crearSvgCodigoQR(permiso.id, 155, x + 122, y + 62) +
      `<text x="${x + anchoTarjeta / 2}" y="${y + 245}" ` +
      'text-anchor="middle" font-family="Arial,sans-serif" ' +
      'font-size="9" fill="#64748b">' +
      escaparTextoQR(permiso.id) +
      "</text>";
  });

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `width="${ancho}" height="${alto}" ` +
    `viewBox="0 0 ${ancho} ${alto}">` +
    contenido +
    "</svg>"
  );
};

export default function PantallaPermisosSalida() {
  const router = useRouter();

  const { colorScheme, toggleColorScheme } = useColorScheme();

  const modoOscuro = colorScheme === "dark";

  const colorTexto = modoOscuro ? "#ffffff" : "#0f172a";
  const colorSecundario = modoOscuro ? "#cbd5e1" : "#64748b";
  const colorBorde = modoOscuro ? "#334155" : "#dbeafe";
  const colorFondo = modoOscuro ? "#0f172a" : "#ffffff";

  const [permisos, setPermisos] = useState<PermisoSalida[]>([]);
  const [cargando, setCargando] = useState(true);

  const [mostrarModal, setMostrarModal] = useState(false);
  const [permisoEditando, setPermisoEditando] = useState<PermisoSalida | null>(
    null,
  );

  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [guardando, setGuardando] = useState(false);

  const [mostrarModalQR, setMostrarModalQR] = useState(false);
  const [permisosQR, setPermisosQR] = useState<PermisoSalida[]>([]);
  const [modoTodosQR, setModoTodosQR] = useState(false);
  const [exportando, setExportando] = useState(false);

  const cargarPermisos = useCallback(async () => {
    setCargando(true);

    try {
      const guardados = await obtenerPermisosSalidaGlobales();

      setPermisos(guardados);
    } catch (error) {
      console.error("Error al cargar permisos globales:", error);

      Alert.alert(
        "Error",
        "No fue posible cargar los permisos para salir del salón.",
      );
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargarPermisos();
  }, [cargarPermisos]);

  const abrirNuevoPermiso = () => {
    setPermisoEditando(null);
    setNombre("");
    setDescripcion("");
    setMostrarModal(true);
  };

  const abrirEditarPermiso = (permiso: PermisoSalida) => {
    if (permiso.es_urgencia === 1) {
      return;
    }

    setPermisoEditando(permiso);
    setNombre(permiso.nombre);
    setDescripcion(permiso.descripcion ?? "");
    setMostrarModal(true);
  };

  const cerrarModal = () => {
    if (guardando) return;

    setMostrarModal(false);
    setPermisoEditando(null);
    setNombre("");
    setDescripcion("");
  };

  const guardarPermiso = async () => {
    const nombreLimpio = nombre.trim();
    const descripcionLimpia = descripcion.trim();

    if (!nombreLimpio) {
      Alert.alert("Falta el nombre", "Escribe el nombre del permiso.");
      return;
    }

    setGuardando(true);

    try {
      await guardarPermisoSalidaGlobal(
        permisoEditando?.id ?? null,
        nombreLimpio,
        descripcionLimpia,
      );

      await cargarPermisos();

      setMostrarModal(false);
      setPermisoEditando(null);
      setNombre("");
      setDescripcion("");
    } catch (error) {
      console.error("Error al guardar permiso:", error);

      Alert.alert("Error", "No fue posible guardar el permiso.");
    } finally {
      setGuardando(false);
    }
  };

  const confirmarEliminarPermiso = (permiso: PermisoSalida) => {
    if (permiso.es_urgencia === 1) {
      Alert.alert(
        "Permiso protegido",
        "El permiso de urgencia no se puede eliminar.",
      );
      return;
    }

    Alert.alert(
      "Eliminar permiso",
      `¿Deseas eliminar "${permiso.nombre}"? Los registros históricos y los códigos QR anteriores se conservarán.`,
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
                await eliminarPermisoSalidaGlobal(permiso.id);
                await cargarPermisos();
              } catch (error) {
                console.error(error);

                Alert.alert("Error", "No fue posible eliminar el permiso.");
              }
            })();
          },
        },
      ],
    );
  };

  const abrirCodigoQR = (permiso: PermisoSalida) => {
    setPermisosQR([permiso]);
    setModoTodosQR(false);
    setMostrarModalQR(true);
  };

  const abrirTodosLosQR = () => {
    if (permisos.length === 0) {
      Alert.alert("Sin permisos", "No hay permisos para generar códigos QR.");
      return;
    }

    setPermisosQR(permisos);
    setModoTodosQR(true);
    setMostrarModalQR(true);
  };

  const cerrarModalQR = () => {
    if (exportando) return;

    setMostrarModalQR(false);
    setPermisosQR([]);
    setModoTodosQR(false);
  };

  const exportarCodigosQR = async (formato: FormatoQR) => {
    if (exportando || permisosQR.length === 0) {
      return;
    }

    setExportando(true);

    try {
      const disponible = await Sharing.isAvailableAsync();

      if (!disponible) {
        throw new Error(
          "La función para compartir archivos no está disponible.",
        );
      }

      const nombreArchivo =
        "doryteacher_permisos_" +
        normalizarNombreArchivoQR(String(permisosQR.length));

      if (formato === "pdf") {
        const html = crearHtmlCodigosQR(permisosQR);

        const archivo = await Print.printToFileAsync({
          html,
          width: 595,
          height: 842,
        });

        await Sharing.shareAsync(archivo.uri, {
          mimeType: "application/pdf",
          dialogTitle: modoTodosQR
            ? "Exportar todos los permisos en PDF"
            : "Exportar código QR en PDF",
        });

        return;
      }

      const directorio =
        FileSystem.cacheDirectory ?? FileSystem.documentDirectory;

      if (!directorio) {
        throw new Error("No se encontró una carpeta para guardar el archivo.");
      }

      const svg = crearDocumentoSvgCodigosQR(permisosQR);

      const rutaArchivo = directorio + nombreArchivo + ".svg";

      await FileSystem.writeAsStringAsync(rutaArchivo, svg, {
        encoding: "utf8",
      });

      await Sharing.shareAsync(rutaArchivo, {
        mimeType: "image/svg+xml",
        dialogTitle: modoTodosQR
          ? "Exportar todos los permisos como imagen"
          : "Exportar código QR como imagen",
      });
    } catch (error) {
      console.error("Error al exportar códigos QR:", error);

      Alert.alert(
        "Error de exportación",
        error instanceof Error
          ? error.message
          : "No fue posible exportar los códigos QR.",
      );
    } finally {
      setExportando(false);
    }
  };

  return (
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
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: 30,
        }}
      >
        <View className="flex-1 px-5 pt-2">
          {/* Encabezado */}
          <View className="flex-row items-center justify-between">
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Regresar a clases"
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

          {/* Títulos */}
          <View className="mt-4 items-center">
            <Text className="text-center text-3xl font-bold text-blue-600 dark:text-blue-400">
              Dory Teacher
            </Text>

            <Text className="mt-2 text-center text-xl font-bold text-black dark:text-white">
              Permisos para salir del salón
            </Text>

            <Text className="mt-2 text-center text-sm leading-5 text-slate-500 dark:text-slate-400">
              Administra un solo catálogo de permisos para todas tus escuelas y
              clases.
            </Text>
          </View>

          {/* Agregar permiso */}
          <Pressable
            onPress={abrirNuevoPermiso}
            accessibilityRole="button"
            className="mt-7 min-h-14 flex-row items-center justify-center rounded-xl bg-blue-600 px-4 py-4 active:opacity-70"
          >
            <FontAwesomeIcon icon={faPlus} size={18} color="#ffffff" />

            <Text className="ml-2 text-base font-bold text-white">
              Agregar permiso
            </Text>
          </Pressable>

          {/* Exportar todos */}
          <Pressable
            onPress={abrirTodosLosQR}
            accessibilityRole="button"
            disabled={permisos.length === 0}
            className="mt-3 min-h-12 flex-row items-center justify-center rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 active:opacity-70 dark:border-blue-800 dark:bg-blue-950"
            style={{
              opacity: permisos.length === 0 ? 0.5 : 1,
            }}
          >
            <FontAwesomeIcon
              icon={faQrcode}
              size={18}
              color={modoOscuro ? "#93c5fd" : "#1d4ed8"}
            />

            <Text className="ml-2 text-center text-sm font-bold text-blue-700 dark:text-blue-200">
              Exportar todos los códigos QR
            </Text>
          </Pressable>

          {/* Lista de permisos */}
          <Text className="mb-3 mt-8 text-lg font-extrabold text-black dark:text-white">
            Mis permisos registrados
          </Text>

          {cargando ? (
            <View className="py-12">
              <ActivityIndicator size="large" color="#2563eb" />

              <Text className="mt-3 text-center text-sm text-slate-500 dark:text-slate-400">
                Cargando permisos...
              </Text>
            </View>
          ) : permisos.length === 0 ? (
            <View className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 dark:border-slate-700 dark:bg-slate-900">
              <Text className="text-center font-semibold text-slate-600 dark:text-slate-300">
                No hay permisos registrados.
              </Text>

              <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
                Agrega tu primer permiso para salir del salón.
              </Text>
            </View>
          ) : (
            <View className="gap-3">
              {permisos.map((permiso) => (
                <View
                  key={permiso.id}
                  className="rounded-2xl border border-blue-100 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900"
                >
                  <Text className="text-base font-extrabold text-slate-900 dark:text-white">
                    {permiso.nombre}
                  </Text>

                  <Text className="mt-2 text-sm leading-5 text-slate-600 dark:text-slate-300">
                    {permiso.descripcion || "Sin descripción"}
                  </Text>

                  {permiso.es_urgencia === 1 ? (
                    <Text className="mt-2 text-xs font-extrabold text-amber-600 dark:text-amber-300">
                      PERMISO DE URGENCIA · HASTA 2 ALUMNOS FUERA
                    </Text>
                  ) : null}

                  {permiso.origen_clase ? (
                    <Text className="mt-2 text-xs text-slate-400 dark:text-slate-500">
                      Conservado desde: {permiso.origen_clase}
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
                      <>
                        <Pressable
                          onPress={() => abrirEditarPermiso(permiso)}
                          accessibilityRole="button"
                          className="min-h-10 flex-1 items-center justify-center rounded-lg bg-blue-600 px-3 py-2"
                        >
                          <FontAwesomeIcon
                            icon={faPen}
                            size={14}
                            color="#ffffff"
                          />

                          <Text className="mt-1 text-xs font-bold text-white">
                            Editar
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => confirmarEliminarPermiso(permiso)}
                          accessibilityRole="button"
                          className="min-h-10 flex-1 items-center justify-center rounded-lg bg-red-600 px-3 py-2"
                        >
                          <FontAwesomeIcon
                            icon={faTrash}
                            size={14}
                            color="#ffffff"
                          />

                          <Text className="mt-1 text-xs font-bold text-white">
                            Eliminar
                          </Text>
                        </Pressable>
                      </>
                    ) : null}

                    <Pressable
                      onPress={() => abrirCodigoQR(permiso)}
                      accessibilityRole="button"
                      className="min-h-10 flex-1 flex-row items-center justify-center rounded-lg bg-emerald-600 px-3 py-2"
                    >
                      <FontAwesomeIcon
                        icon={faQrcode}
                        size={15}
                        color="#ffffff"
                      />

                      <Text className="ml-2 text-xs font-bold text-white">
                        Código QR
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Modal agregar y editar */}
      <Modal
        visible={mostrarModal}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarModal}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 18,
            backgroundColor: "rgba(0,0,0,0.65)",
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
              value={nombre}
              onChangeText={setNombre}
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
              value={descripcion}
              onChangeText={setDescripcion}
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
              disabled={guardando}
              className="mt-5 min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 py-3"
              style={{
                opacity: guardando ? 0.6 : 1,
              }}
            >
              {guardando ? (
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
              onPress={cerrarModal}
              disabled={guardando}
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

      {/* Modal de códigos QR */}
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
              contentContainerStyle={{
                paddingBottom: 5,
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
                {permisosQR.length} permisos preparados para exportar.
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
                  Vista previa de los primeros {Math.min(4, permisosQR.length)}.
                  La exportación incluirá todos.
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
                {permisosQR.slice(0, modoTodosQR ? 4 : 1).map((permiso) => (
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
                disabled={exportando}
                className="mt-2 min-h-12 items-center justify-center rounded-xl bg-red-600 px-4 py-3"
                style={{
                  opacity: exportando ? 0.6 : 1,
                }}
              >
                {exportando ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text className="text-sm font-extrabold text-white">
                    Exportar PDF
                  </Text>
                )}
              </Pressable>

              <Pressable
                onPress={() => void exportarCodigosQR("imagen")}
                disabled={exportando}
                className="mt-2 min-h-12 items-center justify-center rounded-xl bg-emerald-600 px-4 py-3"
                style={{
                  opacity: exportando ? 0.6 : 1,
                }}
              >
                <Text className="text-sm font-extrabold text-white">
                  Exportar imagen (SVG)
                </Text>
              </Pressable>

              <Pressable
                onPress={cerrarModalQR}
                disabled={exportando}
                className="mt-3 min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-600"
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
    </SafeAreaView>
  );
}
