// Extracción de controles WaterGEMS y conversión conservadora a [CONTROLS] de EPANET 2.2.
// Port fiel de WaterGEMS Control Extractor 1.0.0 (core.py).
import type { Db, Row, SqlValue } from "./db";
import { BOM, CsvWriter, clockText, cmpStr, fixedNumber, pyFloatOf, pyStr } from "./pyfmt";

export const CONTROLS_VERSION = "1.0.0";

const ACTION_TABLES = [
  "IdahoControlAction_ElementType_ControlActionPumpType",
  "IdahoControlAction_ElementType_ControlActionPipeType",
  "IdahoControlAction_ElementType_ControlActionPressureValveType",
  "IdahoControlAction_ElementType_ControlActionFCVType",
  "IdahoControlAction_ElementType_ControlActionTCVType",
  "IdahoControlAction_ElementType_ControlActionGPVType",
  "IdahoControlAction_PumpAttribute_ActionPumpStatusType",
  "IdahoControlAction_PumpAttribute_ActionPumpSettingType",
  "IdahoControlAction_PumpAttribute_ActionPumpHeadSettingType",
  "IdahoControlAction_PumpAttribute_ActionPumpPressureSettingType",
  "IdahoControlAction_PipeAttribute_ActionPipeStatusType",
  "IdahoControlAction_TCVAttribute_ActionTCVStatusType",
  "IdahoControlAction_TCVAttribute_ActionTCVSettingType",
  "IdahoControlAction_PRVAttribute_ActionPressureValveStatusType",
  "IdahoControlAction_PRVAttribute_ActionPressureValveSettingType",
  "IdahoControlAction_FCVAttribute_ActionFCVStatusType",
  "IdahoControlAction_FCVAttribute_ActionFCVSettingType",
  "IdahoControlAction_GPVAttribute_ActionGPVStatusType",
];
const TYPE_NAMES: Record<number, string> = { 61: "Válvula", 68: "Bomba", 69: "Tubería" };
const OPERATORS: Record<number, string> = { 0: "=", 1: ">", 2: ">=", 3: "compuesto", 4: "<=" };

const num8 = (value: unknown) => fixedNumber(value, 8, false);

export function safeEpanetId(value: unknown, fallback = "ELEMENTO"): string {
  let s = String(value || "")
    .trim()
    .replace(/\s+/g, "_");
  s = s.replace(/[^A-Za-z0-9_.-]/g, "_").replace(/^[_.-]+|[_.-]+$/g, "") || fallback;
  return s.slice(0, 31);
}

export interface ControlElement {
  element_id: SqlValue;
  label: string;
  smart_label: string;
  element_type: SqlValue;
  element_type_name: string;
  deleted: SqlValue;
}

export interface ControlCondition {
  id: SqlValue;
  kind: "simple" | "composite" | "missing";
  description: string;
  children: { logical_operator: SqlValue; condition: ControlCondition | null }[];
  condition_type?: SqlValue;
  simple_type?: SqlValue;
  operator_code?: SqlValue;
  operator?: string;
  value_kind?: "time_from_start" | "clock_time" | "system_demand";
  value?: SqlValue;
  hours?: number;
  clock_text?: string;
  element_id?: SqlValue;
  element?: ControlElement | null;
  element_values?: Row;
}

export interface ControlAction {
  id: SqlValue;
  kind: "simple" | "composite" | "missing";
  description: string;
  children: (ControlAction | null)[];
  action_type?: SqlValue;
  element_id?: SqlValue;
  action_element_type?: SqlValue;
  element?: ControlElement | null;
  status_text?: string;
  action_attribute?: string;
  [extra: string]: unknown;
}

export interface ControlItem {
  control_id: SqlValue;
  control_label: string;
  description: string;
  condition_id: SqlValue;
  condition: ControlCondition | null;
  condition_summary: string;
  action_id: SqlValue;
  action: ControlAction | null;
  action_summary: string;
  else_action_id: SqlValue;
  else_action: ControlAction | null;
  else_action_summary: string;
  control_type: SqlValue;
  notes: string;
  logical_priority: SqlValue;
  has_priority: SqlValue;
  has_else: SqlValue;
  logical_set_ids: SqlValue[];
  epanet_line: string | null;
  epanet_status: string;
  epanet_reason: string;
}

