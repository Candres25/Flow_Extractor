// Vistas y archivos propios de Flow Extractor, construidos sobre los tres extractores sin
// alterar sus salidas: nodos de cliente aparte, patrones de válvulas de presión como controles
// y bloque [CONTROLS] con el ID numérico de elemento que usa EPANET.
import { controlsEpanetTxt, type ControlItem, type ControlsResult } from "./controls";
import type { CurveAssociation, CurvesResult } from "./curves";
import { qident, type Db, type SqlValue } from "./db";
import type { PatternAssociation, PatternsResult } from "./patterns";
import { BOM, clockText, fixedNumber, isClose, pyFloatOf, pyStr } from "./pyfmt";

const CUSTOMER_NODE = 73;
const PRESSURE_VALVE = 64;
const DAY = 86400;
const PATTERN_TABLE = "IdahoPattern_PatternCurve";

const num8 = (value: unknown) => fixedNumber(value, 8, false);
/** Los comentarios de EPANET ocupan una sola línea: un salto dejaría texto suelto en el bloque. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// ------------------------------------------------------------------- red

export interface NetworkInfo {
  customers: Set<string>;
  pressureValves: Set<string>;
  deleted: Set<string>;
  /** Ajuste de presión hallado en el modelo por ID de válvula; su unidad no está confirmada. */
  storedSettings: Map<string, { value: number; source: string }>;
}

export const EMPTY_NETWORK: NetworkInfo = {
  customers: new Set(),
  pressureValves: new Set(),
  deleted: new Set(),
  storedSettings: new Map(),
};

export async function readNetwork(db: Db): Promise<NetworkInfo> {
  const info: NetworkInfo = {
    customers: new Set(),
    pressureValves: new Set(),
    deleted: new Set(),
    storedSettings: new Map(),
  };
  if (db.tables.includes("HMIDomainElement")) {
    const deleted = (await db.columns("HMIDomainElement")).includes("IsDeleted")
      ? "IsDeleted"
      : "0";
    const rows = await db.rows(
      `SELECT DomainElementID, DomainElementTypeID, ${deleted} FROM HMIDomainElement
       WHERE DomainElementTypeID IN (${CUSTOMER_NODE}, ${PRESSURE_VALVE})`,
    );
    for (const [id, type, isDeleted] of rows) {
      const key = String(id);
      (type === CUSTOMER_NODE ? info.customers : info.pressureValves).add(key);
      if (isDeleted) info.deleted.add(key);
    }
  }
  // El nombre de la columna cambia entre versiones del esquema: se descubre y solo se sugiere.
  for (const table of db.tables) {
    if (!/pressurevalve|^prv/i.test(table) || /control/i.test(table)) continue;
    const cols = await db.columns(table);
    if (!cols.includes("DomainElementID")) continue;
    const column = cols.find(
      (c) => /setting/i.test(c) && /pressure/i.test(c) && !/pattern|type|grade/i.test(c),
    );
    if (!column) continue;
    const rows = await db.rows(
      `SELECT DomainElementID, ${qident(column)} FROM ${qident(table)} WHERE ${qident(column)} IS NOT NULL`,
    );
    for (const [id, value] of rows) {
      const key = String(id);
      if (typeof value === "number" && value > 0 && !info.storedSettings.has(key))
        info.storedSettings.set(key, { value, source: `${table}.${column}` });
    }
  }
  return info;
}

const curveIsCustomer = (net: NetworkInfo) => (a: CurveAssociation) =>
  net.customers.has(a.element_id) || a.association_table.startsWith("CustomerNode_");
const patternIsCustomer = (net: NetworkInfo) => (a: PatternAssociation) =>
  net.customers.has(String(a.element_id)) || a.reference_table.startsWith("CustomerNode_");

// ------------------------------------------------------- nodos de cliente

export interface Split<A> {
  customers: A[];
  others: A[];
  /** Asociaciones con nodos de cliente por curva o patrón. */
  counts: Record<string, number>;
  /** Curvas o patrones que solo se muestran en las secciones aparte. */
  hidden: string[];
}

function split<A>(
  associations: A[],
  isCustomer: (a: A) => boolean,
  keyOf: (a: A) => string,
  isMoved: (a: A) => boolean = () => false,
): Split<A> {
  const out: Split<A> = { customers: [], others: [], counts: {}, hidden: [] };
  const keep = new Set<string>();
  const seen = new Set<string>();
  for (const a of associations) {
    const key = keyOf(a);
    seen.add(key);
    if (isCustomer(a)) {
      out.customers.push(a);
      out.counts[key] = (out.counts[key] ?? 0) + 1;
    } else {
      out.others.push(a);
      if (!isMoved(a)) keep.add(key);
    }
  }
  out.hidden = [...seen].filter((key) => !keep.has(key));
  return out;
}

export function splitCurves(
  r: CurvesResult,
  net: NetworkInfo,
  valves: ValveControl[],
): Split<CurveAssociation> {
  const moved = new Set(valves.map((v) => `${v.element_id}:${v.pattern_id}`));
  return split(
    r.associations,
    curveIsCustomer(net),
    (a) => a.curve_id,
    (a) =>
      a.curve_id.startsWith(`${PATTERN_TABLE}:`) && moved.has(`${a.element_id}:${a.source_id}`),
  );
}

