// Extracción de patrones WaterGEMS y exportación a [PATTERNS] de EPANET 2.2.
// Port fiel de WaterGEMS Pattern Extractor 1.0.0 (core.py).
import type { Db, Row, SqlValue } from "./db";
import {
  BOM,
  CsvWriter,
  cmpStr,
  fixedNumber,
  isClose,
  pyFloat,
  pyFloatOf,
  pyRound,
  pyStr,
  utcIso,
} from "./pyfmt";

export const PATTERNS_VERSION = "1.0.0";

// Referencias conocidas del esquema WaterGEMS que asocian un patrón a un elemento de red.
// Se comprueba la existencia de cada tabla/columna para admitir distintas versiones del esquema.
const REFERENCE_SPECS: [string, string, string, string, string | null][] = [
  [
    "CustomerNode_Demand_Data",
    "Demand_DemandPattern",
    "DomainElementID",
    "Demanda",
    "AlternativeID",
  ],
  [
    "CustomerNode_Demand_Data",
    "Demand_UnitDemandPatternID",
    "DomainElementID",
    "Demanda unitaria",
    "AlternativeID",
  ],
  [
    "IdahoDemandNode_Demand_DemandCollection",
    "DemandCollection_DemandPattern",
    "DomainElementID",
    "Demanda",
    "AlternativeID",
  ],
  [
    "IdahoDemandNode_Demand_UnitDemandLoadCollection",
    "UnitDemandLoadCollection_UnitDemandPatternID",
    "DomainElementID",
    "Demanda unitaria",
    "AlternativeID",
  ],
  [
    "StandardPump_Physical_VSPType_PatternBasedType",
    "PatternBasedType_Pattern",
    "DomainElementID",
    "Velocidad variable de bomba",
    "AlternativeID",
  ],
  [
    "IdahoReservoir_Physical_Data",
    "Physical_HglPattern",
    "DomainElementID",
    "Nivel hidráulico de reservorio",
    "AlternativeID",
  ],
  [
    "PressureValve_Physical_Data",
    "Physical_SettingPattern",
    "DomainElementID",
    "Ajuste de válvula de presión",
    "AlternativeID",
  ],
  [
    "FCV_Physical_Data",
    "Physical_SettingPattern",
    "DomainElementID",
    "Ajuste de válvula FCV",
    "AlternativeID",
  ],
  [
    "TCV_Physical_Data",
    "Physical_SettingPattern",
    "DomainElementID",
    "Ajuste de válvula TCV",
    "AlternativeID",
  ],
  [
    "TCV_Physical_Data",
    "Physical_RelativeClosurePattern",
    "DomainElementID",
    "Cierre relativo TCV",
    "AlternativeID",
  ],
  [
    "BaseIdahoNode_Constituent_Data",
    "Constituent_ConstituentSourcePattern",
    "DomainElementID",
    "Fuente de calidad/constituyente",
    "AlternativeID",
  ],
  [
    "PowerMeter_NonEnergyElementsCollection",
    "NonEnergyElementsCollection_EnergyPattern",
    "SupportElementID",
    "Consumo energético",
    null,
  ],
  [
    "Turbine_Hammer_Data",
    "Hammer_GateOpeningPattern",
    "DomainElementID",
    "Apertura de compuerta de turbina (transitorio)",
    "AlternativeID",
  ],
];

const CURVE_SPECS: [string, string, string, string, string][] = [
  [
    "IdahoPattern_PatternCurve",
    "multiplicador",
    "PatternCurve_TimeFromStart",
    "PatternCurve_Multiplier",
    "Multiplicador",
  ],
  [
    "IdahoPattern_ValveRelativeClosureCurve",
    "cierre_relativo",
    "ValveRelativeClosureCurve_TimeFromStart",
    "ValveRelativeClosureCurve_RelativeClosure",
    "Cierre relativo",
  ],
  [
    "IdahoPattern_TransientPumpCurve",
    "velocidad_bomba_transitoria",
    "TransientPumpCurve_TimeFromStart",
    "TransientPumpCurve_RelativeSpeedMultiplier",
    "Multiplicador de velocidad",
  ],
  [
    "IdahoPattern_TransientTurbineCurve",
    "apertura_turbina_transitoria",
    "TransientTurbineCurve_TimeFromStart",
    "TransientTurbineCurve_GateOpeningPercent",
    "Apertura (%)",
  ],
  [
    "IdahoPattern_TransientValveCurve",
    "cierre_valvula_transitorio",
    "TransientValveCurve_TimeFromStart",
    "TransientValveCurve_RelativeClosure",
    "Cierre relativo",
  ],
];