export interface ControlAssociation {
  control_id: SqlValue;
  control_role: string;
  element_id: SqlValue;
  element_label: string;
  element_type: SqlValue;
  element_type_name: string;
  action_id: SqlValue | "";
  condition_id: SqlValue | "";
}

export interface ControlsSummary {
  model: string;
  file_size: number;
  controls: number;
  associations: number;
  unique_elements: number;
  convertible: number;
  not_converted: number;
  tables: number;
}

export interface ControlsResult {
  summary: ControlsSummary;
  controls: ControlItem[];
  associations: ControlAssociation[];
  epanetIds: Map<SqlValue, string>;
  elements: Map<SqlValue, ControlElement>;
}

const isNil = (v: unknown): v is null | undefined => v === null || v === undefined;

class Reader {
  private readonly tables: Set<string>;
  private readonly oneCache = new Map<string, Row | null>();
  private readonly manyCache = new Map<string, Row[]>();
  readonly elements = new Map<SqlValue, ControlElement>();
  private readonly conditions = new Map<SqlValue, ControlCondition>();
  private readonly actions = new Map<SqlValue, ControlAction>();

  constructor(private readonly db: Db) {
    this.tables = new Set(db.tables);
  }

  async one(table: string, key: string, value: SqlValue | undefined): Promise<Row | null> {
    const ck = `${table}\u0000${key}\u0000${typeof value}:${String(value)}`;
    const hit = this.oneCache.get(ck);
    if (hit !== undefined) return hit;
    if (!this.tables.has(table) || isNil(value)) {
      this.oneCache.set(ck, null);
      return null;
    }
    const rows = await this.db.all(`SELECT * FROM "${table}" WHERE "${key}"=? LIMIT 1`, [value]);
    const row = rows[0] ?? null;
    this.oneCache.set(ck, row);
    return row;
  }

  async many(table: string, key: string, value: SqlValue | undefined): Promise<Row[]> {
    const ck = `${table}\u0000${key}\u0000${typeof value}:${String(value)}`;
    const hit = this.manyCache.get(ck);
    if (hit) return hit;
    if (!this.tables.has(table) || isNil(value)) {
      this.manyCache.set(ck, []);
      return [];
    }
    const rows = await this.db.all(`SELECT * FROM "${table}" WHERE "${key}"=? ORDER BY rowid`, [
      value,
    ]);
    this.manyCache.set(ck, rows);
    return rows;
  }

  async element(eid: SqlValue | undefined): Promise<ControlElement | null> {
    if (isNil(eid)) return null;
    const hit = this.elements.get(eid);
    if (hit) return hit;
    const model = (await this.one("HMIModelingElement", "ElementID", eid)) ?? {};
    const domain = (await this.one("HMIDomainElement", "DomainElementID", eid)) ?? {};
    const typ = domain["DomainElementTypeID"] ?? null;
    const element: ControlElement = {
      element_id: eid,
      label: String(model["Label"] || model["SmartLabel"] || `ID_${pyStr(eid)}`),
      smart_label: String(model["SmartLabel"] || ""),
      element_type: typ,
      element_type_name:
        (typeof typ === "number" ? TYPE_NAMES[typ] : undefined) ?? "Elemento de red",
      deleted: "IsDeleted" in domain ? (domain["IsDeleted"] ?? null) : (model["IsDeleted"] ?? null),
    };
    this.elements.set(eid, element);
    return element;
  }

