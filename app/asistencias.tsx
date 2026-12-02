import { ejecutarConTiempoMaximo, obtenerBaseDatos } from "@/lib/database";
import {
  faArrowLeft,
  faCheck,
  faMoon,
  faSun,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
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
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as XLSX from "xlsx";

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

type EstadoAsistencia = "presente" | "falta" | "otro" | `otro:${string}`;

type OpcionOtroAsistencia = {
  id: string;
  clase: string;
  nombre: string;
  posicion: number;
};

type RegistroAsistencia = {
  alumno: string;
  fecha: string;
  estado: string;
};

type FormatoExportacionAsistencia = "pdf" | "word" | "excel";

const DIAS_SEMANA = [
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
  "Domingo",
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

const obtenerNombreDia = (fecha: Date) => {
  // JavaScript considera domingo como 0; aquí la semana comienza en lunes.
  return DIAS_SEMANA[(fecha.getDay() + 6) % 7];
};

const obtenerSemanasDelMes = (fecha: Date): Array<Array<Date | null>> => {
  const dias = obtenerDiasDelMes(fecha);
  const espaciosIniciales = (dias[0].getDay() + 6) % 7;
  const celdas: Array<Date | null> = [
    ...Array.from({ length: espaciosIniciales }, () => null),
    ...dias,
  ];

  while (celdas.length % 7 !== 0) {
    celdas.push(null);
  }

  const semanas: Array<Array<Date | null>> = [];

  for (let indice = 0; indice < celdas.length; indice += 7) {
    semanas.push(celdas.slice(indice, indice + 7));
  }

  return semanas;
};

const formatearFechaLarga = (fecha: Date) => {
  return `${obtenerNombreDia(fecha)}, ${fecha.getDate()} de ${MESES[fecha.getMonth()]} de ${fecha.getFullYear()}`;
};

const escaparTextoExportacion = (valor: string) => {
  return valor
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

const normalizarNombreArchivoExportacion = (valor: string) => {
  return (
    normalizarTexto(valor)
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "clase"
  );
};

export default function PantallaAsistencias() {
  const router = useRouter();
  const { width: anchoPantalla } = useWindowDimensions();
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
  const [opcionesOtro, setOpcionesOtro] = useState<OpcionOtroAsistencia[]>([]);
  const [definirOtroVisible, setDefinirOtroVisible] = useState(false);
  const [nombreOpcionOtro, setNombreOpcionOtro] = useState("");
  const [opcionOtroEditandoId, setOpcionOtroEditandoId] = useState<
    string | null
  >(null);
  const [guardandoOpcionOtro, setGuardandoOpcionOtro] = useState(false);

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
  const [seleccionOtroVisible, setSeleccionOtroVisible] = useState(false);
  const procesandoPaseRef = useRef(false);

  const [asistenciaEditando, setAsistenciaEditando] = useState<Alumno | null>(
    null,
  );
  const [modalEditarAsistenciaVisible, setModalEditarAsistenciaVisible] =
    useState(false);
  const [estadoEdicion, setEstadoEdicion] = useState<EstadoAsistencia | "">("");
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const [modalExportarAsistenciasVisible, setModalExportarAsistenciasVisible] =
    useState(false);
  const [exportandoAsistencias, setExportandoAsistencias] = useState(false);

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

  const semanasMes = useMemo(() => {
    return obtenerSemanasDelMes(mesSeleccionado);
  }, [mesSeleccionado]);

  const obtenerEtiquetaEstado = (estado?: EstadoAsistencia) => {
    if (estado === "presente") {
      return "Asistió";
    }

    if (estado === "falta") {
      return "No asistió";
    }

    if (estado?.startsWith("otro:")) {
      return estado.slice("otro:".length);
    }

    return estado === "otro" ? "Otro" : "Sin registro";
  };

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
            setOpcionesOtro([]);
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

            CREATE TABLE IF NOT EXISTS opciones_otro_asistencia (
              id TEXT PRIMARY KEY NOT NULL,
              clase TEXT NOT NULL,
              nombre TEXT NOT NULL,
              posicion INTEGER NOT NULL DEFAULT 0,
              UNIQUE(clase, nombre),
              FOREIGN KEY (clase)
                REFERENCES clase(id)
                ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS indice_opciones_otro_clase
            ON opciones_otro_asistencia(clase);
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

        const opcionesOtroGuardadas = await ejecutarConTiempoMaximo(
          db.getAllAsync<OpcionOtroAsistencia>(
            `
              SELECT id, clase, nombre, posicion
              FROM opciones_otro_asistencia
              WHERE clase = ?
              ORDER BY posicion ASC, nombre COLLATE NOCASE ASC;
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
            registro.estado === "otro" ||
            registro.estado.startsWith("otro:")
          ) {
            const clave = crearClaveAsistencia(registro.alumno, registro.fecha);
            asistenciasCargadas[clave] = registro.estado as EstadoAsistencia;
          }
        });

        if (componenteActivo) {
          setAlumnos(alumnosGuardados);
          setAsistencias(asistenciasCargadas);
          setOpcionesOtro(opcionesOtroGuardadas);
        }
      } catch (error) {
        console.error("Error al cargar asistencias:", error);

        if (componenteActivo) {
          setAlumnos([]);
          setAsistencias({});
          setOpcionesOtro([]);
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

  const abrirDefinirOtro = () => {
    setNombreOpcionOtro("");
    setOpcionOtroEditandoId(null);
    setDefinirOtroVisible(true);
  };

  const cerrarDefinirOtro = () => {
    if (guardandoOpcionOtro) {
      return;
    }

    setDefinirOtroVisible(false);
    setNombreOpcionOtro("");
    setOpcionOtroEditandoId(null);
  };

  const guardarOpcionOtro = async () => {
    const nombre = nombreOpcionOtro.trim();

    if (!nombre) {
      Alert.alert("Falta el nombre", "Escribe el nombre de la opción.");
      return;
    }

    if (!idClase || guardandoOpcionOtro) {
      return;
    }

    setGuardandoOpcionOtro(true);

    try {
      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());

      if (opcionOtroEditandoId) {
        await ejecutarConTiempoMaximo(
          db.runAsync(
            `
              UPDATE opciones_otro_asistencia
              SET nombre = ?
              WHERE id = ? AND clase = ?;
            `,
            [nombre, opcionOtroEditandoId, idClase],
          ),
        );
      } else {
        const id = `otro_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

        await ejecutarConTiempoMaximo(
          db.runAsync(
            `
              INSERT INTO opciones_otro_asistencia (
                id,
                clase,
                nombre,
                posicion
              )
              VALUES (?, ?, ?, ?);
            `,
            [id, idClase, nombre, opcionesOtro.length + 1],
          ),
        );
      }

      const opcionesActualizadas = await ejecutarConTiempoMaximo(
        db.getAllAsync<OpcionOtroAsistencia>(
          `
            SELECT id, clase, nombre, posicion
            FROM opciones_otro_asistencia
            WHERE clase = ?
            ORDER BY posicion ASC, nombre COLLATE NOCASE ASC;
          `,
          [idClase],
        ),
      );

      setOpcionesOtro(opcionesActualizadas);
      setNombreOpcionOtro("");
      setOpcionOtroEditandoId(null);
    } catch (error) {
      console.error("Error al guardar opción de asistencia:", error);
      Alert.alert(
        "No se pudo guardar",
        "Comprueba que la opción no exista ya y vuelve a intentarlo.",
      );
    } finally {
      setGuardandoOpcionOtro(false);
    }
  };

  const editarOpcionOtro = (opcion: OpcionOtroAsistencia) => {
    setOpcionOtroEditandoId(opcion.id);
    setNombreOpcionOtro(opcion.nombre);
  };

  const eliminarOpcionOtro = (opcion: OpcionOtroAsistencia) => {
    Alert.alert(
      "Eliminar opción",
      `¿Quieres eliminar la opción «${opcion.nombre}»? Los registros anteriores conservarán el texto guardado.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              try {
                const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());
                await ejecutarConTiempoMaximo(
                  db.runAsync(
                    `
                      DELETE FROM opciones_otro_asistencia
                      WHERE id = ? AND clase = ?;
                    `,
                    [opcion.id, idClase],
                  ),
                );
                setOpcionesOtro((actuales) =>
                  actuales.filter((actual) => actual.id !== opcion.id),
                );
                if (opcionOtroEditandoId === opcion.id) {
                  setOpcionOtroEditandoId(null);
                  setNombreOpcionOtro("");
                }
              } catch (error) {
                console.error("Error al eliminar opción de asistencia:", error);
                Alert.alert("Error", "No fue posible eliminar la opción.");
              }
            })();
          },
        },
      ],
    );
  };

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

  const abrirEdicionAsistencia = (alumno: Alumno) => {
    const clave = crearClaveAsistencia(alumno.id, fechaSeleccionadaTexto);
    setAsistenciaEditando(alumno);
    setEstadoEdicion(asistencias[clave] ?? "");
    setModalEditarAsistenciaVisible(true);
  };

  const cerrarEdicionAsistencia = () => {
    if (guardandoEdicion) {
      return;
    }

    setModalEditarAsistenciaVisible(false);
    setAsistenciaEditando(null);
    setEstadoEdicion("");
  };

  const guardarEdicionAsistencia = async () => {
    if (!asistenciaEditando || !estadoEdicion || guardandoEdicion) {
      if (!estadoEdicion) {
        Alert.alert(
          "Selecciona un estado",
          "Elige el estado de asistencia que deseas guardar.",
        );
      }
      return;
    }

    setGuardandoEdicion(true);
    try {
      const guardado = await guardarAsistencia(
        asistenciaEditando,
        fechaSeleccionada,
        estadoEdicion,
      );

      if (guardado) {
        setModalEditarAsistenciaVisible(false);
        setAsistenciaEditando(null);
        setEstadoEdicion("");
      }
    } finally {
      setGuardandoEdicion(false);
    }
  };

  const eliminarAsistenciaEditada = () => {
    if (!asistenciaEditando || guardandoEdicion) {
      return;
    }

    const alumno = asistenciaEditando;
    const fechaTexto = fechaSeleccionadaTexto;
    const clave = crearClaveAsistencia(alumno.id, fechaTexto);

    if (!asistencias[clave]) {
      cerrarEdicionAsistencia();
      return;
    }

    Alert.alert(
      "Eliminar asistencia",
      `¿Quieres eliminar el registro de ${alumno.nombre} del ${formatearFechaLarga(fechaSeleccionada)}?`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setGuardandoEdicion(true);
              setCeldasGuardando((actuales) => ({
                ...actuales,
                [clave]: true,
              }));

              try {
                const db = await ejecutarConTiempoMaximo(obtenerBaseDatos());
                await ejecutarConTiempoMaximo(
                  db.runAsync(
                    `
                      DELETE FROM asistencias
                      WHERE alumno = ? AND clase = ? AND fecha = ?;
                    `,
                    [alumno.id, idClase, fechaTexto],
                  ),
                );

                actualizarAsistenciaLocal(clave, undefined);
                setModalEditarAsistenciaVisible(false);
                setAsistenciaEditando(null);
                setEstadoEdicion("");
              } catch (error) {
                console.error("Error al eliminar asistencia:", error);
                Alert.alert(
                  "Error",
                  "No fue posible eliminar el registro de asistencia.",
                );
              } finally {
                setCeldasGuardando((actuales) => {
                  const nuevas = { ...actuales };
                  delete nuevas[clave];
                  return nuevas;
                });
                setGuardandoEdicion(false);
              }
            })();
          },
        },
      ],
    );
  };

  const exportarAsistencias = async (formato: FormatoExportacionAsistencia) => {
    if (exportandoAsistencias) {
      return;
    }

    if (alumnos.length === 0) {
      Alert.alert("Sin alumnos", "No hay alumnos para exportar.");
      return;
    }

    setExportandoAsistencias(true);

    try {
      const disponible = await Sharing.isAvailableAsync();
      if (!disponible) {
        throw new Error(
          "La función para compartir archivos no está disponible.",
        );
      }

      const fechaLarga = formatearFechaLarga(fechaSeleccionada);
      const registros = alumnos.map((alumno, indice) => {
        const clave = crearClaveAsistencia(alumno.id, fechaSeleccionadaTexto);
        return {
          numero: alumno.posicion > 0 ? alumno.posicion : indice + 1,
          nombre: alumno.nombre,
          estado: obtenerEtiquetaEstado(asistencias[clave]),
        };
      });

      const filasHtml = registros
        .map(
          (registro) =>
            `<tr><td>${registro.numero}</td><td>${escaparTextoExportacion(registro.nombre)}</td><td>${escaparTextoExportacion(registro.estado)}</td></tr>`,
        )
        .join("");

      const escuela = obtenerParametro(parametros.escuela, "");
      const grupo = obtenerParametro(parametros.grupo, "");
      const datosContexto = [
        escuela
          ? `<p><strong>Escuela:</strong> ${escaparTextoExportacion(escuela)}</p>`
          : "",
        grupo
          ? `<p><strong>Grupo:</strong> ${escaparTextoExportacion(grupo)}</p>`
          : "",
      ].join("");

      const html =
        '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"/><title>Asistencia</title>' +
        "<style>" +
        "@page{size:A4 portrait;margin:14mm;}body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:0;}h1{font-size:22px;text-align:center;color:#1d4ed8;margin:0 0 5px;}h2{font-size:17px;text-align:center;margin:0 0 8px;}p{font-size:11px;margin:4px 0;text-align:center;color:#475569;}table{width:100%;border-collapse:collapse;margin-top:18px;}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;font-size:11px;}th{background:#dbeafe;color:#1e3a8a;}tr{page-break-inside:avoid;}" +
        "</style></head><body><h1>Dory Teacher</h1><h2>" +
        escaparTextoExportacion(nombreClase) +
        " · Asistencias</h2><p>" +
        escaparTextoExportacion(fechaLarga) +
        "</p>" +
        datosContexto +
        "<table><thead><tr><th style='width:12%'>N.º</th><th>Alumno</th><th style='width:30%'>Estado</th></tr></thead><tbody>" +
        filasHtml +
        "</tbody></table></body></html>";

      const nombreBase =
        "asistencia_" +
        normalizarNombreArchivoExportacion(nombreClase) +
        "_" +
        fechaSeleccionadaTexto;

      if (formato === "pdf") {
        const archivoPDF = await Print.printToFileAsync({
          html,
          width: 595,
          height: 842,
        });

        await Sharing.shareAsync(archivoPDF.uri, {
          mimeType: "application/pdf",
          dialogTitle: "Compartir asistencia en PDF",
        });
        setModalExportarAsistenciasVisible(false);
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
          dialogTitle: "Compartir asistencia en Word",
        });
        setModalExportarAsistenciasVisible(false);
        return;
      }

      const filasExcel: (string | number)[][] = [
        ["Dory Teacher"],
        ["Clase", nombreClase],
        ["Fecha", fechaLarga],
      ];
      if (escuela) filasExcel.push(["Escuela", escuela]);
      if (grupo) filasExcel.push(["Grupo", grupo]);
      filasExcel.push([]);
      filasExcel.push(["N.º", "Alumno", "Estado"]);
      registros.forEach((registro) => {
        filasExcel.push([registro.numero, registro.nombre, registro.estado]);
      });

      const hoja = XLSX.utils.aoa_to_sheet(filasExcel);
      hoja["!cols"] = [{ wch: 8 }, { wch: 34 }, { wch: 24 }];
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, hoja, "Asistencia");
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
        dialogTitle: "Compartir asistencia en Excel",
      });
      setModalExportarAsistenciasVisible(false);
    } catch (error) {
      console.error("Error al exportar asistencias:", error);
      Alert.alert(
        "Error al exportar",
        "No fue posible generar o compartir el archivo de asistencia. Inténtalo nuevamente.",
      );
    } finally {
      setExportandoAsistencias(false);
    }
  };

  const avanzarPaseAsistencia = () => {
    setSeleccionOtroVisible(false);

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

    setSeleccionOtroVisible(false);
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
    setSeleccionOtroVisible(false);
    setPaseAsistenciaVisible(true);
  };

  const cerrarPaseAsistencia = () => {
    if (procesandoPaseRef.current) {
      return;
    }

    setPaseAsistenciaVisible(false);
    setIndiceAlumnoPase(0);
    setSeleccionOtroVisible(false);
  };

  const anchoTablaDisponible = Math.max(240, anchoPantalla - 40);
  const anchoNumeroTabla = 42;
  const anchoEstadoTabla = 112;
  const anchoNombreTabla = Math.max(
    100,
    anchoTablaDisponible - anchoNumeroTabla - anchoEstadoTabla,
  );
  const anchoTabla = anchoNumeroTabla + anchoNombreTabla + anchoEstadoTabla;
  const alumnoActual = alumnos[indiceAlumnoPase];
  const claveAlumnoActual = alumnoActual
    ? crearClaveAsistencia(alumnoActual.id, fechaSeleccionadaTexto)
    : "";
  const estadoAlumnoActual = alumnoActual
    ? asistencias[claveAlumnoActual]
    : undefined;
  const guardandoPase = Boolean(celdasGuardando[claveAlumnoActual]);
  const claveAsistenciaEditando = asistenciaEditando
    ? crearClaveAsistencia(asistenciaEditando.id, fechaSeleccionadaTexto)
    : "";
  const estadoAsistenciaEditando = claveAsistenciaEditando
    ? asistencias[claveAsistenciaEditando]
    : undefined;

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

      {/* Ventana para editar o eliminar el registro de un alumno */}
      <Modal
        visible={modalEditarAsistenciaVisible}
        transparent
        animationType="fade"
        onRequestClose={cerrarEdicionAsistencia}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 18,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
          }}
        >
          <View className="overflow-hidden rounded-3xl bg-white dark:bg-slate-900">
            <View className="border-b border-slate-200 px-5 pb-4 pt-5 dark:border-slate-700">
              <Text className="text-center text-lg font-bold text-black dark:text-white">
                Editar asistencia
              </Text>
              <Text className="mt-2 text-center text-base font-semibold text-blue-600 dark:text-blue-400">
                {asistenciaEditando?.nombre ?? "Alumno"}
              </Text>
              <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                {formatearFechaLarga(fechaSeleccionada)}
              </Text>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
              style={{ maxHeight: 390 }}
              contentContainerStyle={{ padding: 16, paddingBottom: 18 }}
            >
              <Text className="mb-3 text-sm font-bold text-slate-700 dark:text-slate-200">
                Selecciona el estado de asistencia
              </Text>

              <Pressable
                onPress={() => setEstadoEdicion("presente")}
                disabled={guardandoEdicion}
                className={`mb-2 min-h-12 items-center justify-center rounded-xl border px-3 py-3 ${
                  estadoEdicion === "presente"
                    ? "border-green-500 bg-green-50 dark:border-green-400 dark:bg-green-950"
                    : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                }`}
              >
                <Text className="font-bold text-green-700 dark:text-green-300">
                  Asistió
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setEstadoEdicion("falta")}
                disabled={guardandoEdicion}
                className={`mb-2 min-h-12 items-center justify-center rounded-xl border px-3 py-3 ${
                  estadoEdicion === "falta"
                    ? "border-red-500 bg-red-50 dark:border-red-400 dark:bg-red-950"
                    : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                }`}
              >
                <Text className="font-bold text-red-700 dark:text-red-300">
                  No asistió
                </Text>
              </Pressable>

              {opcionesOtro.map((opcion) => {
                const valorOpcion = `otro:${opcion.nombre}` as EstadoAsistencia;
                const seleccionada = estadoEdicion === valorOpcion;

                return (
                  <Pressable
                    key={opcion.id}
                    onPress={() => setEstadoEdicion(valorOpcion)}
                    disabled={guardandoEdicion}
                    className={`mb-2 min-h-12 items-center justify-center rounded-xl border px-3 py-3 ${
                      seleccionada
                        ? "border-amber-500 bg-amber-50 dark:border-amber-400 dark:bg-amber-950"
                        : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                    }`}
                  >
                    <Text className="text-center font-bold text-amber-800 dark:text-amber-200">
                      {opcion.nombre}
                    </Text>
                  </Pressable>
                );
              })}

              {opcionesOtro.length === 0 ? (
                <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                  Si necesitas otro estado, créalo primero en «Definir Otro».
                </Text>
              ) : null}
            </ScrollView>

            {estadoAsistenciaEditando ? (
              <Pressable
                onPress={eliminarAsistenciaEditada}
                disabled={guardandoEdicion}
                className={`mx-4 mb-3 min-h-11 items-center justify-center rounded-xl border border-red-300 bg-red-50 px-3 active:opacity-70 dark:border-red-900 dark:bg-red-950 ${guardandoEdicion ? "opacity-50" : ""}`}
              >
                <Text className="font-bold text-red-700 dark:text-red-300">
                  Eliminar registro de asistencia
                </Text>
              </Pressable>
            ) : null}

            <View className="flex-row gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-700">
              <Pressable
                onPress={cerrarEdicionAsistencia}
                disabled={guardandoEdicion}
                className="min-h-11 flex-1 items-center justify-center rounded-xl bg-slate-100 px-3 dark:bg-slate-800"
              >
                <Text className="font-bold text-slate-700 dark:text-slate-200">
                  Cancelar
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void guardarEdicionAsistencia()}
                disabled={guardandoEdicion || !estadoEdicion}
                className={`min-h-11 flex-1 items-center justify-center rounded-xl bg-blue-600 px-3 ${guardandoEdicion || !estadoEdicion ? "opacity-50" : ""}`}
              >
                {guardandoEdicion ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text className="font-bold text-white">Guardar cambio</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Formatos para exportar la asistencia del día seleccionado */}
      <Modal
        visible={modalExportarAsistenciasVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!exportandoAsistencias) setModalExportarAsistenciasVisible(false);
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
              Exportar asistencia
            </Text>
            <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
              Se exportarán todos los alumnos y el estado del día seleccionado.
            </Text>

            <Pressable
              onPress={() => void exportarAsistencias("pdf")}
              disabled={exportandoAsistencias}
              className={`mt-5 min-h-12 items-center justify-center rounded-xl bg-red-600 px-4 ${exportandoAsistencias ? "opacity-50" : ""}`}
            >
              {exportandoAsistencias ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text className="font-bold text-white">Exportar PDF</Text>
              )}
            </Pressable>
            <Pressable
              onPress={() => void exportarAsistencias("word")}
              disabled={exportandoAsistencias}
              className={`mt-2 min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 ${exportandoAsistencias ? "opacity-50" : ""}`}
            >
              <Text className="font-bold text-white">Exportar Word (.doc)</Text>
            </Pressable>
            <Pressable
              onPress={() => void exportarAsistencias("excel")}
              disabled={exportandoAsistencias}
              className={`mt-2 min-h-12 items-center justify-center rounded-xl bg-green-600 px-4 ${exportandoAsistencias ? "opacity-50" : ""}`}
            >
              <Text className="font-bold text-white">
                Exportar Excel (.xlsx)
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setModalExportarAsistenciasVisible(false)}
              disabled={exportandoAsistencias}
              className="mt-3 min-h-11 items-center justify-center rounded-xl bg-slate-100 px-4 dark:bg-slate-800"
            >
              <Text className="font-bold text-slate-700 dark:text-slate-200">
                Cerrar
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Ventana para definir las opciones personalizadas de Otro */}
      <Modal
        visible={definirOtroVisible}
        transparent
        animationType="fade"
        onRequestClose={cerrarDefinirOtro}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 18,
            backgroundColor: "rgba(0, 0, 0, 0.55)",
          }}
        >
          <View
            style={{ maxHeight: "88%" }}
            className="overflow-hidden rounded-3xl bg-white dark:bg-slate-900"
          >
            <View className="border-b border-slate-200 px-5 pb-4 pt-5 dark:border-slate-700">
              <View className="flex-row items-center justify-between">
                <Text className="text-lg font-bold text-black dark:text-white">
                  Definir Otro
                </Text>
                <Pressable
                  onPress={cerrarDefinirOtro}
                  disabled={guardandoOpcionOtro}
                  accessibilityRole="button"
                  accessibilityLabel="Cerrar definición de opciones"
                  className="rounded-xl bg-slate-100 px-3 py-2 active:opacity-70 dark:bg-slate-800"
                >
                  <Text className="font-semibold text-slate-700 dark:text-slate-200">
                    Cerrar
                  </Text>
                </Pressable>
              </View>
              <Text className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                Crea las opciones que aparecerán al seleccionar «Otro» durante
                el pase de asistencia.
              </Text>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator
              contentContainerStyle={{ padding: 18, paddingBottom: 22 }}
            >
              <Text className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                Nombre de la opción
              </Text>
              <TextInput
                value={nombreOpcionOtro}
                onChangeText={setNombreOpcionOtro}
                placeholder="Ej. Baloncesto, Fútbol, Enfermo..."
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                autoCapitalize="sentences"
                autoCorrect
                maxLength={60}
                editable={!guardandoOpcionOtro}
                className="min-h-12 rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-black dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />

              <Pressable
                onPress={() => void guardarOpcionOtro()}
                disabled={guardandoOpcionOtro || !nombreOpcionOtro.trim()}
                accessibilityRole="button"
                accessibilityLabel={
                  opcionOtroEditandoId
                    ? "Guardar cambios de la opción"
                    : "Agregar opción"
                }
                className={`mt-3 min-h-12 items-center justify-center rounded-xl bg-blue-600 px-4 active:opacity-70 ${
                  guardandoOpcionOtro || !nombreOpcionOtro.trim()
                    ? "opacity-50"
                    : ""
                }`}
              >
                {guardandoOpcionOtro ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text className="font-bold text-white">
                    {opcionOtroEditandoId
                      ? "Guardar cambios"
                      : "Agregar opción"}
                  </Text>
                )}
              </Pressable>

              {opcionOtroEditandoId ? (
                <Pressable
                  onPress={() => {
                    setOpcionOtroEditandoId(null);
                    setNombreOpcionOtro("");
                  }}
                  disabled={guardandoOpcionOtro}
                  accessibilityRole="button"
                  className="mt-2 min-h-10 items-center justify-center rounded-xl bg-slate-100 px-4 active:opacity-70 dark:bg-slate-800"
                >
                  <Text className="font-semibold text-slate-700 dark:text-slate-200">
                    Cancelar edición
                  </Text>
                </Pressable>
              ) : null}

              <Text className="mb-3 mt-6 text-sm font-bold text-slate-800 dark:text-slate-100">
                Opciones configuradas ({opcionesOtro.length})
              </Text>

              {opcionesOtro.length === 0 ? (
                <View className="rounded-xl bg-slate-50 px-4 py-5 dark:bg-slate-800">
                  <Text className="text-center text-sm text-slate-500 dark:text-slate-400">
                    Todavía no has creado opciones. Agrega la primera arriba.
                  </Text>
                </View>
              ) : (
                opcionesOtro.map((opcion) => (
                  <View
                    key={opcion.id}
                    className="mb-2 flex-row items-center justify-between rounded-xl border border-slate-200 px-3 py-3 dark:border-slate-700"
                  >
                    <Text
                      numberOfLines={2}
                      className="mr-2 flex-1 text-sm font-semibold text-slate-800 dark:text-slate-100"
                    >
                      {opcion.nombre}
                    </Text>
                    <View className="flex-row gap-2">
                      <Pressable
                        onPress={() => editarOpcionOtro(opcion)}
                        accessibilityRole="button"
                        accessibilityLabel={`Editar ${opcion.nombre}`}
                        className="rounded-lg bg-blue-100 px-3 py-2 active:opacity-70 dark:bg-blue-950"
                      >
                        <Text className="text-xs font-bold text-blue-700 dark:text-blue-300">
                          Editar
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => eliminarOpcionOtro(opcion)}
                        accessibilityRole="button"
                        accessibilityLabel={`Eliminar ${opcion.nombre}`}
                        className="rounded-lg bg-red-100 px-3 py-2 active:opacity-70 dark:bg-red-950"
                      >
                        <Text className="text-xs font-bold text-red-700 dark:text-red-300">
                          Eliminar
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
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
                      {obtenerEtiquetaEstado(estadoAlumnoActual)}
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

                {seleccionOtroVisible ? (
                  <View className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40">
                    <Text className="mb-3 text-center text-sm font-bold text-amber-800 dark:text-amber-200">
                      Selecciona la opción correspondiente
                    </Text>

                    <ScrollView
                      style={{ maxHeight: 220 }}
                      nestedScrollEnabled
                      showsVerticalScrollIndicator
                    >
                      {opcionesOtro.map((opcion) => (
                        <Pressable
                          key={opcion.id}
                          onPress={() =>
                            void registrarEstadoPase(`otro:${opcion.nombre}`)
                          }
                          disabled={guardandoPase}
                          accessibilityRole="button"
                          accessibilityLabel={`Registrar ${opcion.nombre}`}
                          className="mb-2 min-h-12 items-center justify-center rounded-xl bg-white px-3 py-3 active:opacity-70 dark:bg-slate-800"
                        >
                          <Text className="text-center font-semibold text-slate-800 dark:text-slate-100">
                            {opcion.nombre}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>

                    <Pressable
                      onPress={() => setSeleccionOtroVisible(false)}
                      disabled={guardandoPase}
                      accessibilityRole="button"
                      className="mt-1 min-h-11 items-center justify-center rounded-xl bg-slate-200 px-3 active:opacity-70 dark:bg-slate-700"
                    >
                      <Text className="font-bold text-slate-800 dark:text-white">
                        Cancelar
                      </Text>
                    </Pressable>
                  </View>
                ) : (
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
                      onPress={() => {
                        if (opcionesOtro.length === 0) {
                          Alert.alert(
                            "No hay opciones definidas",
                            "Cierra el pase de asistencia y utiliza el botón «Definir Otro» para crear opciones como Baloncesto, Fútbol o Enfermo.",
                          );
                          return;
                        }

                        setSeleccionOtroVisible(true);
                      }}
                      disabled={guardandoPase}
                      accessibilityRole="button"
                      accessibilityLabel="Seleccionar una opción de Otro"
                      className={`min-h-14 items-center justify-center rounded-2xl bg-amber-500 px-4 active:opacity-70 ${
                        guardandoPase ? "opacity-50" : ""
                      }`}
                    >
                      <Text className="text-base font-bold text-white">
                        Otro
                      </Text>
                    </Pressable>
                  </View>
                )}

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

          <View className="mt-2 rounded-2xl border border-slate-200 bg-white px-2 pb-2 pt-3 dark:border-slate-700 dark:bg-slate-900">
            <View className="flex-row">
              {DIAS_SEMANA.map((dia) => (
                <View
                  key={dia}
                  style={{ width: "14.2857%" }}
                  className="items-center justify-center pb-2"
                >
                  <Text className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                    {dia.slice(0, 3)}
                  </Text>
                </View>
              ))}
            </View>

            {semanasMes.map((semana, indiceSemana) => (
              <View key={`semana-${indiceSemana}`} className="flex-row">
                {semana.map((fecha, indiceDia) => {
                  if (!fecha) {
                    return (
                      <View
                        key={`vacio-${indiceSemana}-${indiceDia}`}
                        style={{ width: "14.2857%", minHeight: 35 }}
                      />
                    );
                  }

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
                      style={{ width: "14.2857%", minHeight: 35 }}
                      className="items-center justify-center px-1 py-1 active:opacity-70"
                    >
                      <View
                        className={`h-8 w-8 items-center justify-center rounded-full ${
                          seleccionada
                            ? "bg-blue-600 dark:bg-blue-500"
                            : esHoy
                              ? "border border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950"
                              : ""
                        }`}
                      >
                        <Text
                          className={`text-sm font-bold ${
                            seleccionada
                              ? "text-white"
                              : esHoy
                                ? "text-blue-700 dark:text-blue-300"
                                : "text-slate-800 dark:text-slate-100"
                          }`}
                        >
                          {fecha.getDate()}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <View className="mt-3 flex-row gap-2">
            <Pressable
              onPress={abrirPaseAsistencia}
              disabled={cargando || alumnos.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Pasar asistencia del día seleccionado"
              className={`min-h-12 flex-1 items-center justify-center rounded-2xl bg-green-600 px-2 active:opacity-70 ${
                cargando || alumnos.length === 0 ? "opacity-50" : ""
              }`}
            >
              <Text className="text-center text-sm font-bold text-white">
                Pasar asistencia
              </Text>
            </Pressable>

            <Pressable
              onPress={abrirDefinirOtro}
              accessibilityRole="button"
              accessibilityLabel="Definir las opciones personalizadas de Otro"
              className="min-h-12 flex-1 items-center justify-center rounded-2xl border border-amber-400 bg-amber-50 px-2 active:opacity-70 dark:border-amber-700 dark:bg-amber-950/40"
            >
              <Text className="text-center text-sm font-bold text-amber-800 dark:text-amber-200">
                Definir Otro
              </Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => setModalExportarAsistenciasVisible(true)}
            disabled={cargando || alumnos.length === 0}
            accessibilityRole="button"
            accessibilityLabel="Exportar asistencia del día seleccionado"
            className={`mt-2 min-h-11 items-center justify-center rounded-xl bg-indigo-600 px-4 active:opacity-70 ${cargando || alumnos.length === 0 ? "opacity-50" : ""}`}
          >
            <Text className="font-bold text-white">Exportar asistencia</Text>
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
              ✓ Asistió · ✕ No asistió · Otro: opción definida · — Sin registro
            </Text>
            <Text className="mt-1 text-center text-[10px] text-blue-600 dark:text-blue-400">
              Toca el estado de un alumno para editarlo o eliminarlo.
            </Text>
            <Text className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
              {formatearFechaLarga(fechaSeleccionada)}
            </Text>
          </View>

          {/* Registros del día seleccionado */}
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
                  {/* Encabezados de la tabla: únicamente el día seleccionado */}
                  <View className="flex-row bg-blue-50 dark:bg-slate-800">
                    <View
                      style={{ width: anchoNumeroTabla }}
                      className="items-center justify-center border-r border-slate-200 px-1 py-3 dark:border-slate-700"
                    >
                      <Text className="text-center text-sm font-bold text-slate-700 dark:text-slate-200">
                        N.º
                      </Text>
                    </View>

                    <View
                      style={{ width: anchoNombreTabla }}
                      className="justify-center border-r border-slate-200 px-3 py-3 dark:border-slate-700"
                    >
                      <Text className="text-center text-sm font-bold text-slate-700 dark:text-slate-200">
                        Alumno
                      </Text>
                    </View>

                    <View
                      style={{ width: anchoEstadoTabla }}
                      className="items-center justify-center px-2 py-2"
                    >
                      <Text className="text-center text-xs font-bold text-blue-700 dark:text-blue-300">
                        {obtenerNombreDia(fechaSeleccionada).slice(0, 3)}{" "}
                        {fechaSeleccionada.getDate()}
                      </Text>
                      <Text className="mt-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        {MESES[fechaSeleccionada.getMonth()]} · Asistencia
                      </Text>
                    </View>
                  </View>

                  {/* Cada fila muestra el registro del alumno para la fecha seleccionada */}
                  <ScrollView
                    nestedScrollEnabled
                    showsVerticalScrollIndicator
                    style={{ flex: 1 }}
                  >
                    {alumnosFiltrados.map((alumno, indiceFiltrado) => {
                      const numeroAlumno =
                        numeroPorAlumno.get(alumno.id) ?? indiceFiltrado + 1;
                      const clave = crearClaveAsistencia(
                        alumno.id,
                        fechaSeleccionadaTexto,
                      );
                      const estado = asistencias[clave];

                      return (
                        <View
                          key={alumno.id}
                          className="flex-row border-t border-slate-200 dark:border-slate-700"
                        >
                          <View
                            style={{
                              width: anchoNumeroTabla,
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
                              width: anchoNombreTabla,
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

                          <View
                            style={{
                              width: anchoEstadoTabla,
                              minHeight: 64,
                            }}
                            className="items-center justify-center px-2 py-2"
                          >
                            <Pressable
                              onPress={() => abrirEdicionAsistencia(alumno)}
                              accessibilityRole="button"
                              accessibilityLabel={`Editar asistencia de ${alumno.nombre}. Estado actual: ${obtenerEtiquetaEstado(estado)}`}
                              className="min-h-11 w-full items-center justify-center rounded-lg active:opacity-70"
                            >
                              {estado === "presente" ? (
                                <View className="flex-row items-center gap-2 rounded-lg bg-green-50 px-2 py-2 dark:bg-green-950">
                                  <FontAwesomeIcon
                                    icon={faCheck}
                                    size={17}
                                    color="#16a34a"
                                  />
                                  <Text className="text-xs font-bold text-green-700 dark:text-green-300">
                                    Asistió
                                  </Text>
                                </View>
                              ) : estado === "falta" ? (
                                <View className="flex-row items-center gap-2 rounded-lg bg-red-50 px-2 py-2 dark:bg-red-950">
                                  <FontAwesomeIcon
                                    icon={faXmark}
                                    size={17}
                                    color="#dc2626"
                                  />
                                  <Text className="text-xs font-bold text-red-700 dark:text-red-300">
                                    No asistió
                                  </Text>
                                </View>
                              ) : estado === "otro" ||
                                estado?.startsWith("otro:") ? (
                                <View className="max-w-full rounded-lg bg-amber-50 px-2 py-2 dark:bg-amber-950">
                                  <Text
                                    numberOfLines={2}
                                    className="text-center text-xs font-bold text-amber-800 dark:text-amber-200"
                                  >
                                    {obtenerEtiquetaEstado(estado)}
                                  </Text>
                                </View>
                              ) : (
                                <Text className="text-lg font-medium text-slate-300 dark:text-slate-600">
                                  —
                                </Text>
                              )}
                            </Pressable>
                          </View>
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