const CATEGORY_NAMES: Record<number, string> = {
  0: "Patrón de demanda/multiplicador",
  2: "Patrón de nivel hidráulico de reservorio",
  3: "Patrón de velocidad de bomba",
  7: "Patrón de ajuste de válvula de presión",
  8: "Curva de cierre relativo de válvula",
};

export const DOMAIN_TYPE_NAMES: Record<number, string> = {
  26: "Nodo",
  52: "Elemento de apoyo",
  55: "Nodo de demanda dependiente de presión",
  56: "Reservorio",
  61: "Válvula",
  64: "Válvula de presión",
  68: "Bomba",
  69: "Tubería",
  73: "Nodo de cliente",
};

const num10 = (value: unknown) => fixedNumber(value, 10, true);

function safeEpanetId(value: unknown, fallback: string): string {
  let s = String(value || "")
    .trim()
    .replace(/\s+/g, "_");
  s = s.replace(/[^A-Za-z0-9_.-]/g, "_").replace(/^[_.-]+|[_.-]+$/g, "") || fallback;
  return s.slice(0, 31);
}

export interface PatternPoint {
  table: string;
  series_type: string;
  series_label: string;
  time_seconds: SqlValue;
  time_hours: number | null;
  value: SqlValue;
}

export interface PatternInfo {
  pattern_id: SqlValue;
  pattern_label: string;
  pattern_smart_label: SqlValue;
  category: SqlValue;
  category_name: string;
  format: SqlValue;
  start_time_epoch: SqlValue;
  start_time_utc: string;
  starting_multiplier: SqlValue;
  starting_relative_closure: SqlValue;
  starting_gate_opening: SqlValue;
  curve_points: PatternPoint[];
  series_type: string;
  series_label: string;
  epanet_values: number[] | null;
  epanet_status: string;
  epanet_reason: string;
  epanet_pattern_id: string;
  association_count: number;
  associated_elements: SqlValue[];
  point_count: number;
  step_seconds: number | null;
  step_hours: number | null;
  [column: string]: unknown;
}

export interface PatternAssociation {
  pattern_id: SqlValue;
  pattern_label: string;
  element_id: SqlValue;
  element_label: string;
  element_type: SqlValue;
  element_type_name: string;
  relationship: string;
  reference_table: string;
  reference_field: string;
  alternative_id: SqlValue;
}

export interface PatternsSummary {
  model: string;
  file_size: number;
  patterns: number;
  associations: number;
  unique_elements: number;
  epanet_patterns: number;
  review_patterns: number;
  unused_patterns: number;
  tables: number;
  curve_points: number;
}

export interface PatternsResult {
  summary: PatternsSummary;
  patterns: PatternInfo[];
  associations: PatternAssociation[];
  patternById: Map<SqlValue, PatternInfo>;
}

type EpanetBuild = [number[] | null, number | null, string];

/**
 * Construye los factores EPANET sin duplicar el punto final del ciclo: WaterGEMS guarda el
 * multiplicador inicial (t=0) aparte de los puntos. En curvas diarias/semanales el punto de
 * 24/168 h repite el valor inicial y es el primero del ciclo siguiente, por lo que se omite.
 */
