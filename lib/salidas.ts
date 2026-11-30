import {
    asegurarEsquemaBaseDatos,
    ejecutarConTiempoMaximo,
    obtenerBaseDatos,
} from "@/lib/database";
import * as Crypto from "expo-crypto";

export type PermisoSalida = {
  id: string;
  clase_id: string;
  nombre: string;
  descripcion: string;
  created_at: string;
  updated_at: string;
  activo: number;
};

export type AlumnoSalida = {
  id: string;
  nombre: string;
  clase: string;
  posicion: number;
};

export type TipoMovimientoSalida = "salida" | "regreso";

type RegistroAbierto = {
  id: string;
};

let promesaEsquemaSalidas: Promise<void> | null = null;

/**
 * Crea las tablas de permisos y movimientos sin modificar
 * las tablas existentes de clases y alumnos.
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
          FOREIGN KEY (clase_id)
            REFERENCES clase(id)
            ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS indice_permisos_salida_clase
        ON permisos_salida(clase_id);

        CREATE TABLE IF NOT EXISTS registros_salidas (
          id TEXT PRIMARY KEY NOT NULL,
          clase_id TEXT NOT NULL,
          alumno_id TEXT,
          alumno_nombre TEXT NOT NULL,
          permiso_id TEXT,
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
        ON registros_salidas(clase_id, alumno_id, permiso_id, fecha_regreso);

        CREATE INDEX IF NOT EXISTS indice_registros_salidas_fecha
        ON registros_salidas(clase_id, fecha_salida);
      `);

      const columnasPermisos = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(permisos_salida);",
      );

      if (!columnasPermisos.some((columna) => columna.name === "activo")) {
        await db.execAsync(
          "ALTER TABLE permisos_salida ADD COLUMN activo INTEGER NOT NULL DEFAULT 1;",
        );
      }
    })().catch((error) => {
      promesaEsquemaSalidas = null;
      throw error;
    });
  }

  await ejecutarConTiempoMaximo(promesaEsquemaSalidas, 12000);

  return db;
};

export const obtenerPermisosSalida = async (idClase: string) => {
  const db = await asegurarEsquemaSalidas();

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
          activo
        FROM permisos_salida
        WHERE clase_id = ?
          AND activo = 1
        ORDER BY created_at DESC, nombre COLLATE NOCASE ASC;
      `,
      [idClase],
    ),
    10000,
  );
};

export const guardarPermisoSalida = async (
  idClase: string,
  idPermiso: string | null,
  nombre: string,
  descripcion: string,
) => {
  const db = await asegurarEsquemaSalidas();
  const ahora = new Date().toISOString();
  const id = idPermiso ?? Crypto.randomUUID();

  if (idPermiso) {
    await ejecutarConTiempoMaximo(
      db.runAsync(
        `
          UPDATE permisos_salida
          SET
            nombre = ?,
            descripcion = ?,
            updated_at = ?
          WHERE id = ?
            AND clase_id = ?;
        `,
        [nombre, descripcion, ahora, idPermiso, idClase],
      ),
      10000,
    );
  } else {
    await ejecutarConTiempoMaximo(
      db.runAsync(
        `
          INSERT INTO permisos_salida (
            id,
            clase_id,
            nombre,
            descripcion,
            created_at,
            updated_at
          ) VALUES (?, ?, ?, ?, ?, ?);
        `,
        [id, idClase, nombre, descripcion, ahora, ahora],
      ),
      10000,
    );
  }

  return id;
};

export const eliminarPermisoSalida = async (
  idClase: string,
  idPermiso: string,
) => {
  const db = await asegurarEsquemaSalidas();

  await ejecutarConTiempoMaximo(
    db.runAsync(
      `
        UPDATE permisos_salida
        SET
          activo = 0,
          updated_at = ?
        WHERE id = ?
          AND clase_id = ?;
      `,
      [new Date().toISOString(), idPermiso, idClase],
    ),
    10000,
  );
};

/**
 * El primer escaneo del par alumno + permiso registra la salida.
 * El siguiente escaneo del mismo par cierra el movimiento como regreso.
 * Se conservan los nombres como referencia histórica si después se elimina
 * un alumno o un permiso.
 */
export const registrarEscaneoSalida = async (datos: {
  idClase: string;
  idAlumno: string;
  nombreAlumno: string;
  idPermiso: string;
  nombrePermiso: string;
}): Promise<TipoMovimientoSalida> => {
  const db = await asegurarEsquemaSalidas();
  const ahora = new Date().toISOString();

  const registroAbierto = await ejecutarConTiempoMaximo(
    db.getFirstAsync<RegistroAbierto>(
      `
        SELECT id
        FROM registros_salidas
        WHERE clase_id = ?
          AND alumno_id = ?
          AND permiso_id = ?
          AND fecha_regreso IS NULL
        ORDER BY fecha_salida DESC
        LIMIT 1;
      `,
      [datos.idClase, datos.idAlumno, datos.idPermiso],
    ),
    10000,
  );

  if (registroAbierto) {
    await ejecutarConTiempoMaximo(
      db.runAsync(
        `
          UPDATE registros_salidas
          SET
            fecha_regreso = ?,
            estado = 'regreso'
          WHERE id = ?
            AND fecha_regreso IS NULL;
        `,
        [ahora, registroAbierto.id],
      ),
      10000,
    );

    return "regreso";
  }

  await ejecutarConTiempoMaximo(
    db.runAsync(
      `
        INSERT INTO registros_salidas (
          id,
          clase_id,
          alumno_id,
          alumno_nombre,
          permiso_id,
          permiso_nombre,
          fecha_salida,
          fecha_regreso,
          estado
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'salida');
      `,
      [
        Crypto.randomUUID(),
        datos.idClase,
        datos.idAlumno,
        datos.nombreAlumno,
        datos.idPermiso,
        datos.nombrePermiso,
        ahora,
      ],
    ),
    10000,
  );

  return "salida";
};
