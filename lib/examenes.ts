import {
  asegurarEsquemaBaseDatos,
  ejecutarConTiempoMaximo,
  obtenerBaseDatos,
} from "@/lib/database";

export type LetraOpcionExamen = "A" | "B" | "C" | "D";

export type OpcionExamen = {
  letra: LetraOpcionExamen;
  texto: string;
};

export type PreguntaExamen = {
  id: string;
  texto: string;
  opciones: OpcionExamen[];
  respuestaCorrecta: LetraOpcionExamen;
};

export type ExamenGuardado = {
  id: string;
  clase: string;
  titulo: string;
  instrucciones: string;
  preguntas_json: string;
  fecha_creacion: string;
  fecha_actualizacion: string;
};

export type AlumnoExamen = {
  id: string;
  nombre: string;
  clase: string;
  posicion: number;
};

export type ResultadoExamenGuardado = {
  id: string;
  examen: string;
  clase: string;
  alumno: string;
  respuestas_json: string;
  preguntas_json: string;
  aciertos: number;
  total_preguntas: number;
  fecha: string;
  alumno_nombre: string;
};

export type NuevoExamen = ExamenGuardado;

export type NuevoResultadoExamen = {
  id: string;
  examen: string;
  clase: string;
  alumno: string;
  respuestas_json: string;
  preguntas_json: string;
  aciertos: number;
  total_preguntas: number;
  fecha: string;
};

let promesaTablasExamenes: Promise<void> | null = null;

const asegurarTablasExamenes = async () => {
  if (!promesaTablasExamenes) {
    promesaTablasExamenes = (async () => {
      await ejecutarConTiempoMaximo(asegurarEsquemaBaseDatos(), 12000);

      const db = await ejecutarConTiempoMaximo(obtenerBaseDatos(), 12000);

      await ejecutarConTiempoMaximo(
        db.execAsync(`
          CREATE TABLE IF NOT EXISTS examenes (
            id TEXT PRIMARY KEY NOT NULL,
            clase TEXT NOT NULL,
            titulo TEXT NOT NULL,
            instrucciones TEXT NOT NULL DEFAULT '',
            preguntas_json TEXT NOT NULL DEFAULT '[]',
            fecha_creacion TEXT NOT NULL,
            fecha_actualizacion TEXT NOT NULL,
            FOREIGN KEY (clase)
              REFERENCES clase(id)
              ON DELETE CASCADE
          );

          CREATE TABLE IF NOT EXISTS resultados_examenes (
            id TEXT PRIMARY KEY NOT NULL,
            examen TEXT NOT NULL,
            clase TEXT NOT NULL,
            alumno TEXT NOT NULL,
            respuestas_json TEXT NOT NULL DEFAULT '[]',
            preguntas_json TEXT NOT NULL DEFAULT '[]',
            aciertos INTEGER NOT NULL DEFAULT 0,
            total_preguntas INTEGER NOT NULL DEFAULT 0,
            fecha TEXT NOT NULL,
            UNIQUE(examen, alumno),
            FOREIGN KEY (examen)
              REFERENCES examenes(id)
              ON DELETE CASCADE,
            FOREIGN KEY (clase)
              REFERENCES clase(id)
              ON DELETE CASCADE,
            FOREIGN KEY (alumno)
              REFERENCES alumnos(id)
              ON DELETE CASCADE
          );

          CREATE INDEX IF NOT EXISTS indice_examenes_clase
          ON examenes(clase);

          CREATE INDEX IF NOT EXISTS indice_resultados_examenes_examen
          ON resultados_examenes(examen);

          CREATE INDEX IF NOT EXISTS indice_resultados_examenes_clase
          ON resultados_examenes(clase);
        `),
        12000,
      );

      const columnasResultados = await ejecutarConTiempoMaximo(
        db.getAllAsync<{ name: string }>(
          "PRAGMA table_info(resultados_examenes);",
        ),
        12000,
      );

      if (
        !columnasResultados.some((columna) => columna.name === "preguntas_json")
      ) {
        await ejecutarConTiempoMaximo(
          db.execAsync(`
            ALTER TABLE resultados_examenes
            ADD COLUMN preguntas_json TEXT NOT NULL DEFAULT '[]';
          `),
          12000,
        );
      }
    })().catch((error) => {
      promesaTablasExamenes = null;
      throw error;
    });
  }

  return promesaTablasExamenes;
};