function makeEpanetValues(pattern: PatternInfo, points: PatternPoint[]): EpanetBuild {
  if (pattern.category === 8) {
    return [
      null,
      null,
      "Curva de cierre relativo de válvula; no equivale a un patrón multiplicador [PATTERNS] de EPANET.",
    ];
  }
  if (!points.length || points[0]?.series_type !== "multiplicador") {
    return [
      null,
      null,
      "La serie no contiene multiplicadores estándar; requiere conversión específica.",
    ];
  }
  const times = points.map((x) => pyFloatOf(x.time_seconds));
  const vals = points.map((x) => pyFloatOf(x.value));
  if ([...times, ...vals].some((x) => !Number.isFinite(x))) {
    return [null, null, "La serie contiene valores no numéricos o no finitos."];
  }
  const first = times[0] ?? 0;
  const last = times[times.length - 1] ?? 0;
  let step: number;
  if (times.length > 1) {
    const diffs = times.slice(1).map((t, i) => t - (times[i] ?? 0));
    step = diffs[0] ?? 0;
    if (step <= 0 || diffs.some((d) => !isClose(d, step, 1e-8, 1e-6))) {
      return [
        null,
        null,
        "Los tiempos no tienen un intervalo uniforme; EPANET usa un intervalo común para los patrones.",
      ];
    }
  } else {
    step = first > 0 ? first : 3600.0;
  }
  if (pattern.starting_multiplier === null || pattern.starting_multiplier === undefined) {
    return [
      null,
      step,
      "No existe multiplicador inicial para construir el primer periodo de EPANET.",
    ];
  }
  const start = pyFloatOf(pattern.starting_multiplier);
  if (!Number.isFinite(start)) return [null, step, "El multiplicador inicial no es finito."];
  let values = [start, ...vals];
  if (isClose(first, step, 1e-8, 1e-6)) {
    if (
      (points.length === 24 || points.length === 168) &&
      isClose(last, points.length * step, 1e-8, 1e-5)
    ) {
      if (isClose(vals[vals.length - 1] ?? NaN, start, 1e-5, 1e-6)) values.pop();
    }
  } else if (isClose(first, 0.0, 1e-9, 1e-6)) {
    values = vals; // la curva ya incluye el tiempo cero; no duplicarlo
  }
  return [
    values,
    step,
    "Multiplicadores ordenados; confirme que PATTERN TIMESTEP en [TIMES] coincide con el intervalo exportado.",
  ];
}

