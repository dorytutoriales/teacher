import { ejecutarConTiempoMaximo } from "@/lib/database";
import { asegurarTablaEscuelas, type Escuela } from "@/lib/escuelas";
import {
  faDatabase,
  faFloppyDisk,
  faMoon,
  faPen,
  faPlus,
  faSchool,
  faSun,
  faTrash,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import * as Crypto from "expo-crypto";
import { useRouter } from "expo-router";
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

export default function Index() {
  const router = useRouter();

  const { colorScheme, toggleColorScheme } = useColorScheme();

  const modoOscuro = colorScheme === "dark";

  const [busqueda, setBusqueda] = useState("");
  const [escuelas, setEscuelas] = useState<Escuela[]>([]);
  const [cargando, setCargando] = useState(true);

  const [modalVisible, setModalVisible] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const [escuelaEditandoId, setEscuelaEditandoId] = useState<string | null>(
    null,
  );

  const [nombreEscuela, setNombreEscuela] = useState("");

  // Cargar escuelas desde SQLite.
  useEffect(() => {
    let componenteActivo = true;

    const cargarEscuelas = async () => {
      setCargando(true);

      try {
        const db = await asegurarTablaEscuelas();

        const escuelasGuardadas = await ejecutarConTiempoMaximo(
          db.getAllAsync<Escuela>(`
            SELECT
              id,
              nombre
            FROM escuelas
            ORDER BY nombre COLLATE NOCASE ASC;
          `),
          10000,
        );

        if (componenteActivo) {
          setEscuelas(escuelasGuardadas);
        }
      } catch (error) {
        console.error("Error al cargar escuelas:", error);

        if (componenteActivo) {
          Alert.alert("Error", "No fue posible cargar las escuelas.");
        }
      } finally {
        if (componenteActivo) {
          setCargando(false);
        }
      }
    };

    cargarEscuelas();

    return () => {
      componenteActivo = false;
    };
  }, []);

  // Buscar escuelas.
  const escuelasFiltradas = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();

    if (!texto) {
      return escuelas;
    }

    return escuelas.filter((item) => item.nombre.toLowerCase().includes(texto));
  }, [busqueda, escuelas]);

  // Limpiar formulario.
  const limpiarFormulario = () => {
    setNombreEscuela("");
    setEscuelaEditandoId(null);
  };

  // Abrir ventana para agregar escuela.
  const abrirModal = () => {
    limpiarFormulario();
    setModalVisible(true);
  };

  // Abrir ventana para editar escuela.
  const abrirModalEditar = (item: Escuela) => {
    setEscuelaEditandoId(item.id);
    setNombreEscuela(item.nombre);
    setModalVisible(true);
  };

  // Cerrar ventana.
  const cerrarModal = () => {
    if (guardando) {
      return;
    }

    setModalVisible(false);
    limpiarFormulario();
  };

  // Guardar o actualizar escuela.
  const guardarEscuela = async () => {
    const nombreLimpio = nombreEscuela.trim();

    if (!nombreLimpio) {
      Alert.alert("Campo requerido", "Escribe el nombre de la escuela.");
      return;
    }

    setGuardando(true);

    try {
      const db = await asegurarTablaEscuelas();

      const duplicada = await db.getFirstAsync<{ id: string }>(
        `
          SELECT id
          FROM escuelas
          WHERE nombre = ? COLLATE NOCASE
            AND id <> ?
          LIMIT 1;
        `,
        [nombreLimpio, escuelaEditandoId ?? ""],
      );

      if (duplicada) {
        Alert.alert(
          "Escuela existente",
          "Ya tienes registrada una escuela con ese nombre.",
        );
        return;
      }

      if (escuelaEditandoId) {
        const id = escuelaEditandoId;

        const escuelaAnterior = escuelas.find((item) => item.id === id);

        if (!escuelaAnterior) {
          throw new Error("No se encontró la escuela.");
        }

        // Actualizar también las clases asociadas.
        await db.withTransactionAsync(async () => {
          await db.runAsync(
            `
              UPDATE escuelas
              SET nombre = ?
              WHERE id = ?;
            `,
            [nombreLimpio, id],
          );

          await db.runAsync(
            `
              UPDATE clase
              SET escuela = ?
              WHERE TRIM(escuela) = ? COLLATE NOCASE;
            `,
            [nombreLimpio, escuelaAnterior.nombre],
          );
        });

        setEscuelas((anteriores) =>
          anteriores.map((item) =>
            item.id === id ? { ...item, nombre: nombreLimpio } : item,
          ),
        );
      } else {
        const nuevaEscuela: Escuela = {
          id: Crypto.randomUUID(),
          nombre: nombreLimpio,
        };

        await db.runAsync(
          `
            INSERT INTO escuelas (id, nombre)
            VALUES (?, ?);
          `,
          [nuevaEscuela.id, nuevaEscuela.nombre],
        );

        setEscuelas((anteriores) =>
          [...anteriores, nuevaEscuela].sort((a, b) =>
            a.nombre.localeCompare(b.nombre),
          ),
        );
      }

      setModalVisible(false);
      limpiarFormulario();
    } catch (error) {
      console.error("Error al guardar escuela:", error);

      Alert.alert("Error", "No fue posible guardar la escuela.");
    } finally {
      setGuardando(false);
    }
  };

  // Seleccionar escuela y abrir sus clases.
  const seleccionarEscuela = (item: Escuela) => {
    router.push({
      pathname: "/clases",
      params: {
        nombreEscuela: item.nombre,
      },
    });
  };

  // Eliminar escuela.
  const eliminarEscuela = (item: Escuela) => {
    Alert.alert(
      "Eliminar escuela",
      `¿Deseas eliminar la escuela "${item.nombre}"?`,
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
              const db = await asegurarTablaEscuelas();

              const resultado = await db.getFirstAsync<{
                total: number;
              }>(
                `
                  SELECT COUNT(*) AS total
                  FROM clase
                  WHERE TRIM(escuela) = ? COLLATE NOCASE;
                `,
                [item.nombre],
              );

              const totalClases = Number(resultado?.total ?? 0);

              if (totalClases > 0) {
                Alert.alert(
                  "No se puede eliminar",
                  `Esta escuela tiene ${totalClases} clase(s) asociada(s). Primero elimina esas clases para poder eliminar la escuela. Tus registros no serán borrados automáticamente.`,
                );
                return;
              }

              await db.runAsync(
                `
                  DELETE FROM escuelas
                  WHERE id = ?;
                `,
                [item.id],
              );

              setEscuelas((anteriores) =>
                anteriores.filter((escuela) => escuela.id !== item.id),
              );
            } catch (error) {
              console.error("Error al eliminar escuela:", error);

              Alert.alert("Error", "No fue posible eliminar la escuela.");
            }
          },
        },
      ],
    );
  };

  const abrirBaseDatos = () => {
    router.push("/base-datos");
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
        <View className="flex-row items-center justify-end">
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

        {/* Encabezado */}
        <View className="mt-3 items-center">
          <Text className="text-center text-3xl font-bold text-blue-600 dark:text-blue-400">
            Dory Teacher
          </Text>

          <Text className="mt-2 text-center text-lg font-medium text-black dark:text-slate-300">
            Escuelas
          </Text>
        </View>

        {/* Buscador y botón agregar */}
        <View className="mt-8 flex-row items-center">
          <TextInput
            value={busqueda}
            onChangeText={setBusqueda}
            placeholder="Buscar escuelas..."
            placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
            autoCapitalize="none"
            returnKeyType="search"
            className="h-12 flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />

          <Pressable
            onPress={abrirModal}
            accessibilityRole="button"
            accessibilityLabel="Agregar escuela"
            className="ml-3 h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 active:bg-blue-700"
          >
            <FontAwesomeIcon icon={faPlus} size={20} color="#ffffff" />
          </Pressable>
        </View>

        {/* Título de lista */}
        <Text className="mb-4 mt-8 text-lg font-bold text-slate-900 dark:text-white">
          Mis escuelas
        </Text>

        {/* Lista de escuelas */}
        {cargando ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator
              size="large"
              color={modoOscuro ? "#60a5fa" : "#2563eb"}
            />

            <Text className="mt-4 text-slate-500 dark:text-slate-400">
              Cargando escuelas...
            </Text>
          </View>
        ) : (
          <FlatList
            data={escuelasFiltradas}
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
                    icon={faSchool}
                    size={34}
                    color={modoOscuro ? "#60a5fa" : "#2563eb"}
                  />
                </View>

                <Text className="text-center text-lg font-bold text-slate-700 dark:text-slate-200">
                  {busqueda.trim()
                    ? "No se encontraron escuelas"
                    : "Aquí aparecen tus escuelas"}
                </Text>

                <Text className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">
                  {busqueda.trim()
                    ? "Prueba utilizando otra búsqueda"
                    : "Presiona el botón azul para agregar una escuela"}
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <View className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <View className="flex-row items-center">
                  {/* Seleccionar escuela */}
                  <Pressable
                    onPress={() => seleccionarEscuela(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Seleccionar escuela ${item.nombre}`}
                    className="flex-1 flex-row items-center active:opacity-70"
                  >
                    <View className="mr-4 h-12 w-12 items-center justify-center rounded-xl bg-blue-100 dark:bg-blue-950">
                      <FontAwesomeIcon
                        icon={faSchool}
                        size={22}
                        color={modoOscuro ? "#60a5fa" : "#2563eb"}
                      />
                    </View>

                    <View className="flex-1">
                      <Text className="text-base font-bold text-blue-600 dark:text-blue-400">
                        {item.nombre}
                      </Text>

                      <Text className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        Presiona para ver sus clases
                      </Text>
                    </View>
                  </Pressable>

                  {/* Editar y eliminar */}
                  <View className="ml-3 flex-row items-center">
                    <Pressable
                      onPress={() => abrirModalEditar(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Editar escuela ${item.nombre}`}
                      className="h-10 w-10 items-center justify-center rounded-xl bg-blue-100 active:opacity-70 dark:bg-blue-950"
                    >
                      <FontAwesomeIcon
                        icon={faPen}
                        size={17}
                        color={modoOscuro ? "#60a5fa" : "#2563eb"}
                      />
                    </Pressable>

                    <Pressable
                      onPress={() => eliminarEscuela(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Eliminar escuela ${item.nombre}`}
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

      {/* Modal para agregar o editar escuelas */}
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
                  {escuelaEditandoId ? "Editar escuela" : "Agregar una escuela"}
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

              {/* Nombre de la escuela */}
              <Text className="mb-2 font-semibold text-slate-700 dark:text-slate-200">
                Nombre de la escuela
              </Text>

              <TextInput
                value={nombreEscuela}
                onChangeText={setNombreEscuela}
                placeholder="Ejemplo: Escuela Benito Juárez"
                placeholderTextColor={modoOscuro ? "#94a3b8" : "#64748b"}
                editable={!guardando}
                autoCapitalize="words"
                className="h-12 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-base text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />

              {/* Guardar */}
              <Pressable
                onPress={guardarEscuela}
                disabled={guardando}
                accessibilityRole="button"
                accessibilityLabel="Guardar escuela"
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
                      {escuelaEditandoId
                        ? "Guardar cambios"
                        : "Guardar escuela"}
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
