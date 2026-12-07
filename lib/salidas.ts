import {
  asegurarEsquemaBaseDatos,
  ejecutarConTiempoMaximo,
  obtenerBaseDatos,
} from "@/lib/database";
import * as Crypto from "expo-crypto";

export type PermisoSalida = {
  id: string;
  clase_id?: string;
  nombre: string;
  descripcion: string;
  created_at: string;
  updated_at: string;
  activo: number;
  es_urgencia: number;
  origen_clase?: string;
};

export type AlumnoSalida = {
  id: string;
  nombre: string;
  clase: string;
  posicion: number;
};

export type RegistroSalida = {
  id: string;
  clase_id: string;
  alumno_id: string | null;
  alumno_nombre: string;
  permiso_id: string | null;
  permiso_nombre: string;
  fecha_salida: string;
  fecha_regreso: string | null;
  estado: "salida" | "regreso";
};

export type SolicitudEspera = {
  id: string;
  clase_id: string;
  alumno_id: string | null;
  alumno_nombre: string;
  permiso_id: string | null;
  permiso_nombre: string;
  fecha_solicitud: string;
  es_urgencia: number;
  posicion: number;
};

export type ResultadoRegistrarSalida =
  | {
      tipo: "salida";
      limite: number;
      totalFuera: number;
    }
  | {
      tipo: "espera";
      posicion: number;
      totalFuera: number;
      limite: number;
    }
  | {
      tipo: "ya_fuera";
    };

export type ResultadoRegresoSalida = {
  tipo: "regreso";
  siguiente: SolicitudEspera | null;
  puedeSalirSiguiente: boolean;
  totalFuera: number;
};

type ConteoSalidas = {
  total: number;
};

type PermisoCapacidad = {
  id: string;
  nombre: string;
  es_urgencia: number;
};

let promesaEsquemaSalidas: Promise<void> | null = null;

/*
 * Cola de operaciones para evitar que dos escaneos simultáneos
 * autoricen más alumnos de los permitidos.
 */
let colaMutacionesSalidas: Promise<void> = Promise.resolve();

const ejecutarMutacionSerializada = async <T>(
  operacion: () => Promise<T>,
): Promise<T> => {
  const turnoAnterior = colaMutacionesSalidas;

  let liberarTurno: () => void = () => undefined;

  colaMutacionesSalidas = new Promise<void>((resolver) => {
    liberarTurno = resolver;
  });

  await turnoAnterior;

  try {
    return await operacion();
  } finally {
    liberarTurno();
  }
};

const asegurarColumnaSQLite = async (
  db: Awaited<ReturnType<typeof obtenerBaseDatos>>,
  tabla: string,
  columna: string,
  definicion: string,
) => {
  const columnas = await db.getAllAsync<{ name: string }>(
    `PRAGMA table_info(${tabla});`,
  );

  if (columnas.some((item) => item.name === columna)) {
    return;
  }

  await db.execAsync(
    `ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion};`,
  );
};

/*
 * Inicialización y migración de las tablas.
 * No elimina los registros existentes.
 */