export async function extractPatterns(
  db: Db,
  fileName: string,
  fileSize: number,
): Promise<PatternsResult> {
  const tables = new Set(db.tables);
  if (!tables.has("IdahoPattern")) {
    throw new Error(
      "No se encontró IdahoPattern. Selecciona una base SQLite de WaterGEMS (.wtg.sqlite).",
    );
  }
  if (!tables.has("HMIModelingElement")) {
    throw new Error(
      "No se encontró HMIModelingElement; no se pueden recuperar las etiquetas de patrones y elementos.",
    );
  }

  // --- metadatos
  const meta = await db.all(`
    SELECT p.*, m.Label AS PatternLabel, m.SmartLabel AS PatternSmartLabel, m.IsDeleted AS PatternIsDeleted
    FROM IdahoPattern p
    LEFT JOIN HMIModelingElement m ON m.ElementID = p.SupportElementID
    ORDER BY p.SupportElementID`);
  const patterns: PatternInfo[] = meta.map((d: Row) => {
    const pid = d["SupportElementID"] ?? null;
    const label = String(
      d["PatternLabel"] || d["PatternSmartLabel"] || `PATTERN_${pyStr(pid)}`,
    ).trim();
    const rawStart = d["IdahoPattern_PatternStartTime"] ?? null;
    let startIso = "";
    if (rawStart !== null) {
      try {
        startIso = utcIso(pyFloatOf(rawStart));
      } catch {
        startIso = "";
      }
    }
    const category = d["PatternCategory"] ?? null;
    return {
      ...d,
      pattern_id: pid,
      pattern_label: label,
      pattern_smart_label: d["PatternSmartLabel"] || "",
      category,
      category_name:
        (typeof category === "number" ? CATEGORY_NAMES[category] : undefined) ??
        `Categoría ${pyStr(category)}`,
      format: d["PatternFormat"] ?? null,
      start_time_epoch: rawStart,
      start_time_utc: startIso,
      starting_multiplier: d["IdahoPattern_PatternStartingMultiplier"] ?? null,
      starting_relative_closure: d["IdahoPattern_PatternStartingRelativeClosure"] ?? null,
      starting_gate_opening: d["IdahoPattern_PatternStartingGateOpening"] ?? null,
      curve_points: [],
      series_type: "sin_datos",
      series_label: "Sin datos de curva",
      epanet_values: null,
      epanet_status: "NO CONVERTIBLE",
      epanet_reason: "No se encontraron puntos de patrón exportables.",
      epanet_pattern_id: "",
      association_count: 0,
      associated_elements: [],
      point_count: 0,
      step_seconds: null,
      step_hours: null,
    };
  });
  const byId = new Map<SqlValue, PatternInfo>(patterns.map((p) => [p.pattern_id, p]));

  // --- puntos de curva
  for (const [table, seriesType, timeCol, valueCol, seriesLabel] of CURVE_SPECS) {
    if (!tables.has(table)) continue;
    const cols = new Set(await db.columns(table));
    if (!cols.has("SupportElementID") || !cols.has(timeCol) || !cols.has(valueCol)) continue;
    const order = cols.has("ItemID") ? "ItemID" : "rowid";
    const rows = await db.rows(
      `SELECT SupportElementID, "${timeCol}" AS t, "${valueCol}" AS v FROM "${table}"
       WHERE "${timeCol}" IS NOT NULL AND "${valueCol}" IS NOT NULL ORDER BY SupportElementID, ${order}`,
    );
    for (const [pid, t, v] of rows) {
      const pattern = byId.get(pid ?? null);
      if (!pattern) continue;
      pattern.curve_points.push({
        table,
        series_type: seriesType,
        series_label: seriesLabel,
        time_seconds: t ?? null,
        time_hours: pyFloatOf(t) / 3600.0,
        value: v ?? null,
      });
    }
  }
  for (const p of patterns) {
    // Se prefiere la serie de multiplicadores para EPANET; las curvas especiales se conservan
    // en el inventario y no se reinterpretan en silencio.
    const types = new Set(p.curve_points.map((x) => x.series_type));
    let chosen: string;
    let label: string;
    if (types.has("multiplicador")) {
      chosen = "multiplicador";
      label = "Multiplicador";
    } else if (types.size) {
      chosen = [...types].sort(cmpStr)[0] ?? "sin_datos";
      label = p.curve_points.find((x) => x.series_type === chosen)?.series_label ?? chosen;
    } else {
      chosen = "sin_datos";
      label = "Sin datos de curva";
    }
    const primary = p.curve_points
      .filter((x) => x.series_type === chosen)
      .map((x, i) => ({ x, i }))
      .sort((a, b) => {
        const ta = pyFloatOf(a.x.time_seconds || 0);
        const tb = pyFloatOf(b.x.time_seconds || 0);
        return ta - tb || cmpStr(a.x.table, b.x.table) || a.i - b.i;
      })
      .map((e) => e.x);
    p.series_type = chosen;
    p.series_label = label;
    p.point_count = primary.length;
    const [values, step, reason] = makeEpanetValues(p, primary);
    p.epanet_values = values;
    p.step_seconds = step;
    p.epanet_reason = reason;
    p.step_hours = step ? step / 3600 : null;
    p.epanet_status = values !== null ? "DEFINICIÓN [PATTERNS]" : "REVISAR / NO CONVERTIBLE";
  }

  // --- asociaciones
  const found: PatternAssociation[] = [];
  const hasDomain = tables.has("HMIDomainElement");
  for (const [table, patternCol, elementCol, relation, altCol] of REFERENCE_SPECS) {
    if (!tables.has(table)) continue;
    const cols = new Set(await db.columns(table));
    if (!cols.has(patternCol) || !cols.has(elementCol)) continue;
    const altExpr = altCol && cols.has(altCol) ? `r."${altCol}"` : "NULL";
    const rows = await db.rows(
      `SELECT r."${elementCol}", r."${patternCol}", ${altExpr}, m.Label, m.SmartLabel,
              ${hasDomain ? "d.DomainElementTypeID" : "NULL"}
       FROM "${table}" r
       LEFT JOIN HMIModelingElement m ON m.ElementID = r."${elementCol}"
       ${hasDomain ? `LEFT JOIN HMIDomainElement d ON d.DomainElementID = r."${elementCol}"` : ""}
       WHERE r."${patternCol}" IS NOT NULL`,
    );
    for (const [elementId, pid, alt, elLabel, elSmart, typ] of rows) {
      if (pid === null || pid === undefined) continue;
      const label = String(elLabel || elSmart || `ID_${pyStr(elementId)}`).trim();
      found.push({
        pattern_id: pid,
        pattern_label: "",
        element_id: elementId ?? null,
        element_label: label,
        element_type: typ ?? null,
        element_type_name:
          (typeof typ === "number" ? DOMAIN_TYPE_NAMES[typ] : undefined) ??
          (typ !== null && typ !== undefined ? `Tipo ${pyStr(typ)}` : "Tipo no identificado"),
        relationship: relation,
        reference_table: table,
        reference_field: patternCol,
        alternative_id: alt ?? null,
      });
    }
  }
  const associations: PatternAssociation[] = [];
  const seen = new Set<string>();
  for (const a of found) {
    const p = byId.get(a.pattern_id);
    if (!p) continue; // referencias colgantes: no son una asociación válida del modelo
    a.pattern_label = p.pattern_label;
    const key = [
      a.pattern_id,
      a.element_id,
      a.relationship,
      a.reference_table,
      a.reference_field,
      a.alternative_id,
    ]
      .map((x) => `${typeof x}:${String(x)}`)
      .join("\u0000");
    if (!seen.has(key)) {
      seen.add(key);
      associations.push(a);
    }
  }

  const counts = new Map<SqlValue, number>();
  const elements = new Map<SqlValue, Set<SqlValue>>();
  for (const a of associations) {
    counts.set(a.pattern_id, (counts.get(a.pattern_id) ?? 0) + 1);
    const set = elements.get(a.pattern_id) ?? new Set<SqlValue>();
    set.add(a.element_id);
    elements.set(a.pattern_id, set);
  }
  for (const p of patterns) {
    p.association_count = counts.get(p.pattern_id) ?? 0;
    p.associated_elements = [...(elements.get(p.pattern_id) ?? [])].sort((a, b) =>
      cmpStr(pyStr(a), pyStr(b)),
    );
  }

  // EPANET comparte un único PATTERN TIMESTEP: no se emiten juntas series con intervalos distintos.
  const distinct: number[] = [];
  for (const p of patterns) {
    if (p.epanet_values !== null && p.step_seconds) {
      const step = p.step_seconds;
      if (!distinct.some((known) => isClose(step, known, 1e-8, 1e-6))) distinct.push(step);
    }
  }
  if (distinct.length > 1) {
    for (const p of patterns) {
      if (p.epanet_values !== null) {
        p.epanet_values = null;
        p.epanet_status = "REVISAR / INTERVALO INCOMPATIBLE";
        p.epanet_reason =
          "EPANET 2.2 usa un único PATTERN TIMESTEP para todos los patrones; el archivo contiene intervalos diferentes. Se conserva la serie en CSV.";
      }
    }
  }

  // --- identificadores EPANET
  const used = new Set<string>();
  for (const p of patterns) {
    const base = safeEpanetId(p.pattern_label, `PAT_${pyStr(p.pattern_id)}`);
    let candidate = base;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      const suffix = `_${n}`;
      candidate = base.slice(0, 31 - suffix.length) + suffix;
      n += 1;
    }
    used.add(candidate.toLowerCase());
    p.epanet_pattern_id = candidate;
  }

  const exported = patterns.filter((p) => p.epanet_values !== null);
  return {
    summary: {
      model: fileName,
      file_size: fileSize,
      patterns: patterns.length,
      associations: associations.length,
      unique_elements: new Set(associations.map((a) => a.element_id)).size,
      epanet_patterns: exported.length,
      review_patterns: patterns.length - exported.length,
      unused_patterns: patterns.filter((p) => p.association_count === 0).length,
      tables: tables.size,
      curve_points: patterns.reduce((sum, p) => sum + p.point_count, 0),
    },
    patterns,
    associations,
    patternById: byId,
  };
}

