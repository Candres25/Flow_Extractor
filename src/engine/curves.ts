// Extracción de curvas WaterGEMS y exportación a [CURVES] de EPANET 2.2.
// Port fiel de WaterGEMS Curve Extractor 1.0.0.
import { qident, type Db, type Progress, type SqlValue } from "./db";
import { BOM, CsvWriter, cmpStr, g12, pyRound, pyStr } from "./pyfmt";

export const CURVES_APP = "WaterGEMS Curve Extractor";
export const CURVES_VERSION = "1.0.0";
export const MAX_INPUT_GB = 3.0;

type Axis = [string, string, string, string];

// Curvas con columnas X/Y conocidas. Las tablas se descubren siempre a partir del esquema;
// este mapa solo rotula los ejes y el tipo de conversión.
const AXIS: Record<string, Axis> = {
  AirFlowCurve_AirFlowPressureCurve: [
    "AirFlowPressureCurve_Flow",
    "AirFlowPressureCurve_Pressure",
    "Caudal",
    "Presión",
  ],
  CheckValveDynamicCharacteristicsCurve_ReverseVelocityDecelerationCurve: [
    "ReverseVelocityDecelerationCurve_ReverseVelocity",
    "ReverseVelocityDecelerationCurve_Deceleration",
    "Velocidad inversa",
    "Desaceleración",
  ],
  ConventionalTank_Physical_DepthRatioVolumeRatioCurve: [
    "DepthRatioVolumeRatioCurve_DepthRatio",
    "DepthRatioVolumeRatioCurve_VolumeRatio",
    "Relación de profundidad",
    "Relación de volumen",
  ],
  DischargeToAtmosphere_Hammer_PressureHeadVsFlowCurve: [
    "PressureHeadVsFlowCurve_PressureHead",
    "PressureHeadVsFlowCurve_Flow",
    "Carga de presión",
    "Caudal",
  ],
  EnergyPricing_BlockRateBasedOnDemandCurve: [
    "BlockRateBasedOnDemandCurve_EnergyUsePerDemand",
    "BlockRateBasedOnDemandCurve_EnergyPrice",
    "Uso de energía por demanda",
    "Precio de energía",
  ],
  EnergyPricing_BlockRateCurve: [
    "BlockRateCurve_EnergyUse",
    "BlockRateCurve_EnergyPrice",
    "Uso de energía",
    "Precio de energía",
  ],
  EnergyPricing_EnergyPriceCurve: [
    "EnergyPriceCurve_TimeFromStart",
    "EnergyPriceCurve_EnergyPrice",
    "Tiempo desde inicio",
    "Precio de energía",
  ],
  EnergyPricing_ClockTimePeakCharges: [
    "ClockTimePeakCharges_StartTime",
    "ClockTimePeakCharges_PeakDemandCharge",
    "Hora de inicio",
    "Cargo de demanda",
  ],
  EnergyPricing_SimulationTimePeakCharges: [
    "SimulationTimePeakCharges_StartTimeFromStart",
    "SimulationTimePeakCharges_PeakDemandCharge",
    "Tiempo desde inicio",
    "Cargo de demanda",
  ],
  GpvHeadlossCurve_GpvHeadlossFlowCurve: [
    "GpvHeadlossFlowCurve_GpvFlow",
    "GpvHeadlossFlowCurve_GpvHeadloss",
    "Caudal",
    "Pérdida de carga",
  ],
  HydropneumaticTank_Hammer_VariableLevelCurve: [
    "VariableLevelCurve_LiquidLevel",
    "VariableLevelCurve_EquivalentDiameter",
    "Nivel de líquido",
    "Diámetro equivalente",
  ],
  IdahoPattern_PatternCurve: [
    "PatternCurve_TimeFromStart",
    "PatternCurve_Multiplier",
    "Tiempo desde inicio",
    "Multiplicador",
  ],
  IdahoPattern_TransientPumpCurve: [
    "TransientPumpCurve_TimeFromStart",
    "TransientPumpCurve_RelativeSpeedMultiplier",
    "Tiempo desde inicio",
    "Velocidad relativa",
  ],
  IdahoPattern_TransientTurbineCurve: [
    "TransientTurbineCurve_TimeFromStart",
    "TransientTurbineCurve_GateOpeningPercent",
    "Tiempo desde inicio",
    "Apertura de compuerta (%)",
  ],
  IdahoPattern_TransientValveCurve: [
    "TransientValveCurve_TimeFromStart",
    "TransientValveCurve_RelativeClosure",
    "Tiempo desde inicio",
    "Cierre relativo",
  ],
  IdahoPattern_ValveRelativeClosureCurve: [
    "ValveRelativeClosureCurve_TimeFromStart",
    "ValveRelativeClosureCurve_RelativeClosure",
    "Tiempo desde inicio",
    "Cierre relativo",
  ],
  IdahoPumpDefinition_DischargeEfficiencyCurve: [
    "DischargeEfficiencyCurve_Discharge",
    "DischargeEfficiencyCurve_Efficiency",
    "Caudal",
    "Eficiencia (%)",
  ],
  IdahoPumpDefinition_NPSHCurve: ["NPSHCurve_Flow", "NPSHCurve_NPSHr", "Caudal", "NPSH requerido"],
  IdahoPumpDefinition_PumpCurve: ["PumpCurve_Discharge", "PumpCurve_Head", "Caudal", "Altura"],
  IdahoPumpDefinition_SpeedEfficiencyCurve: [
    "SpeedEfficiencyCurve_Speed",
    "SpeedEfficiencyCurve_Efficiency",
    "Velocidad",
    "Eficiencia",
  ],
  PressureDependentDemandFunction_PressureFlowCurve: [
    "PressureFlowCurve_PressurePercent",
    "PressureFlowCurve_DemandPercent",
    "Presión (%)",
    "Demanda (%)",
  ],
  Turbine_Hammer_ElectricalTorqueCurve: [
    "ElectricalTorqueCurve_Time",
    "ElectricalTorqueCurve_Torque",
    "Tiempo",
    "Torque eléctrico",
  ],
  Turbine_Hammer_TubineCurve: ["TubineCurve_Flow", "TubineCurve_Head", "Caudal", "Altura"],
  ValveCharacteristics_ValveCharacteristicCurve: [
    "ValveCharacteristicCurve_RelativeClosure",
    "ValveCharacteristicCurve_RelativeArea",
    "Cierre relativo",
    "Área relativa",
  ],
  TimeSeries_DataTimeSeries: [
    "DataTimeSeries_TimeFromStart",
    "DataTimeSeries_Data",
    "Tiempo desde inicio",
    "Dato",
  ],
};

