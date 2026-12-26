# -*- coding: utf-8 -*-
"""Extractor de patrones WaterGEMS desde bases SQLite. Solo lectura."""
from __future__ import annotations

import csv
import datetime as dt
import json
import math
import os
import re
import shutil
import sqlite3
import zipfile
from pathlib import Path
from urllib.parse import quote

VERSION = "1.0.0"

# Todas las referencias conocidas en el esquema SQLite de WaterGEMS que pueden
# asociar un patrón a un elemento de red. Se comprueba la existencia de cada
# tabla/columna antes de consultarla para permitir distintas versiones del esquema.
REFERENCE_SPECS = [
    ("CustomerNode_Demand_Data", "Demand_DemandPattern", "DomainElementID", "Demanda", "AlternativeID"),
    ("CustomerNode_Demand_Data", "Demand_UnitDemandPatternID", "DomainElementID", "Demanda unitaria", "AlternativeID"),
    ("IdahoDemandNode_Demand_DemandCollection", "DemandCollection_DemandPattern", "DomainElementID", "Demanda", "AlternativeID"),
    ("IdahoDemandNode_Demand_UnitDemandLoadCollection", "UnitDemandLoadCollection_UnitDemandPatternID", "DomainElementID", "Demanda unitaria", "AlternativeID"),
    ("StandardPump_Physical_VSPType_PatternBasedType", "PatternBasedType_Pattern", "DomainElementID", "Velocidad variable de bomba", "AlternativeID"),
    ("IdahoReservoir_Physical_Data", "Physical_HglPattern", "DomainElementID", "Nivel hidráulico de reservorio", "AlternativeID"),
    ("PressureValve_Physical_Data", "Physical_SettingPattern", "DomainElementID", "Ajuste de válvula de presión", "AlternativeID"),
    ("FCV_Physical_Data", "Physical_SettingPattern", "DomainElementID", "Ajuste de válvula FCV", "AlternativeID"),
    ("TCV_Physical_Data", "Physical_SettingPattern", "DomainElementID", "Ajuste de válvula TCV", "AlternativeID"),
    ("TCV_Physical_Data", "Physical_RelativeClosurePattern", "DomainElementID", "Cierre relativo TCV", "AlternativeID"),
    ("BaseIdahoNode_Constituent_Data", "Constituent_ConstituentSourcePattern", "DomainElementID", "Fuente de calidad/constituyente", "AlternativeID"),
    ("PowerMeter_NonEnergyElementsCollection", "NonEnergyElementsCollection_EnergyPattern", "SupportElementID", "Consumo energético", None),
    ("Turbine_Hammer_Data", "Hammer_GateOpeningPattern", "DomainElementID", "Apertura de compuerta de turbina (transitorio)", "AlternativeID"),
]

CURVE_SPECS = [
    ("IdahoPattern_PatternCurve", "multiplicador", "PatternCurve_TimeFromStart", "PatternCurve_Multiplier", "Multiplicador"),
    ("IdahoPattern_ValveRelativeClosureCurve", "cierre_relativo", "ValveRelativeClosureCurve_TimeFromStart", "ValveRelativeClosureCurve_RelativeClosure", "Cierre relativo"),
    ("IdahoPattern_TransientPumpCurve", "velocidad_bomba_transitoria", "TransientPumpCurve_TimeFromStart", "TransientPumpCurve_RelativeSpeedMultiplier", "Multiplicador de velocidad"),
    ("IdahoPattern_TransientTurbineCurve", "apertura_turbina_transitoria", "TransientTurbineCurve_TimeFromStart", "TransientTurbineCurve_GateOpeningPercent", "Apertura (%)"),
    ("IdahoPattern_TransientValveCurve", "cierre_valvula_transitorio", "TransientValveCurve_TimeFromStart", "TransientValveCurve_RelativeClosure", "Cierre relativo"),
]

CATEGORY_NAMES = {
    0: "Patrón de demanda/multiplicador",
    2: "Patrón de nivel hidráulico de reservorio",
    3: "Patrón de velocidad de bomba",
    7: "Patrón de ajuste de válvula de presión",
    8: "Curva de cierre relativo de válvula",
}
DOMAIN_TYPE_NAMES = {
    26: "Nodo",
    52: "Elemento de apoyo",
    55: "Nodo de demanda dependiente de presión",
    56: "Reservorio",
    61: "Válvula",
    64: "Válvula de presión",
    68: "Bomba",
    69: "Tubería",
    73: "Nodo de cliente",
}


