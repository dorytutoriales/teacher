import { ejecutarConTiempoMaximo } from "@/lib/database";
import { asegurarEsquemaSalidas, type PermisoSalida } from "@/lib/salidas";
import * as Crypto from "expo-crypto";

const asegurarPermisoUrgenciaGlobal = async () => {
  const db = await asegurarEsquemaSalidas();
  const ahora = new Date().toISOString();

  await db.runAsync(
    `
      INSERT INTO permisos_salida_globales (
        id,
        nombre,
        descripcion,
        created_at,
        updated_at,
        activo,
        es_urgencia,
        origen_clase
      )
      SELECT ?, ?, ?, ?, ?, 1, 1, ''
      WHERE NOT EXISTS (
        SELECT 1
        FROM permisos_salida_globales
        WHERE es_urgencia = 1
          AND activo = 1
      );
    `,
    [
      Crypto.randomUUID(),
      "Permiso de urgencia",
      "Permiso precargado. Permite hasta dos alumnos fuera del salón simultáneamente.",
      ahora,
      ahora,
    ],
  );

  return db;
};

/*
 * Obtiene todos los permisos globales activos.
 */
export const obtenerPermisosSalidaGlobales = async () => {
  const db = await asegurarPermisoUrgenciaGlobal();

  return ejecutarConTiempoMaximo(
    db.getAllAsync<PermisoSalida>(
      `
        SELECT
          id,
          nombre,
          descripcion,
          created_at,
          updated_at,
          activo,
          es_urgencia,
          origen_clase
        FROM permisos_salida_globales
        WHERE activo = 1
          AND (
            es_urgencia = 0
            OR id = (
              SELECT id
              FROM permisos_salida_globales
              WHERE activo = 1
                AND es_urgencia = 1
              ORDER BY created_at ASC, id ASC
              LIMIT 1
            )
          )
        ORDER BY
          es_urgencia DESC,
          created_at DESC,
          nombre COLLATE NOCASE ASC;
      `,
    ),
    10000,
  );
};

/*
 * Agrega o edita un permiso global.
 */
export const guardarPermisoSalidaGlobal = async (
  idPermiso: string | null,
  nombre: string,
  descripcion: string,
) => {
  const db = await asegurarEsquemaSalidas();
  const ahora = new Date().toISOString();

  const id = idPermiso ?? Crypto.randomUUID();

  if (idPermiso) {
    const resultado = await db.runAsync(
      `
        UPDATE permisos_salida_globales
        SET
          nombre = ?,
          descripcion = ?,
          updated_at = ?
        WHERE id = ?
          AND activo = 1
          AND es_urgencia = 0;
      `,
      [nombre.trim(), descripcion.trim(), ahora, idPermiso],
    );

    if (resultado.changes === 0) {
      throw new Error(
        "El permiso no existe, está desactivado o no puede modificarse.",
      );
    }
  } else {
    await db.runAsync(
      `
        INSERT INTO permisos_salida_globales (
          id,
          nombre,
          descripcion,
          created_at,
          updated_at,
          activo,
          es_urgencia,
          origen_clase
        )
        VALUES (?, ?, ?, ?, ?, 1, 0, '');
      `,
      [id, nombre.trim(), descripcion.trim(), ahora, ahora],
    );
  }

  return id;
};

/*
 * Elimina lógicamente un permiso.
 * No elimina sus códigos QR ni los registros históricos.
 */
export const eliminarPermisoSalidaGlobal = async (idPermiso: string) => {
  const db = await asegurarEsquemaSalidas();

  const resultado = await db.runAsync(
    `
      UPDATE permisos_salida_globales
      SET
        activo = 0,
        updated_at = ?
      WHERE id = ?
        AND es_urgencia = 0
        AND activo = 1;
    `,
    [new Date().toISOString(), idPermiso],
  );

  if (resultado.changes === 0) {
    throw new Error("No fue posible eliminar este permiso.");
  }
};