const EPANET_TYPES: Record<string, string> = {
  IdahoPumpDefinition_PumpCurve: "PUMP",
  IdahoPumpDefinition_DischargeEfficiencyCurve: "EFFICIENCY",
  GpvHeadlossCurve_GpvHeadlossFlowCurve: "HEADLOSS",
};

const TYPE_LABELS: Record<string, string> = {
  AirFlowCurve_AirFlowPressureCurve: "Curva aire-presión",
  CheckValveDynamicCharacteristicsCurve_ReverseVelocityDecelerationCurve:
    "Curva dinámica de válvula de retención",
  ConventionalTank_Physical_DepthRatioVolumeRatioCurve: "Curva de tanque (relaciones) ",
  DischargeToAtmosphere_Hammer_PressureHeadVsFlowCurve: "Curva presión-caudal (transitorio)",
  EnergyPricing_BlockRateBasedOnDemandCurve: "Tarifa por bloques según demanda",
  EnergyPricing_BlockRateCurve: "Tarifa por bloques de energía",
  EnergyPricing_EnergyPriceCurve: "Precio de energía vs tiempo",
  EnergyPricing_ClockTimePeakCharges: "Cargo por demanda en horario",
  EnergyPricing_SimulationTimePeakCharges: "Cargo por demanda por tiempo de simulación",
  GpvHeadlossCurve_GpvHeadlossFlowCurve: "Curva de pérdida de carga GPV",
  HydropneumaticTank_Hammer_VariableLevelCurve: "Curva de tanque hidroneumático",
  IdahoPattern_PatternCurve: "Curva de patrón",
  IdahoPattern_TransientPumpCurve: "Curva transitoria de bomba",
  IdahoPattern_TransientTurbineCurve: "Curva transitoria de turbina",
  IdahoPattern_TransientValveCurve: "Curva transitoria de válvula",
  IdahoPattern_ValveRelativeClosureCurve: "Curva de cierre relativo de patrón",
  IdahoPumpDefinition_DischargeEfficiencyCurve: "Curva de eficiencia de bomba",
  IdahoPumpDefinition_NPSHCurve: "Curva NPSH de bomba",
  IdahoPumpDefinition_PumpCurve: "Curva característica de bomba",
  IdahoPumpDefinition_SpeedEfficiencyCurve: "Curva velocidad-eficiencia de bomba",
  PressureDependentDemandFunction_PressureFlowCurve: "Curva presión-demanda",
  Turbine_Hammer_ElectricalTorqueCurve: "Curva torque eléctrico de turbina",
  Turbine_Hammer_TubineCurve: "Curva caudal-altura de turbina",
  ValveCharacteristics_ValveCharacteristicCurve: "Curva característica de válvula",
  TimeSeries_DataTimeSeries: "Serie temporal (curva)",
};