// ---------------------------------------------------------------- exportación

const FLOAT_FIELDS = new Set(["starting_multiplier", "step_hours"]);

export function patternsCsv(r: PatternsResult): string {
  const maxValues = r.patterns.reduce((m, p) => Math.max(m, p.epanet_values?.length ?? 0), 0);
  const fields = [
    "pattern_id",
    "epanet_pattern_id",
    "pattern_label",
    "category",
    "category_name",
    "format",
    "start_time_utc",
    "starting_multiplier",
    "series_type",
    "series_label",
    "point_count",
    "step_hours",
    "association_count",
    "epanet_status",
    "epanet_reason",
  ];
  const w = new CsvWriter(";");
  w.row([
    ...fields,
    ...Array.from({ length: maxValues }, (_, i) => `multiplier_${String(i + 1).padStart(3, "0")}`),
  ]);
  for (const p of r.patterns) {
    const row: unknown[] = fields.map((f) => (FLOAT_FIELDS.has(f) ? pyFloat(p[f]) : p[f]));
    const vals = p.epanet_values ?? [];
    for (let i = 0; i < maxValues; i++) row.push(i < vals.length ? num10(vals[i]) : "");
    w.row(row);
  }
  return BOM + w.toString();
}

export function patternValuesCsv(r: PatternsResult): string {
  const w = new CsvWriter(";");
  w.row([
    "pattern_id",
    "pattern_label",
    "category",
    "category_name",
    "format",
    "series_type",
    "series_label",
    "time_seconds",
    "time_hours",
    "value",
    "source_table",
  ]);
  for (const p of r.patterns) {
    for (const point of p.curve_points) {
      w.row([
        p.pattern_id,
        p.pattern_label,
        p.category,
        p.category_name,
        p.format,
        point.series_type,
        point.series_label,
        num10(point.time_seconds),
        num10(point.time_hours),
        num10(point.value),
        point.table,
      ]);
    }
  }
  return BOM + w.toString();
}