def number(value):
    if value is None:
        return ""
    try:
        n = float(value)
    except (TypeError, ValueError):
        return str(value)
    if not math.isfinite(n):
        return ""
    return str(int(round(n))) if abs(n - round(n)) < 1e-10 else f"{n:.10f}".rstrip("0").rstrip(".")


def safe_epanet_id(value, fallback="PATTERN"):
    s = re.sub(r"\s+", "_", str(value or "").strip())
    s = re.sub(r"[^A-Za-z0-9_.-]", "_", s).strip("_.-") or fallback
    return s[:31]


class WaterGEMSPatternReader:
    def __init__(self, path):
        self.path = str(Path(path).resolve())
        self.name = Path(path).name
        self.conn = None
        self.tables = set()
        self.columns = {}
        self.patterns = []
        self.associations = []
        self.pattern_by_id = {}
        self.epanet_ids = {}

    def open(self):
        # quote() protects spaces and special chars in Windows/POSIX file paths.
        uri = "file:" + quote(Path(self.path).as_posix(), safe="/:") + "?mode=ro"
        self.conn = sqlite3.connect(uri, uri=True, timeout=120, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA query_only=ON")
        self.conn.execute("PRAGMA busy_timeout=120000")
        self.conn.execute("PRAGMA cache_size=-65536")  # ~64 MB SQLite page cache
        self.tables = {r[0] for r in self.conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "IdahoPattern" not in self.tables:
            raise ValueError("No se encontró IdahoPattern. Selecciona una base SQLite de WaterGEMS (.wtg.sqlite).")
        if "HMIModelingElement" not in self.tables:
            raise ValueError("No se encontró HMIModelingElement; no se pueden recuperar las etiquetas de patrones y elementos.")
        for table in self.tables:
            self.columns[table] = {r[1] for r in self.conn.execute(f'PRAGMA table_info("{table}")')}

    def close(self):
        if self.conn:
            self.conn.close()
            self.conn = None

    def _pattern_metadata(self):
        sql = '''
            SELECT p.*, m.Label AS PatternLabel, m.SmartLabel AS PatternSmartLabel,
                   m.IsDeleted AS PatternIsDeleted
            FROM IdahoPattern p
            LEFT JOIN HMIModelingElement m ON m.ElementID = p.SupportElementID
            ORDER BY p.SupportElementID
        '''
        rows = self.conn.execute(sql).fetchall()
        patterns = []
        for row in rows:
            d = dict(row)
            pid = d["SupportElementID"]
            label = (d.get("PatternLabel") or d.get("PatternSmartLabel") or f"PATTERN_{pid}").strip()
            raw_start = d.get("IdahoPattern_PatternStartTime")
            start_iso = ""
            if raw_start is not None:
                try:
                    start_iso = dt.datetime.fromtimestamp(float(raw_start), dt.timezone.utc).isoformat()
                except Exception:
                    pass
            category = d.get("PatternCategory")
            d.update({
                "pattern_id": pid,
                "pattern_label": label,
                "pattern_smart_label": d.get("PatternSmartLabel") or "",
                "category": category,
                "category_name": CATEGORY_NAMES.get(category, f"Categoría {category}"),
                "format": d.get("PatternFormat"),
                "start_time_epoch": raw_start,
                "start_time_utc": start_iso,
                "starting_multiplier": d.get("IdahoPattern_PatternStartingMultiplier"),
                "starting_relative_closure": d.get("IdahoPattern_PatternStartingRelativeClosure"),
                "starting_gate_opening": d.get("IdahoPattern_PatternStartingGateOpening"),
                "curve_points": [],
                "series_type": "sin_datos",
                "series_label": "Sin datos de curva",
                "epanet_values": None,
                "epanet_status": "NO CONVERTIBLE",
                "epanet_reason": "No se encontraron puntos de patrón exportables.",
                "epanet_pattern_id": "",
                "association_count": 0,
                "associated_elements": [],
                "point_count": 0,
                "step_seconds": None,
                "step_hours": None,
            })
            patterns.append(d)
        return patterns

    def _load_curve_points(self, patterns):
        by_id = {p["pattern_id"]: p for p in patterns}
        for table, series_type, time_col, value_col, series_label in CURVE_SPECS:
            if table not in self.tables:
                continue
            cols = self.columns.get(table, set())
            if not {"SupportElementID", time_col, value_col}.issubset(cols):
                continue
            sql = f'''SELECT SupportElementID, "{time_col}" AS t, "{value_col}" AS v
                      FROM "{table}" WHERE "{time_col}" IS NOT NULL AND "{value_col}" IS NOT NULL
                      ORDER BY SupportElementID, ItemID'''
            for row in self.conn.execute(sql):
                pid = row["SupportElementID"]
                pattern = by_id.get(pid)
                if pattern is None:
                    continue
                pattern["curve_points"].append({
                    "table": table,
                    "series_type": series_type,
                    "series_label": series_label,
                    "time_seconds": row["t"],
                    "time_hours": (float(row["t"]) / 3600.0) if row["t"] is not None else None,
                    "value": row["v"],
                })
        for p in patterns:
            # Prefer the regular multiplier series for EPANET. Keep special curve
            # tables in the inventory too; they are not silently reinterpreted.
            types = {x["series_type"] for x in p["curve_points"]}
            if "multiplicador" in types:
                chosen = "multiplicador"
                label = "Multiplicador"
            elif types:
                chosen = sorted(types)[0]
                label = next((x["series_label"] for x in p["curve_points"] if x["series_type"] == chosen), chosen)
            else:
                chosen = "sin_datos"
                label = "Sin datos de curva"
            primary = [x for x in p["curve_points"] if x["series_type"] == chosen]
            primary.sort(key=lambda x: (float(x["time_seconds"] or 0), x["table"]))
            p["series_type"] = chosen
            p["series_label"] = label
            p["point_count"] = len(primary)
            p["epanet_values"], p["step_seconds"], p["epanet_reason"] = self._make_epanet_values(p, primary)
            p["step_hours"] = p["step_seconds"] / 3600 if p["step_seconds"] else None
            if p["epanet_values"] is not None:
                p["epanet_status"] = "DEFINICIÓN [PATTERNS]"
            else:
                p["epanet_status"] = "REVISAR / NO CONVERTIBLE"

    @staticmethod
    def _make_epanet_values(pattern, points):
        """Build EPANET factors without adding duplicate endpoint samples.

        WaterGEMS stores the initial multiplier separately (t=0) and the curve
        points from time-from-start. In this database, daily/weekly curves end
        at 24/168 h with the value returning to the initial multiplier. That
        endpoint is the next cycle's first value, so it is omitted from the
        EPANET period list. Other series are preserved as stored.
        """
        if pattern.get("category") == 8:
            return None, None, "Curva de cierre relativo de válvula; no equivale a un patrón multiplicador [PATTERNS] de EPANET."
        if not points or points[0]["series_type"] != "multiplicador":
            return None, None, "La serie no contiene multiplicadores estándar; requiere conversión específica."
        times = [float(x["time_seconds"]) for x in points]
        vals = [float(x["value"]) for x in points]
        if any(not math.isfinite(x) for x in times + vals):
            return None, None, "La serie contiene valores no numéricos o no finitos."
        if len(times) > 1:
            diffs = [times[i] - times[i - 1] for i in range(1, len(times))]
            step = diffs[0]
            if step <= 0 or any(not math.isclose(d, step, rel_tol=1e-8, abs_tol=1e-6) for d in diffs):
                return None, None, "Los tiempos no tienen un intervalo uniforme; EPANET usa un intervalo común para los patrones."
        else:
            step = times[0] if times and times[0] > 0 else 3600.0
        start = pattern.get("starting_multiplier")
        if start is None:
            return None, step, "No existe multiplicador inicial para construir el primer periodo de EPANET."
        start = float(start)
        if not math.isfinite(start):
            return None, step, "El multiplicador inicial no es finito."

        # If points begin exactly one interval after time zero, the separately
        # stored initial multiplier is the first EPANET period. Remove a cyclic
        # endpoint at 24 h / 168 h when it repeats the starting multiplier.
        values = [start] + vals
        if times and math.isclose(times[0], step, rel_tol=1e-8, abs_tol=1e-6):
            if len(points) in (24, 168) and math.isclose(times[-1], len(points) * step, rel_tol=1e-8, abs_tol=1e-5):
                if math.isclose(vals[-1], start, rel_tol=1e-5, abs_tol=1e-6):
                    values.pop()
        elif times and math.isclose(times[0], 0.0, abs_tol=1e-6):
            # Curve explicitly includes time zero; avoid duplicating it.
            values = vals
        return values, step, "Multiplicadores ordenados; confirme que PATTERN TIMESTEP en [TIMES] coincide con el intervalo exportado."

    def _load_associations(self, patterns):
        found = []
        for table, pattern_col, element_col, relation, alt_col in REFERENCE_SPECS:
            if table not in self.tables:
                continue
            cols = self.columns.get(table, set())
            if pattern_col not in cols or element_col not in cols:
                continue
            alt_expr = f'r."{alt_col}"' if alt_col and alt_col in cols else "NULL"
            sql = f'''SELECT r."{element_col}" AS element_id,
                             r."{pattern_col}" AS pattern_id,
                             {alt_expr} AS alternative_id,
                             m.Label AS element_label, m.SmartLabel AS element_smart_label,
                             d.DomainElementTypeID AS element_type
                      FROM "{table}" r
                      LEFT JOIN HMIModelingElement m ON m.ElementID = r."{element_col}"
                      LEFT JOIN HMIDomainElement d ON d.DomainElementID = r."{element_col}"
                      WHERE r."{pattern_col}" IS NOT NULL'''
            for row in self.conn.execute(sql):
                pid = row["pattern_id"]
                if pid is None:
                    continue
                label = (row["element_label"] or row["element_smart_label"] or f"ID_{row['element_id']}").strip()
                typ = row["element_type"]
                found.append({
                    "pattern_id": pid,
                    "pattern_label": "",
                    "element_id": row["element_id"],
                    "element_label": label,
                    "element_type": typ,
                    "element_type_name": DOMAIN_TYPE_NAMES.get(typ, f"Tipo {typ}" if typ is not None else "Tipo no identificado"),
                    "relationship": relation,
                    "reference_table": table,
                    "reference_field": pattern_col,
                    "alternative_id": row["alternative_id"],
                })
        pattern_map = {p["pattern_id"]: p for p in patterns}
        unique = []
        seen = set()
        for a in found:
            p = pattern_map.get(a["pattern_id"])
            if p is None:
                # Keep only links to a pattern present in IdahoPattern; dangling
                # references are not a valid pattern association in the model.
                continue
            a["pattern_label"] = p["pattern_label"]
            key = (a["pattern_id"], a["element_id"], a["relationship"], a["reference_table"], a["reference_field"], a["alternative_id"])
            if key not in seen:
                seen.add(key)
                unique.append(a)
        return unique

    def _make_epanet_ids(self, patterns):
        used = set()
        mapping = {}
        for p in patterns:
            pid = p["pattern_id"]
            base = safe_epanet_id(p["pattern_label"], f"PAT_{pid}")
            candidate = base
            n = 2
            while candidate.casefold() in used:
                suffix = f"_{n}"
                candidate = base[:31 - len(suffix)] + suffix
                n += 1
            used.add(candidate.casefold())
            mapping[pid] = candidate
            p["epanet_pattern_id"] = candidate
        return mapping

    def load(self):
        patterns = self._pattern_metadata()
        self._load_curve_points(patterns)
        associations = self._load_associations(patterns)
        counts = {}
        els = {}
        for a in associations:
            counts[a["pattern_id"]] = counts.get(a["pattern_id"], 0) + 1
            els.setdefault(a["pattern_id"], set()).add(a["element_id"])
        for p in patterns:
            p["association_count"] = counts.get(p["pattern_id"], 0)
            p["associated_elements"] = sorted(els.get(p["pattern_id"], set()), key=lambda x: str(x))
        # EPANET shares one PATTERN TIMESTEP across every pattern. Do not emit
        # incompatible series together under one invented interval.
        candidate_steps = [p["step_seconds"] for p in patterns if p.get("epanet_values") is not None and p.get("step_seconds")]
        distinct_steps = []
        for step in candidate_steps:
            if not any(math.isclose(step, known, rel_tol=1e-8, abs_tol=1e-6) for known in distinct_steps):
                distinct_steps.append(step)
        if len(distinct_steps) > 1:
            for p in patterns:
                if p.get("epanet_values") is not None:
                    p["epanet_values"] = None
                    p["epanet_status"] = "REVISAR / INTERVALO INCOMPATIBLE"
                    p["epanet_reason"] = "EPANET 2.2 usa un único PATTERN TIMESTEP para todos los patrones; el archivo contiene intervalos diferentes. Se conserva la serie en CSV."
        self.patterns = patterns
        self.associations = associations
        self.pattern_by_id = {p["pattern_id"]: p for p in patterns}
        self.epanet_ids = self._make_epanet_ids(patterns)
        return self.summary()

    def summary(self):
        exported = [p for p in self.patterns if p.get("epanet_values") is not None]
        return {
            "model": self.name,
            "file_size": os.path.getsize(self.path),
            "patterns": len(self.patterns),
            "associations": len(self.associations),
            "unique_elements": len({a["element_id"] for a in self.associations}),
            "epanet_patterns": len(exported),
            "review_patterns": len(self.patterns) - len(exported),
            "unused_patterns": sum(1 for p in self.patterns if p["association_count"] == 0),
            "tables": len(self.tables),
            "curve_points": sum(p["point_count"] for p in self.patterns),
        }

    def export_patterns_csv(self, path):
        """One row per pattern; values occupy multipliers_001 ... multipliers_N."""
        max_values = max((len(p.get("epanet_values") or []) for p in self.patterns), default=0)
        fields = ["pattern_id", "epanet_pattern_id", "pattern_label", "category", "category_name", "format",
                  "start_time_utc", "starting_multiplier", "series_type", "series_label", "point_count",
                  "step_hours", "association_count", "epanet_status", "epanet_reason"]
        fields += [f"multiplier_{i:03d}" for i in range(1, max_values + 1)]
        with open(path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fields, delimiter=";", extrasaction="ignore")
            w.writeheader()
            for p in self.patterns:
                row = {k: p.get(k) for k in fields}
                row["start_time_utc"] = p.get("start_time_utc")
                vals = p.get("epanet_values") or []
                for i, v in enumerate(vals, 1):
                    row[f"multiplier_{i:03d}"] = number(v)
                w.writerow(row)

    def export_values_detail_csv(self, path):
        fields = ["pattern_id", "pattern_label", "category", "category_name", "format", "series_type",
                  "series_label", "time_seconds", "time_hours", "value", "source_table"]
        with open(path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fields, delimiter=";", extrasaction="ignore")
            w.writeheader()
            for p in self.patterns:
                for point in p.get("curve_points", []):
                    w.writerow({
                        "pattern_id": p["pattern_id"], "pattern_label": p["pattern_label"],
                        "category": p.get("category"), "category_name": p.get("category_name"),
                        "format": p.get("format"), "series_type": point["series_type"],
                        "series_label": point["series_label"], "time_seconds": number(point["time_seconds"]),
                        "time_hours": number(point["time_hours"]), "value": number(point["value"]),
                        "source_table": point["table"],
                    })

    def export_associations_csv(self, path):
        fields = ["pattern_id", "epanet_pattern_id", "pattern_label", "category", "element_id", "element_label",
                  "element_type", "element_type_name", "relationship", "reference_table", "reference_field", "alternative_id"]
        with open(path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fields, delimiter=";", extrasaction="ignore")
            w.writeheader()
            for a in self.associations:
                row = dict(a)
                row["epanet_pattern_id"] = self.epanet_ids.get(a["pattern_id"], "")
                category = self.pattern_by_id.get(a["pattern_id"], {}).get("category")
                row["category"] = category
                w.writerow(row)

    def export_epanet_txt(self, path):
        convertible = [p for p in self.patterns if p.get("epanet_values") is not None]
        skipped = [p for p in self.patterns if p.get("epanet_values") is None]
        # EPANET's pattern step is global. The source database is expected to be
        # hourly for the directly exportable WaterGEMS series; state it explicitly.
        steps = [p["step_seconds"] for p in convertible if p.get("step_seconds")]
        common_step = steps[0] if steps and all(math.isclose(s, steps[0], rel_tol=1e-8, abs_tol=1e-6) for s in steps) else None
        associations_by_pattern = {}
        for association in self.associations:
            associations_by_pattern.setdefault(association["pattern_id"], []).append(association)
        with open(path, "w", encoding="utf-8-sig", newline="\n") as f:
            f.write("; PATRONES EXTRAIDOS DE WATERGEMS PARA EPANET 2.2\n")
            f.write(f"; Modelo: {self.name}\n")
            f.write("; Formato: ID del patron seguido de multiplicadores por periodo.\n")
            if common_step:
                hours = common_step / 3600.0
                h = int(hours)
                mins = int(round((hours - h) * 60))
                f.write(f"; Intervalo observado en WaterGEMS: {h}:{mins:02d}. Ajuste PATTERN TIMESTEP a este intervalo en [TIMES].\n")
            else:
                f.write("; ADVERTENCIA: los patrones exportados no comparten un intervalo único; revise [TIMES] PATTERN TIMESTEP.\n")
            f.write("; Los valores se construyen con el multiplicador inicial y los puntos temporales sin duplicar el cierre del ciclo.\n")
            f.write("; La fecha absoluta WaterGEMS se conserva en CSV, no se aplica como fecha de inicio en EPANET.\n\n")
            f.write("[PATTERNS]\n")
            for p in convertible:
                category = p.get("category")
                compatibility = ""
                if category == 7:
                    compatibility = " DEFINICION GENERICA; WaterGEMS la asocia a ajuste de valvula, sin asignacion directa equivalente en EPANET."
                elif category not in (0, 2, 3):
                    compatibility = " DEFINICION GENERICA; verifique la semantica antes de asignarla en EPANET."
                f.write(f"; WaterGEMS ID {p['pattern_id']} | {p['pattern_label']} | categoria {category}: {p['category_name']}{compatibility}\n")
                pid = p["epanet_pattern_id"]
                vals = p["epanet_values"] or []
                # EPANET permits continuation lines. Repeat pattern ID on each line.
                for i in range(0, len(vals), 6):
                    chunk = vals[i:i + 6]
                    f.write(pid + "  " + "  ".join(number(v) for v in chunk) + "\n")
            if not convertible:
                f.write("; No se encontraron series de multiplicadores convertibles.\n")
            f.write("\n; PATRONES NO INCLUIDOS EN [PATTERNS] (REQUIEREN REVISION)\n")
            for p in skipped:
                f.write(f"; WaterGEMS ID {p['pattern_id']} | {p['pattern_label']} | {p['category_name']}\n")
                f.write(f"; Motivo: {p['epanet_reason']}\n")
            f.write("\n; MAPEO DE ID WATERGEMS -> ID EPANET\n")
            for p in self.patterns:
                f.write(f"; {p['pattern_id']} | {p['pattern_label']} -> {p['epanet_pattern_id']}\n")
            f.write("\n; ASOCIACIONES DE ELEMENTOS (consultar ASOCIACION_PATRONES_ELEMENTOS.csv para detalle)\n")
            for p in self.patterns:
                related = associations_by_pattern.get(p["pattern_id"], [])
                if related:
                    elems = ", ".join(f"{a['element_label']} [ID {a['element_id']}; {a['relationship']}]" for a in related[:12])
                    more = f" ... (+{len(related)-12})" if len(related) > 12 else ""
                    f.write(f"; {p['epanet_pattern_id']}: {elems}{more}\n")

    def export_json(self, path):
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"version": VERSION, "source_file": self.name, "summary": self.summary(),
                       "patterns": self.patterns, "associations": self.associations},
                      f, ensure_ascii=False, indent=2, default=str)

    def export_bundle(self, path):
        dest = Path(path)
        temp = dest.parent / (dest.stem + "_tmp")
        temp.mkdir(parents=True, exist_ok=True)
        names = ["PATRONES_WATERGEMS.csv", "VALORES_PATRONES_DETALLE.csv", "ASOCIACION_PATRONES_ELEMENTOS.csv",
                 "PATRONES_EPANET_2.2.txt", "EXTRACCION_PATRONES_COMPLETA.json"]
        try:
            self.export_patterns_csv(temp / names[0])
            self.export_values_detail_csv(temp / names[1])
            self.export_associations_csv(temp / names[2])
            self.export_epanet_txt(temp / names[3])
            self.export_json(temp / names[4])
            with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
                for name in names:
                    z.write(temp / name, arcname=name)
        finally:
            shutil.rmtree(temp, ignore_errors=True)
