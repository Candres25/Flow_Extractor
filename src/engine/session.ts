// Sesión de extracción: abre el modelo, ejecuta los tres extractores y genera las exportaciones.
// No depende del navegador, para poder probarla de extremo a extremo.
import { strToU8, zipSync, type Zippable } from "fflate";

import { CONTROL_FILES, extractControls, type ControlsResult } from "./controls";
import { CURVE_FILES, curveAssociationsCsv, extractCurves, type CurvesResult } from "./curves";
import type { Db, Progress, SqlValue } from "./db";
import {
  EMPTY_NETWORK,
  applyValveBases,
  buildValveControls,
  controlLineById,
  controlsByIdTxt,
  readNetwork,
  splitCurves,
  splitPatterns,
  valveControlsTxt,
  type NetworkInfo,
  type Split,
  type ValveControl,
} from "./derived";
import { readOverview, type ModelOverview } from "./model";
import {
  PATTERN_FILES,
  extractPatterns,
  patternAssociationsCsv,
  type PatternsResult,
} from "./patterns";
import {
  DETAIL_ASSOCIATION_LIMIT,
  PREVIEW_CHAR_LIMIT,
  VIEW_ASSOCIATION_LIMIT,
  type ControlsView,
  type CurveDetail,
  type CurvesView,
  type CustomerSection,
  type ExportTarget,
  type ModelView,
  type ModuleKey,
  type ModuleView,
  type PatternDetail,
  type PatternsView,
  type TextPreview,
  type ValveUpdate,
} from "./protocol";
import { BOM } from "./pyfmt";

type Outcome<T> = { ok: true; result: T } | { ok: false; error: string };

const preview = (text: string): TextPreview => {
  const clean = text.startsWith(BOM) ? text.slice(1) : text;
  return clean.length > PREVIEW_CHAR_LIMIT
    ? { text: clean.slice(0, PREVIEW_CHAR_LIMIT), truncated: true }
    : { text: clean, truncated: false };
};

const customerSection = <A>(split: Split<A>): CustomerSection<A> => ({
  associations: split.customers.slice(0, VIEW_ASSOCIATION_LIMIT),
  associationsTotal: split.customers.length,
  counts: split.counts,
  hidden: split.hidden,
});

/** Archivo del bloque [CONTROLS]: sustituye al original para usar el ID numérico de elemento. */
const CONTROLS_EPANET = "CONTROLES_EPANET_2.2.txt";
const VALVES_EPANET = "CONTROLES_VALVULAS_PRESION_EPANET_2.2.txt";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const ZIP_NAMES: Record<ModuleKey, string> = {
  curvas: "WaterGEMS_Curvas_Export.zip",
  patrones: "WaterGEMS_Patrones_Export.zip",
  controles: "WaterGEMS_Controles_Export.zip",
};

const FOLDERS: Record<ModuleKey, string> = {
  curvas: "Curvas",
  patrones: "Patrones",
  controles: "Controles",
};

const MIME: Record<string, string> = {
  csv: "text/csv;charset=utf-8",
  txt: "text/plain;charset=utf-8",
  json: "application/json;charset=utf-8",
  zip: "application/zip",
};

export interface ExportedFile {
  fileName: string;
  mime: string;
  data: Uint8Array;
}

export class Session {
  private valves: ValveControl[];

  private constructor(
    readonly overview: ModelOverview,
    private readonly curves: Outcome<CurvesResult>,
    private readonly patterns: Outcome<PatternsResult>,
    private readonly controls: Outcome<ControlsResult>,
    private readonly network: NetworkInfo,
    private readonly seconds: number,
  ) {
    this.valves = buildValveControls(
      curves.ok ? curves.result : null,
      patterns.ok ? patterns.result : null,
      network,
    );
  }

  /** Archivos por módulo: los de los extractores originales más los propios de la aplicación. */
  private readonly curveFiles: Record<string, (r: CurvesResult) => string> = {
    ...CURVE_FILES,
    "CURVAS_NODOS_CLIENTE.csv": (r) =>
      curveAssociationsCsv({
        ...r,
        associations: splitCurves(r, this.network, this.valves).customers,
      }),
    [VALVES_EPANET]: (r) => valveControlsTxt(r.summary.archivo, this.valves),
  };
  private readonly patternFiles: Record<string, (r: PatternsResult) => string> = {
    ...PATTERN_FILES,
    "PATRONES_NODOS_CLIENTE.csv": (r) =>
      patternAssociationsCsv({ ...r, associations: splitPatterns(r, this.network).customers }),
  };
  private readonly controlFiles: Record<string, (r: ControlsResult) => string> = {
    ...CONTROL_FILES,
    [CONTROLS_EPANET]: (r) => controlsByIdTxt(r, this.valves),
  };

  /** Confirma el ajuste base de las válvulas y devuelve los textos EPANET actualizados. */
  setValveBases(bases: Record<string, number | null>): ValveUpdate {
    this.valves = applyValveBases(this.valves, bases);
    return {
      valves: this.valves,
      valvesEpanet: preview(valveControlsTxt(this.overview.fileName, this.valves)),
      controlsEpanet: this.controls.ok
        ? preview(controlsByIdTxt(this.controls.result, this.valves))
        : null,
    };
  }