  async condition(cid: SqlValue | undefined, depth = 0): Promise<ControlCondition | null> {
    if (isNil(cid) || depth > 12) return null;
    const hit = this.conditions.get(cid);
    if (hit) return hit;
    const m = await this.one("IdahoControlCondition", "SupportElementID", cid);
    if (!m)
      return { id: cid, kind: "missing", description: "Condición no encontrada", children: [] };
    const out: ControlCondition = {
      id: cid,
      kind: "simple",
      description: String(
        m["IdahoControlCondition_ExpandedDescription"] ||
          m["IdahoControlCondition_Description"] ||
          "",
      ).trim(),
      condition_type: m["ConditionType"] ?? null,
      children: [],
    };
    this.conditions.set(cid, out);
    const s =
      (await this.one(
        "IdahoControlCondition_ConditionType_SimpleConditionType",
        "SupportElementID",
        cid,
      )) ?? {};
    out.simple_type = s["SimpleConditionType"] ?? null;
    out.operator_code = s["CompareOperator"] ?? null;
    const code = s["CompareOperator"];
    out.operator =
      (typeof code === "number" ? OPERATORS[code] : undefined) ??
      ("CompareOperator" in s ? pyStr(code) : "?");
    const clock =
      (await this.one(
        "IdahoControlCondition_SimpleConditionType_ClockTimeType",
        "SupportElementID",
        cid,
      )) ?? {};
    const tfs =
      (await this.one(
        "IdahoControlCondition_SimpleConditionType_TimeFromStartType",
        "SupportElementID",
        cid,
      )) ?? {};
    const sysd =
      (await this.one(
        "IdahoControlCondition_SimpleConditionType_SystemDemandType",
        "SupportElementID",
        cid,
      )) ?? {};
    const edata = await this.one(
      "IdahoControlCondition_SimpleConditionType_ElementType",
      "SupportElementID",
      cid,
    );
    const descNorm = out.description.toLowerCase();
    // WaterGEMS crea filas por defecto en la tabla de hora reloj aunque la condición sea de otro
    // tipo: se elige la tabla real según el tipo y se confirma con la descripción almacenada.
    const tfsValue = tfs["TimeFromStartType_TimeFromStart"];
    const clockValue = clock["ClockTimeType_ClockTime"];
    const demandValue = sysd["SystemDemandType_SystemDemand"];
    if (out.simple_type === 3 && !isNil(tfsValue) && descNorm.includes("time from start")) {
      out.value_kind = "time_from_start";
      out.value = tfsValue;
      out.hours = pyFloatOf(tfsValue) / 3600;
    } else if (out.simple_type === 2 && !isNil(clockValue) && descNorm.includes("clock time")) {
      out.value_kind = "clock_time";
      out.value = clockValue;
      try {
        out.clock_text = clockText(pyFloatOf(clockValue));
      } catch {
        out.clock_text = "";
      }
    } else if (!isNil(demandValue)) {
      out.value_kind = "system_demand";
      out.value = demandValue;
    }
    if (edata) {
      out.element_id = edata["ElementType_Element"] ?? null;
      out.element = await this.element(out.element_id);
      const values: Row = {};
      for (const [k, v] of Object.entries(edata)) {
        if (k !== "SupportElementID" && k !== "ElementType_Element") values[k] = v;
      }
      out.element_values = values;
    }
    const children = await this.many(
      "IdahoControlCondition_ControlConditionCollection",
      "SupportElementID",
      cid,
    );
    const composite = await this.one(
      "IdahoControlCondition_ConditionType_CompositeConditionType",
      "SupportElementID",
      cid,
    );
    if (composite || children.length) {
      out.kind = "composite";
      for (const r of children) {
        const childId = r["ControlConditionCollection_ControlCondition"];
        out.children.push({
          logical_operator: r["LogicalOperator"] ?? null,
          condition: await this.condition(childId, depth + 1),
        });
      }
    }
    return out;
  }

  async action(aid: SqlValue | undefined, depth = 0): Promise<ControlAction | null> {
    if (isNil(aid) || depth > 12) return null;
    const hit = this.actions.get(aid);
    if (hit) return hit;
    const m = await this.one("IdahoControlAction", "SupportElementID", aid);
    if (!m) return { id: aid, kind: "missing", description: "Acción no encontrada", children: [] };
    const out: ControlAction = {
      id: aid,
      kind: "simple",
      description: String(
        m["IdahoControlAction_ExpandedDescription"] || m["IdahoControlAction_Description"] || "",
      ).trim(),
      action_type: m["ControlActionType"] ?? null,
      children: [],
    };
    this.actions.set(aid, out);
    const s =
      (await this.one(
        "IdahoControlAction_ControlActionType_SimpleActionType",
        "SupportElementID",
        aid,
      )) ?? {};
    out.element_id = s["SimpleActionType_Element"] ?? null;
    out.action_element_type = s["ElementType"] ?? null;
    out.element = await this.element(out.element_id);
    for (const table of ACTION_TABLES) {
      const d = await this.one(table, "SupportElementID", aid);
      if (d) for (const [k, v] of Object.entries(d)) if (k !== "SupportElementID") out[k] = v;
    }
    const code = (raw: unknown) => `Código ${pyStr(raw)}`;
    if (!isNil(out["ActionPumpStatus"])) {
      const raw = out["ActionPumpStatus"];
      out.status_text = raw === 0 ? "ON" : raw === 1 ? "OFF" : code(raw);
      out.action_attribute = "Pump Status";
    } else if (!isNil(out["ActionPipeStatus"])) {
      const raw = out["ActionPipeStatus"];
      out.status_text = raw === 0 ? "OPEN" : raw === 1 ? "CLOSED" : code(raw);
      out.action_attribute = "Pipe Status";
    } else if (!isNil(out["TCVStatus"])) {
      const raw = out["TCVStatus"];
      out.status_text = raw === 0 ? "CLOSED" : raw === 1 ? "INACTIVE" : code(raw);
      out.action_attribute = "TCV Status";
    } else if (!isNil(out["ActionPressureValveStatus"])) {
      out.status_text = code(out["ActionPressureValveStatus"]);
      out.action_attribute = "Pressure valve status";
    } else if (!isNil(out["FCVStatus"])) {
      out.status_text = code(out["FCVStatus"]);
      out.action_attribute = "FCV Status";
    } else if (!isNil(out["GPVStatus"])) {
      out.status_text = code(out["GPVStatus"]);
      out.action_attribute = "GPV Status";
    }
    const children = await this.many(
      "IdahoControlAction_ActionCollection",
      "SupportElementID",
      aid,
    );
    const composite = await this.one(
      "IdahoControlAction_ControlActionType_CompositeActionType",
      "SupportElementID",
      aid,
    );
    if (composite || children.length) {
      out.kind = "composite";
      for (const r of children) {
        const childId = r["ActionCollection_ControlAction"];
        out.children.push(childId ? await this.action(childId, depth + 1) : null);
      }
    }
    return out;
  }
}

