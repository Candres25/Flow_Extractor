// Contrato mínimo de acceso de solo lectura a la base SQLite del modelo.

export type SqlValue = number | string | null | Uint8Array;
export type Row = Record<string, SqlValue>;

export interface Db {
  /** Nombres de las tablas, en el orden de sqlite_master. */
  readonly tables: readonly string[];
  /** Ejecuta la consulta y devuelve las filas como objetos columna → valor. */
  all(sql: string, params?: readonly SqlValue[]): Promise<Row[]>;
  /** Igual que all(), pero como arreglos posicionales (más liviano para tablas grandes). */
  rows(sql: string, params?: readonly SqlValue[]): Promise<SqlValue[][]>;
  /** Columnas de una tabla, en orden de definición. */
  columns(table: string): Promise<string[]>;
  close(): Promise<void>;
}

export const qident = (name: string) => `"${name.replace(/"/g, '""')}"`;

export type Progress = (message: string, fraction: number) => void;
