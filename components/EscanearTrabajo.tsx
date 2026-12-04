import { ejecutarConTiempoMaximo, obtenerBaseDatos } from "@/lib/database";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import * as Speech from "expo-speech";
import { useMemo, useRef, useState } from "react";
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

type TrabajoQR = {
  id: string;
  nombre: string;
  calificacion_minima: number;
  calificacion_maxima: number;
  tipo_evaluacion: "numerica" | "rubrica" | "verdadero_falso";
  rubrica_json: string;
};

type AlumnoQR = {
  id: string;
  nombre: string;
  clase: string;
  posicion: number;
};

type RubroQR = {
  id: string;
  nombre: string;
  puntaje: number;
};

type Props = {
  idClase: string;
  trabajos: TrabajoQR[];
  modoOscuro: boolean;
  onGuardar: (
    idAlumno: string,
    idTrabajo: string,
    calificacion: string,
  ) => Promise<boolean>;
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EscanearTrabajo({
  idClase,
  trabajos,
  modoOscuro,
  onGuardar,
}: Props) {
  const [permisoCamara, solicitarPermisoCamara] = useCameraPermissions();

  const codigoProcesadoRef = useRef(false);

  const [escaneando, setEscaneando] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [mensajeEscaneo, setMensajeEscaneo] = useState("");

  const [alumno, setAlumno] = useState<AlumnoQR | null>(null);
  const [mostrarAsignacion, setMostrarAsignacion] = useState(false);
  const [mensajeGuardado, setMensajeGuardado] = useState("");

  const [trabajoId, setTrabajoId] = useState("");
  const [calificacion, setCalificacion] = useState("");
  const [guardando, setGuardando] = useState(false);

  const trabajoSeleccionado =
    trabajos.find((trabajo) => trabajo.id === trabajoId) ?? null;

  const rubros = useMemo<RubroQR[]>(() => {
    if (!trabajoSeleccionado) {
      return [];
    }

    try {
      const parsed: unknown = JSON.parse(
        trabajoSeleccionado.rubrica_json || "[]",
      );

      if (Array.isArray(parsed)) {
        const validos = parsed.flatMap((elemento: unknown): RubroQR[] => {
          if (!elemento || typeof elemento !== "object") {
            return [];
          }

          const objeto = elemento as Record<string, unknown>;
          const id = String(objeto.id ?? "").trim();
          const nombre = String(objeto.nombre ?? "").trim();
          const puntaje = Number(objeto.puntaje);

          if (!id || !nombre || !Number.isFinite(puntaje)) {
            return [];
          }

          return [{ id, nombre, puntaje }];
        });

        if (validos.length > 0) {
          return validos;
        }
      }
    } catch (error) {
      console.error("Error al leer la rúbrica:", error);
    }

    const minima = Number(trabajoSeleccionado.calificacion_minima ?? 0);
    const maxima = Number(trabajoSeleccionado.calificacion_maxima ?? 10);
    const rango = maxima - minima;

    return [
      {
        id: "insuficiente",
        nombre: "Insuficiente",
        puntaje: minima + rango * 0.5,
      },
      {
        id: "suficiente",
        nombre: "Suficiente",
        puntaje: minima + rango * 0.7,
      },
      {
        id: "excelente",
        nombre: "Excelente",
        puntaje: maxima,
      },
    ];
  }, [trabajoSeleccionado]);

  const colorTexto = modoOscuro ? "#ffffff" : "#0f172a";
  const colorSecundario = modoOscuro ? "#94a3b8" : "#64748b";
  const colorBorde = modoOscuro ? "#475569" : "#cbd5e1";
  const colorFondo = modoOscuro ? "#0f172a" : "#ffffff";

  const reproducirResultado = (correcto: boolean) => {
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
  };

  const permitirReintento = () => {
    setTimeout(() => {
      codigoProcesadoRef.current = false;
      setProcesando(false);
    }, 1300);
  };

  const abrirEscaner = async () => {
    if (!idClase) {
      Alert.alert("Error", "No se encontró la clase actual.");
      return;
    }

    if (trabajos.length === 0) {
      Alert.alert("Sin trabajos", "Primero agrega un trabajo o proyecto.");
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

      codigoProcesadoRef.current = false;
      setMensajeEscaneo("");
      setMensajeGuardado("");
      setProcesando(false);
      setEscaneando(true);
    } catch (error) {
      console.error("Error al solicitar la cámara:", error);

      Alert.alert("Error", "No fue posible activar la cámara.");
    }
  };

  const cerrarEscaner = () => {
    codigoProcesadoRef.current = false;
    setEscaneando(false);
    setProcesando(false);
    setMensajeEscaneo("");
  };

  const procesarCodigoQR = async (contenido: string) => {
    if (codigoProcesadoRef.current) {
      return;
    }

    codigoProcesadoRef.current = true;
    setProcesando(true);
    setMensajeEscaneo("");

    const idQR = contenido.trim().toLowerCase();

    if (!UUID_REGEX.test(idQR)) {
      reproducirResultado(false);

      setMensajeEscaneo("Código incorrecto. El QR no contiene un UUID válido.");

      permitirReintento();
      return;
    }

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      const alumnoEncontrado = await ejecutarConTiempoMaximo(
        db.getFirstAsync<AlumnoQR>(
          `
              SELECT
                id,
                nombre,
                clase,
                posicion
              FROM alumnos
              WHERE id = ?
                AND clase = ?
              LIMIT 1;
            `,
          [idQR, idClase],
        ),
      );

      if (!alumnoEncontrado) {
        reproducirResultado(false);

        setMensajeEscaneo("Alumno no encontrado en esta clase.");

        permitirReintento();
        return;
      }

      reproducirResultado(true);

      setAlumno(alumnoEncontrado);
      setTrabajoId("");
      setCalificacion("");
      setMensajeGuardado("");

      setEscaneando(false);
      setProcesando(false);
      setMostrarAsignacion(true);
    } catch (error) {
      console.error("Error al consultar el alumno:", error);

      reproducirResultado(false);

      setMensajeEscaneo("No fue posible validar el código QR.");

      permitirReintento();
    }
  };

  const cerrarAsignacion = () => {
    if (guardando) {
      return;
    }

    setMostrarAsignacion(false);
    setAlumno(null);
    setTrabajoId("");
    setCalificacion("");
    setMensajeGuardado("");
  };

  const guardarValor = async (valor: string) => {
    if (!alumno || !trabajoSeleccionado || guardando) {
      return;
    }

    setGuardando(true);

    try {
      const guardado = await onGuardar(
        alumno.id,
        trabajoSeleccionado.id,
        valor,
      );

      if (guardado) {
        const nombreAlumno = alumno.nombre;
        const nombreTrabajo = trabajoSeleccionado.nombre;

        // Mantener al alumno y la ventana para continuar con otro trabajo.
        setTrabajoId("");
        setCalificacion("");
        setMensajeGuardado(
          `Se guardó ${nombreTrabajo}. Puedes seleccionar otro trabajo para continuar calificando a ${nombreAlumno}.`,
        );
      }
    } catch (error) {
      console.error("Error al guardar la calificación:", error);

      Alert.alert("Error", "No fue posible guardar la calificación.");
    } finally {
      setGuardando(false);
    }
  };

  const guardarNumerica = async () => {
    if (!trabajoSeleccionado) {
      return;
    }

    const texto = calificacion.trim().replace(",", ".");

    if (!texto) {
      Alert.alert("Calificación no válida", "Escribe una calificación.");
      return;
    }

    const numero = Number(texto);
    const minima = Number(trabajoSeleccionado.calificacion_minima ?? 0);
    const maxima = Number(trabajoSeleccionado.calificacion_maxima ?? 10);

    if (!Number.isFinite(numero)) {
      Alert.alert("Calificación no válida", "Escribe un número válido.");
      return;
    }

    if (numero < minima || numero > maxima) {
      Alert.alert(
        "Calificación fuera de rango",
        `La calificación debe estar entre ${minima} y ${maxima}.`,
      );
      return;
    }

    await guardarValor(String(numero));
  };

  return (
    <>
      <Pressable
        onPress={() => void abrirEscaner()}
        disabled={guardando}
        accessibilityRole="button"
        accessibilityLabel="Escanear trabajo"
        style={{
          alignSelf: "flex-end",
          marginTop: 8,
          minHeight: 44,
          paddingHorizontal: 16,
          borderRadius: 12,
          backgroundColor: "#059669",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            color: "#ffffff",
            fontSize: 14,
            fontWeight: "800",
          }}
        >
          ▦ Escanear trabajo
        </Text>
      </Pressable>

      <Modal
        visible={escaneando}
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
            Escanear trabajo
          </Text>

          <Text
            style={{
              marginTop: 8,
              color: "#cbd5e1",
              fontSize: 14,
              textAlign: "center",
            }}
          >
            Coloca el código QR del alumno dentro del recuadro.
          </Text>

          <View
            style={{
              flex: 1,
              marginTop: 22,
              marginBottom: 16,
              overflow: "hidden",
              borderWidth: 2,
              borderColor: "#3b82f6",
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
                  borderColor: "#22c55e",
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
                  Validando alumno...
                </Text>
              </View>
            ) : null}
          </View>

          {mensajeEscaneo ? (
            <Text
              style={{
                color: "#fca5a5",
                fontSize: 13,
                fontWeight: "700",
                textAlign: "center",
                marginBottom: 12,
              }}
            >
              {mensajeEscaneo}
            </Text>
          ) : (
            <Text
              style={{
                color: "#94a3b8",
                fontSize: 12,
                textAlign: "center",
                marginBottom: 12,
              }}
            >
              El código debe contener el UUID del alumno.
            </Text>
          )}

          <Pressable
            onPress={cerrarEscaner}
            style={{
              minHeight: 48,
              borderRadius: 12,
              backgroundColor: "#334155",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              style={{
                color: "#ffffff",
                fontSize: 15,
                fontWeight: "700",
              }}
            >
              Cancelar
            </Text>
          </Pressable>
        </View>
      </Modal>

      <Modal
        visible={mostrarAsignacion && alumno !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={cerrarAsignacion}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 18,
            backgroundColor: "rgba(0,0,0,0.58)",
          }}
        >
          <View
            style={{
              maxHeight: "90%",
              borderRadius: 20,
              backgroundColor: colorFondo,
              padding: 18,
            }}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
              contentContainerStyle={{ paddingBottom: 4 }}
            >
              <Text
                style={{
                  color: colorTexto,
                  fontSize: 21,
                  fontWeight: "800",
                  textAlign: "center",
                }}
              >
                Asignar calificación
              </Text>

              <View
                style={{
                  marginTop: 14,
                  borderWidth: 1,
                  borderColor: modoOscuro ? "#166534" : "#bbf7d0",
                  borderRadius: 14,
                  backgroundColor: modoOscuro ? "#052e16" : "#f0fdf4",
                  padding: 13,
                }}
              >
                <Text
                  style={{
                    color: modoOscuro ? "#86efac" : "#15803d",
                    fontSize: 11,
                    fontWeight: "800",
                  }}
                >
                  ALUMNO IDENTIFICADO CORRECTAMENTE
                </Text>

                <Text
                  style={{
                    marginTop: 5,
                    color: modoOscuro ? "#ffffff" : "#14532d",
                    fontSize: 19,
                    fontWeight: "800",
                  }}
                >
                  {alumno?.nombre}
                </Text>
              </View>

              {mensajeGuardado ? (
                <View
                  style={{
                    marginTop: 12,
                    padding: 11,
                    borderWidth: 1,
                    borderColor: modoOscuro ? "#166534" : "#bbf7d0",
                    borderRadius: 12,
                    backgroundColor: modoOscuro ? "#052e16" : "#f0fdf4",
                  }}
                >
                  <Text
                    style={{
                      color: modoOscuro ? "#86efac" : "#15803d",
                      fontSize: 12,
                      fontWeight: "700",
                      lineHeight: 18,
                      textAlign: "center",
                    }}
                  >
                    ✓ {mensajeGuardado}
                  </Text>
                </View>
              ) : null}

              <Text
                style={{
                  marginTop: 18,
                  marginBottom: 9,
                  color: colorTexto,
                  fontSize: 14,
                  fontWeight: "800",
                }}
              >
                Selecciona el trabajo o proyecto
              </Text>

              {trabajos.map((trabajo) => {
                const seleccionado = trabajoId === trabajo.id;

                return (
                  <Pressable
                    key={trabajo.id}
                    onPress={() => {
                      setTrabajoId(trabajo.id);
                      setCalificacion("");
                      setMensajeGuardado("");
                    }}
                    disabled={guardando}
                    style={{
                      minHeight: 52,
                      marginBottom: 8,
                      borderWidth: 1,
                      borderColor: seleccionado ? "#2563eb" : colorBorde,
                      borderRadius: 12,
                      backgroundColor: seleccionado
                        ? modoOscuro
                          ? "#172554"
                          : "#eff6ff"
                        : colorFondo,
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: seleccionado
                          ? modoOscuro
                            ? "#bfdbfe"
                            : "#1d4ed8"
                          : colorTexto,
                        fontSize: 14,
                        fontWeight: "800",
                      }}
                    >
                      {trabajo.nombre}
                    </Text>

                    <Text
                      style={{
                        marginTop: 3,
                        color: colorSecundario,
                        fontSize: 11,
                      }}
                    >
                      {trabajo.tipo_evaluacion === "numerica"
                        ? "Calificación numérica"
                        : trabajo.tipo_evaluacion === "rubrica"
                          ? "Rúbrica"
                          : "Verdadero / Falso"}
                    </Text>
                  </Pressable>
                );
              })}

              {trabajoSeleccionado ? (
                <View style={{ marginTop: 10 }}>
                  <Text
                    style={{
                      marginBottom: 10,
                      color: colorTexto,
                      fontSize: 14,
                      fontWeight: "800",
                    }}
                  >
                    Calificación
                  </Text>

                  {trabajoSeleccionado.tipo_evaluacion === "numerica" ? (
                    <>
                      <TextInput
                        value={calificacion}
                        onChangeText={setCalificacion}
                        placeholder={`${trabajoSeleccionado.calificacion_minima}-${trabajoSeleccionado.calificacion_maxima}`}
                        placeholderTextColor={colorSecundario}
                        keyboardType="decimal-pad"
                        autoCorrect={false}
                        selectTextOnFocus
                        style={{
                          minHeight: 50,
                          borderWidth: 1,
                          borderColor: colorBorde,
                          borderRadius: 12,
                          backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                          paddingHorizontal: 13,
                          color: colorTexto,
                          fontSize: 18,
                          fontWeight: "700",
                          textAlign: "center",
                        }}
                      />

                      <Text
                        style={{
                          marginTop: 7,
                          color: colorSecundario,
                          fontSize: 12,
                          textAlign: "center",
                        }}
                      >
                        Rango: {trabajoSeleccionado.calificacion_minima} a{" "}
                        {trabajoSeleccionado.calificacion_maxima}
                      </Text>

                      <Pressable
                        onPress={() => void guardarNumerica()}
                        disabled={guardando || !calificacion.trim()}
                        style={{
                          marginTop: 14,
                          minHeight: 48,
                          borderRadius: 12,
                          backgroundColor: "#2563eb",
                          alignItems: "center",
                          justifyContent: "center",
                          opacity: guardando || !calificacion.trim() ? 0.6 : 1,
                        }}
                      >
                        {guardando ? (
                          <ActivityIndicator color="#ffffff" />
                        ) : (
                          <Text
                            style={{
                              color: "#ffffff",
                              fontSize: 15,
                              fontWeight: "800",
                            }}
                          >
                            ✓ Guardar calificación
                          </Text>
                        )}
                      </Pressable>
                    </>
                  ) : null}

                  {trabajoSeleccionado.tipo_evaluacion === "rubrica" ? (
                    <View>
                      {rubros.map((rubro) => (
                        <Pressable
                          key={rubro.id}
                          onPress={() =>
                            void guardarValor(`rubrica:${rubro.id}`)
                          }
                          disabled={guardando}
                          style={{
                            minHeight: 50,
                            marginBottom: 8,
                            borderWidth: 1,
                            borderColor: colorBorde,
                            borderRadius: 12,
                            backgroundColor: modoOscuro ? "#1e293b" : "#ffffff",
                            paddingHorizontal: 13,
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            opacity: guardando ? 0.6 : 1,
                          }}
                        >
                          <Text
                            style={{
                              flex: 1,
                              color: colorTexto,
                              fontSize: 14,
                              fontWeight: "700",
                            }}
                          >
                            {rubro.nombre}
                          </Text>

                          <Text
                            style={{
                              marginLeft: 10,
                              color: modoOscuro ? "#93c5fd" : "#2563eb",
                              fontSize: 15,
                              fontWeight: "800",
                            }}
                          >
                            {rubro.puntaje}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}

                  {trabajoSeleccionado.tipo_evaluacion === "verdadero_falso" ? (
                    <View>
                      <Pressable
                        onPress={() => void guardarValor("verdadero")}
                        disabled={guardando}
                        style={{
                          minHeight: 52,
                          borderWidth: 1,
                          borderColor: modoOscuro ? "#166534" : "#bbf7d0",
                          borderRadius: 12,
                          backgroundColor: modoOscuro ? "#052e16" : "#f0fdf4",
                          justifyContent: "center",
                          paddingHorizontal: 13,
                          marginBottom: 9,
                        }}
                      >
                        <Text
                          style={{
                            color: modoOscuro ? "#86efac" : "#15803d",
                            fontSize: 15,
                            fontWeight: "800",
                          }}
                        >
                          Verdadero · Entregó
                        </Text>

                        <Text
                          style={{
                            marginTop: 3,
                            color: colorSecundario,
                            fontSize: 12,
                          }}
                        >
                          Puntaje: {trabajoSeleccionado.calificacion_maxima}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => void guardarValor("falso")}
                        disabled={guardando}
                        style={{
                          minHeight: 52,
                          borderWidth: 1,
                          borderColor: modoOscuro ? "#7f1d1d" : "#fecaca",
                          borderRadius: 12,
                          backgroundColor: modoOscuro ? "#450a0a" : "#fef2f2",
                          justifyContent: "center",
                          paddingHorizontal: 13,
                        }}
                      >
                        <Text
                          style={{
                            color: modoOscuro ? "#fca5a5" : "#dc2626",
                            fontSize: 15,
                            fontWeight: "800",
                          }}
                        >
                          Falso · No entregó
                        </Text>

                        <Text
                          style={{
                            marginTop: 3,
                            color: colorSecundario,
                            fontSize: 12,
                          }}
                        >
                          Puntaje: {trabajoSeleccionado.calificacion_minima}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {guardando &&
                  trabajoSeleccionado.tipo_evaluacion !== "numerica" ? (
                    <ActivityIndicator
                      style={{ marginTop: 10 }}
                      color="#2563eb"
                    />
                  ) : null}
                </View>
              ) : (
                <Text
                  style={{
                    marginTop: 8,
                    color: colorSecundario,
                    fontSize: 12,
                    textAlign: "center",
                  }}
                >
                  Selecciona un trabajo para mostrar las opciones de
                  calificación.
                </Text>
              )}

              <Pressable
                onPress={cerrarAsignacion}
                disabled={guardando}
                style={{
                  marginTop: 18,
                  minHeight: 46,
                  borderWidth: 1,
                  borderColor: colorBorde,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: guardando ? 0.6 : 1,
                }}
              >
                <Text
                  style={{
                    color: colorTexto,
                    fontSize: 14,
                    fontWeight: "800",
                  }}
                >
                  Cancelar
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