export const obtenerAlumnosParaExamen = async (idClase: string) => {
  await asegurarTablasExamenes();

  const db = await ejecutarConTiempoMaximo(obtenerBaseDatos(), 12000);

  return ejecutarConTiempoMaximo(
    db.getAllAsync<AlumnoExamen>(
      `
        SELECT
          id,
          nombre,
          clase,
          posicion
        FROM alumnos
        WHERE clase = ?
        ORDER BY
          CASE WHEN posicion > 0 THEN 0 ELSE 1 END ASC,
          CASE WHEN posicion > 0 THEN posicion ELSE NULL END ASC,
          nombre COLLATE NOCASE ASC;
      `,
      [idClase],
    ),
    12000,
  );
};

export const obtenerExamenesClase = async (idClase: string) => {
  await asegurarTablasExamenes();

  const db = await ejecutarConTiempoMaximo(obtenerBaseDatos(), 12000);

  return ejecutarConTiempoMaximo(
    db.getAllAsync<ExamenGuardado>(
      `
        SELECT
          id,
          clase,
          titulo,
          instrucciones,
          preguntas_json,
          fecha_creacion,
          fecha_actualizacion
        FROM examenes
        WHERE clase = ?
        ORDER BY fecha_actualizacion DESC, rowid DESC;
      `,
      [idClase],
    ),
    12000,
  );
};

export const guardarExamen = async (examen: NuevoExamen) => {
  await asegurarTablasExamenes();

  const db = await ejecutarConTiempoMaximo(obtenerBaseDatos(), 12000);
  const examenesExistentes = await ejecutarConTiempoMaximo(
    db.getAllAsync<{ id: string }>(
      "SELECT id FROM examenes WHERE id = ? LIMIT 1;",
      [examen.id],
    ),
    12000,
  );
  const existente = examenesExistentes[0];

  if (existente) {
    await ejecutarConTiempoMaximo(
      db.runAsync(
        `
          UPDATE examenes
          SET
            titulo = ?,
            instrucciones = ?,
            preguntas_json = ?,
            fecha_actualizacion = ?
          WHERE id = ? AND clase = ?;
        `,
        [
          examen.titulo,
          examen.instrucciones,
          examen.preguntas_json,
          examen.fecha_actualizacion,
          examen.id,
          examen.clase,
        ],
      ),
      12000,
    );

    return;
  }

  await ejecutarConTiempoMaximo(
    db.runAsync(
      `
        INSERT INTO examenes (
          id,
          clase,
          titulo,
          instrucciones,
          preguntas_json,
          fecha_creacion,
          fecha_actualizacion
        )
        VALUES (?, ?, ?, ?, ?, ?, ?);
      `,
      [
        examen.id,
        examen.clase,
        examen.titulo,
        examen.instrucciones,
        examen.preguntas_json,
        examen.fecha_creacion,
        examen.fecha_actualizacion,
      ],
    ),
    12000,
  );
};

export const eliminarExamen = async (idExamen: string) => {
  await asegurarTablasExamenes();

  const db = await ejecutarConTiempoMaximo(obtenerBaseDatos(), 12000);

  await ejecutarConTiempoMaximo(
    db.runAsync("DELETE FROM examenes WHERE id = ?;", [idExamen]),
    12000,
  );
};

