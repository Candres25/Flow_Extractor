// Abre una base SQLite en modo de solo lectura leyendo el archivo por bloques,
// sin cargarlo completo en memoria (admite modelos de varios GB).
import SQLiteESMFactory from "wa-sqlite/dist/wa-sqlite.mjs";
import * as SQLite from "wa-sqlite";
import * as VFS from "wa-sqlite/src/VFS.js";

import { qident, type Db, type Row, type SqlValue } from "./db";

/** Fuente de bytes de acceso aleatorio y síncrono. */
export interface ByteSource {
  readonly size: number;
  read(offset: number, length: number): Uint8Array;
}

const CHUNK = 64 * 1024;
const MAX_CHUNKS = 1024; // ~64 MB de caché de lectura

class CachedSource {
  private readonly cache = new Map<number, Uint8Array>();
  constructor(private readonly source: ByteSource) {}
  get size() {
    return this.source.size;
  }
  private chunk(index: number): Uint8Array {
    const hit = this.cache.get(index);
    if (hit) {
      this.cache.delete(index);
      this.cache.set(index, hit);
      return hit;
    }
    const start = index * CHUNK;
    const data = this.source.read(start, Math.min(CHUNK, this.source.size - start));
    this.cache.set(index, data);
    if (this.cache.size > MAX_CHUNKS) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return data;
  }
  /** Copia en target los bytes disponibles desde offset; devuelve cuántos copió. */
  readInto(target: Uint8Array, offset: number): number {
    const end = Math.min(offset + target.byteLength, this.source.size);
    let position = offset;
    let written = 0;
    while (position < end) {
      const index = Math.floor(position / CHUNK);
      const data = this.chunk(index);
      const inChunk = position - index * CHUNK;
      const count = Math.min(data.byteLength - inChunk, end - position);
      if (count <= 0) break;
      target.set(data.subarray(inChunk, inChunk + count), written);
      position += count;
      written += count;
    }
    return written;
  }
}

class ReadOnlyVFS extends VFS.Base {
  name: string;
  private readonly open = new Set<number>();
  constructor(
    name: string,
    private readonly source: CachedSource,
  ) {
    super();
    this.name = name;
  }
  override xOpen(_name: string | null, fileId: number, flags: number, pOutFlags: DataView): number {
    if (!(flags & VFS.SQLITE_OPEN_MAIN_DB)) return VFS.SQLITE_CANTOPEN;
    this.open.add(fileId);
    pOutFlags.setInt32(0, VFS.SQLITE_OPEN_READONLY | VFS.SQLITE_OPEN_MAIN_DB, true);
    return VFS.SQLITE_OK;
  }
  override xClose(fileId: number): number {
    this.open.delete(fileId);
    return VFS.SQLITE_OK;
  }
  // Los tipos publicados de wa-sqlite describen mal pData: en ejecución es un Uint8Array.
  override xRead(_fileId: number, target: unknown, iOffset: number): number {
    const pData = target as Uint8Array;
    const count = this.source.readInto(pData, iOffset);
    if (count < pData.byteLength) {
      pData.fill(0, count);
      return VFS.SQLITE_IOERR_SHORT_READ;
    }
    return VFS.SQLITE_OK;
  }
  override xFileSize(_fileId: number, pSize64: DataView): number {
    pSize64.setBigInt64(0, BigInt(this.source.size), true);
    return VFS.SQLITE_OK;
  }
  override xDeviceCharacteristics(): number {
    return VFS.SQLITE_IOCAP_IMMUTABLE;
  }
  override xAccess(_name: string, _flags: number, pResOut: DataView): number {
    pResOut.setInt32(0, 0, true);
    return VFS.SQLITE_OK;
  }
}

export interface WasmSource {
  /** URL del archivo wa-sqlite.wasm (navegador). */
  wasmUrl?: string;
  /** Contenido del archivo wa-sqlite.wasm (pruebas en Node). */
  wasmBinary?: ArrayBuffer | Uint8Array;
}

let counter = 0;

function normalize(value: unknown): SqlValue {
  if (typeof value === "bigint") return Number(value);
  return value as SqlValue;
}

export async function openDatabase(source: ByteSource, wasm: WasmSource): Promise<Db> {
  const header = source.read(0, Math.min(16, source.size));
  const magic = new TextDecoder().decode(header.subarray(0, 15));
  if (source.size < 100 || magic !== "SQLite format 3") {
    throw new Error(
      "El archivo no es una base SQLite. Selecciona la base del modelo WaterGEMS (.wtg.sqlite).",
    );
  }

  const options: Record<string, unknown> = {};
  if (wasm.wasmBinary) options["wasmBinary"] = wasm.wasmBinary;
  if (wasm.wasmUrl) {
    const url = wasm.wasmUrl;
    options["locateFile"] = () => url;
  }
  const module = await SQLiteESMFactory(options);
  const sqlite3 = SQLite.Factory(module);
  const vfsName = `wtg-ro-${++counter}`;
  sqlite3.vfs_register(new ReadOnlyVFS(vfsName, new CachedSource(source)) as never, false);
  const handle = await sqlite3.open_v2(
    "file:modelo.sqlite?immutable=1",
    SQLite.SQLITE_OPEN_READONLY | SQLite.SQLITE_OPEN_URI,
    vfsName,
  );

  const statements = new Map<string, { stmt: number; names: string[] }>();
  const strings: number[] = [];

  async function prepare(sql: string) {
    const cached = statements.get(sql);
    if (cached) return cached;
    const str = sqlite3.str_new(handle, sql);
    strings.push(str);
    const prepared = await sqlite3.prepare_v2(handle, sqlite3.str_value(str));
    if (!prepared) throw new Error(`Consulta vacía: ${sql}`);
    const entry = { stmt: prepared.stmt, names: sqlite3.column_names(prepared.stmt) };
    statements.set(sql, entry);
    return entry;
  }

  async function run<T>(
    sql: string,
    params: readonly SqlValue[] | undefined,
    map: (values: SqlValue[], names: string[]) => T,
  ): Promise<T[]> {
    const { stmt, names } = await prepare(sql);
    const out: T[] = [];
    try {
      if (params && params.length) sqlite3.bind_collection(stmt, params as never);
      while ((await sqlite3.step(stmt)) === SQLite.SQLITE_ROW) {
        out.push(map(sqlite3.row(stmt).map(normalize), names));
      }
    } finally {
      await sqlite3.reset(stmt);
    }
    return out;
  }

  const toObject = (values: SqlValue[], names: string[]): Row => {
    const row: Row = {};
    for (let i = 0; i < names.length; i++) row[names[i] ?? String(i)] = values[i] ?? null;
    return row;
  };

  const tableRows = await run("SELECT name FROM sqlite_master WHERE type='table'", undefined, (v) =>
    String(v[0]),
  );
  const columnCache = new Map<string, string[]>();

  return {
    tables: tableRows,
    all: (sql, params) => run(sql, params, toObject),
    rows: (sql, params) => run(sql, params, (v) => v),
    async columns(table) {
      const hit = columnCache.get(table);
      if (hit) return hit;
      const info = await run(`PRAGMA table_info(${qident(table)})`, undefined, (v) => String(v[1]));
      columnCache.set(table, info);
      return info;
    },
    async close() {
      for (const { stmt } of statements.values()) await sqlite3.finalize(stmt);
      statements.clear();
      for (const str of strings) sqlite3.str_finish(str);
      await sqlite3.close(handle);
    },
  };
}
