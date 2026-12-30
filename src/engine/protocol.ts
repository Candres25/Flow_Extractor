// Mensajes entre la interfaz y el proceso de extracción (Web Worker).
import type { ControlAssociation, ControlsSummary } from "./controls";
import type { CurveAssociation, CurveInfo, CurvePoint, CurvesSummary } from "./curves";
import type { ValveControl } from "./derived";
import type { ModelOverview } from "./model";
import type { PatternAssociation, PatternPoint, PatternsSummary } from "./patterns";
import type { SqlValue } from "./db";

export type ModuleKey = "curvas" | "patrones" | "controles";

/** Máximo de asociaciones que se envían a la interfaz; las exportaciones siempre son completas. */
export const VIEW_ASSOCIATION_LIMIT = 50_000;
export const DETAIL_ASSOCIATION_LIMIT = 500;
export const PREVIEW_CHAR_LIMIT = 600_000;

export type ModuleView<T> = { ok: true; data: T } | { ok: false; error: string };

export interface TextPreview {
  text: string;
  truncated: boolean;
}

export interface CustomerSection<A> {
  associations: A[];
  associationsTotal: number;
  /** Asociaciones con nodos de cliente por curva o patrón. */
  counts: Record<string, number>;
  /** IDs que solo aparecen en las secciones aparte, no en el inventario principal. */
  hidden: string[];
}

export interface CurvesView {
  summary: CurvesSummary;
  curves: CurveInfo[];
  /** Asociaciones sin nodos de cliente, que van en customers. */
  associations: CurveAssociation[];
  associationsTotal: number;
  customers: CustomerSection<CurveAssociation>;
  valves: ValveControl[];
  valvesEpanet: TextPreview;
  tables: string[];
  epanet: TextPreview;
  report: string;
  files: string[];
}

export interface PatternRow {
  pattern_id: SqlValue;
  pattern_label: string;
  category: SqlValue;
  category_name: string;
  format: SqlValue;
  point_count: number;
  series_label: string;
  starting_multiplier: SqlValue;
  step_hours: number | null;
  start_time_utc: string;
  association_count: number;
  epanet_status: string;
  epanet_reason: string;
  epanet_pattern_id: string;
  convertible: boolean;
}

export interface PatternsView {
  summary: PatternsSummary;
  patterns: PatternRow[];
  /** Asociaciones sin nodos de cliente, que van en customers. */
  associations: PatternAssociation[];
  associationsTotal: number;
  customers: CustomerSection<PatternAssociation>;
  epanet: TextPreview;
  files: string[];
}

export interface ControlRow {
  control_id: SqlValue;
  control_label: string;
  description: string;
  condition_id: SqlValue;
  condition_summary: string;
  action_id: SqlValue;
  action_summary: string;
  else_action_summary: string;
  notes: string;
  epanet_status: string;
  epanet_line: string | null;
  epanet_reason: string;
}

export interface ControlsView {
  summary: ControlsSummary;
  controls: ControlRow[];
  associations: ControlAssociation[];
  epanet: TextPreview;
  files: string[];
}

export interface ModelView {
  overview: ModelOverview;
  seconds: number;
  curvas: ModuleView<CurvesView>;
  patrones: ModuleView<PatternsView>;
  controles: ModuleView<ControlsView>;
}

/** Partes de la vista que cambian al confirmar el ajuste base de las válvulas. */
export interface ValveUpdate {
  valves: ValveControl[];
  valvesEpanet: TextPreview;
  controlsEpanet: TextPreview | null;
}

export interface CurveDetail {
  points: CurvePoint[];
  associations: CurveAssociation[];
  associationsTotal: number;
}

export interface PatternDetail {
  points: PatternPoint[];
  epanetValues: number[] | null;
  associations: PatternAssociation[];
  associationsTotal: number;
}

export type ExportTarget = ModuleKey | "todo";

export type Request =
  | { type: "open"; file: File }
  | { type: "close" }
  | { type: "export"; id: number; target: ExportTarget; file: string | null }
  | { type: "valveBases"; id: number; bases: Record<string, number | null> }
  | { type: "curveDetail"; id: number; curveId: string }
  | { type: "patternDetail"; id: number; patternId: SqlValue };

export type Response =
  | { type: "progress"; message: string; fraction: number }
  | { type: "loaded"; view: ModelView }
  | { type: "failed"; message: string }
  | { type: "reply"; id: number; ok: true; result: unknown }
  | { type: "reply"; id: number; ok: false; error: string };

export interface ExportResult {
  blob: Blob;
  fileName: string;
}