export const guardarResultadoExamen = async (
  resultado: NuevoResultadoExamen,
) => {
  await asegurarTablasExamenes();

  const db = await ejecutarConTiempoMaximo(obtenerBaseDatos(), 12000);
  const resultadosExistentes = await ejecutarConTiempoMaximo(
    db.getAllAsync<{ id: string }>(
      `
        SELECT id
        FROM resultados_examenes
        WHERE examen = ? AND alumno = ?
        LIMIT 1;
      `,
      [resultado.examen, resultado.alumno],
    ),
    12000,
  );
  const existente = resultadosExistentes[0];

  if (existente) {
    await ejecutarConTiempoMaximo(
      db.runAsync(
        `
          UPDATE resultados_examenes
          SET
            respuestas_json = ?,
            preguntas_json = ?,
            aciertos = ?,
            total_preguntas = ?,
            fecha = ?
          WHERE id = ?;
        `,
        [
          resultado.respuestas_json,
          resultado.preguntas_json,
          resultado.aciertos,
          resultado.total_preguntas,
          resultado.fecha,
          existente.id,
        ],
      ),
      12000,
    );

    return;
  }

  await ejecutarConTiempoMaximo(
    db.runAsync(
      `
        INSERT INTO resultados_examenes (
          id,
          examen,
          clase,
          alumno,
          respuestas_json,
          preguntas_json,
          aciertos,
          total_preguntas,
          fecha
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
      `,
      [
        resultado.id,
        resultado.examen,
        resultado.clase,
        resultado.alumno,
        resultado.respuestas_json,
        resultado.preguntas_json,
        resultado.aciertos,
        resultado.total_preguntas,
        resultado.fecha,
      ],
    ),
    12000,
  );
};

export const obtenerResultadosExamen = async (idExamen: string) => {
  await asegurarTablasExamenes();

  const db = await ejecutarConTiempoMaximo(obtenerBaseDatos(), 12000);

  return ejecutarConTiempoMaximo(
    db.getAllAsync<ResultadoExamenGuardado>(
      `
        SELECT
          r.id,
          r.examen,
          r.clase,
          r.alumno,
          r.respuestas_json,
          r.preguntas_json,
          r.aciertos,
          r.total_preguntas,
          r.fecha,
          a.nombre AS alumno_nombre
        FROM resultados_examenes r
        INNER JOIN alumnos a ON a.id = r.alumno
        WHERE r.examen = ?
        ORDER BY r.fecha DESC, a.nombre COLLATE NOCASE ASC;
      `,
      [idExamen],
    ),
    12000,
  );
};

/**
 * Envía los resultados de un examen a la matriz de Calificaciones.
 * Crea una columna identificable por examen y guarda cada nota en la escala
 * total configurada para la clase. El peso inicial queda en 0 para no alterar
 * ponderaciones existentes; el docente puede asignarlo desde "Configurar total".
 */
