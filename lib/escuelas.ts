import {
    asegurarEsquemaBaseDatos,
    ejecutarConTiempoMaximo,
} from "@/lib/database";

export type Escuela = {
  id: string;
  nombre: string;
};

export const asegurarTablaEscuelas = async () => {
  const db = await ejecutarConTiempoMaximo(asegurarEsquemaBaseDatos(), 12000);

  await ejecutarConTiempoMaximo(
    db.execAsync(`
      CREATE TABLE IF NOT EXISTS escuelas (
        id TEXT PRIMARY KEY NOT NULL,
        nombre TEXT NOT NULL COLLATE NOCASE UNIQUE
      );

      INSERT OR IGNORE INTO escuelas (id, nombre)
      SELECT
        lower(hex(randomblob(16))),
        TRIM(escuela)
      FROM clase
      WHERE TRIM(COALESCE(escuela, '')) <> ''
      GROUP BY TRIM(escuela) COLLATE NOCASE;

      CREATE INDEX IF NOT EXISTS indice_clase_escuela
      ON clase(escuela);
    `),
    12000,
  );

  return db;
};
