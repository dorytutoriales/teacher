import { ejecutarConTiempoMaximo, obtenerBaseDatos } from "@/lib/database";
import {
  faArrowLeft,
  faCheck,
  faMoon,
  faSun,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import { useEffect, useMemo, useRef, useState } from "react";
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

type ParametrosAsistencias = {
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

type EstadoAsistencia = "presente" | "falta" | "otro";

type RegistroAsistencia = {
  alumno: string;
  fecha: string;
  estado: string;
};

const DIAS_SEMANA = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
];

const MESES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

const ANCHO_NUMERO = 55;
const ANCHO_NOMBRE = 200;
const ANCHO_DIA = 76;

const normalizarTexto = (texto: string) => {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
};

const formatearFechaBaseDatos = (fecha: Date) => {
  const anio = fecha.getFullYear();
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");

  return `${anio}-${mes}-${dia}`;
};

const crearClaveAsistencia = (idAlumno: string, fecha: string) => {
  return `${idAlumno}__${fecha}`;
};

const obtenerDiasDelMes = (fecha: Date) => {
  const anio = fecha.getFullYear();
  const mes = fecha.getMonth();
  const totalDias = new Date(anio, mes + 1, 0).getDate();

  return Array.from({ length: totalDias }, (_, indice) => {
    return new Date(anio, mes, indice + 1, 12, 0, 0, 0);
  });
};

const formatearFechaLarga = (fecha: Date) => {
  return `${DIAS_SEMANA[fecha.getDay()]}, ${fecha.getDate()} de ${MESES[fecha.getMonth()]} de ${fecha.getFullYear()}`;
};

export default function PantallaAsistencias() {
  const router = useRouter();
  const parametros = useLocalSearchParams<ParametrosAsistencias>();
  const { colorScheme, toggleColorScheme } = useColorScheme();
  const modoOscuro = colorScheme === "dark";

  const [alumnos, setAlumnos] = useState<Alumno[]>([]);
  const [busquedaAlumno, setBusquedaAlumno] = useState("");
  const [cargando, setCargando] = useState(true);
  const [asistencias, setAsistencias] = useState<
    Record<string, EstadoAsistencia>
  >({});
  const [celdasGuardando, setCeldasGuardando] = useState<
    Record<string, boolean>
  >({});

  const [mesSeleccionado, setMesSeleccionado] = useState<Date>(() => {
    const hoy = new Date();
    return new Date(hoy.getFullYear(), hoy.getMonth(), 1, 12, 0, 0, 0);
  });

  const [fechaSeleccionada, setFechaSeleccionada] = useState<Date>(() => {
    const hoy = new Date();
    return new Date(
      hoy.getFullYear(),
      hoy.getMonth(),
      hoy.getDate(),
      12,
      0,
      0,
      0,
    );
  });

  const [selectorMesVisible, setSelectorMesVisible] = useState(false);
  const [anioSelectorMes, setAnioSelectorMes] = useState(() =>
    new Date().getFullYear(),
  );

  const [paseAsistenciaVisible, setPaseAsistenciaVisible] = useState(false);
  const [indiceAlumnoPase, setIndiceAlumnoPase] = useState(0);
  const procesandoPaseRef = useRef(false);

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

  const diasMes = useMemo(() => {
    return obtenerDiasDelMes(mesSeleccionado);
  }, [mesSeleccionado]);

  const fechaInicial = useMemo(() => {
    return formatearFechaBaseDatos(
      new Date(
        mesSeleccionado.getFullYear(),
        mesSeleccionado.getMonth(),
        1,
        12,
      ),
    );
  }, [mesSeleccionado]);

  const fechaFinal = useMemo(() => {
    return formatearFechaBaseDatos(
      new Date(
        mesSeleccionado.getFullYear(),
        mesSeleccionado.getMonth() + 1,
        0,
        12,
      ),
    );
  }, [mesSeleccionado]);

  const fechaSeleccionadaTexto = formatearFechaBaseDatos(fechaSeleccionada);

  const abrirSelectorMes = () => {
    setAnioSelectorMes(mesSeleccionado.getFullYear());
    setSelectorMesVisible(true);
  };

  const seleccionarMes = (mes: number) => {
    const anio = anioSelectorMes;
    const ultimoDia = new Date(anio, mes + 1, 0).getDate();
    const dia = Math.min(fechaSeleccionada.getDate(), ultimoDia);
    const nuevaFecha = new Date(anio, mes, dia, 12, 0, 0, 0);

    setMesSeleccionado(new Date(anio, mes, 1, 12, 0, 0, 0));
    setFechaSeleccionada(nuevaFecha);
    setSelectorMesVisible(false);
  };

  const seleccionarDia = (fecha: Date) => {
    setFechaSeleccionada(
      new Date(
        fecha.getFullYear(),
        fecha.getMonth(),
        fecha.getDate(),
        12,
        0,
        0,
        0,
      ),
    );
  };

  const irAHoy = () => {
    const hoy = new Date();
    setMesSeleccionado(
      new Date(hoy.getFullYear(), hoy.getMonth(), 1, 12, 0, 0, 0),
    );
    setFechaSeleccionada(
      new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate(), 12, 0, 0, 0),
    );
    setAnioSelectorMes(hoy.getFullYear());
    setSelectorMesVisible(false);
  };

  /*
   * Carga los alumnos y todas las asistencias del mes seleccionado.
   * Se conserva la misma tabla SQLite y la misma clave alumno/clase/fecha
   * utilizada por las versiones anteriores de la pantalla.
   */
  useEffect(() => {
    let componenteActivo = true;

    const cargarDatos = async () => {
      setCargando(true);

      try {
        if (!idClase) {
          if (componenteActivo) {
            setAlumnos([]);
            setAsistencias({});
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

            CREATE TABLE IF NOT EXISTS asistencias (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              alumno TEXT NOT NULL,
              clase TEXT NOT NULL,
              fecha TEXT NOT NULL,
              estado TEXT NOT NULL,
              UNIQUE(alumno, clase, fecha),
              FOREIGN KEY (alumno)
                REFERENCES alumnos(id)
                ON DELETE CASCADE,
              FOREIGN KEY (clase)
                REFERENCES clase(id)
                ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS indice_asistencias_clase_fecha
            ON asistencias(clase, fecha);

            CREATE INDEX IF NOT EXISTS indice_asistencias_alumno
            ON asistencias(alumno);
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

        const registrosGuardados = await ejecutarConTiempoMaximo(
          db.getAllAsync<RegistroAsistencia>(
            `
              SELECT
                alumno,
                fecha,
                estado
              FROM asistencias
              WHERE clase = ?
                AND fecha >= ?
                AND fecha <= ?;
            `,
            [idClase, fechaInicial, fechaFinal],
          ),
        );

        const asistenciasCargadas: Record<string, EstadoAsistencia> = {};

        registrosGuardados.forEach((registro) => {
          if (
            registro.estado === "presente" ||
            registro.estado === "falta" ||
            registro.estado === "otro"
          ) {
            const clave = crearClaveAsistencia(registro.alumno, registro.fecha);
            asistenciasCargadas[clave] = registro.estado;
          }
        });

        if (componenteActivo) {
          setAlumnos(alumnosGuardados);
          setAsistencias(asistenciasCargadas);
        }
      } catch (error) {
        console.error("Error al cargar asistencias:", error);

        if (componenteActivo) {
          setAlumnos([]);
          setAsistencias({});
        }

        Alert.alert(
          "Error",
          "No fue posible cargar los alumnos y las asistencias.",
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
  }, [fechaFinal, fechaInicial, idClase]);

  /*
   * Conserva el número progresivo original del alumno
   * incluso cuando se utiliza el buscador.
   */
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

  const actualizarAsistenciaLocal = (
    clave: string,
    estado: EstadoAsistencia | undefined,
  ) => {
    setAsistencias((asistenciasActuales) => {
      const nuevasAsistencias = { ...asistenciasActuales };

      if (estado) {
        nuevasAsistencias[clave] = estado;
      } else {
        delete nuevasAsistencias[clave];
      }

      return nuevasAsistencias;
    });
  };

  /*
   * Guarda inmediatamente el estado elegido en el pase de lista.
   * Si SQLite devuelve un error, restaura el estado que tenía la celda.
   */
  const guardarAsistencia = async (
    alumno: Alumno,
    fecha: Date,
    estadoNuevo: EstadoAsistencia,
  ): Promise<boolean> => {
    const fechaTexto = formatearFechaBaseDatos(fecha);
    const clave = crearClaveAsistencia(alumno.id, fechaTexto);
    const estadoAnterior = asistencias[clave];

    setCeldasGuardando((celdasActuales) => ({
      ...celdasActuales,
      [clave]: true,
    }));

    actualizarAsistenciaLocal(clave, estadoNuevo);

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      await ejecutarConTiempoMaximo(
        db.runAsync(
          `
            INSERT INTO asistencias (
              alumno,
              clase,
              fecha,
              estado
            )
            VALUES (?, ?, ?, ?)
            ON CONFLICT(alumno, clase, fecha)
            DO UPDATE SET
              estado = excluded.estado;
          `,
          [alumno.id, idClase, fechaTexto, estadoNuevo],
        ),
      );

      return true;
    } catch (error) {
      console.error("Error al guardar asistencia:", error);
      actualizarAsistenciaLocal(clave, estadoAnterior);

      Alert.alert(
        "Error",
        "No fue posible guardar la asistencia. Inténtalo nuevamente.",
      );

      return false;
    } finally {
      setCeldasGuardando((celdasActuales) => {
        const nuevasCeldas = { ...celdasActuales };
        delete nuevasCeldas[clave];
        return nuevasCeldas;
      });
    }
  };

  const avanzarPaseAsistencia = () => {
    if (indiceAlumnoPase >= alumnos.length - 1) {
      setPaseAsistenciaVisible(false);
      setIndiceAlumnoPase(0);
      Alert.alert(
        "Pase de asistencia finalizado",
        `Se terminó el pase de lista de ${alumnos.length} alumnos para el ${formatearFechaLarga(fechaSeleccionada)}.`,
      );
      return;
    }

    setIndiceAlumnoPase((indiceActual) => indiceActual + 1);
  };

  const registrarEstadoPase = async (estado: EstadoAsistencia) => {
    const alumnoActual = alumnos[indiceAlumnoPase];

    if (!alumnoActual || procesandoPaseRef.current) {
      return;
    }

    procesandoPaseRef.current = true;

    try {
      const guardado = await guardarAsistencia(
        alumnoActual,
        fechaSeleccionada,
        estado,
      );

      if (guardado) {
        avanzarPaseAsistencia();
      }
    } finally {
      procesandoPaseRef.current = false;
    }
  };

  const saltarAlumno = () => {
    if (procesandoPaseRef.current) {
      return;
    }

    avanzarPaseAsistencia();
  };

  const regresarAlumno = () => {
    if (procesandoPaseRef.current) {
      return;
    }

    setIndiceAlumnoPase((indiceActual) => Math.max(0, indiceActual - 1));
  };

  const abrirPaseAsistencia = () => {
    if (cargando) {
      return;
    }

    if (alumnos.length === 0) {
      Alert.alert(
        "Sin alumnos",
        "Agrega alumnos a esta clase antes de pasar asistencia.",
      );
      return;
    }

    setIndiceAlumnoPase(0);
    setPaseAsistenciaVisible(true);
  };

  const cerrarPaseAsistencia = () => {
    if (procesandoPaseRef.current) {
      return;
    }

    setPaseAsistenciaVisible(false);
    setIndiceAlumnoPase(0);
  };

  const anchoTabla = ANCHO_NUMERO + ANCHO_NOMBRE + ANCHO_DIA * diasMes.length;
  const alumnoActual = alumnos[indiceAlumnoPase];
  const claveAlumnoActual = alumnoActual
    ? crearClaveAsistencia(alumnoActual.id, fechaSeleccionadaTexto)
    : "";
  const estadoAlumnoActual = alumnoActual
    ? asistencias[claveAlumnoActual]
    : undefined;
  const guardandoPase = Boolean(celdasGuardando[claveAlumnoActual]);

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
        }}
      />

      {/* Selector de mes y año */}
      <Modal
        visible={selectorMesVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectorMesVisible(false)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 20,
            backgroundColor: "rgba(0, 0, 0, 0.50)",
          }}
        >
          <View
            style={{ maxHeight: "82%" }}
            className="overflow-hidden rounded-3xl bg-white dark:bg-slate-900"
          >
            <View className="border-b border-slate-200 px-5 pb-4 pt-5 dark:border-slate-700">
              <Text className="text-center text-xl font-bold text-black dark:text-white">
                Seleccionar mes
              </Text>
              <Text className="mt-1 text-center text-sm text-slate-500 dark:text-slate-400">
                Elige el mes y después selecciona el día para tomar asistencia
              </Text>
            </View>

            <View className="flex-row items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
              <Pressable
                onPress={() =>
                  setAnioSelectorMes((anioActual) => anioActual - 1)
                }
                accessibilityRole="button"
                accessibilityLabel="Año anterior"
                className="h-10 w-10 items-center justify-center rounded-full bg-blue-100 active:opacity-70 dark:bg-slate-800"
              >
                <Text className="text-3xl font-bold leading-8 text-blue-600 dark:text-blue-400">
                  ‹
                </Text>
              </Pressable>

              <Text className="text-lg font-bold text-black dark:text-white">
                {anioSelectorMes}
              </Text>

              <Pressable
                onPress={() =>
                  setAnioSelectorMes((anioActual) => anioActual + 1)
                }
                accessibilityRole="button"
                accessibilityLabel="Año siguiente"
                className="h-10 w-10 items-center justify-center rounded-full bg-blue-100 active:opacity-70 dark:bg-slate-800"
              >
                <Text className="text-3xl font-bold leading-8 text-blue-600 dark:text-blue-400">
                  ›
                </Text>
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator
              contentContainerStyle={{
                paddingHorizontal: 16,
                paddingTop: 16,
                paddingBottom: 12,
              }}
            >
              <View className="flex-row flex-wrap justify-between">
                {MESES.map((mes, indice) => {
                  const seleccionado =
                    mesSeleccionado.getFullYear() === anioSelectorMes &&
                    mesSeleccionado.getMonth() === indice;

                  return (
                    <Pressable
                      key={`${anioSelectorMes}-${mes}`}
                      onPress={() => seleccionarMes(indice)}
                      accessibilityRole="button"
                      accessibilityLabel={`Seleccionar ${mes} de ${anioSelectorMes}`}
                      style={{ width: "31%" }}
                      className={`mb-3 min-h-14 items-center justify-center rounded-2xl border px-2 py-3 active:opacity-70 ${
                        seleccionado
                          ? "border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950"
                          : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                      }`}
                    >
                      <Text
                        className={`text-center text-sm font-bold ${
                          seleccionado
                            ? "text-blue-600 dark:text-blue-400"
                            : "text-slate-700 dark:text-slate-200"
                        }`}
                      >
                        {mes}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>

            <View className="border-t border-slate-200 px-4 py-3 dark:border-slate-700">
              <Pressable
                onPress={irAHoy}
                accessibilityRole="button"
                accessibilityLabel="Ir al mes y día de hoy"
                className="min-h-11 items-center justify-center rounded-xl bg-blue-600 px-4 active:opacity-70"
              >
                <Text className="font-bold text-white">Mes actual y hoy</Text>
              </Pressable>

              <Pressable
                onPress={() => setSelectorMesVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Cerrar selector de mes"
                className="mt-2 min-h-11 items-center justify-center rounded-xl bg-slate-100 px-4 active:opacity-70 dark:bg-slate-800"
              >
                <Text className="font-semibold text-slate-700 dark:text-slate-200">
                  Cerrar
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Ventana del pase de asistencia */}
      <Modal
        visible={paseAsistenciaVisible}
        transparent
        animationType="fade"
        onRequestClose={cerrarPaseAsistencia}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 20,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
          }}
        >
          <View className="overflow-hidden rounded-3xl bg-white dark:bg-slate-900">
            <View className="border-b border-slate-200 px-5 pb-4 pt-5 dark:border-slate-700">
              <View className="flex-row items-center justify-between">
                <Text className="text-lg font-bold text-black dark:text-white">
                  Pase de asistencia
                </Text>

                <Pressable
                  onPress={cerrarPaseAsistencia}
                  disabled={guardandoPase}
                  accessibilityRole="button"
                  accessibilityLabel="Cerrar pase de asistencia"
                  className="rounded-xl bg-slate-100 px-3 py-2 active:opacity-70 dark:bg-slate-800"
                >
                  <Text className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Cerrar
                  </Text>
                </Pressable>
              </View>

              <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
                {formatearFechaLarga(fechaSeleccionada)}
              </Text>
            </View>

            {alumnoActual ? (
              <View className="p-5">
                <Text className="text-center text-sm font-semibold text-blue-600 dark:text-blue-400">
                  Alumno {indiceAlumnoPase + 1} de {alumnos.length}
                </Text>

                <Text className="mt-3 text-center text-2xl font-bold text-black dark:text-white">
                  {alumnoActual.nombre}
                </Text>

                {estadoAlumnoActual ? (
                  <View className="mt-3 items-center">
                    <Text className="text-xs text-slate-500 dark:text-slate-400">
                      Registro actual:{" "}
                      {estadoAlumnoActual === "presente"
                        ? "Asistió"
                        : estadoAlumnoActual === "falta"
                          ? "No asistió"
                          : "Otro"}
                    </Text>
                  </View>
                ) : null}

                {guardandoPase ? (
                  <View className="mt-4 items-center">
                    <ActivityIndicator
                      size="small"
                      color={modoOscuro ? "#60a5fa" : "#2563eb"}
                    />
                    <Text className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      Guardando asistencia...
                    </Text>
                  </View>
                ) : null}

                <View className="mt-6 gap-3">
                  <Pressable
                    onPress={() => void registrarEstadoPase("presente")}
                    disabled={guardandoPase}
                    accessibilityRole="button"
                    accessibilityLabel="Registrar que asistió"
                    className={`min-h-14 items-center justify-center rounded-2xl bg-green-600 px-4 active:opacity-70 ${
                      guardandoPase ? "opacity-50" : ""
                    }`}
                  >
                    <Text className="text-base font-bold text-white">
                      Asistió
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void registrarEstadoPase("falta")}
                    disabled={guardandoPase}
                    accessibilityRole="button"
                    accessibilityLabel="Registrar que no asistió"
                    className={`min-h-14 items-center justify-center rounded-2xl bg-red-600 px-4 active:opacity-70 ${
                      guardandoPase ? "opacity-50" : ""
                    }`}
                  >
                    <Text className="text-base font-bold text-white">
                      No asistió
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void registrarEstadoPase("otro")}
                    disabled={guardandoPase}
                    accessibilityRole="button"
                    accessibilityLabel="Registrar otro estado de asistencia"
                    className={`min-h-14 items-center justify-center rounded-2xl bg-amber-500 px-4 active:opacity-70 ${
                      guardandoPase ? "opacity-50" : ""
                    }`}
                  >
                    <Text className="text-base font-bold text-white">Otro</Text>
                  </Pressable>
                </View>

                <View className="mt-4 flex-row gap-3">
                  <Pressable
                    onPress={saltarAlumno}
                    disabled={guardandoPase}
                    accessibilityRole="button"
                    accessibilityLabel="Saltar alumno sin modificar su asistencia"
                    className={`min-h-12 flex-1 items-center justify-center rounded-xl bg-slate-200 px-3 active:opacity-70 dark:bg-slate-700 ${
                      guardandoPase ? "opacity-50" : ""
                    }`}
                  >
                    <Text className="font-bold text-slate-800 dark:text-white">
                      Saltar
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={regresarAlumno}
                    disabled={indiceAlumnoPase === 0 || guardandoPase}
                    accessibilityRole="button"
                    accessibilityLabel="Regresar al alumno anterior"
                    className={`min-h-12 flex-1 items-center justify-center rounded-xl bg-blue-100 px-3 active:opacity-70 dark:bg-blue-950 ${
                      indiceAlumnoPase === 0 || guardandoPase
                        ? "opacity-40"
                        : ""
                    }`}
                  >
                    <Text className="font-bold text-blue-700 dark:text-blue-300">
                      Regresar
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View className="p-6">
                <Text className="text-center text-base text-slate-600 dark:text-slate-300">
                  No hay alumnos disponibles para el pase de asistencia.
                </Text>
              </View>
            )}
          </View>
        </View>
      </Modal>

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
          {/* Botón regresar y modo claro / oscuro */}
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

          {/* Encabezado */}
          <View className="mt-3 items-center">
            <Text className="text-center text-3xl font-bold text-blue-600 dark:text-blue-400">
              Dory Teacher
            </Text>

            <Text className="mt-2 text-center text-xl font-bold text-black dark:text-white">
              {nombreClase}
            </Text>

            <Text className="mt-1 text-center text-base font-semibold text-slate-600 dark:text-slate-300">
              Asistencias
            </Text>
          </View>

          {/* Selector del mes y día */}
          <View className="mt-4 flex-row items-center justify-center">
            <Pressable
              onPress={abrirSelectorMes}
              accessibilityRole="button"
              accessibilityLabel="Seleccionar mes de asistencia"
              className="min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 active:opacity-70 dark:bg-blue-500"
            >
              <Text className="text-center text-sm font-bold text-white">
                {MESES[mesSeleccionado.getMonth()]}{" "}
                {mesSeleccionado.getFullYear()}
              </Text>
            </Pressable>

            <View className="ml-3 min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 dark:border-slate-700 dark:bg-slate-900">
              <Text className="text-center text-sm font-semibold text-slate-700 dark:text-slate-200">
                Día {fechaSeleccionada.getDate()}
              </Text>
            </View>
          </View>

          <View className="mt-3 flex-row items-center justify-between">
            <Text className="text-sm font-bold text-slate-700 dark:text-slate-200">
              Selecciona el día
            </Text>

            <Pressable
              onPress={irAHoy}
              accessibilityRole="button"
              accessibilityLabel="Seleccionar el día de hoy"
              className="rounded-lg px-3 py-1 active:opacity-70"
            >
              <Text className="text-sm font-bold text-blue-600 dark:text-blue-400">
                Hoy
              </Text>
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="mt-2 max-h-16 flex-grow-0"
            contentContainerStyle={{ paddingRight: 4 }}
          >
            {diasMes.map((fecha) => {
              const fechaTexto = formatearFechaBaseDatos(fecha);
              const seleccionada = fechaTexto === fechaSeleccionadaTexto;
              const hoy = new Date();
              const esHoy =
                fecha.getFullYear() === hoy.getFullYear() &&
                fecha.getMonth() === hoy.getMonth() &&
                fecha.getDate() === hoy.getDate();

              return (
                <Pressable
                  key={fechaTexto}
                  onPress={() => seleccionarDia(fecha)}
                  accessibilityRole="button"
                  accessibilityLabel={`Seleccionar ${formatearFechaLarga(fecha)}`}
                  className={`mr-2 min-w-14 items-center justify-center rounded-xl border px-3 py-2 active:opacity-70 ${
                    seleccionada
                      ? "border-blue-500 bg-blue-600 dark:border-blue-400 dark:bg-blue-500"
                      : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                  }`}
                >
                  <Text
                    className={`text-[10px] font-semibold ${
                      seleccionada
                        ? "text-blue-100"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {DIAS_SEMANA[fecha.getDay()].slice(0, 3)}
                  </Text>
                  <Text
                    className={`text-base font-bold ${
                      seleccionada
                        ? "text-white"
                        : "text-slate-800 dark:text-slate-100"
                    }`}
                  >
                    {fecha.getDate()}
                  </Text>
                  {esHoy ? (
                    <Text
                      className={`text-[9px] font-bold ${
                        seleccionada
                          ? "text-blue-100"
                          : "text-blue-600 dark:text-blue-400"
                      }`}
                    >
                      Hoy
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            onPress={abrirPaseAsistencia}
            disabled={cargando || alumnos.length === 0}
            accessibilityRole="button"
            accessibilityLabel="Pasar asistencia del día seleccionado"
            className={`mt-3 min-h-12 items-center justify-center rounded-2xl bg-green-600 px-4 active:opacity-70 ${
              cargando || alumnos.length === 0 ? "opacity-50" : ""
            }`}
          >
            <Text className="text-base font-bold text-white">
              Pasar asistencia
            </Text>
          </Pressable>

          {/* Búsqueda de alumnos */}
          <TextInput
            value={busquedaAlumno}
            onChangeText={setBusquedaAlumno}
            placeholder="Buscar alumno..."
            placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Buscar alumnos"
            className="mt-3 min-h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-base text-black dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />

          {/* Leyenda de los estados */}
          <View className="mt-3 rounded-xl bg-blue-50 px-3 py-3 dark:bg-slate-900">
            <Text className="text-center text-xs text-slate-600 dark:text-slate-300">
              ✓ Asistió · ✕ No asistió · OTR Otro · — Sin registro
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
              {formatearFechaLarga(fechaSeleccionada)}
            </Text>
          </View>

          {/* Tabla mensual */}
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
                  Agrega alumnos desde la pantalla Alumnos para tomar
                  asistencia.
                </Text>
              </View>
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
                horizontal
                nestedScrollEnabled
                showsHorizontalScrollIndicator
                style={{ flex: 1 }}
              >
                <View
                  style={{
                    width: anchoTabla,
                    flex: 1,
                  }}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                >
                  {/* Encabezados de la tabla */}
                  <View className="flex-row bg-blue-50 dark:bg-slate-800">
                    <View
                      style={{ width: ANCHO_NUMERO }}
                      className="items-center justify-center border-r border-slate-200 px-1 py-3 dark:border-slate-700"
                    >
                      <Text className="text-center text-sm font-bold text-slate-700 dark:text-slate-200">
                        N.º
                      </Text>
                    </View>

                    <View
                      style={{ width: ANCHO_NOMBRE }}
                      className="justify-center border-r border-slate-200 px-3 py-3 dark:border-slate-700"
                    >
                      <Text className="text-center text-sm font-bold text-slate-700 dark:text-slate-200">
                        Alumno
                      </Text>
                    </View>

                    {diasMes.map((fecha) => {
                      const fechaTexto = formatearFechaBaseDatos(fecha);
                      const seleccionada =
                        fechaTexto === fechaSeleccionadaTexto;

                      return (
                        <View
                          key={fechaTexto}
                          style={{ width: ANCHO_DIA }}
                          className={`items-center justify-center border-r border-slate-200 px-1 py-2 dark:border-slate-700 ${
                            seleccionada ? "bg-blue-100 dark:bg-blue-950" : ""
                          }`}
                        >
                          <Text
                            className={`text-center text-[10px] font-bold ${
                              seleccionada
                                ? "text-blue-700 dark:text-blue-300"
                                : "text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            {DIAS_SEMANA[fecha.getDay()].slice(0, 3)}
                          </Text>
                          <Text
                            className={`mt-1 text-base font-bold ${
                              seleccionada
                                ? "text-blue-700 dark:text-blue-300"
                                : "text-black dark:text-white"
                            }`}
                          >
                            {fecha.getDate()}
                          </Text>
                        </View>
                      );
                    })}
                  </View>

                  {/* Filas de alumnos; las celdas solo muestran el estado guardado */}
                  <ScrollView
                    nestedScrollEnabled
                    showsVerticalScrollIndicator
                    style={{ flex: 1 }}
                  >
                    {alumnosFiltrados.map((alumno, indiceFiltrado) => {
                      const numeroAlumno =
                        numeroPorAlumno.get(alumno.id) ?? indiceFiltrado + 1;

                      return (
                        <View
                          key={alumno.id}
                          className="flex-row border-t border-slate-200 dark:border-slate-700"
                        >
                          <View
                            style={{
                              width: ANCHO_NUMERO,
                              minHeight: 64,
                            }}
                            className="items-center justify-center border-r border-slate-200 px-1 dark:border-slate-700"
                          >
                            <View className="h-9 w-9 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-950">
                              <Text className="font-bold text-blue-600 dark:text-blue-400">
                                {numeroAlumno}
                              </Text>
                            </View>
                          </View>

                          <View
                            style={{
                              width: ANCHO_NOMBRE,
                              minHeight: 64,
                            }}
                            className="justify-center border-r border-slate-200 px-3 py-2 dark:border-slate-700"
                          >
                            <Text
                              numberOfLines={2}
                              className="text-sm font-medium text-black dark:text-white"
                            >
                              {alumno.nombre}
                            </Text>
                          </View>

                          {diasMes.map((fecha) => {
                            const fechaTexto = formatearFechaBaseDatos(fecha);
                            const clave = crearClaveAsistencia(
                              alumno.id,
                              fechaTexto,
                            );
                            const estado = asistencias[clave];
                            const seleccionada =
                              fechaTexto === fechaSeleccionadaTexto;

                            return (
                              <View
                                key={clave}
                                style={{
                                  width: ANCHO_DIA,
                                  minHeight: 64,
                                }}
                                className={`items-center justify-center border-r border-slate-200 dark:border-slate-700 ${
                                  seleccionada
                                    ? "bg-blue-50/70 dark:bg-blue-950/30"
                                    : ""
                                }`}
                              >
                                {estado === "presente" ? (
                                  <View className="h-9 w-9 items-center justify-center rounded-lg bg-green-50 dark:bg-green-950">
                                    <FontAwesomeIcon
                                      icon={faCheck}
                                      size={20}
                                      color="#16a34a"
                                    />
                                  </View>
                                ) : estado === "falta" ? (
                                  <View className="h-9 w-9 items-center justify-center rounded-lg bg-red-50 dark:bg-red-950">
                                    <FontAwesomeIcon
                                      icon={faXmark}
                                      size={20}
                                      color="#dc2626"
                                    />
                                  </View>
                                ) : estado === "otro" ? (
                                  <View className="h-9 w-9 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-950">
                                    <Text className="text-[10px] font-extrabold text-amber-700 dark:text-amber-300">
                                      OTR
                                    </Text>
                                  </View>
                                ) : (
                                  <Text className="text-lg font-medium text-slate-300 dark:text-slate-600">
                                    —
                                  </Text>
                                )}
                              </View>
                            );
                          })}
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </SafeAreaView>
    </>
  );
}