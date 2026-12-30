// @vitest-environment node
// Comprueba que el motor produce exactamente los mismos archivos que los tres programas
// originales en Python (salidas de referencia en src/test/fixtures/expected).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { CONTROL_FILES, extractControls } from "@/engine/controls";
import { CURVE_FILES, extractCurves } from "@/engine/curves";
import { PATTERN_FILES, extractPatterns } from "@/engine/patterns";
import { openDatabase } from "@/engine/sqlite";

const FIXTURES = path.resolve(__dirname, "fixtures");
const WASM = readFileSync(
  path.resolve(__dirname, "../../node_modules/wa-sqlite/dist/wa-sqlite.wasm"),
);

async function open(file: string) {
  const buffer = readFileSync(file);
  return openDatabase(
    { size: buffer.byteLength, read: (offset, length) => buffer.subarray(offset, offset + length) },
    { wasmBinary: WASM },
  );
}

const models: { name: string; db: string; expected: string }[] = [
  {
    name: "modelo_a.wtg.sqlite",
    db: path.join(FIXTURES, "modelo_a.wtg.sqlite"),
    expected: path.join(FIXTURES, "expected/modelo_a"),
  },
  {
    name: "modelo_b.wtg.sqlite",
    db: path.join(FIXTURES, "modelo_b.wtg.sqlite"),
    expected: path.join(FIXTURES, "expected/modelo_b"),
  },
  {
    name: "modelo_c.wtg.sqlite",
    db: path.join(FIXTURES, "modelo_c.wtg.sqlite"),
    expected: path.join(FIXTURES, "expected/modelo_c"),
  },
];
// Modelo real opcional (no se versiona): WG_REAL_DB=/ruta/modelo.sqlite WG_REAL_EXPECTED=/ruta/esperado
const realDb = process.env["WG_REAL_DB"];
const realExpected = process.env["WG_REAL_EXPECTED"];
if (realDb && realExpected && existsSync(realDb)) {
  models.push({ name: path.basename(realDb), db: realDb, expected: realExpected });
}

const read = (file: string) => readFileSync(file, "utf8");

/** El original escribía RESUMEN_CURVAS.csv con las columnas tipo/tabla intercambiadas. */
function swapTypeAndTable(csv: string): string {
  const lines = csv.split("\r\n");
  return lines
    .map((line, i) => {
      if (i === 0 || !line) return line;
      const cells =
        line.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, "")) ?? [];
      const a = cells[2] ?? "";
      cells[2] = cells[3] ?? "";
      cells[3] = a;
      return cells.slice(0, 14).join(",");
    })
    .join("\r\n");
}

for (const model of models) {
  describe(`paridad con los programas originales: ${model.name}`, () => {
    const size = readFileSync(model.db).byteLength;

    it("controles", async () => {
      const db = await open(model.db);
      const result = await extractControls(db, model.name, size);
      await db.close();
      const dir = path.join(model.expected, "controles");
      expect(result.summary).toEqual(JSON.parse(read(path.join(dir, "summary.json"))));
      for (const [file, build] of Object.entries(CONTROL_FILES)) {
        const expected = read(path.join(dir, file));
        if (file.endsWith(".json")) expect(JSON.parse(build(result))).toEqual(JSON.parse(expected));
        else expect(build(result), file).toBe(expected);
      }
    }, 120_000);

    it("patrones", async () => {
      const db = await open(model.db);
      const result = await extractPatterns(db, model.name, size);
      await db.close();
      const dir = path.join(model.expected, "patrones");
      expect(result.summary).toEqual(JSON.parse(read(path.join(dir, "summary.json"))));
      for (const [file, build] of Object.entries(PATTERN_FILES)) {
        const expected = read(path.join(dir, file));
        if (file.endsWith(".json")) expect(JSON.parse(build(result))).toEqual(JSON.parse(expected));
        else expect(build(result) === expected, file).toBe(true);
      }
    }, 120_000);

    it("curvas", async () => {
      const db = await open(model.db);
      const result = await extractCurves(db, model.name, size);
      await db.close();
      const dir = path.join(model.expected, "curvas");
      expect(result.summary).toEqual(JSON.parse(read(path.join(dir, "summary.json"))));
      for (const [file, build] of Object.entries(CURVE_FILES)) {
        const expected = read(path.join(dir, file));
        const actual = build(result);
        if (file.endsWith(".json")) expect(JSON.parse(actual)).toEqual(JSON.parse(expected));
        else if (file === "RESUMEN_CURVAS.csv")
          expect(swapTypeAndTable(actual) === expected, file).toBe(true);
        else expect(actual === expected, file).toBe(true);
      }
    }, 120_000);
  });
}