function actionAssociations(
  action: ControlAction | null,
  cid: SqlValue,
  role: string,
): ControlAssociation[] {
  const rows: ControlAssociation[] = [];
  if (!action) return rows;
  const el = action.element;
  if (el && !isNil(el.element_id)) {
    rows.push({
      control_id: cid,
      control_role: role,
      element_id: el.element_id,
      element_label: el.label,
      element_type: el.element_type,
      element_type_name: el.element_type_name,
      action_id: action.id,
      condition_id: "",
    });
  }
  for (const child of action.children) rows.push(...actionAssociations(child, cid, role));
  return rows;
}

function conditionAssociations(cond: ControlCondition | null, cid: SqlValue): ControlAssociation[] {
  const rows: ControlAssociation[] = [];
  if (!cond) return rows;
  const el = cond.element;
  if (el && !isNil(el.element_id)) {
    rows.push({
      control_id: cid,
      control_role: "CONDICION",
      element_id: el.element_id,
      element_label: el.label,
      element_type: el.element_type,
      element_type_name: el.element_type_name,
      action_id: "",
      condition_id: cond.id,
    });
  }
  for (const child of cond.children) rows.push(...conditionAssociations(child.condition, cid));
  return rows;
}

function conditionSummary(c: ControlCondition | null): string {
  if (!c) return "Sin condición vinculada";
  if (c.kind === "composite") {
    const parts = c.children.map((x) => conditionSummary(x.condition)).filter(Boolean);
    return parts.join(" AND ") || c.description;
  }
  if (c.value_kind === "clock_time")
    return `Hora reloj ${c.operator ?? "?"} ${c.clock_text || pyStr(c.value)}`;
  if (c.value_kind === "time_from_start")
    return `Tiempo desde inicio ${c.operator ?? "?"} ${num8(c.hours ?? 0)} h`;
  return c.description || "Condición sin descripción";
}

function actionSummary(a: ControlAction | null): string {
  if (!a) return "Sin acción vinculada";
  if (a.kind === "composite") {
    return a.children
      .filter((x): x is ControlAction => Boolean(x))
      .map((x) => actionSummary(x))
      .join(" + ");
  }
  const el = a.element;
  const target = el?.label || (a.element_id ? `ID ${pyStr(a.element_id)}` : "Elemento no definido");
  return a.action_attribute
    ? `${target} · ${a.action_attribute} = ${a.status_text ?? ""}`
    : a.description || target;
}