export function splitPatterns(r: PatternsResult, net: NetworkInfo): Split<PatternAssociation> {
  return split(r.associations, patternIsCustomer(net), (a) => String(a.pattern_id));
}

// ------------------------------------- válvulas de presión → [CONTROLS]

export interface ValveStep {
  /** Segundos desde el inicio (modo "time") o segundos del día (modo "clock"). */
  seconds: number;
  multiplier: number;
}

export interface ValveControl {
  element_id: string;
  element_label: string;
  pattern_id: string;
  pattern_label: string;
  mode: "time" | "clock";
  steps: ValveStep[];
  /** Falso si otra alternativa ya asigna un patrón a la misma válvula. */
  active: boolean;
  note: string;
  stored_setting: number | null;
  stored_source: string;
  /** Ajuste base confirmado por el usuario, en la unidad de presión del modelo EPANET. */
  base: number | null;
  lines: string[];
}

function valveSteps(
  start: SqlValue,
  startEpoch: SqlValue,
  raw: [SqlValue, SqlValue][],
): Pick<ValveControl, "mode" | "steps" | "note"> {
  const points = raw
    .filter(([t, v]) => t !== null && v !== null)
    .map(([t, v]) => ({ seconds: pyFloatOf(t), multiplier: pyFloatOf(v) }))
    .filter((p) => Number.isFinite(p.seconds) && Number.isFinite(p.multiplier))
    .sort((a, b) => a.seconds - b.seconds);
  const notes: string[] = [];
  if (points[0]?.seconds !== 0) {
    if (start !== null) points.unshift({ seconds: 0, multiplier: pyFloatOf(start) });
    else notes.push("Sin multiplicador inicial: el primer ajuste se aplica en el primer punto.");
  }
  const last = points.at(-1);
  const daily =
    points.length > 1 &&
    points[0]?.seconds === 0 &&
    last !== undefined &&
    isClose(last.seconds, DAY, 1e-8, 1e-6) &&
    points.every((p) => p.seconds % 60 === 0);
  if (daily) points.pop(); // el punto de 24 h es el inicio del ciclo siguiente
  const steps = points.filter((p, i) => i === 0 || p.multiplier !== points[i - 1]?.multiplier);
  if (daily) {
    const offset = startEpoch === null ? 0 : ((pyFloatOf(startEpoch) % DAY) + DAY) % DAY;
    notes.push("Patrón diario: se repite cada día con AT CLOCKTIME.");
    return {
      mode: "clock",
      steps: steps.map((p) => ({ ...p, seconds: (p.seconds + offset) % DAY })),
      note: notes.join(" "),
    };
  }
  notes.push("Se aplica una vez desde el inicio de la simulación; el ciclo no se repite.");
  return { mode: "time", steps, note: notes.join(" ") };
}

function valveLines(v: ValveControl): string[] {
  return v.steps.map((s) => {
    const when =
      v.mode === "clock"
        ? `AT CLOCKTIME ${clockText(s.seconds)}`
        : `AT TIME ${num8(s.seconds / 3600)}`;
    const line =
      v.base === null
        ? `LINK ${v.element_id} <ajuste base x ${num8(s.multiplier)}> ${when}`
        : `LINK ${v.element_id} ${num8(s.multiplier * v.base)} ${when}`;
    return v.base === null || !v.active ? `; ${line}` : line;
  });
}

export function buildValveControls(
  curves: CurvesResult | null,
  patterns: PatternsResult | null,
  net: NetworkInfo,
): ValveControl[] {
  // Las curvas aportan las relaciones por clave foránea; los patrones, las columnas conocidas.
  const pairs = new Map<string, { element: string; label: string; pattern: string }>();
  const add = (element: string, label: string, pattern: string, table: string) => {
    if (!net.pressureValves.has(element) && !table.startsWith("PressureValve_")) return;
    if (net.deleted.has(element)) return;
    const key = `${element}:${pattern}`;
    if (!pairs.has(key)) pairs.set(key, { element, label, pattern });
  };
  const byAlternative = [...(patterns?.associations ?? [])].sort(
    (a, b) => Number(a.alternative_id ?? 0) - Number(b.alternative_id ?? 0),
  );
  for (const a of byAlternative)
    add(String(a.element_id), a.element_label, String(a.pattern_id), a.reference_table);
  for (const a of curves?.associations ?? []) {
    if (a.curve_id.startsWith(`${PATTERN_TABLE}:`))
      add(a.element_id, a.element_label, a.source_id, a.association_table);
  }

  const patternsById = new Map((patterns?.patterns ?? []).map((p) => [String(p.pattern_id), p]));
  const taken = new Set<string>();
  const out: ValveControl[] = [];
  for (const { element, label, pattern } of pairs.values()) {
    const info = patternsById.get(pattern);
    const raw: [SqlValue, SqlValue][] = info
      ? info.curve_points
          .filter((p) => p.table === PATTERN_TABLE)
          .map((p) => [p.time_seconds, p.value])
      : (curves?.points ?? [])
          .filter((p) => p.table_name === PATTERN_TABLE && p.source_id === pattern)
          .map((p) => [p.x, p.y]);
    if (!raw.length) continue; // otras series (cierre relativo, etc.) no son un ajuste de presión
    const built = valveSteps(
      info?.starting_multiplier ?? null,
      info?.start_time_epoch ?? null,
      raw,
    );
    if (!built.steps.length) continue;
    const active = !taken.has(element);
    taken.add(element);
    const stored = net.storedSettings.get(element);
    const valve: ValveControl = {
      element_id: element,
      element_label: label,
      pattern_id: pattern,
      pattern_label: info?.pattern_label ?? `Patrón ${pattern}`,
      ...built,
      note: active
        ? built.note
        : `Otra alternativa ya asigna un patrón a esta válvula; queda comentado. ${built.note}`,
      active,
      stored_setting: stored?.value ?? null,
      stored_source: stored?.source ?? "",
      base: null,
      lines: [],
    };
    valve.lines = valveLines(valve);
    out.push(valve);
  }
  return out;
}