export const enviarResultadosACalificaciones = async (
  examen: ExamenGuardado,
  resultados: ResultadoExamenGuardado[],
) => {
  await asegurarTablasExamenes();
  await ejecutarConTiempoMaximo(asegurarEsquemaBaseDatos(), 12000);

  const db = await ejecutarConTiempoMaximo(obtenerBaseDatos(), 12000);
  const idTrabajo = `examen_${examen.id}`;

  await ejecutarConTiempoMaximo(
    db.execAsync(`
      CREATE TABLE IF NOT EXISTS trabajos_calificaciones (
        id TEXT PRIMARY KEY NOT NULL,
        clase TEXT NOT NULL,
        nombre TEXT NOT NULL,
        posicion INTEGER NOT NULL DEFAULT 0,
        valor REAL NOT NULL DEFAULT 0,
        calificacion_minima REAL NOT NULL DEFAULT 0,
        calificacion_maxima REAL NOT NULL DEFAULT 10,
        tipo_evaluacion TEXT NOT NULL DEFAULT 'numerica',
        rubrica_json TEXT NOT NULL DEFAULT '[]',
        FOREIGN KEY (clase) REFERENCES clase(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS calificaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        alumno TEXT NOT NULL,
        clase TEXT NOT NULL,
        trabajo TEXT NOT NULL,
        calificacion TEXT NOT NULL DEFAULT '',
        UNIQUE(alumno, trabajo),
        FOREIGN KEY (alumno) REFERENCES alumnos(id) ON DELETE CASCADE,
        FOREIGN KEY (clase) REFERENCES clase(id) ON DELETE CASCADE,
        FOREIGN KEY (trabajo) REFERENCES trabajos_calificaciones(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS configuracion_total_calificaciones (
        clase TEXT PRIMARY KEY NOT NULL,
        calificacion_minima REAL NOT NULL DEFAULT 0,
        calificacion_maxima REAL NOT NULL DEFAULT 10,
        FOREIGN KEY (clase) REFERENCES clase(id) ON DELETE CASCADE
      );
    `),
    12000,
  );

  const escalaGuardada = await ejecutarConTiempoMaximo(
    db.getAllAsync<{
      calificacion_minima: number;
      calificacion_maxima: number;
    }>(
      `SELECT calificacion_minima, calificacion_maxima
       FROM configuracion_total_calificaciones WHERE clase = ? LIMIT 1;`,
      [examen.clase],
    ),
    12000,
  );

  const trabajoExistente = await ejecutarConTiempoMaximo(
    db.getAllAsync<{
      id: string;
      posicion: number;
      calificacion_minima: number;
      calificacion_maxima: number;
    }>(
      `SELECT id, posicion, calificacion_minima, calificacion_maxima
       FROM trabajos_calificaciones WHERE id = ? AND clase = ? LIMIT 1;`,
      [idTrabajo, examen.clase],
    ),
    12000,
  );

  let minimo = Number(escalaGuardada[0]?.calificacion_minima ?? 0);
  let maximo = Number(escalaGuardada[0]?.calificacion_maxima ?? 10);
  if (!Number.isFinite(minimo)) minimo = 0;
  if (!Number.isFinite(maximo) || maximo <= minimo) maximo = 10;

  if (trabajoExistente.length === 0) {
    const posicion = await ejecutarConTiempoMaximo(
      db.getAllAsync<{ siguiente: number }>(
        `SELECT COALESCE(MAX(posicion), 0) + 1 AS siguiente
         FROM trabajos_calificaciones WHERE clase = ?;`,
        [examen.clase],
      ),
      12000,
    );

    await ejecutarConTiempoMaximo(
      db.runAsync(
        `INSERT INTO trabajos_calificaciones (
          id, clase, nombre, posicion, valor, calificacion_minima,
          calificacion_maxima, tipo_evaluacion, rubrica_json
        ) VALUES (?, ?, ?, ?, 0, ?, ?, 'numerica', '[]');`,
        [
          idTrabajo,
          examen.clase,
          `Examen: ${examen.titulo}`,
          posicion[0]?.siguiente ?? 1,
          minimo,
          maximo,
        ],
      ),
      12000,
    );
  } else {
    // Conserva el rango y la ponderación si el examen ya se había enviado antes.
    minimo = Number(trabajoExistente[0].calificacion_minima ?? minimo);
    maximo = Number(trabajoExistente[0].calificacion_maxima ?? maximo);
    await ejecutarConTiempoMaximo(
      db.runAsync(
        `UPDATE trabajos_calificaciones SET nombre = ? WHERE id = ? AND clase = ?;`,
        [`Examen: ${examen.titulo}`, idTrabajo, examen.clase],
      ),
      12000,
    );
  }

  let guardados = 0;
  await ejecutarConTiempoMaximo(
    db.withTransactionAsync(async () => {
      for (const resultado of resultados) {
        const total = Number(resultado.total_preguntas ?? 0);
        const aciertos = Number(resultado.aciertos ?? 0);
        if (!resultado.alumno || total <= 0 || !Number.isFinite(aciertos))
          continue;

        const proporcion = Math.max(0, Math.min(1, aciertos / total));
        const calificacion = minimo + proporcion * (maximo - minimo);
        const nota = Number(calificacion.toFixed(2)).toString();

        await db.runAsync(
          `INSERT INTO calificaciones (alumno, clase, trabajo, calificacion)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(alumno, trabajo) DO UPDATE SET
             clase = excluded.clase,
             calificacion = excluded.calificacion;`,
          [resultado.alumno, examen.clase, idTrabajo, nota],
        );
        guardados += 1;
      }
    }),
    20000,
  );

  return { idTrabajo, guardados, minimo, maximo };
};