function convertEpanet(
  control: Pick<ControlItem, "condition" | "action">,
): [string | null, string] {
  const cond = control.condition;
  const action = control.action;
  if (cond?.kind !== "simple")
    return [null, "Condición compuesta/no simple; requiere revisión para [RULES]."];
  if (action?.kind !== "simple") return [null, "Acción compuesta/no simple."];
  if (cond.operator_code !== 0) {
    return [null, "El comparador no es igualdad (=); no se fuerza una equivalencia en [CONTROLS]."];
  }
  const el = action.element;
  if (!el || isNil(el.element_id))
    return [null, "La acción no tiene un elemento de red explícito asociado."];
  let trigger: string;
  if (cond.value_kind === "time_from_start") {
    trigger = `AT TIME ${num8(pyFloatOf(cond.value || 0) / 3600)}`;
  } else if (cond.value_kind === "clock_time") {
    try {
      trigger = `AT CLOCKTIME ${clockText(pyFloatOf(cond.value))}`;
    } catch {
      return [null, "No se pudo interpretar la hora del reloj."];
    }
  } else {
    return [null, "Tipo de condición no cubierto por conversión automática."];
  }
  let status: string | null = null;
  const typ = el.element_type;
  if (typ === 68) {
    const raw = action["ActionPumpStatus"];
    if (raw === 0 || raw === 1) status = raw === 0 ? "OPEN" : "CLOSED";
    else if (!isNil(action["ActionPumpSettingType_RelativeSpeedFactor"])) {
      status = num8(action["ActionPumpSettingType_RelativeSpeedFactor"]);
    }
  } else if (typ === 69) {
    const raw = action["ActionPipeStatus"];
    if (raw === 0 || raw === 1) status = raw === 0 ? "OPEN" : "CLOSED";
  } else if (typ === 61) {
    if (action["TCVStatus"] === 0) status = "CLOSED";
    else if (action["TCVStatus"] === 1) {
      return [
        null,
        "WaterGEMS indica INACTIVE; no se equipara automáticamente con OPEN/ACTIVE en EPANET.",
      ];
    }
  }
  if (status === null) {
    return [null, "Atributo/estado de elemento no identificado como equivalente directo EPANET."];
  }
  const linkId = safeEpanetId(el.label, `LINK_${pyStr(el.element_id)}`);
  return [
    `LINK ${linkId} ${status} ${trigger}`,
    "Condición temporal y estado de conexión convertidos directamente.",
  ];
}

function epanetIdMap(associations: ControlAssociation[]): Map<SqlValue, string> {
  const labels = new Map<SqlValue, string>();
  const used = new Set<string>();
  for (const a of associations) {
    if (a.control_role !== "ACCION" && a.control_role !== "ACCION ELSE") continue;
    if (a.element_type !== 61 && a.element_type !== 68 && a.element_type !== 69) continue;
    const eid = a.element_id;
    if (labels.has(eid)) continue;
    const base = safeEpanetId(a.element_label, `LINK_${pyStr(eid)}`);
    let candidate = base;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      const suffix = `_${n}`;
      candidate = base.slice(0, 31 - suffix.length) + suffix;
      n += 1;
    }
    labels.set(eid, candidate);
    used.add(candidate.toLowerCase());
  }
  return labels;
}