export const asegurarEsquemaSalidas = async () => {
  await ejecutarConTiempoMaximo(asegurarEsquemaBaseDatos(), 12000);

  const db = await obtenerBaseDatos();

  if (!promesaEsquemaSalidas) {
    promesaEsquemaSalidas = (async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS permisos_salida (
          id TEXT PRIMARY KEY NOT NULL,
          clase_id TEXT NOT NULL,
          nombre TEXT NOT NULL,
          descripcion TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          activo INTEGER NOT NULL DEFAULT 1,
          es_urgencia INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY (clase_id)
            REFERENCES clase(id)
            ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS permisos_salida_globales (
          id TEXT PRIMARY KEY NOT NULL,
          nombre TEXT NOT NULL,
          descripcion TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          activo INTEGER NOT NULL DEFAULT 1,
          es_urgencia INTEGER NOT NULL DEFAULT 0,
          origen_clase TEXT NOT NULL DEFAULT ''
        );

        CREATE INDEX IF NOT EXISTS indice_permisos_globales_activos
        ON permisos_salida_globales(activo, es_urgencia);

        CREATE INDEX IF NOT EXISTS indice_permisos_salida_clase
        ON permisos_salida(clase_id);

        CREATE TABLE IF NOT EXISTS registros_salidas (
          id TEXT PRIMARY KEY NOT NULL,
          clase_id TEXT NOT NULL,
          alumno_id TEXT,
          alumno_nombre TEXT NOT NULL,
          permiso_id TEXT,
          permiso_global_id TEXT,
          permiso_nombre TEXT NOT NULL,
          fecha_salida TEXT NOT NULL,
          fecha_regreso TEXT,
          estado TEXT NOT NULL DEFAULT 'salida'
            CHECK (estado IN ('salida', 'regreso')),
          FOREIGN KEY (clase_id)
            REFERENCES clase(id)
            ON DELETE CASCADE,
          FOREIGN KEY (alumno_id)
            REFERENCES alumnos(id)
            ON DELETE SET NULL,
          FOREIGN KEY (permiso_id)
            REFERENCES permisos_salida(id)
            ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS indice_registros_salidas_alumno_permiso
        ON registros_salidas(
          clase_id,
          alumno_id,
          permiso_id,
          fecha_regreso
        );

        CREATE INDEX IF NOT EXISTS indice_registros_salidas_fecha
        ON registros_salidas(clase_id, fecha_salida);

        CREATE TABLE IF NOT EXISTS fila_espera_salidas (
          id TEXT PRIMARY KEY NOT NULL,
          clase_id TEXT NOT NULL,
          alumno_id TEXT,
          alumno_nombre TEXT NOT NULL,
          permiso_id TEXT,
          permiso_global_id TEXT,
          permiso_nombre TEXT NOT NULL,
          fecha_solicitud TEXT NOT NULL,
          FOREIGN KEY (clase_id)
            REFERENCES clase(id)
            ON DELETE CASCADE,
          FOREIGN KEY (alumno_id)
            REFERENCES alumnos(id)
            ON DELETE CASCADE,
          FOREIGN KEY (permiso_id)
            REFERENCES permisos_salida(id)
            ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS indice_fila_espera_clase_fecha
        ON fila_espera_salidas(clase_id, fecha_solicitud);
      `);

      const columnasPermisos = await db.getAllAsync<{
        name: string;
      }>("PRAGMA table_info(permisos_salida);");

      if (!columnasPermisos.some((columna) => columna.name === "activo")) {
        await db.execAsync(`
          ALTER TABLE permisos_salida
          ADD COLUMN activo INTEGER NOT NULL DEFAULT 1;
        `);
      }

      if (!columnasPermisos.some((columna) => columna.name === "es_urgencia")) {
        await db.execAsync(`
          ALTER TABLE permisos_salida
          ADD COLUMN es_urgencia INTEGER NOT NULL DEFAULT 0;
        `);
      }

      // Garantizar las columnas globales en instalaciones anteriores.
      await asegurarColumnaSQLite(
        db,
        "registros_salidas",
        "permiso_global_id",
        "TEXT",
      );
      await asegurarColumnaSQLite(
        db,
        "fila_espera_salidas",
        "permiso_global_id",
        "TEXT",
      );
      await asegurarColumnaSQLite(
        db,
        "permisos_salida_globales",
        "origen_clase",
        "TEXT NOT NULL DEFAULT ''",
      );

      // Migrar todos los permisos de las clases al catálogo compartido.
      // Se conservan los UUID, los nombres, las descripciones y los QR.
      await db.withTransactionAsync(async () => {
        await db.runAsync(`
          INSERT OR IGNORE INTO permisos_salida_globales (
            id,
            nombre,
            descripcion,
            created_at,
            updated_at,
            activo,
            es_urgencia,
            origen_clase
          )
          SELECT
            p.id,
            p.nombre,
            COALESCE(p.descripcion, ''),
            p.created_at,
            p.updated_at,
            COALESCE(p.activo, 1),
            COALESCE(p.es_urgencia, 0),
            CASE
              WHEN c.id IS NULL THEN ''
              ELSE TRIM(
                COALESCE(c.clase, '') ||
                ' · ' ||
                COALESCE(c.escuela, '') ||
                ' · Grupo ' ||
                COALESCE(c.grupo, '')
              )
            END
          FROM permisos_salida AS p
          LEFT JOIN clase AS c
            ON c.id = p.clase_id;
        `);

        // Vincular al catálogo global los registros y turnos históricos.
        // Se conserva también permiso_id para no romper las referencias antiguas.
        await db.runAsync(`
          UPDATE registros_salidas
          SET permiso_global_id = permiso_id
          WHERE permiso_global_id IS NULL
            AND permiso_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM permisos_salida_globales AS p
              WHERE p.id = registros_salidas.permiso_id
            );
        `);

        await db.runAsync(`
          UPDATE fila_espera_salidas
          SET permiso_global_id = permiso_id
          WHERE permiso_global_id IS NULL
            AND permiso_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM permisos_salida_globales AS p
              WHERE p.id = fila_espera_salidas.permiso_id
            );
        `);
      });
    })().catch((error) => {
      promesaEsquemaSalidas = null;
      throw error;
    });
  }

  await ejecutarConTiempoMaximo(promesaEsquemaSalidas, 12000);

  return db;
};

/*
 * Crea automáticamente el permiso de urgencia para cada clase.
 * Si ya existe, lo reactiva y conserva su identificador QR.
 */
const asegurarPermisoUrgencia = async (idClase: string) => {
  const db = await asegurarEsquemaSalidas();
  // Compatibilidad con instalaciones anteriores.
  await asegurarColumnaSQLite(
    db,
    "permisos_salida",
    "activo",
    "INTEGER NOT NULL DEFAULT 1",
  );

  await asegurarColumnaSQLite(
    db,
    "permisos_salida",
    "es_urgencia",
    "INTEGER NOT NULL DEFAULT 0",
  );

  // Agregar las columnas globales sin eliminar las antiguas.
  await asegurarColumnaSQLite(
    db,
    "registros_salidas",
    "permiso_global_id",
    "TEXT",
  );

  await asegurarColumnaSQLite(
    db,
    "fila_espera_salidas",
    "permiso_global_id",
    "TEXT",
  );

  await asegurarColumnaSQLite(
    db,
    "permisos_salida_globales",
    "origen_clase",
    "TEXT NOT NULL DEFAULT ''",
  );

  // MIGRACIÓN:
  // Copiar todos los permisos anteriores conservando sus UUID.
  await db.runAsync(`
    INSERT OR IGNORE INTO permisos_salida_globales (
      id,
      nombre,
      descripcion,
      created_at,
      updated_at,
      activo,
      es_urgencia,
      origen_clase
    )
    SELECT
      p.id,
      p.nombre,
      COALESCE(p.descripcion, ''),
      p.created_at,
      p.updated_at,
      COALESCE(p.activo, 1),
      COALESCE(p.es_urgencia, 0),
      CASE
        WHEN c.id IS NULL THEN ''
        ELSE TRIM(
          COALESCE(c.clase, '') ||
          ' · ' ||
          COALESCE(c.escuela, '') ||
          ' · Grupo ' ||
          COALESCE(c.grupo, '')
        )
      END
    FROM permisos_salida AS p
    LEFT JOIN clase AS c
      ON c.id = p.clase_id;
  `);

  await ejecutarMutacionSerializada(async () => {
    await db.withTransactionAsync(async () => {
      const existente = await db.getFirstAsync<{ id: string }>(
        `
          SELECT id
          FROM permisos_salida
          WHERE clase_id = ?
            AND (
              es_urgencia = 1
              OR LOWER(nombre) = LOWER('Permiso de urgencia')
            )
          LIMIT 1;
        `,
        [idClase],
      );

      const ahora = new Date().toISOString();

      if (existente) {
        await db.runAsync(
          `
            UPDATE permisos_salida
            SET
              es_urgencia = 1,
              activo = 1,
              updated_at = ?
            WHERE id = ?
              AND clase_id = ?;
          `,
          [ahora, existente.id, idClase],
        );

        return;
      }

      await db.runAsync(
        `
          INSERT INTO permisos_salida (
            id,
            clase_id,
            nombre,
            descripcion,
            created_at,
            updated_at,
            activo,
            es_urgencia
          )
          VALUES (?, ?, ?, ?, ?, ?, 1, 1);
        `,
        [
          Crypto.randomUUID(),
          idClase,
          "Permiso de urgencia",
          "Permiso precargado. Permite hasta dos alumnos fuera del salón simultáneamente.",
          ahora,
          ahora,
        ],
      );
    });
  });
};

/*
 * Obtiene los permisos activos de la clase.
 * El permiso de urgencia se crea automáticamente si falta.
 */
export const obtenerPermisosSalida = async (idClase: string) => {
  const db = await asegurarEsquemaSalidas();

  await asegurarPermisoUrgencia(idClase);

  return ejecutarConTiempoMaximo(
    db.getAllAsync<PermisoSalida>(
      `
        SELECT
          id,
          clase_id,
          nombre,
          descripcion,
          created_at,
          updated_at,
          activo,
          es_urgencia
        FROM permisos_salida
        WHERE clase_id = ?
          AND activo = 1
        ORDER BY
          es_urgencia DESC,
          created_at DESC,
          nombre COLLATE NOCASE ASC;
      `,
      [idClase],
    ),
    10000,
  );
};

/*
 * Agrega o actualiza permisos normales.
 * El permiso de urgencia está protegido.
 */
export const guardarPermisoSalida = async (
  idClase: string,
  idPermiso: string | null,
  nombre: string,
  descripcion: string,
) => {
  const db = await asegurarEsquemaSalidas();

  const ahora = new Date().toISOString();
  const id = idPermiso ?? Crypto.randomUUID();

  await ejecutarMutacionSerializada(async () => {
    if (idPermiso) {
      await db.runAsync(
        `
          UPDATE permisos_salida
          SET
            nombre = ?,
            descripcion = ?,
            updated_at = ?
          WHERE id = ?
            AND clase_id = ?
            AND es_urgencia = 0;
        `,
        [nombre, descripcion, ahora, idPermiso, idClase],
      );
    } else {
      await db.runAsync(
        `
          INSERT INTO permisos_salida (
            id,
            clase_id,
            nombre,
            descripcion,
            created_at,
            updated_at,
            activo,
            es_urgencia
          )
          VALUES (?, ?, ?, ?, ?, ?, 1, 0);
        `,
        [id, idClase, nombre, descripcion, ahora, ahora],
      );
    }
  });

  return id;
};

/*
 * Elimina lógicamente solamente permisos normales.
 */
export const eliminarPermisoSalida = async (
  idClase: string,
  idPermiso: string,
) => {
  const db = await asegurarEsquemaSalidas();

  await ejecutarMutacionSerializada(async () => {
    await db.runAsync(
      `
        UPDATE permisos_salida
        SET
          activo = 0,
          updated_at = ?
        WHERE id = ?
          AND clase_id = ?
          AND es_urgencia = 0;
      `,
      [new Date().toISOString(), idPermiso, idClase],
    );
  });
};

/*
 * Busca una salida abierta de un alumno.
 * El regreso ya no requiere volver a escanear el permiso.
 */
export const obtenerSalidaAbiertaAlumno = async (
  idClase: string,
  idAlumno: string,
) => {
  const db = await asegurarEsquemaSalidas();

  return ejecutarConTiempoMaximo(
    db.getFirstAsync<RegistroSalida>(
      `
        SELECT
          id,
          clase_id,
          alumno_id,
          alumno_nombre,
          COALESCE(permiso_global_id, permiso_id) AS permiso_id,
          permiso_nombre,
          fecha_salida,
          fecha_regreso,
          estado
        FROM registros_salidas
        WHERE clase_id = ?
          AND alumno_id = ?
          AND fecha_regreso IS NULL
        ORDER BY fecha_salida DESC
        LIMIT 1;
      `,
      [idClase, idAlumno],
    ),
    10000,
  );
};

/*
 * Obtiene a todos los alumnos que siguen fuera del salón.
 * La consulta usa la base de datos para mostrar el estado real,
 * incluso después de cerrar y volver a abrir la aplicación.
 */
export const obtenerSalidasAbiertas = async (idClase: string) => {
  const db = await asegurarEsquemaSalidas();

  return ejecutarConTiempoMaximo(
    db.getAllAsync<RegistroSalida>(
      `
        SELECT
          id,
          clase_id,
          alumno_id,
          alumno_nombre,
          COALESCE(permiso_global_id, permiso_id) AS permiso_id,
          permiso_nombre,
          fecha_salida,
          fecha_regreso,
          estado
        FROM registros_salidas
        WHERE clase_id = ?
          AND fecha_regreso IS NULL
        ORDER BY fecha_salida ASC, id ASC;
      `,
      [idClase],
    ),
    10000,
  );
};

/*
 * Obtiene la posición de un alumno en la fila de espera.
 */
export const obtenerSolicitudEsperaAlumno = async (
  idClase: string,
  idAlumno: string,
) => {
  const db = await asegurarEsquemaSalidas();

  return ejecutarConTiempoMaximo(
    db.getFirstAsync<SolicitudEspera>(
      `
        SELECT
          f.id,
          f.clase_id,
          f.alumno_id,
          f.alumno_nombre,
          COALESCE(
            f.permiso_global_id,
            f.permiso_id
          ) AS permiso_id,
          f.permiso_nombre,
          f.fecha_solicitud,
          COALESCE(p.es_urgencia, 0) AS es_urgencia,
          (
            SELECT COUNT(*)
            FROM fila_espera_salidas AS anterior
            WHERE anterior.clase_id = f.clase_id
              AND (
                anterior.fecha_solicitud < f.fecha_solicitud
                OR (
                  anterior.fecha_solicitud = f.fecha_solicitud
                  AND anterior.id <= f.id
                )
              )
          ) AS posicion
        FROM fila_espera_salidas AS f
        LEFT JOIN permisos_salida_globales AS p
        ON p.id = COALESCE(
          f.permiso_global_id,
          f.permiso_id
        )
        WHERE f.clase_id = ?
          AND f.alumno_id = ?
        LIMIT 1;
      `,
      [idClase, idAlumno],
    ),
    10000,
  );
};

/*
 * Actualiza una solicitud que ya está en la fila.
 * La fecha de solicitud no se modifica, para conservar su turno FIFO.
 */
export const actualizarSolicitudEspera = async (
  idClase: string,
  idSolicitud: string,
  datos: {
    alumnoNombre: string;
    permisoId: string;
    permisoNombre: string;
  },
) => {
  const db = await asegurarEsquemaSalidas();

  await ejecutarMutacionSerializada(async () => {
    await db.withTransactionAsync(async () => {
      const permiso = await db.getFirstAsync<{
        id: string;
        nombre: string;
      }>(
        `
          SELECT id, nombre
          FROM permisos_salida_globales
          WHERE id = ?
            AND activo = 1
          LIMIT 1;
        `,
        [datos.permisoId],
      );

      if (!permiso) {
        throw new Error("El permiso seleccionado no existe o está inactivo.");
      }

      const actualizacion = await db.runAsync(
        `
          UPDATE fila_espera_salidas
          SET
            alumno_nombre = ?,
            permiso_id = NULL,
            permiso_global_id = ?,
            permiso_nombre = ?
          WHERE id = ?
            AND clase_id = ?;
        `,
        [
          datos.alumnoNombre.trim(),
          permiso.id,
          permiso.nombre,
          idSolicitud,
          idClase,
        ],
      );

      if (actualizacion.changes === 0) {
        throw new Error("La solicitud ya no existe en la fila de espera.");
      }
    });
  });
};

/*
 * Elimina una solicitud de la fila de espera.
 * Las posiciones restantes se recalculan automáticamente al consultarlas.
 */
export const eliminarSolicitudEspera = async (
  idClase: string,
  idSolicitud: string,
) => {
  const db = await asegurarEsquemaSalidas();

  await ejecutarMutacionSerializada(async () => {
    await db.runAsync(
      `
        DELETE FROM fila_espera_salidas
        WHERE id = ?
          AND clase_id = ?;
      `,
      [idSolicitud, idClase],
    );
  });
};

/*
 * Registra una salida o agrega al alumno a la fila.
 *
 * Permisos normales: máximo 1 alumno fuera.
 * Permiso de urgencia: máximo 2 alumnos fuera.
 */

export const registrarEscaneoSalida = async (datos: {
  idClase: string;
  idAlumno: string;
  nombreAlumno: string;
  idPermiso: string;
  nombrePermiso: string;
}): Promise<ResultadoRegistrarSalida> => {
  const db = await asegurarEsquemaSalidas();

  let resultado: ResultadoRegistrarSalida = {
    tipo: "ya_fuera",
  };

  await ejecutarMutacionSerializada(async () => {
    await db.withTransactionAsync(async () => {
      const permiso = await db.getFirstAsync<PermisoCapacidad>(
        `
          SELECT id, nombre, es_urgencia
          FROM permisos_salida_globales
          WHERE id = ?
            AND activo = 1
          LIMIT 1;
        `,
        [datos.idPermiso],
      );

      if (!permiso) {
        throw new Error("El permiso no existe o está desactivado.");
      }

      const salidaAbierta = await db.getFirstAsync<{ id: string }>(
        `
          SELECT id
          FROM registros_salidas
          WHERE clase_id = ?
            AND alumno_id = ?
            AND fecha_regreso IS NULL
          LIMIT 1;
        `,
        [datos.idClase, datos.idAlumno],
      );

      if (salidaAbierta) {
        resultado = { tipo: "ya_fuera" };
        return;
      }

      const limite = permiso.es_urgencia === 1 ? 2 : 1;

      const conteo = await db.getFirstAsync<ConteoSalidas>(
        `
          SELECT COUNT(*) AS total
          FROM registros_salidas
          WHERE clase_id = ?
            AND fecha_regreso IS NULL;
        `,
        [datos.idClase],
      );

      const totalFuera = Number(conteo?.total ?? 0);

      const solicitudExistente = await db.getFirstAsync<{
        id: string;
        fecha_solicitud: string;
      }>(
        `
          SELECT id, fecha_solicitud
          FROM fila_espera_salidas
          WHERE clase_id = ?
            AND alumno_id = ?
          LIMIT 1;
        `,
        [datos.idClase, datos.idAlumno],
      );

      // Si el alumno ya esperaba, actualizar su permiso sin cambiar su turno.
      if (solicitudExistente) {
        await db.runAsync(
          `
            UPDATE fila_espera_salidas
            SET
              alumno_nombre = ?,
              permiso_id = NULL,
              permiso_global_id = ?,
              permiso_nombre = ?
            WHERE id = ?
              AND clase_id = ?;
          `,
          [
            datos.nombreAlumno,
            permiso.id,
            permiso.nombre,
            solicitudExistente.id,
            datos.idClase,
          ],
        );
      }

      const primeraSolicitud = await obtenerSiguienteSolicitud(
        db,
        datos.idClase,
      );

      const esTurnoActual = primeraSolicitud?.alumno_id === datos.idAlumno;
      const hayAlguienAntes = primeraSolicitud !== null && !esTurnoActual;

      if (totalFuera >= limite || hayAlguienAntes) {
        let idSolicitud = solicitudExistente?.id;
        const ahora = new Date().toISOString();

        if (!idSolicitud) {
          idSolicitud = Crypto.randomUUID();

          await db.runAsync(
            `
              INSERT INTO fila_espera_salidas (
                id,
                clase_id,
                alumno_id,
                alumno_nombre,
                permiso_id,
                permiso_global_id,
                permiso_nombre,
                fecha_solicitud
              )
              VALUES (?, ?, ?, ?, NULL, ?, ?, ?);
            `,
            [
              idSolicitud,
              datos.idClase,
              datos.idAlumno,
              datos.nombreAlumno,
              permiso.id,
              permiso.nombre,
              ahora,
            ],
          );
        }

        const solicitudActual = await db.getFirstAsync<{
          fecha_solicitud: string;
        }>(
          `
            SELECT fecha_solicitud
            FROM fila_espera_salidas
            WHERE id = ?
            LIMIT 1;
          `,
          [idSolicitud],
        );

        const fechaSolicitud = solicitudActual?.fecha_solicitud ?? ahora;

        const posicionFila = await db.getFirstAsync<{
          posicion: number;
        }>(
          `
            SELECT COUNT(*) AS posicion
            FROM fila_espera_salidas
            WHERE clase_id = ?
              AND (
                fecha_solicitud < ?
                OR (
                  fecha_solicitud = ?
                  AND id <= ?
                )
              );
          `,
          [datos.idClase, fechaSolicitud, fechaSolicitud, idSolicitud],
        );

        resultado = {
          tipo: "espera",
          posicion: Number(posicionFila?.posicion ?? 1),
          totalFuera,
          limite,
        };

        return;
      }

      if (solicitudExistente) {
        await db.runAsync(
          `
            DELETE FROM fila_espera_salidas
            WHERE id = ?
              AND clase_id = ?;
          `,
          [solicitudExistente.id, datos.idClase],
        );
      }

      await db.runAsync(
        `
          INSERT INTO registros_salidas (
            id,
            clase_id,
            alumno_id,
            alumno_nombre,
            permiso_id,
            permiso_global_id,
            permiso_nombre,
            fecha_salida,
            fecha_regreso,
            estado
          )
          VALUES (?, ?, ?, ?, NULL, ?, ?, ?, NULL, 'salida');
        `,
        [
          Crypto.randomUUID(),
          datos.idClase,
          datos.idAlumno,
          datos.nombreAlumno,
          permiso.id,
          permiso.nombre,
          new Date().toISOString(),
        ],
      );

      resultado = {
        tipo: "salida",
        limite,
        totalFuera: totalFuera + 1,
      };
    });
  });

  return resultado;
};

/*
 * Obtiene al siguiente alumno en la fila.
 */
const obtenerSiguienteSolicitud = async (
  db: Awaited<ReturnType<typeof obtenerBaseDatos>>,
  idClase: string,
) => {
  return db.getFirstAsync<SolicitudEspera>(
    `
      SELECT
        f.id,
        f.clase_id,
        f.alumno_id,
        f.alumno_nombre,
        COALESCE(f.permiso_global_id, f.permiso_id) AS permiso_id,
        f.permiso_nombre,
        f.fecha_solicitud,
        COALESCE(p.es_urgencia, 0) AS es_urgencia,
        (
          SELECT COUNT(*)
          FROM fila_espera_salidas AS anterior
          WHERE anterior.clase_id = f.clase_id
            AND (
              anterior.fecha_solicitud < f.fecha_solicitud
              OR (
                anterior.fecha_solicitud = f.fecha_solicitud
                AND anterior.id <= f.id
              )
            )
        ) AS posicion
      FROM fila_espera_salidas AS f
      LEFT JOIN permisos_salida_globales AS p
        ON p.id = COALESCE(f.permiso_global_id, f.permiso_id)
      WHERE f.clase_id = ?
      ORDER BY f.fecha_solicitud ASC, f.id ASC
      LIMIT 1;
    `,
    [idClase],
  );
};

/*
 * Registra el regreso al escanear el QR del alumno.
 * También devuelve quién sigue en la fila de espera.
 */
export const registrarRegresoSalida = async (datos: {
  idClase: string;
  idAlumno: string;
}): Promise<ResultadoRegresoSalida | null> => {
  const db = await asegurarEsquemaSalidas();

  let resultado: ResultadoRegresoSalida | null = null;

  await ejecutarMutacionSerializada(async () => {
    await db.withTransactionAsync(async () => {
      const actualizacion = await db.runAsync(
        `
          UPDATE registros_salidas
          SET
            fecha_regreso = ?,
            estado = 'regreso'
          WHERE clase_id = ?
            AND alumno_id = ?
            AND fecha_regreso IS NULL;
        `,
        [new Date().toISOString(), datos.idClase, datos.idAlumno],
      );

      if (actualizacion.changes === 0) {
        return;
      }

      const conteo = await db.getFirstAsync<ConteoSalidas>(
        `
          SELECT COUNT(*) AS total
          FROM registros_salidas
          WHERE clase_id = ?
            AND fecha_regreso IS NULL;
        `,
        [datos.idClase],
      );

      const totalFuera = Number(conteo?.total ?? 0);

      const siguiente = await obtenerSiguienteSolicitud(db, datos.idClase);

      const limiteSiguiente = siguiente
        ? siguiente.es_urgencia === 1
          ? 2
          : 1
        : 0;

      resultado = {
        tipo: "regreso",
        siguiente: siguiente ?? null,
        puedeSalirSiguiente: siguiente !== null && totalFuera < limiteSiguiente,
        totalFuera,
      };
    });
  });

  return resultado;
};

/*
 * Obtiene toda la fila de espera en orden FIFO.
 */
export const obtenerFilaEspera = async (idClase: string) => {
  const db = await asegurarEsquemaSalidas();

  return ejecutarConTiempoMaximo(
    db.getAllAsync<SolicitudEspera>(
      `
        SELECT
          f.id,
          f.clase_id,
          f.alumno_id,
          f.alumno_nombre,
          COALESCE(f.permiso_global_id, f.permiso_id) AS permiso_id,
          f.permiso_nombre,
          f.fecha_solicitud,
          COALESCE(p.es_urgencia, 0) AS es_urgencia,
          (
            SELECT COUNT(*)
            FROM fila_espera_salidas AS anterior
            WHERE anterior.clase_id = f.clase_id
              AND (
                anterior.fecha_solicitud < f.fecha_solicitud
                OR (
                  anterior.fecha_solicitud = f.fecha_solicitud
                  AND anterior.id <= f.id
                )
              )
          ) AS posicion
        FROM fila_espera_salidas AS f
        LEFT JOIN permisos_salida_globales AS p
          ON p.id = COALESCE(f.permiso_global_id, f.permiso_id)
        WHERE f.clase_id = ?
        ORDER BY f.fecha_solicitud ASC, f.id ASC;
      `,
      [idClase],
    ),
    10000,
  );
};

/*
 * Obtiene todos los registros históricos.
 * Ordena por año, mes, día y hora descendente.
 */
export const obtenerRegistrosSalidas = async (idClase: string) => {
  const db = await asegurarEsquemaSalidas();

  return ejecutarConTiempoMaximo(
    db.getAllAsync<RegistroSalida>(
      `
        SELECT
          id,
          clase_id,
          alumno_id,
          alumno_nombre,
          COALESCE(permiso_global_id, permiso_id) AS permiso_id,
          permiso_nombre,
          fecha_salida,
          fecha_regreso,
          estado
        FROM registros_salidas
        WHERE clase_id = ?
        ORDER BY
          CAST(strftime('%Y', fecha_salida) AS INTEGER) DESC,
          CAST(strftime('%m', fecha_salida) AS INTEGER) DESC,
          CAST(strftime('%d', fecha_salida) AS INTEGER) DESC,
          fecha_salida DESC;
      `,
      [idClase],
    ),
    12000,
  );
};

/*
 * Edita un registro histórico.
 */
export const actualizarRegistroSalida = async (
  idClase: string,
  idRegistro: string,
  datos: {
    alumnoNombre: string;
    permisoNombre: string;
    fechaSalida: string;
    fechaRegreso: string | null;
  },
) => {
  const db = await asegurarEsquemaSalidas();

  await ejecutarMutacionSerializada(async () => {
    await db.runAsync(
      `
        UPDATE registros_salidas
        SET
          alumno_nombre = ?,
          permiso_nombre = ?,
          fecha_salida = ?,
          fecha_regreso = ?,
          estado = ?
        WHERE id = ?
          AND clase_id = ?;
      `,
      [
        datos.alumnoNombre,
        datos.permisoNombre,
        datos.fechaSalida,
        datos.fechaRegreso,
        datos.fechaRegreso === null ? "salida" : "regreso",
        idRegistro,
        idClase,
      ],
    );
  });
};

/*
 * Elimina físicamente un registro histórico seleccionado.
 */
export const eliminarRegistroSalida = async (
  idClase: string,
  idRegistro: string,
) => {
  const db = await asegurarEsquemaSalidas();

  await ejecutarMutacionSerializada(async () => {
    await db.runAsync(
      `
        DELETE FROM registros_salidas
        WHERE id = ?
          AND clase_id = ?;
      `,
      [idRegistro, idClase],
    );
  });
};