const EXTRA_CURVE_TABLES = new Set([
  "TimeSeries_DataTimeSeries",
  "EnergyPricing_ClockTimePeakCharges",
  "EnergyPricing_SimulationTimePeakCharges",
]);

const NUMERIC_HINTS = [
  "time",
  "flow",
  "head",
  "pressure",
  "level",
  "volume",
  "efficiency",
  "multiplier",
  "closure",
  "area",
  "speed",
  "torque",
  "price",
  "deceleration",
  "diameter",
  "opening",
  "npsh",
  "demand",
  "energy",
  "velocity",
  "data",
];

export interface CurvePoint {
  curve_id: string;
  curve_name: string;
  table_name: string;
  curve_type: string;
  source_id: string;
  alternative_id: string;
  point_no: number;
  x_label: string;
  y_label: string;
  x: SqlValue;
  y: SqlValue;
  epanet_type: string;
  epanet_id: string;
}

export interface CurveAssociation {
  curve_id: string;
  curve_name: string;
  source_id: string;
  element_id: string;
  element_label: string;
  element_type_code: string;
  association_table: string;
  association_field: string;
  epanet_id: string;
}

export interface CurveInfo {
  curve_id: string;
  curve_name: string;
  table_name: string;
  curve_type: string;
  source_id: string;
  alternative_id: string;
  point_count: number;
  x_label: string;
  y_label: string;
  epanet_type: string;
  epanet_id: string;
  association_count: number;
  conversion_status: string;
  conversion_note: string;
}

export interface CurvesSummary {
  archivo: string;
  tamano_mb: number;
  curvas: number;
  puntos: number;
  asociaciones: number;
  elementos_unicos: number;
  curvas_epanet: number;
  puntos_epanet: number;
  tablas: number;
  advertencias: string[];
}

export interface CurvesResult {
  summary: CurvesSummary;
  curves: CurveInfo[];
  points: CurvePoint[];
  associations: CurveAssociation[];
  curveTables: string[];
  warnings: string[];
}

export function safeNum(v: SqlValue | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return g12(v);
  return String(v);
}