  static async load(
    db: Db,
    fileName: string,
    fileSize: number,
    progress: Progress = () => {},
  ): Promise<Session> {
    const started = Date.now();
    const attempt = async <T>(run: () => Promise<T>): Promise<Outcome<T>> => {
      try {
        return { ok: true, result: await run() };
      } catch (error) {
        return { ok: false, error: errorText(error) };
      }
    };
    progress("Leyendo la estructura del modelo…", 0.03);
    const overview = await readOverview(db, fileName, fileSize);
    progress("Extrayendo controles…", 0.08);
    const controls = await attempt(() => extractControls(db, fileName, fileSize));
    progress("Extrayendo patrones…", 0.18);
    const patterns = await attempt(() => extractPatterns(db, fileName, fileSize));
    progress("Extrayendo curvas…", 0.45);
    const curves = await attempt(() =>
      extractCurves(db, fileName, fileSize, (message, fraction) =>
        progress(message, 0.45 + fraction * 0.5),
      ),
    );
    progress("Preparando la vista…", 0.97);
    const network = await attempt(() => readNetwork(db));
    return new Session(
      overview,
      curves,
      patterns,
      controls,
      network.ok ? network.result : EMPTY_NETWORK,
      (Date.now() - started) / 1000,
    );
  }

  view(): ModelView {
    const curveSplit = this.curves.ok
      ? splitCurves(this.curves.result, this.network, this.valves)
      : null;
    const patternSplit = this.patterns.ok
      ? splitPatterns(this.patterns.result, this.network)
      : null;
    const curvas: ModuleView<CurvesView> =
      this.curves.ok && curveSplit
        ? {
            ok: true,
            data: {
              summary: this.curves.result.summary,
              curves: this.curves.result.curves,
              associations: curveSplit.others.slice(0, VIEW_ASSOCIATION_LIMIT),
              associationsTotal: curveSplit.others.length,
              customers: customerSection(curveSplit),
              valves: this.valves,
              valvesEpanet: preview(valveControlsTxt(this.overview.fileName, this.valves)),
              tables: this.curves.result.curveTables,
              epanet: preview(CURVE_FILES["CURVAS_EPANET_2.2.txt"](this.curves.result)),
              report: CURVE_FILES["INFORME_EXTRACCION.txt"](this.curves.result),
              files: Object.keys(this.curveFiles),
            },
          }
        : { ok: false, error: this.curves.ok ? "" : this.curves.error };
    const patrones: ModuleView<PatternsView> =
      this.patterns.ok && patternSplit
        ? {
            ok: true,
            data: {
              summary: this.patterns.result.summary,
              patterns: this.patterns.result.patterns.map((p) => ({
                pattern_id: p.pattern_id,
                pattern_label: p.pattern_label,
                category: p.category,
                category_name: p.category_name,
                format: p.format,
                point_count: p.point_count,
                series_label: p.series_label,
                starting_multiplier: p.starting_multiplier,
                step_hours: p.step_hours,
                start_time_utc: p.start_time_utc,
                association_count: p.association_count,
                epanet_status: p.epanet_status,
                epanet_reason: p.epanet_reason,
                epanet_pattern_id: p.epanet_pattern_id,
                convertible: p.epanet_values !== null,
              })),
              associations: patternSplit.others.slice(0, VIEW_ASSOCIATION_LIMIT),
              associationsTotal: patternSplit.others.length,
              customers: customerSection(patternSplit),
              epanet: preview(PATTERN_FILES["PATRONES_EPANET_2.2.txt"](this.patterns.result)),
              files: Object.keys(this.patternFiles),
            },
          }
        : { ok: false, error: this.patterns.ok ? "" : this.patterns.error };
    const controles: ModuleView<ControlsView> = this.controls.ok
      ? {
          ok: true,
          data: {
            summary: this.controls.result.summary,
            controls: this.controls.result.controls.map((c) => ({
              control_id: c.control_id,
              control_label: c.control_label,
              description: c.description,
              condition_id: c.condition_id,
              condition_summary: c.condition_summary,
              action_id: c.action_id,
              action_summary: c.action_summary,
              else_action_summary: c.else_action_summary,
              notes: c.notes,
              epanet_status: c.epanet_status,
              epanet_line: controlLineById(c),
              epanet_reason: c.epanet_reason,
            })),
            associations: this.controls.result.associations,
            epanet: preview(controlsByIdTxt(this.controls.result, this.valves)),
            files: Object.keys(this.controlFiles),
          },
        }
      : { ok: false, error: this.controls.error };
    return { overview: this.overview, seconds: this.seconds, curvas, patrones, controles };
  }