export function patternAssociationsCsv(r: PatternsResult): string {
  const w = new CsvWriter(";");
  w.row([
    "pattern_id",
    "epanet_pattern_id",
    "pattern_label",
    "category",
    "element_id",
    "element_label",
    "element_type",
    "element_type_name",
    "relationship",
    "reference_table",
    "reference_field",
    "alternative_id",
  ]);
  for (const a of r.associations) {
    const p = r.patternById.get(a.pattern_id);
    w.row([
      a.pattern_id,
      p?.epanet_pattern_id ?? "",
      a.pattern_label,
      p?.category ?? null,
      a.element_id,
      a.element_label,
      a.element_type,
      a.element_type_name,
      a.relationship,
      a.reference_table,
      a.reference_field,
      a.alternative_id,
    ]);
  }
  return BOM + w.toString();
}

export function patternsEpanetTxt(r: PatternsResult): string {
  const convertible = r.patterns.filter((p) => p.epanet_values !== null);
  const skipped = r.patterns.filter((p) => p.epanet_values === null);
  const steps = convertible.map((p) => p.step_seconds).filter((s): s is number => Boolean(s));
  const firstStep = steps[0];
  const commonStep =
    firstStep !== undefined && steps.every((s) => isClose(s, firstStep, 1e-8, 1e-6))
      ? firstStep
      : null;
  const byPattern = new Map<SqlValue, PatternAssociation[]>();
  for (const a of r.associations) {
    const list = byPattern.get(a.pattern_id) ?? [];
    list.push(a);
    byPattern.set(a.pattern_id, list);
  }
  const out: string[] = [];
  out.push("; PATRONES EXTRAIDOS DE WATERGEMS PARA EPANET 2.2\n");
  out.push(`; Modelo: ${r.summary.model}\n`);
  out.push("; Formato: ID del patron seguido de multiplicadores por periodo.\n");
  if (commonStep) {
    const hours = commonStep / 3600.0;
    const h = Math.trunc(hours);
    const mins = pyRound((hours - h) * 60);
    out.push(
      `; Intervalo observado en WaterGEMS: ${h}:${String(mins).padStart(2, "0")}. Ajuste PATTERN TIMESTEP a este intervalo en [TIMES].\n`,
    );
  } else {
    out.push(
      "; ADVERTENCIA: los patrones exportados no comparten un intervalo único; revise [TIMES] PATTERN TIMESTEP.\n",
    );
  }
  out.push(
    "; Los valores se construyen con el multiplicador inicial y los puntos temporales sin duplicar el cierre del ciclo.\n",
  );
  out.push(
    "; La fecha absoluta WaterGEMS se conserva en CSV, no se aplica como fecha de inicio en EPANET.\n\n",
  );
  out.push("[PATTERNS]\n");
  for (const p of convertible) {
    const category = p.category;
    let compatibility = "";
    if (category === 7) {
      compatibility =
        " DEFINICION GENERICA; WaterGEMS la asocia a ajuste de valvula, sin asignacion directa equivalente en EPANET.";
    } else if (category !== 0 && category !== 2 && category !== 3) {
      compatibility = " DEFINICION GENERICA; verifique la semantica antes de asignarla en EPANET.";
    }
    out.push(
      `; WaterGEMS ID ${pyStr(p.pattern_id)} | ${p.pattern_label} | categoria ${pyStr(category)}: ${p.category_name}${compatibility}\n`,
    );
    const vals = p.epanet_values ?? [];
    for (let i = 0; i < vals.length; i += 6) {
      out.push(
        `${p.epanet_pattern_id}  ${vals
          .slice(i, i + 6)
          .map(num10)
          .join("  ")}\n`,
      );
    }
  }
  if (!convertible.length)
    out.push("; No se encontraron series de multiplicadores convertibles.\n");
  out.push("\n; PATRONES NO INCLUIDOS EN [PATTERNS] (REQUIEREN REVISION)\n");
  for (const p of skipped) {
    out.push(`; WaterGEMS ID ${pyStr(p.pattern_id)} | ${p.pattern_label} | ${p.category_name}\n`);
    out.push(`; Motivo: ${p.epanet_reason}\n`);
  }
  out.push("\n; MAPEO DE ID WATERGEMS -> ID EPANET\n");
  for (const p of r.patterns)
    out.push(`; ${pyStr(p.pattern_id)} | ${p.pattern_label} -> ${p.epanet_pattern_id}\n`);
  out.push(
    "\n; ASOCIACIONES DE ELEMENTOS (consultar ASOCIACION_PATRONES_ELEMENTOS.csv para detalle)\n",
  );
  for (const p of r.patterns) {
    const related = byPattern.get(p.pattern_id) ?? [];
    if (related.length) {
      const elems = related
        .slice(0, 12)
        .map((a) => `${a.element_label} [ID ${pyStr(a.element_id)}; ${a.relationship}]`)
        .join(", ");
      const more = related.length > 12 ? ` ... (+${related.length - 12})` : "";
      out.push(`; ${p.epanet_pattern_id}: ${elems}${more}\n`);
    }
  }
  return BOM + out.join("");
}

export function patternsJson(r: PatternsResult): string {
  return JSON.stringify(
    {
      version: PATTERNS_VERSION,
      source_file: r.summary.model,
      summary: r.summary,
      patterns: r.patterns,
      associations: r.associations,
    },
    null,
    2,
  );
}

export const PATTERN_FILES = {
  "PATRONES_WATERGEMS.csv": patternsCsv,
  "VALORES_PATRONES_DETALLE.csv": patternValuesCsv,
  "ASOCIACION_PATRONES_ELEMENTOS.csv": patternAssociationsCsv,
  "PATRONES_EPANET_2.2.txt": patternsEpanetTxt,
  "EXTRACCION_PATRONES_COMPLETA.json": patternsJson,
} as const;