/** Aplica los ajustes base (ID de válvula → presión) y vuelve a escribir las líneas. */
export function applyValveBases(
  valves: ValveControl[],
  bases: Record<string, number | null>,
): ValveControl[] {
  return valves.map((v) => {
    const base = bases[v.element_id];
    if (base === undefined) return v;
    const next = { ...v, base: base !== null && Number.isFinite(base) && base >= 0 ? base : null };
    return { ...next, lines: valveLines(next) };
  });
}

function valveBlock(valves: ValveControl[]): string {
  const out: string[] = [];
  for (const v of valves) {
    const base =
      v.base === null ? "FALTA EL AJUSTE BASE; lineas comentadas" : `ajuste base ${num8(v.base)}`;
    out.push(
      `; ID elemento ${v.element_id} (${oneLine(v.element_label)}): patron ${oneLine(v.pattern_label)} [ID ${v.pattern_id}] | ${base}\n; ${v.note}\n${v.lines.join("\n")}\n`,
    );
  }
  return out.join("");
}

const VALVE_HEADER =
  "; VALVULAS DE PRESION: ajuste = multiplicador del patron x ajuste base de la valvula.\n; El ajuste base debe estar en la unidad de presion del modelo EPANET (m o psi).\n";

export function valveControlsTxt(modelName: string, valves: ValveControl[]): string {
  return `${BOM}; CONTROLES DE VALVULAS DE PRESION PARA EPANET 2.2\n; Modelo: ${modelName}\n${VALVE_HEADER}\n[CONTROLS]\n${
    valves.length
      ? valveBlock(valves)
      : "; No hay curvas de patron asociadas a valvulas de presion.\n"
  }`;
}

// ------------------------------------------- [CONTROLS] con ID de elemento

/** Línea [CONTROLS] con el ID numérico del elemento en lugar de su etiqueta. */
export function controlLineById(c: ControlItem): string | null {
  const id = c.action?.element?.element_id ?? null;
  if (!c.epanet_line || id === null) return c.epanet_line;
  return c.epanet_line.replace(/^LINK\s+\S+/, () => `LINK ${pyStr(id)}`);
}

/** IDs de los elementos sobre los que actúa el control (varios si la acción es compuesta). */
function elementTag(c: ControlItem): string {
  const ids: string[] = [];
  const visit = (a: ControlItem["action"]) => {
    if (!a) return;
    const el = a.element;
    if (el && el.element_id !== null) ids.push(`${pyStr(el.element_id)} (${oneLine(el.label)})`);
    a.children.forEach(visit);
  };
  visit(c.action);
  return ids.length ? `ID elemento ${[...new Set(ids)].join(", ")}` : "ID elemento no definido";
}

export function controlsByIdTxt(r: ControlsResult, valves: ValveControl[]): string {
  const original = controlsEpanetTxt(r);
  const out = [original.slice(0, original.indexOf("[CONTROLS]\n"))];
  out.push(
    "; ID elemento = ID numerico de WaterGEMS. Exporte la red a EPANET con la opcion ID (no etiqueta).\n\n[CONTROLS]\n",
  );
  const converted = r.controls.filter((c) => c.epanet_line);
  for (const c of converted)
    out.push(`; ${elementTag(c)}: ${oneLine(c.description)}\n${controlLineById(c) ?? ""}\n`);
  if (!converted.length) out.push("; No hay controles convertibles automáticamente.\n");
  if (valves.length) out.push(`\n${VALVE_HEADER}${valveBlock(valves)}`);
  out.push("\n; CONTROLES NO CONVERTIDOS AUTOMÁTICAMENTE\n");
  for (const c of r.controls.filter((x) => !x.epanet_line))
    out.push(`; ${elementTag(c)}: ${oneLine(c.description)}\n; Motivo: ${c.epanet_reason}\n`);
  return out.join("");
}