function makeId(text: string, used: Set<string>, maxlen = 31): string {
  let base = (text || "CURVE").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "CURVE";
  if (!/^[A-Za-z]/.test(base)) base = `C_${base}`;
  base = base.slice(0, maxlen);
  let candidate = base;
  let i = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${i}`;
    candidate = base.slice(0, maxlen - suffix.length) + suffix;
    i += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function conversionStatus(table: string, epType: string, n: number): [string, string] {
  if (n < 2) return ["NO CONVERTIBLE", "La curva tiene menos de dos puntos."];
  if (epType === "PUMP")
    return [
      "CONVERTIBLE",
      "Curva de caudal-altura compatible con PUMP; verificar unidades del modelo destino.",
    ];
  if (epType === "EFFICIENCY")
    return [
      "CONVERTIBLE",
      "Curva caudal-eficiencia compatible con EFFICIENCY; verificar unidades y porcentaje.",
    ];
  if (epType === "HEADLOSS")
    return [
      "CONVERTIBLE",
      "Curva caudal-pérdida de carga compatible con HEADLOSS; verificar unidades.",
    ];
  if (table === "ConventionalTank_Physical_DepthRatioVolumeRatioCurve") {
    return [
      "REQUIERE CONVERSIÓN",
      "WaterGEMS almacena relaciones; EPANET necesita profundidad y volumen absolutos.",
    ];
  }
  if (table.startsWith("IdahoPattern_")) {
    return [
      "NO CONVERTIBLE A CURVES",
      "Pertenece a un patrón/perfil temporal; usar [PATTERNS] o controles según el caso.",
    ];
  }
  if (table === "TimeSeries_DataTimeSeries")
    return ["REVISIÓN MANUAL", "Serie temporal; no tiene equivalente directo como curva EPANET."];
  return [
    "NO TIENE EQUIVALENCIA DIRECTA",
    "Se conserva íntegramente en CSV; EPANET 2.2 no ofrece este tipo de curva.",
  ];
}

const sortKey = (v: SqlValue | undefined) => (v === null || v === undefined ? Infinity : Number(v));

interface Group {
  table: string;
  parentCol: string;
  parentId: number;
  alt: string;
  xlabel: string;
  ylabel: string;
  values: [SqlValue, SqlValue][];
}

export async function extractCurves(
  db: Db,
  fileName: string,
  fileSize: number,
  progress: Progress = () => {},
): Promise<CurvesResult> {
  if (fileSize > MAX_INPUT_GB * 1024 ** 3) {
    throw new Error(`El archivo supera el límite configurado de ${MAX_INPUT_GB.toFixed(0)} GB.`);
  }
  const tableNames = db.tables;
  const tableSet = new Set(tableNames);
  if (!tableSet.has("HMISupportElement") || !tableSet.has("HMIModelingElement")) {
    throw new Error("El archivo no parece ser una base WaterGEMS SQLite: faltan tablas HMI.");
  }
  const warnings: string[] = [];
  const schema = new Map<string, string[]>();
  for (const t of tableNames) schema.set(t, await db.columns(t));

  const candidates: string[] = [];
  for (const t of tableNames) {
    const cols = schema.get(t) ?? [];
    if (EXTRA_CURVE_TABLES.has(t) || t.toLowerCase().includes("curve")) {
      if (
        cols.includes("ItemID") &&
        (cols.includes("SupportElementID") || cols.includes("DomainElementID"))
      ) {
        candidates.push(t);
      }
    }
  }
  candidates.sort(cmpStr);
  const result: CurvesResult = {
    summary: {
      archivo: fileName,
      tamano_mb: pyRound((fileSize / 1024 ** 2) * 100) / 100,
      curvas: 0,
      puntos: 0,
      asociaciones: 0,
      elementos_unicos: 0,
      curvas_epanet: 0,
      puntos_epanet: 0,
      tablas: candidates.length,
      advertencias: warnings,
    },
    curves: [],
    points: [],
    associations: [],
    curveTables: candidates,
    warnings,
  };
  if (!candidates.length) {
    warnings.push("No se encontraron tablas de puntos de curvas reconocibles.");
    return result;
  }

  // Relaciones (claves foráneas) que apuntan a un objeto de apoyo HMI.
  const incomingSupport: [string, string][] = [];
  for (const t of tableNames) {
    let fks: SqlValue[][];
    try {
      fks = await db.rows(`PRAGMA foreign_key_list(${qident(t)})`);
    } catch {
      continue;
    }
    for (const fk of fks) {
      if (fk[2] === "HMISupportElement" && fk[4] === "SupportElementID")
        incomingSupport.push([t, String(fk[3])]);
    }
  }

  // Etiquetas de elementos precargadas para búsquedas O(1).
  const labels = new Map<number, string>();
  const rawLabels = new Map<number, string | null>();
  const elementCodes = new Map<number, SqlValue>();
  for (const r of await db.rows(
    "SELECT ElementID, Label, SmartLabel, ElementType FROM HMIModelingElement",
  )) {
    const eid = Math.trunc(Number(r[0]));
    const raw = (r[1] || r[2] || null) as string | null;
    rawLabels.set(eid, raw === null ? null : String(raw));
    labels.set(eid, raw === null ? `Elemento ${eid}` : String(raw));
    elementCodes.set(eid, r[3] ?? null);
  }

  // Cada tabla de datos es una familia de curvas: se agrupan los puntos por ID padre y alternativa.
  const groups = new Map<string, Group>();
  for (let idx = 0; idx < candidates.length; idx++) {
    const table = candidates[idx] ?? "";
    const cols = schema.get(table) ?? [];
    const known = AXIS[table];
    let xcol: string | undefined = known?.[0];
    let ycol: string | undefined = known?.[1];
    let xlabel = known?.[2] ?? "X";
    let ylabel = known?.[3] ?? "Y";
    if (!xcol || !ycol || !cols.includes(xcol) || !cols.includes(ycol)) {
      // Alternativa conservadora: campos numéricos, sin columnas de identidad/control.
      const ignored = new Set(["ItemID", "SupportElementID", "DomainElementID", "AlternativeID"]);
      const numeric = cols.filter(
        (c) => !ignored.has(c) && NUMERIC_HINTS.some((k) => c.toLowerCase().includes(k)),
      );
      if (numeric.length < 2) {
        warnings.push(`Se omitió ${table}: no se identificaron columnas X/Y de forma segura.`);
        continue;
      }
      xcol = numeric[0] ?? "";
      ycol = numeric[1] ?? "";
      xlabel = xcol;
      ylabel = ycol;
    }
    const parentCol = cols.includes("SupportElementID") ? "SupportElementID" : "DomainElementID";
    const altCol = cols.includes("AlternativeID") ? "AlternativeID" : null;
    const selected = [parentCol, altCol ?? "NULL", xcol, ycol].map((c) =>
      c === "NULL" ? "NULL" : qident(c),
    );
    const sql =
      `SELECT ${selected.join(", ")} FROM ${qident(table)} ORDER BY ${qident(parentCol)}` +
      (altCol ? `, ${qident(altCol)}` : "") +
      `, ${qident("ItemID")}`;
    for (const r of await db.rows(sql)) {
      const parentId = r[0] !== null && r[0] !== undefined ? Math.trunc(Number(r[0])) : 0;
      const alt = altCol ? pyStr(r[1]) : "";
      const key = `${table}\u0000${parentId}\u0000${alt}`;
      let group = groups.get(key);
      if (!group) {
        group = { table, parentCol, parentId, alt, xlabel, ylabel, values: [] };
        groups.set(key, group);
      }
      group.values.push([r[2] ?? null, r[3] ?? null]);
    }
    progress(
      `Leyendo curvas: ${idx + 1}/${candidates.length} tablas`,
      ((idx + 1) / candidates.length) * 0.5,
    );
  }

  // Objetos, identificadores y puntos.
  const usedIds = new Set<string>();
  const groupByCurve = new Map<string, Group>();
  for (const group of groups.values()) {
    const { table, parentId, alt } = group;
    const curveName0 = rawLabels.get(parentId) || `${TYPE_LABELS[table] ?? table} ${parentId}`;
    const curveType = TYPE_LABELS[table] ?? table.replace(/_/g, " ");
    // Distingue varias familias de curvas guardadas bajo el mismo objeto de apoyo.
    const familySuffix = table.slice(table.lastIndexOf("_") + 1);
    let fullName =
      curveName0.toLowerCase().endsWith(familySuffix.toLowerCase()) ||
      curveName0.toLowerCase().includes(familySuffix.toLowerCase())
        ? curveName0
        : `${curveName0} - ${familySuffix}`;
    if (alt) fullName = `${fullName} (Alt ${alt})`;
    const epType = EPANET_TYPES[table] ?? "";
    const epId = epType ? makeId(`C_${parentId}_${familySuffix}`, usedIds) : "";
    const curveId = `${table}:${parentId}:${alt}`;
    groupByCurve.set(curveId, group);
    const sourceId = String(parentId);
    const sorted = group.values
      .map((xy, i) => ({ xy, i }))
      .sort((a, b) => {
        const ka = sortKey(a.xy[0]);
        const kb = sortKey(b.xy[0]);
        return (ka < kb ? -1 : ka > kb ? 1 : 0) || a.i - b.i;
      })
      .map((e) => e.xy);
    sorted.forEach(([x, y], i) => {
      result.points.push({
        curve_id: curveId,
        curve_name: fullName,
        table_name: table,
        curve_type: curveType,
        source_id: sourceId,
        alternative_id: alt,
        point_no: i + 1,
        x_label: group.xlabel,
        y_label: group.ylabel,
        x,
        y,
        epanet_type: epType,
        epanet_id: epId,
      });
    });
    const [status, note] = conversionStatus(table, epType, sorted.length);
    result.curves.push({
      curve_id: curveId,
      curve_name: fullName,
      table_name: table,
      curve_type: curveType,
      source_id: sourceId,
      alternative_id: alt,
      point_count: sorted.length,
      x_label: group.xlabel,
      y_label: group.ylabel,
      epanet_type: epType,
      epanet_id: epId,
      association_count: 0,
      conversion_status: status,
      conversion_note: note,
    });
  }
  progress(`Organizando curvas: ${result.curves.length}/${result.curves.length}`, 0.7);

  // Asociaciones con elementos: DomainElementID directo o claves foráneas inversas.
  type Found = [number, string, string];
  const cache = new Map<string, Found[]>();
  const hasTimeSeries =
    tableSet.has("TimeSeries") &&
    (schema.get("TimeSeries") ?? []).includes("TimeSeries_DomainElementID");
  for (let idx = 0; idx < result.curves.length; idx++) {
    const curve = result.curves[idx];
    if (!curve) continue;
    const group = groupByCurve.get(curve.curve_id);
    if (!group) continue;
    const { table, parentCol, parentId } = group;
    const assocKey = `${parentCol}:${parentId}`;
    let found = cache.get(assocKey);
    if (!found) {
      const set = new Map<string, Found>();
      const add = (eid: number, t: string, c: string) =>
        set.set(`${eid}\u0000${t}\u0000${c}`, [eid, t, c]);
      if (parentCol === "DomainElementID") {
        add(parentId, table, parentCol);
      } else {
        if (table === "TimeSeries_DataTimeSeries" && hasTimeSeries) {
          const ts = await db.rows(
            "SELECT TimeSeries_DomainElementID FROM TimeSeries WHERE SupportElementID=?",
            [parentId],
          );
          const value = ts[0]?.[0];
          if (value !== null && value !== undefined)
            add(Math.trunc(Number(value)), "TimeSeries", "TimeSeries_DomainElementID");
        }
        for (const [childTable, childCol] of incomingSupport) {
          if (!(schema.get(childTable) ?? []).includes("DomainElementID")) continue;
          if (childTable === table && childCol === "SupportElementID") continue;
          let rows: SqlValue[][];
          try {
            rows = await db.rows(
              `SELECT DISTINCT DomainElementID FROM ${qident(childTable)} WHERE ${qident(childCol)}=? AND DomainElementID IS NOT NULL`,
              [parentId],
            );
          } catch {
            continue;
          }
          for (const rr of rows) add(Math.trunc(Number(rr[0])), childTable, childCol);
        }
      }
      found = [...set.values()].sort(
        (a, b) => a[0] - b[0] || cmpStr(a[1], b[1]) || cmpStr(a[2], b[2]),
      );
      cache.set(assocKey, found);
    }
    for (const [eid, sourceTable, sourceField] of found) {
      result.associations.push({
        curve_id: curve.curve_id,
        curve_name: curve.curve_name,
        source_id: curve.source_id,
        element_id: String(eid),
        element_label: labels.get(eid) ?? `Elemento ${eid}`,
        element_type_code: elementCodes.has(eid) ? pyStr(elementCodes.get(eid)) : "",
        association_table: sourceTable,
        association_field: sourceField,
        epanet_id: curve.epanet_id,
      });
    }
    curve.association_count = found.length;
    if ((idx + 1) % 25 === 0 || idx + 1 === result.curves.length) {
      progress(
        `Relacionando elementos: ${idx + 1}/${result.curves.length}`,
        0.7 + (0.25 * (idx + 1)) / result.curves.length,
      );
    }
  }

  if (result.points.some((p) => p.table_name.startsWith("IdahoPattern_"))) {
    warnings.push(
      "Las curvas asociadas a patrones se conservan en CSV; EPANET las representa mediante [PATTERNS], no como [CURVES].",
    );
  }
  if (
    result.points.some(
      (p) => p.table_name === "ConventionalTank_Physical_DepthRatioVolumeRatioCurve",
    )
  ) {
    warnings.push(
      "Las curvas de tanques están almacenadas como relaciones de profundidad/volumen. No se convierten a VOLUME automáticamente porque requieren dimensiones, niveles y unidades del tanque.",
    );
  }
  if (result.points.some((p) => p.table_name === "TimeSeries_DataTimeSeries")) {
    warnings.push(
      "Las series temporales se incluyen en el inventario como datos X/Y, pero no se asignan automáticamente a [CURVES].",
    );
  }
  result.summary = {
    ...result.summary,
    curvas: result.curves.length,
    puntos: result.points.length,
    asociaciones: result.associations.length,
    elementos_unicos: new Set(result.associations.map((a) => a.element_id)).size,
    curvas_epanet: result.curves.filter(
      (c) => c.epanet_type && c.conversion_status === "CONVERTIBLE",
    ).length,
    puntos_epanet: result.points.filter((p) => p.epanet_type !== "").length,
  };
  progress("Extracción terminada", 1.0);
  return result;
}

// ---------------------------------------------------------------- exportación

export function curvePointsCsv(r: CurvesResult): string {
  const w = new CsvWriter(",");
  w.row([
    "curve_id",
    "curve_name",
    "curve_type",
    "source_table",
    "source_id",
    "alternative_id",
    "point_no",
    "x_label",
    "y_label",
    "x",
    "y",
    "epanet_type",
    "epanet_id",
  ]);
  for (const p of r.points) {
    w.row([
      p.curve_id,
      p.curve_name,
      p.curve_type,
      p.table_name,
      p.source_id,
      p.alternative_id,
      p.point_no,
      p.x_label,
      p.y_label,
      safeNum(p.x),
      safeNum(p.y),
      p.epanet_type,
      p.epanet_id,
    ]);
  }
  return BOM + w.toString();
}

export function curveSummaryCsv(r: CurvesResult): string {
  const w = new CsvWriter(",");
  w.row([
    "curve_id",
    "curve_name",
    "curve_type",
    "source_table",
    "source_id",
    "alternative_id",
    "point_count",
    "x_label",
    "y_label",
    "epanet_type",
    "epanet_id",
    "association_count",
    "conversion_status",
    "conversion_note",
  ]);
  for (const c of r.curves) {
    // Nota: el programa original escribía tabla y tipo en orden invertido respecto al encabezado.
    w.row([
      c.curve_id,
      c.curve_name,
      c.curve_type,
      c.table_name,
      c.source_id,
      c.alternative_id,
      c.point_count,
      c.x_label,
      c.y_label,
      c.epanet_type,
      c.epanet_id,
      c.association_count,
      c.conversion_status,
      c.conversion_note,
    ]);
  }
  return BOM + w.toString();
}

export function curveAssociationsCsv(r: CurvesResult): string {
  const w = new CsvWriter(",");
  w.row([
    "curve_id",
    "curve_name",
    "source_id",
    "element_id",
    "element_label",
    "element_type_code",
    "association_table",
    "association_field",
    "epanet_id",
  ]);
  for (const a of r.associations) {
    w.row([
      a.curve_id,
      a.curve_name,
      a.source_id,
      a.element_id,
      a.element_label,
      a.element_type_code,
      a.association_table,
      a.association_field,
      a.epanet_id,
    ]);
  }
  return BOM + w.toString();
}

export function curvesEpanetTxt(r: CurvesResult): string {
  const out: string[] = [
    "; Curvas exportadas desde WaterGEMS por WaterGEMS Curve Extractor\n",
    "; Compatibilidad EPANET 2.2: PUMP, EFFICIENCY y HEADLOSS directas.\n",
    "; Las coordenadas se exportan en las unidades almacenadas por WaterGEMS.\n",
    "; Verifique que coincidan con las unidades del modelo EPANET destino.\n\n[CURVES]\n",
  ];
  const valid = r.curves.filter((c) => c.epanet_type && c.conversion_status === "CONVERTIBLE");
  const pointsById = new Map<string, CurvePoint[]>();
  for (const p of r.points) {
    if (p.epanet_id && p.epanet_type) {
      const list = pointsById.get(p.curve_id) ?? [];
      list.push(p);
      pointsById.set(p.curve_id, list);
    }
  }
  if (!valid.length)
    out.push("; No se identificaron curvas con conversión directa en este archivo.\n");
  for (const c of valid) {
    out.push(
      `\n;${c.epanet_type}: ${c.curve_name} | origen=${c.source_id} | tabla=${c.table_name}\n`,
    );
    for (const p of pointsById.get(c.curve_id) ?? []) {
      out.push(
        `${c.epanet_id.padEnd(31)} ${safeNum(p.x).padStart(18)} ${safeNum(p.y).padStart(18)}\n`,
      );
    }
  }
  out.push("\n[END]\n");
  return out.join("");
}

export function curvesReportTxt(r: CurvesResult): string {
  const s = r.summary;
  const out: string[] = [`${CURVES_APP} ${CURVES_VERSION}\n`];
  out.push(`Archivo: ${s.archivo}\nTamaño: ${String(s.tamano_mb)} MB\n`);
  out.push(
    `Curvas: ${s.curvas}\nPuntos: ${s.puntos}\nAsociaciones: ${s.asociaciones}\nElementos únicos: ${s.elementos_unicos}\n`,
  );
  out.push(`Curvas exportadas a EPANET: ${s.curvas_epanet}\n\nTablas detectadas:\n`);
  for (const t of r.curveTables) out.push(`- ${t}\n`);
  out.push("\nAdvertencias:\n");
  for (const warning of r.warnings) out.push(`- ${warning}\n`);
  return out.join("");
}

export function curvesJson(r: CurvesResult): string {
  return JSON.stringify(
    { summary: r.summary, curves: r.curves, points: r.points, associations: r.associations },
    null,
    2,
  );
}

export const CURVE_FILES = {
  "CURVAS_WATERGEMS.csv": curvePointsCsv,
  "RESUMEN_CURVAS.csv": curveSummaryCsv,
  "ASOCIACION_CURVAS_ELEMENTOS.csv": curveAssociationsCsv,
  "CURVAS_EPANET_2.2.txt": curvesEpanetTxt,
  "INFORME_EXTRACCION.txt": curvesReportTxt,
  "EXTRACCION_CURVAS_COMPLETA.json": curvesJson,
} as const;
