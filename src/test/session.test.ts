// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { Session } from "@/engine/session";
import { openDatabase } from "@/engine/sqlite";

const FIXTURES = path.resolve(__dirname, "fixtures");
const WASM = readFileSync(
  path.resolve(__dirname, "../../node_modules/wa-sqlite/dist/wa-sqlite.wasm"),
);

async function load(name: string) {
  const buffer = readFileSync(path.join(FIXTURES, name));
  const db = await openDatabase(
    { size: buffer.byteLength, read: (o, l) => buffer.subarray(o, o + l) },
    { wasmBinary: WASM },
  );
  return Session.load(db, name, buffer.byteLength);
}

describe("sesión del modelo", () => {
  it("resume el modelo y sus tres módulos", async () => {
    const view = (await load("modelo_a.wtg.sqlite")).view();
    expect(view.overview.tableCount).toBeGreaterThan(40);
    // 40 nodos, 2 reservorios, 4 bombas, 30 tuberías, 3 válvulas, 2 tanques, 1 válvula de presión
    expect(view.overview.activeElements).toBe(82);
    expect(view.overview.elementGroups[0]).toMatchObject({ name: "Nodos de unión", active: 40 });
    expect(view.curvas.ok && view.curvas.data.summary.curvas).toBe(22);
    expect(view.patrones.ok && view.patrones.data.summary.patterns).toBe(11);
    expect(view.controles.ok && view.controles.data.summary.controls).toBe(15);
  });

  it("un módulo sin sus tablas no impide usar los demás", async () => {
    const view = (await load("modelo_b.wtg.sqlite")).view();
    expect(view.patrones.ok).toBe(true);
    expect(view.controles.ok && view.controles.data.summary.controls).toBe(0);
  });

  it("rechaza archivos que no son SQLite", async () => {
    const junk = new Uint8Array(4096).fill(65);
    await expect(
      openDatabase(
        { size: junk.byteLength, read: (o, l) => junk.subarray(o, o + l) },
        { wasmBinary: WASM },
      ),
    ).rejects.toThrow(/no es una base SQLite/);
  });

  it("el paquete completo incluye los archivos de los tres módulos, idénticos a los individuales", async () => {
    const session = await load("modelo_a.wtg.sqlite");
    const all = unzipSync(session.export("todo", null).data);
    expect(Object.keys(all).sort()).toEqual([
      "Controles/ASOCIACION_ELEMENTOS_CONTROLES.csv",
      "Controles/CONTROLES_EPANET_2.2.txt",
      "Controles/CONTROLES_WATERGEMS.csv",
      "Controles/CONTROLES_WATERGEMS.txt",
      "Controles/EXTRACCION_COMPLETA.json",
      "Curvas/ASOCIACION_CURVAS_ELEMENTOS.csv",
      "Curvas/CONTROLES_VALVULAS_PRESION_EPANET_2.2.txt",
      "Curvas/CURVAS_EPANET_2.2.txt",
      "Curvas/CURVAS_NODOS_CLIENTE.csv",
      "Curvas/CURVAS_WATERGEMS.csv",
      "Curvas/EXTRACCION_CURVAS_COMPLETA.json",
      "Curvas/INFORME_EXTRACCION.txt",
      "Curvas/RESUMEN_CURVAS.csv",
      "Patrones/ASOCIACION_PATRONES_ELEMENTOS.csv",
      "Patrones/EXTRACCION_PATRONES_COMPLETA.json",
      "Patrones/PATRONES_EPANET_2.2.txt",
      "Patrones/PATRONES_NODOS_CLIENTE.csv",
      "Patrones/PATRONES_WATERGEMS.csv",
      "Patrones/VALORES_PATRONES_DETALLE.csv",
      "RESUMEN_MODELO.txt",
    ]);
    const single = session.export("patrones", "PATRONES_EPANET_2.2.txt");
    expect(strFromU8(all["Patrones/PATRONES_EPANET_2.2.txt"] ?? new Uint8Array())).toBe(
      strFromU8(single.data),
    );
    const expected = readFileSync(
      path.join(FIXTURES, "expected/modelo_a/patrones/PATRONES_EPANET_2.2.txt"),
    );
    expect(Buffer.from(single.data).equals(expected)).toBe(true);
    const zip = unzipSync(session.export("curvas", null).data);
    expect(Object.keys(zip)).toHaveLength(8);
  });

  it("entrega el detalle de una curva y de un patrón", async () => {
    const session = await load("modelo_a.wtg.sqlite");
    const curve = session.curveDetail("IdahoPumpDefinition_PumpCurve:2001:");
    expect(curve.points.map((p) => p.x)).toEqual([0, 25.5, 50, 75]);
    expect(curve.associations.map((a) => a.element_label)).toEqual([
      "PMP-1",
      "PMP 2 Estación Elevadora Principal Sector Norte",
    ]);
    const pattern = session.patternDetail(1001);
    expect(pattern.points).toHaveLength(24);
    expect(pattern.epanetValues).toHaveLength(24);
  });

  it("el bloque [CONTROLS] usa el ID numérico de elemento", async () => {
    const session = await load("modelo_a.wtg.sqlite");
    const text = strFromU8(session.export("controles", "CONTROLES_EPANET_2.2.txt").data);
    expect(text).not.toContain("WaterGEMS Control ID");
    expect(text).toContain(
      "; ID elemento 301 (PMP-1): IF Clock time = 6:00 AM THEN PMP-1 Pump Status = On\nLINK 301 OPEN AT CLOCKTIME 6:00 AM\n",
    );
    expect(text).toContain("LINK 303 0.85 AT CLOCKTIME 6:00 AM");
    for (const line of text.split("\n").filter((l) => l.startsWith("LINK")))
      expect(line).toMatch(/^LINK \d+ /);
    const view = session.view();
    expect(view.controles.ok && view.controles.data.controls[0]?.epanet_line).toBe(
      "LINK 301 OPEN AT CLOCKTIME 6:00 AM",
    );
  });

  it("separa las curvas y los patrones de nodos de cliente", async () => {
    const { curvas, patrones } = (await load("modelo_c.wtg.sqlite")).view();
    if (!curvas.ok || !patrones.ok) throw new Error("módulo no disponible");
    const curve = (id: number) => `IdahoPattern_PatternCurve:${id}:`;
    expect(curvas.data.customers.counts).toEqual({ [curve(23)]: 1, [curve(24)]: 1 });
    // 24 también lo usa un nodo de demanda y sigue en el inventario; 21 la usa además una
    // válvula eliminada, que no genera control.
    expect(curvas.data.customers.hidden.sort()).toEqual([curve(22), curve(23)]);
    expect(curvas.data.associations.some((a) => a.element_label.startsWith("CN-"))).toBe(false);
    expect(patrones.data.customers.counts).toEqual({ "23": 1, "24": 1 });
    expect(patrones.data.customers.hidden).toEqual(["23"]);
    expect(patrones.data.associations.some((a) => a.element_label.startsWith("CN-"))).toBe(false);
  });

  it("convierte los patrones de válvulas de presión en controles", async () => {
    const session = await load("modelo_c.wtg.sqlite");
    const controls = () =>
      strFromU8(session.export("controles", "CONTROLES_EPANET_2.2.txt").data)
        .split("\n")
        .filter((l) => l.startsWith("LINK"));
    // Sin ajuste base confirmado no se emite ninguna línea activa de válvula.
    expect(controls()).toEqual(["LINK 14 OPEN AT CLOCKTIME 6:00 AM"]);
    const { valves } = session.setValveBases({ "31": 50, "32": 40 });
    expect(valves.map((v) => [v.element_id, v.pattern_id, v.active, v.stored_setting])).toEqual([
      ["31", "21", true, 350],
      ["32", "22", true, null],
      ["31", "22", false, 350],
    ]);
    expect(controls()).toEqual([
      "LINK 14 OPEN AT CLOCKTIME 6:00 AM",
      "LINK 31 40 AT CLOCKTIME 12:00 AM",
      "LINK 31 60 AT CLOCKTIME 6:00 AM",
      "LINK 31 40 AT CLOCKTIME 10:00 PM",
      "LINK 32 40 AT TIME 0",
      "LINK 32 20 AT TIME 1.5",
      "LINK 32 60 AT TIME 3",
    ]);
    session.setValveBases({ "31": null, "32": null });
    expect(controls()).toHaveLength(1);
  });
});
