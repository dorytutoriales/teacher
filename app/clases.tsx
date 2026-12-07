import { ejecutarConTiempoMaximo } from "@/lib/database";
import { asegurarTablaEscuelas } from "@/lib/escuelas";
import {
  faArrowLeft,
  faBookOpen,
  faClipboardCheck,
  faDatabase,
  faDoorOpen,
  faFloppyDisk,
  faMoon,
  faPen,
  faPlus,
  faQrcode,
  faSun,
  faTrash,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import * as Crypto from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "nativewind";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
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

type Clase = {
  id: string;
  clase: string;
  escuela: string;
  grupo: string;
  descripcion: string;
};

type ParametrosEscuela = {
  nombreEscuela?: string | string[];
};

export default function PantallaClases() {
  const router = useRouter();

  const parametros = useLocalSearchParams<ParametrosEscuela>();

  const parametroEscuela = Array.isArray(parametros.nombreEscuela)
    ? parametros.nombreEscuela[0]
    : parametros.nombreEscuela;

  const nombreEscuela = (parametroEscuela ?? "").trim();

  const { colorScheme, toggleColorScheme } = useColorScheme();

  const modoOscuro = colorScheme === "dark";

  const [busqueda, setBusqueda] = useState("");

  const [clases, setClases] = useState<Clase[]>([]);

  const [cargando, setCargando] = useState(true);

  const [modalVisible, setModalVisible] = useState(false);

  const [modalAsistenciasVisible, setModalAsistenciasVisible] = useState(false);

  const [modalSalidasVisible, setModalSalidasVisible] = useState(false);

  const [guardando, setGuardando] = useState(false);

  const [claseEditandoId, setClaseEditandoId] = useState<string | null>(null);

  const [nombreClase, setNombreClase] = useState("");

  const [grupo, setGrupo] = useState("");

  const [descripcion, setDescripcion] = useState("");

  // Cargar solamente las clases de la escuela seleccionada.
  useEffect(() => {
    let componenteActivo = true;

    const cargarClases = async () => {
      setCargando(true);

      try {
        const db = await ejecutarConTiempoMaximo(
          asegurarTablaEscuelas(),
          12000,
        );

        const clasesGuardadas = await ejecutarConTiempoMaximo(
          db.getAllAsync<Clase>(
            `
              SELECT
                id,
                clase,
                escuela,
                grupo,
                descripcion
              FROM clase
              WHERE TRIM(escuela) = ? COLLATE NOCASE
              ORDER BY rowid DESC;
            `,
            [nombreEscuela],
          ),
          10000,
        );

        if (componenteActivo) {
          setClases(clasesGuardadas);
        }
      } catch (error) {
        console.error("Error al cargar clases:", error);

        if (componenteActivo) {
          Alert.alert(
            "Error",
            "No fue posible cargar las clases de esta escuela.",
          );
        }
      } finally {
        if (componenteActivo) {
          setCargando(false);
        }
      }
    };

    cargarClases();

    return () => {
      componenteActivo = false;
    };
  }, [nombreEscuela]);

  // Buscar clases.
  const clasesFiltradas = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();

    if (!texto) {
      return clases;
    }

    return clases.filter((item) => {
      return (
        item.clase.toLowerCase().includes(texto) ||
        item.grupo.toLowerCase().includes(texto) ||
        item.descripcion.toLowerCase().includes(texto)
      );
    });
  }, [busqueda, clases]);

  // Limpiar formulario.
  const limpiarFormulario = () => {
    setNombreClase("");
    setGrupo("");
    setDescripcion("");
    setClaseEditandoId(null);
  };

  // Abrir modal para agregar.
  const abrirModal = () => {
    limpiarFormulario();
    setModalVisible(true);
  };

  // Abrir modal para editar.
  const abrirModalEditar = (item: Clase) => {
    setClaseEditandoId(item.id);
    setNombreClase(item.clase);
    setGrupo(item.grupo);
    setDescripcion(item.descripcion);
    setModalVisible(true);
  };

  // Abrir una clase.
  const abrirClase = (item: Clase) => {
    router.push({
      pathname: "/clase/[id]",
      params: {
        id: item.id,
        nombreClase: item.clase,
        escuela: item.escuela,
        grupo: item.grupo,
        descripcion: item.descripcion,
      },
    });
  };

  // Abrir el selector de clase para registrar o consultar asistencias.
  const abrirSelectorAsistencias = () => {
    if (clases.length === 0) {
      Alert.alert(
        "Sin clases registradas",
        "Agrega una clase para poder registrar o consultar asistencias.",
      );
      return;
    }

    setModalAsistenciasVisible(true);
  };

  // Abrir asistencias conservando el identificador y los datos de la clase.
  const seleccionarClaseParaAsistencias = (item: Clase) => {
    setModalAsistenciasVisible(false);

    router.push({
      pathname: "/asistencias",
      params: {
        id: item.id,
        nombreClase: item.clase,
        escuela: item.escuela,
        grupo: item.grupo,
        descripcion: item.descripcion,
      },
    });
  };

  // Abrir el selector de clase para consultar o registrar salidas.
  const abrirSelectorSalidas = () => {
    if (clases.length === 0) {
      Alert.alert(
        "Sin clases registradas",
        "Agrega una clase para poder utilizar el módulo de salidas.",
      );
      return;
    }

    setModalSalidasVisible(true);
  };

  // Abrir Salidas con los datos de la clase seleccionada.
  const seleccionarClaseParaSalidas = (item: Clase) => {
    setModalSalidasVisible(false);

    router.push({
      pathname: "/salidas/[id]",
      params: {
        id: item.id,
        nombreClase: item.clase,
        escuela: item.escuela,
        grupo: item.grupo,
        descripcion: item.descripcion,
      },
    });
  };

  // Abrir base de datos.
  const abrirBaseDatos = () => {
    router.push("/base-datos");
  };

  // Abrir el catálogo compartido de permisos de salida.
  const abrirPermisosSalida = () => {
    router.push("/permisos-salida");
  };

  // Cerrar modal.
  const cerrarModal = () => {
    if (guardando) {
      return;
    }

    setModalVisible(false);
    limpiarFormulario();
  };

  // Guardar o actualizar clase.
  const guardarClase = async () => {
    const claseLimpia = nombreClase.trim();
    const escuelaLimpia = nombreEscuela.trim();
    const grupoLimpio = grupo.trim();
    const descripcionLimpia = descripcion.trim();

    if (!claseLimpia) {
      Alert.alert("Campo requerido", "Escribe el nombre de la clase.");
      return;
    }

    if (!escuelaLimpia) {
      Alert.alert(
        "Escuela requerida",
        "Selecciona una escuela antes de agregar clases.",
      );
      return;
    }

    if (!grupoLimpio) {
      Alert.alert("Campo requerido", "Escribe el grupo.");
      return;
    }

    setGuardando(true);

    try {
      const db = await ejecutarConTiempoMaximo(asegurarTablaEscuelas(), 12000);

      if (claseEditandoId) {
        const claseActualizada: Clase = {
          id: claseEditandoId,
          clase: claseLimpia,
          escuela: escuelaLimpia,
          grupo: grupoLimpio,
          descripcion: descripcionLimpia,
        };

        await db.runAsync(
          `
            UPDATE clase
            SET
              clase = ?,
              escuela = ?,
              grupo = ?,
              descripcion = ?
            WHERE id = ?;
          `,
          [
            claseActualizada.clase,
            claseActualizada.escuela,
            claseActualizada.grupo,
            claseActualizada.descripcion,
            claseActualizada.id,
          ],
        );

        setClases((anteriores) =>
          anteriores.map((item) =>
            item.id === claseActualizada.id ? claseActualizada : item,
          ),
        );
      } else {
        const nuevaClase: Clase = {
          id: Crypto.randomUUID(),
          clase: claseLimpia,
          escuela: escuelaLimpia,
          grupo: grupoLimpio,
          descripcion: descripcionLimpia,
        };

        await db.runAsync(
          `
            INSERT INTO clase (
              id,
              clase,
              escuela,
              grupo,
              descripcion
            )
            VALUES (?, ?, ?, ?, ?);
          `,
          [
            nuevaClase.id,
            nuevaClase.clase,
            nuevaClase.escuela,
            nuevaClase.grupo,
            nuevaClase.descripcion,
          ],
        );

        setClases((anteriores) => [nuevaClase, ...anteriores]);
      }

      setModalVisible(false);
      limpiarFormulario();
    } catch (error) {
      console.error("Error al guardar clase:", error);

      Alert.alert(
        "Error",
        claseEditandoId
          ? "No fue posible actualizar la clase. Inténtalo nuevamente."
          : "No fue posible guardar la clase. Inténtalo nuevamente.",
      );
    } finally {
      setGuardando(false);
    }
  };

  // Eliminar clase.
  const eliminarClase = (item: Clase) => {
    Alert.alert(
      "Eliminar clase",
      `¿Deseas eliminar la clase "${item.clase}"?`,
      [
        {
          text: "Cancelar",
          style: "cancel",
        },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            try {
              const db = await ejecutarConTiempoMaximo(
                asegurarTablaEscuelas(),
                12000,
              );

              await db.runAsync(
                `
                  DELETE FROM clase
                  WHERE id = ?;
                `,
                [item.id],
              );

              setClases((anteriores) =>
                anteriores.filter((clase) => clase.id !== item.id),
              );
            } catch (error) {
              console.error("Error al eliminar clase:", error);

              Alert.alert(
                "Error",
                "No fue posible eliminar la clase. Inténtalo nuevamente.",
              );
            }
          },
        },
      ],
    );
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

      <View className="flex-1 px-5 pt-2">
        {/* Botones superiores */}
        <View className="flex-row items-center justify-between">
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Regresar a escuelas"
            className="h-11 w-11 items-center justify-center rounded-full bg-blue-100 active:opacity-70 dark:bg-slate-800"
          >
            <FontAwesomeIcon
              icon={faArrowLeft}
              size={20}
              color={modoOscuro ? "#60a5fa" : "#2563eb"}
            />
          </Pressable>

          <View className="flex-row items-center">
            <Pressable
              onPress={abrirBaseDatos}
              accessibilityRole="button"
              accessibilityLabel="Ver base de datos"
              className="mr-2 h-11 w-11 items-center justify-center rounded-full bg-blue-100 active:opacity-70 dark:bg-slate-800"
            >
              <FontAwesomeIcon
                icon={faDatabase}
                size={19}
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
        </View>

        {/* Encabezado */}
        <View className="mt-3 items-center">
          <Text className="text-center text-3xl font-bold text-blue-600 dark:text-blue-400">
            Dory Teacher
          </Text>

          <Text className="mt-2 text-center text-lg font-medium text-black dark:text-slate-300">
            Clases
          </Text>

          <Text className="mt-1 text-center text-base font-semibold text-blue-600 dark:text-blue-400">
            {nombreEscuela}
          </Text>
        </View>

        {/* Buscador y agregar clase */}
        <View className="mt-8 flex-row items-center">
          <TextInput
            value={busqueda}
            onChangeText={setBusqueda}
            placeholder="Buscar clase o grupo..."
            placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
            autoCapitalize="none"
            returnKeyType="search"
            className="h-12 flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />

          <Pressable
            onPress={abrirModal}
            accessibilityRole="button"
            accessibilityLabel="Agregar clase"
            className="ml-3 h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 active:bg-blue-700"
          >
            <FontAwesomeIcon icon={faPlus} size={20} color="#ffffff" />
          </Pressable>
        </View>

        {/* Botón Salidas */}
        <Pressable
          onPress={abrirSelectorSalidas}
          accessibilityRole="button"
          accessibilityLabel="Seleccionar clase para abrir Salidas"
          className="mt-4 min-h-12 w-full flex-row items-center justify-center rounded-xl bg-blue-600 px-4 py-3 active:opacity-70"
        >
          <FontAwesomeIcon icon={faDoorOpen} size={18} color="#ffffff" />
          <Text className="ml-2 text-center text-sm font-bold text-white">
            Salidas
          </Text>
        </Pressable>

        {/* Botón Asistencias: se conserva */}
        <Pressable
          onPress={abrirSelectorAsistencias}
          accessibilityRole="button"
          accessibilityLabel="Seleccionar clase para registrar o consultar asistencias"
          className="mt-4 min-h-12 w-full flex-row items-center justify-center rounded-xl bg-blue-600 px-4 py-3 active:opacity-70"
        >
          <FontAwesomeIcon icon={faClipboardCheck} size={18} color="#ffffff" />
          <Text className="ml-2 text-center text-sm font-bold text-white">
            Asistencias
          </Text>
        </Pressable>

        {/* Catálogo compartido de permisos */}
        <Pressable
          onPress={abrirPermisosSalida}
          accessibilityRole="button"
          accessibilityLabel="Administrar permisos compartidos para salir del salón"
          className="mt-4 min-h-12 w-full flex-row items-center justify-center rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 active:opacity-70 dark:border-blue-800 dark:bg-blue-950"
        >
          <FontAwesomeIcon
            icon={faQrcode}
            size={18}
            color={modoOscuro ? "#93c5fd" : "#1d4ed8"}
          />
          <Text className="ml-2 text-center text-sm font-bold text-blue-700 dark:text-blue-200">
            Permisos para salir del salón
          </Text>
        </Pressable>

        {/* Título de lista */}
        <Text className="mb-4 mt-8 text-lg font-bold text-slate-900 dark:text-white">
          Mis clases
        </Text>

        {/* Lista */}
        {cargando ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator
              size="large"
              color={modoOscuro ? "#60a5fa" : "#2563eb"}
            />

            <Text className="mt-4 text-slate-500 dark:text-slate-400">
              Cargando clases...
            </Text>
          </View>
        ) : (
          <FlatList
            data={clasesFiltradas}
            keyExtractor={(item) => item.id}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              flexGrow: 1,
              paddingBottom: 24,
            }}
            ItemSeparatorComponent={() => <View className="h-3" />}
            ListEmptyComponent={
              <View className="flex-1 items-center justify-center px-6 pb-20">
                <View className="mb-5 h-20 w-20 items-center justify-center rounded-full bg-blue-100 dark:bg-slate-800">
                  <FontAwesomeIcon
                    icon={faBookOpen}
                    size={34}
                    color={modoOscuro ? "#60a5fa" : "#2563eb"}
                  />
                </View>

                <Text className="text-center text-lg font-bold text-slate-700 dark:text-slate-200">
                  {busqueda.trim()
                    ? "No se encontraron clases"
                    : "Aquí aparecen tus clases"}
                </Text>

                <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
                  {busqueda.trim()
                    ? "Prueba utilizando otra búsqueda"
                    : "Presiona el botón azul para agregar una clase"}
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <View className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <View className="flex-row items-start">
                  {/* Abrir clase */}
                  <Pressable
                    onPress={() => abrirClase(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Abrir clase ${item.clase}`}
                    className="flex-1 flex-row items-start active:opacity-70"
                  >
                    <View className="mr-4 h-12 w-12 items-center justify-center rounded-xl bg-blue-100 dark:bg-blue-950">
                      <FontAwesomeIcon
                        icon={faBookOpen}
                        size={21}
                        color={modoOscuro ? "#60a5fa" : "#2563eb"}
                      />
                    </View>

                    <View className="flex-1">
                      <Text className="text-base font-bold text-blue-600 dark:text-blue-400">
                        {item.clase}
                      </Text>

                      <Text className="mt-1 text-sm text-black dark:text-white">
                        {item.escuela}
                      </Text>

                      <Text className="mt-1 text-sm font-medium text-black dark:text-white">
                        Grupo: {item.grupo}
                      </Text>

                      {item.descripcion.length > 0 && (
                        <Text className="mt-2 text-sm leading-5 text-black dark:text-white">
                          {item.descripcion}
                        </Text>
                      )}
                    </View>
                  </Pressable>

                  {/* Editar y eliminar */}
                  <View className="ml-3 flex-row items-center">
                    <Pressable
                      onPress={() => abrirModalEditar(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Editar clase ${item.clase}`}
                      className="h-10 w-10 items-center justify-center rounded-xl bg-blue-100 active:opacity-70 dark:bg-blue-950"
                    >
                      <FontAwesomeIcon
                        icon={faPen}
                        size={17}
                        color={modoOscuro ? "#60a5fa" : "#2563eb"}
                      />
                    </Pressable>

                    <Pressable
                      onPress={() => eliminarClase(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Eliminar clase ${item.clase}`}
                      className="ml-2 h-10 w-10 items-center justify-center rounded-xl bg-red-100 active:opacity-70 dark:bg-red-950"
                    >
                      <FontAwesomeIcon
                        icon={faTrash}
                        size={17}
                        color={modoOscuro ? "#f87171" : "#dc2626"}
                      />
                    </Pressable>
                  </View>
                </View>
              </View>
            )}
          />
        )}
      </View>

      {/* Modal para seleccionar la clase de asistencia */}
      <Modal
        visible={modalAsistenciasVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalAsistenciasVisible(false)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 20,
            backgroundColor: "rgba(0,0,0,0.6)",
          }}
        >
          <View
            style={{
              maxHeight: "80%",
              borderRadius: 24,
              padding: 20,
              backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
            }}
          >
            <Text className="text-xl font-bold text-slate-900 dark:text-white">
              Selecciona una clase
            </Text>

            <Text className="mb-4 mt-2 text-sm leading-5 text-slate-500 dark:text-slate-400">
              Elige la clase para registrar o consultar sus asistencias.
            </Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {clases.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => seleccionarClaseParaAsistencias(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Abrir asistencias de ${item.clase}, grupo ${item.grupo}`}
                  className="mb-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 active:opacity-70 dark:border-slate-700 dark:bg-slate-800"
                >
                  <Text className="text-base font-bold text-blue-700 dark:text-blue-300">
                    {item.clase}
                  </Text>

                  <Text className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Grupo: {item.grupo}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Pressable
              onPress={() => setModalAsistenciasVisible(false)}
              accessibilityRole="button"
              className="mt-2 min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-600"
            >
              <Text className="text-sm font-bold text-slate-700 dark:text-slate-200">
                Cancelar
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Modal para seleccionar la clase del módulo Salidas */}
      <Modal
        visible={modalSalidasVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalSalidasVisible(false)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 20,
            backgroundColor: "rgba(0,0,0,0.6)",
          }}
        >
          <View
            style={{
              maxHeight: "80%",
              borderRadius: 24,
              padding: 20,
              backgroundColor: modoOscuro ? "#0f172a" : "#ffffff",
            }}
          >
            <Text className="text-xl font-bold text-slate-900 dark:text-white">
              Selecciona una clase
            </Text>

            <Text className="mb-4 mt-2 text-sm leading-5 text-slate-500 dark:text-slate-400">
              Elige la clase para abrir el módulo de Salidas.
            </Text>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {clases.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => seleccionarClaseParaSalidas(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Abrir Salidas de ${item.clase}, grupo ${item.grupo}`}
                  className="mb-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 active:opacity-70 dark:border-slate-700 dark:bg-slate-800"
                >
                  <Text className="text-base font-bold text-blue-700 dark:text-blue-300">
                    {item.clase}
                  </Text>

                  <Text className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Grupo: {item.grupo}
                  </Text>

                  <Text className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {item.escuela}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Pressable
              onPress={() => setModalSalidasVisible(false)}
              accessibilityRole="button"
              className="mt-2 min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 dark:border-slate-600"
            >
              <Text className="text-sm font-bold text-slate-700 dark:text-slate-200">
                Cancelar
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Modal para agregar o editar clases */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={cerrarModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="flex-1 bg-black/60 px-5"
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "center",
              paddingVertical: 30,
            }}
          >
            <View className="rounded-3xl bg-white p-5 dark:bg-slate-900">
              {/* Encabezado */}
              <View className="mb-6 flex-row items-center justify-between">
                <Text className="text-xl font-bold text-slate-900 dark:text-white">
                  {claseEditandoId ? "Editar Clase" : "Agregar una Clase"}
                </Text>

                <Pressable
                  onPress={cerrarModal}
                  disabled={guardando}
                  accessibilityRole="button"
                  accessibilityLabel="Cerrar ventana"
                  className="h-10 w-10 items-center justify-center rounded-full bg-slate-100 active:opacity-70 dark:bg-slate-800"
                >
                  <FontAwesomeIcon
                    icon={faXmark}
                    size={20}
                    color={modoOscuro ? "#e2e8f0" : "#334155"}
                  />
                </Pressable>
              </View>

              {/* Nombre de la clase */}
              <Text className="mb-2 font-semibold text-slate-700 dark:text-slate-200">
                Clase
              </Text>

              <TextInput
                value={nombreClase}
                onChangeText={setNombreClase}
                placeholder="Ejemplo: Matemáticas"
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                editable={!guardando}
                className="h-12 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />

              {/* Escuela seleccionada */}
              <View className="mt-5 rounded-2xl border border-blue-100 bg-blue-50 p-4 dark:border-slate-700 dark:bg-slate-800">
                <Text className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                  Escuela seleccionada
                </Text>

                <Text className="mt-1 text-base font-medium text-slate-900 dark:text-white">
                  {nombreEscuela}
                </Text>
              </View>

              {/* Grupo */}
              <Text className="mb-2 mt-5 font-semibold text-slate-700 dark:text-slate-200">
                Grupo
              </Text>

              <TextInput
                value={grupo}
                onChangeText={setGrupo}
                placeholder="Ejemplo: 2° A"
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                editable={!guardando}
                className="h-12 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />

              {/* Descripción */}
              <Text className="mb-2 mt-5 font-semibold text-slate-700 dark:text-slate-200">
                Descripción
              </Text>

              <TextInput
                value={descripcion}
                onChangeText={setDescripcion}
                placeholder="Escribe una descripción de la clase..."
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                editable={!guardando}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                className="min-h-28 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />

              {/* Guardar */}
              <Pressable
                onPress={guardarClase}
                disabled={guardando}
                accessibilityRole="button"
                accessibilityLabel={
                  claseEditandoId ? "Guardar cambios" : "Guardar clase"
                }
                className={`mt-7 flex-row items-center justify-center rounded-2xl bg-blue-600 px-4 py-4 active:bg-blue-700 ${
                  guardando ? "opacity-60" : ""
                }`}
              >
                {guardando ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <FontAwesomeIcon
                      icon={faFloppyDisk}
                      size={19}
                      color="#ffffff"
                    />

                    <Text className="ml-3 text-base font-bold text-white">
                      {claseEditandoId ? "Guardar cambios" : "Guardar clase"}
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