export async function extractControls(
  db: Db,
  fileName: string,
  fileSize: number,
): Promise<ControlsResult> {
  const tables = new Set(db.tables);
  if (!tables.has("IdahoControl")) {
    throw new Error(
      "No se encontró IdahoControl. Selecciona la base SQLite del modelo WaterGEMS (.wtg.sqlite).",
    );
  }
  if (!tables.has("HMIModelingElement")) {
    throw new Error(
      "No se encontró HMIModelingElement; no se pueden resolver los ID visibles de la red.",
    );
  }
  const reader = new Reader(db);
  const rows = await db.all(
    "SELECT SupportElementID,IdahoControl_Description,IdahoControl_ExpandedDescription,IdahoControl_ControlCondition,IdahoControl_ControlAction,ControlType,IdahoControl_ControlNotes FROM IdahoControl ORDER BY SupportElementID",
  );
  const logicalSets = new Map<SqlValue, SqlValue[]>();
  if (tables.has("IdahoLogicalControlSet_LogicalControlCollection")) {
    const sets = await db.rows(
      "SELECT SupportElementID,LogicalControlCollection_IdahoLogicalControlID FROM IdahoLogicalControlSet_LogicalControlCollection",
    );
    for (const r of sets) {
      const target = r[1] ?? null;
      if (target === null) continue;
      const list = logicalSets.get(target) ?? [];
      list.push(r[0] ?? null);
      logicalSets.set(target, list);
    }
  }
  const controls: ControlItem[] = [];
  const found: ControlAssociation[] = [];
  for (const r of rows) {
    const cid = r["SupportElementID"] ?? null;
    const cond = await reader.condition(r["IdahoControl_ControlCondition"]);
    const action = await reader.action(r["IdahoControl_ControlAction"]);
    const logical =
      (await reader.one("IdahoControl_ControlType_LogicalType", "SupportElementID", cid)) ?? {};
    const elseId = logical["LogicalType_ElseAction"] ?? null;
    const elseAction = elseId ? await reader.action(elseId) : null;
    const controlLabel = (await reader.element(cid))?.label ?? "";
    let description = String(
      r["IdahoControl_ExpandedDescription"] || r["IdahoControl_Description"] || "",
    ).trim();
    if (description === "" || description === "0" || description.toLowerCase().includes("<none>")) {
      description = `IF ${conditionSummary(cond)} THEN ${actionSummary(action)}`;
    }
    const [line, reason] = convertEpanet({ condition: cond, action });
    controls.push({
      control_id: cid,
      control_label: controlLabel,
      description,
      condition_id: r["IdahoControl_ControlCondition"] ?? null,
      condition: cond,
      condition_summary: conditionSummary(cond),
      action_id: r["IdahoControl_ControlAction"] ?? null,
      action,
      action_summary: actionSummary(action),
      else_action_id: elseId,
      else_action: elseAction,
      else_action_summary: elseAction ? actionSummary(elseAction) : "",
      control_type: r["ControlType"] ?? null,
      notes: String(r["IdahoControl_ControlNotes"] || "").trim(),
      logical_priority: logical["ControlPriority"] ?? null,
      has_priority: logical["LogicalType_HasPriority"] ?? null,
      has_else: logical["LogicalType_HasElse"] ?? null,
      logical_set_ids: logicalSets.get(cid) ?? [],
      epanet_line: line,
      epanet_status: line ? "CONVERTIDO" : "REVISAR / NO CONVERTIDO",
      epanet_reason: reason,
    });
    found.push(...actionAssociations(action, cid, "ACCION"));
    found.push(...conditionAssociations(cond, cid));
    found.push(...actionAssociations(elseAction, cid, "ACCION ELSE"));
  }
  const associations: ControlAssociation[] = [];
  const seen = new Set<string>();
  for (const a of found) {
    const key = `${String(a.control_id)}|${a.control_role}|${String(a.element_id)}`;
    if (!seen.has(key)) {
      seen.add(key);
      associations.push(a);
    }
  }
  // Asigna identificadores EPANET únicos una sola vez, para que etiquetas duplicadas o largas
  // se usen de forma consistente en las líneas de control y en el mapa de comentarios.
  const epanetIds = epanetIdMap(associations);
  for (const item of controls) {
    const eid = item.action?.element?.element_id ?? null;
    if (item.epanet_line && eid !== null && epanetIds.has(eid)) {
      item.epanet_line = item.epanet_line.replace(
        /^LINK\s+\S+/,
        () => `LINK ${epanetIds.get(eid) ?? ""}`,
      );
    }
  }
  return {
    summary: {
      model: fileName,
      file_size: fileSize,
      controls: controls.length,
      associations: associations.length,
      unique_elements: new Set(associations.map((x) => x.element_id)).size,
      convertible: controls.filter((x) => x.epanet_line).length,
      not_converted: controls.filter((x) => !x.epanet_line).length,
      tables: tables.size,
    },
    controls,
    associations,
    epanetIds,
    elements: reader.elements,
  };
}

// ---------------------------------------------------------------- exportación

const LINE = "=".repeat(96);
const DASH = "-".repeat(96);