  curveDetail(curveId: string): CurveDetail {
    if (!this.curves.ok) throw new Error(this.curves.error);
    const associations = this.curves.result.associations.filter((a) => a.curve_id === curveId);
    return {
      points: this.curves.result.points.filter((p) => p.curve_id === curveId),
      associations: associations.slice(0, DETAIL_ASSOCIATION_LIMIT),
      associationsTotal: associations.length,
    };
  }

  patternDetail(patternId: SqlValue): PatternDetail {
    if (!this.patterns.ok) throw new Error(this.patterns.error);
    const pattern = this.patterns.result.patternById.get(patternId);
    if (!pattern) throw new Error("Patrón no encontrado.");
    const associations = this.patterns.result.associations.filter(
      (a) => a.pattern_id === patternId,
    );
    return {
      points: pattern.curve_points,
      epanetValues: pattern.epanet_values,
      associations: associations.slice(0, DETAIL_ASSOCIATION_LIMIT),
      associationsTotal: associations.length,
    };
  }

  /** Archivos de un módulo: nombre → contenido. Lanza si el módulo no está disponible. */
  private moduleFiles(module: ModuleKey, only: string | null): Record<string, string> {
    const build = <R>(outcome: Outcome<R>, files: Record<string, (r: R) => string>) => {
      if (!outcome.ok) throw new Error(outcome.error);
      const out: Record<string, string> = {};
      for (const [name, make] of Object.entries(files)) {
        if (only === null || only === name) out[name] = make(outcome.result);
      }
      if (only !== null && !(only in out)) throw new Error(`Archivo desconocido: ${only}`);
      return out;
    };
    if (module === "curvas") return build(this.curves, this.curveFiles);
    if (module === "patrones") return build(this.patterns, this.patternFiles);
    return build(this.controls, this.controlFiles);
  }

  private overviewTxt(): string {
    const o = this.overview;
    const lines = [
      "RESUMEN DEL MODELO WATERGEMS",
      `Archivo: ${o.fileName}`,
      `Tamaño: ${(o.fileSize / 1024 ** 2).toFixed(2)} MB`,
      `Proyecto: ${o.projectName ?? "(sin nombre)"}`,
      `Versión de esquema: ${o.schemaVersion ?? "(no disponible)"}`,
      `Tablas: ${o.tableCount}`,
      `Escenarios: ${o.scenarios ?? "(no disponible)"}`,
      `Alternativas: ${o.alternatives ?? "(no disponible)"}`,
      `Elementos de red activos: ${o.activeElements}`,
      "",
      "ELEMENTOS POR TIPO (activos / eliminados)",
      ...o.elementGroups.map(
        (g) =>
          `- ${g.name}${g.typeId !== null ? ` [tipo ${g.typeId}]` : ""}: ${g.active} / ${g.deleted}`,
      ),
      "",
      "MÓDULOS",
      this.curves.ok
        ? `- Curvas: ${this.curves.result.summary.curvas} (${this.curves.result.summary.curvas_epanet} exportables a EPANET)`
        : `- Curvas: no disponible (${this.curves.error})`,
      this.patterns.ok
        ? `- Patrones: ${this.patterns.result.summary.patterns} (${this.patterns.result.summary.epanet_patterns} exportables a EPANET)`
        : `- Patrones: no disponible (${this.patterns.error})`,
      this.controls.ok
        ? `- Controles: ${this.controls.result.summary.controls} (${this.controls.result.summary.convertible} convertidos a EPANET)`
        : `- Controles: no disponible (${this.controls.error})`,
      "",
    ];
    return lines.join("\r\n");
  }

  export(target: ExportTarget, file: string | null): ExportedFile {
    if (target !== "todo" && file !== null) {
      const content = this.moduleFiles(target, file)[file] ?? "";
      const ext = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
      return {
        fileName: file,
        mime: MIME[ext] ?? "application/octet-stream",
        data: strToU8(content),
      };
    }
    const tree: Zippable = {};
    if (target === "todo") {
      tree["RESUMEN_MODELO.txt"] = strToU8(BOM + this.overviewTxt());
      for (const module of ["curvas", "patrones", "controles"] as const) {
        let files: Record<string, string>;
        try {
          files = this.moduleFiles(module, null);
        } catch (error) {
          files = { "NO_DISPONIBLE.txt": `Este módulo no pudo extraerse: ${errorText(error)}\r\n` };
        }
        for (const [name, content] of Object.entries(files))
          tree[`${FOLDERS[module]}/${name}`] = strToU8(content);
      }
      const base =
        this.overview.fileName.replace(/(\.wtg)?\.(sqlite|db)$/i, "").replace(/[^\w.-]+/g, "_") ||
        "modelo";
      return {
        fileName: `${base}_Exportacion_Completa.zip`,
        mime: MIME["zip"] ?? "",
        data: zipSync(tree, { level: 6 }),
      };
    }
    for (const [name, content] of Object.entries(this.moduleFiles(target, null)))
      tree[name] = strToU8(content);
    return {
      fileName: ZIP_NAMES[target],
      mime: MIME["zip"] ?? "",
      data: zipSync(tree, { level: 6 }),
    };
  }
}