export function controlsTxt(r: ControlsResult): string {
  const out: string[] = [
    `WATERGEMS CONTROL EXTRACTOR ${CONTROLS_VERSION}\nModelo: ${r.summary.model}\nControles extraídos: ${r.controls.length}\n${LINE}\n\n`,
  ];
  const byControl = new Map<SqlValue, ControlAssociation[]>();
  for (const a of r.associations) {
    const list = byControl.get(a.control_id) ?? [];
    list.push(a);
    byControl.set(a.control_id, list);
  }
  r.controls.forEach((c, index) => {
    out.push(
      `CONTROL ${index + 1}\nID interno: ${pyStr(c.control_id)}\nEtiqueta: ${c.control_label || "(sin etiqueta)"}\n`,
    );
    out.push(
      `Descripción WaterGEMS: ${c.description || "(vacía)"}\nCondición ID ${pyStr(c.condition_id)}: ${c.condition_summary}\n`,
    );
    out.push(`Acción ID ${pyStr(c.action_id)}: ${c.action_summary}\n`);
    if (c.else_action_id)
      out.push(`Acción ELSE ID ${pyStr(c.else_action_id)}: ${c.else_action_summary}\n`);
    out.push(`EPANET: ${c.epanet_status}\nMotivo: ${c.epanet_reason}\n`);
    if (c.epanet_line) out.push(`Sintaxis: ${c.epanet_line}\n`);
    if (c.notes) out.push(`Notas: ${c.notes}\n`);
    out.push("Elementos asociados:\n");
    const related = byControl.get(c.control_id) ?? [];
    if (!related.length) out.push("  (sin ID explícito de elemento de red)\n");
    for (const a of related) {
      out.push(
        `  - ${a.control_role}: ID=${pyStr(a.element_id)} | Etiqueta=${a.element_label} | Tipo=${a.element_type_name}\n`,
      );
    }
    out.push(`\n${DASH}\n\n`);
  });
  return BOM + out.join("");
}

export function controlsCsv(r: ControlsResult): string {
  const fields: (keyof ControlItem)[] = [
    "control_id",
    "control_label",
    "description",
    "condition_id",
    "condition_summary",
    "action_id",
    "action_summary",
    "else_action_id",
    "else_action_summary",
    "epanet_status",
    "epanet_line",
    "epanet_reason",
    "notes",
  ];
  const w = new CsvWriter(";");
  w.row(fields);
  for (const c of r.controls) w.row(fields.map((f) => c[f]));
  return BOM + w.toString();
}

export function controlAssociationsCsv(r: ControlsResult): string {
  const fields: (keyof ControlAssociation)[] = [
    "control_id",
    "control_role",
    "element_id",
    "element_label",
    "element_type",
    "element_type_name",
    "action_id",
    "condition_id",
  ];
  const w = new CsvWriter(";");
  w.row(fields);
  for (const a of r.associations) w.row(fields.map((f) => a[f]));
  return BOM + w.toString();
}

export function controlsEpanetTxt(r: ControlsResult): string {
  const converted = r.controls.filter((c) => c.epanet_line);
  const skipped = r.controls.filter((c) => !c.epanet_line);
  const out: string[] = ["; CONTROLES EXTRAIDOS DE WATERGEMS PARA EPANET 2.2\n"];
  out.push(
    `; Modelo: ${r.summary.model}\n; Solo se incluyen conversiones automáticas inequívocas.\n`,
  );
  out.push(
    "; Compruebe que todos los IDs del bloque existen en la red de destino.\n\n[CONTROLS]\n",
  );
  for (const c of converted) {
    out.push(
      `; WaterGEMS Control ID ${pyStr(c.control_id)}: ${c.description}\n${c.epanet_line ?? ""}\n`,
    );
  }
  if (!converted.length) out.push("; No hay controles convertibles automáticamente.\n");
  out.push("\n; CONTROLES NO CONVERTIDOS AUTOMÁTICAMENTE\n");
  for (const c of skipped)
    out.push(`; ID ${pyStr(c.control_id)}: ${c.description}\n; Motivo: ${c.epanet_reason}\n`);
  out.push("\n; MAPEO DE ID WATERGEMS -> ID EPANET (espacios por '_' y máximo 31 caracteres)\n");
  const entries = [...r.epanetIds.entries()].sort((a, b) => cmpStr(pyStr(a[0]), pyStr(b[0])));
  for (const [eid, safe] of entries) {
    out.push(`; ${pyStr(eid)} | ${r.elements.get(eid)?.label ?? ""} -> ${safe}\n`);
  }
  return BOM + out.join("");
}

export function controlsJson(r: ControlsResult): string {
  return JSON.stringify(
    {
      version: CONTROLS_VERSION,
      source_file: r.summary.model,
      summary: r.summary,
      controls: r.controls,
      associations: r.associations,
    },
    null,
    2,
  );
}

export const CONTROL_FILES = {
  "CONTROLES_WATERGEMS.txt": controlsTxt,
  "CONTROLES_WATERGEMS.csv": controlsCsv,
  "ASOCIACION_ELEMENTOS_CONTROLES.csv": controlAssociationsCsv,
  "CONTROLES_EPANET_2.2.txt": controlsEpanetTxt,
  "EXTRACCION_COMPLETA.json": controlsJson,
} as const;
