#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""WaterGEMS Curve Extractor
Reads WaterGEMS SQLite databases in read-only mode, extracts curve data,
associations, and exports CSV / EPANET 2.2 [CURVES] text.
Standard-library only. Tested with Python 3.10+.
"""
from __future__ import annotations
import csv
import json
import os
import re
import sqlite3
import threading
import traceback
import zipfile
from collections import defaultdict
from dataclasses import dataclass, asdict
from datetime import datetime
from pathlib import Path
from typing import Any, Optional
import tkinter as tk
from tkinter import ttk, filedialog, messagebox

APP_NAME = "WaterGEMS Curve Extractor"
APP_VERSION = "1.0.0"
MAX_INPUT_GB = 3.0

# Curves with known WaterGEMS X/Y columns. Every table is still discovered
# from the SQLite schema; this mapping only labels axes and conversion type.
AXIS = {
    "AirFlowCurve_AirFlowPressureCurve": ("AirFlowPressureCurve_Flow", "AirFlowPressureCurve_Pressure", "Caudal", "Presión"),
    "CheckValveDynamicCharacteristicsCurve_ReverseVelocityDecelerationCurve": ("ReverseVelocityDecelerationCurve_ReverseVelocity", "ReverseVelocityDecelerationCurve_Deceleration", "Velocidad inversa", "Desaceleración"),
    "ConventionalTank_Physical_DepthRatioVolumeRatioCurve": ("DepthRatioVolumeRatioCurve_DepthRatio", "DepthRatioVolumeRatioCurve_VolumeRatio", "Relación de profundidad", "Relación de volumen"),
    "DischargeToAtmosphere_Hammer_PressureHeadVsFlowCurve": ("PressureHeadVsFlowCurve_PressureHead", "PressureHeadVsFlowCurve_Flow", "Carga de presión", "Caudal"),
    "EnergyPricing_BlockRateBasedOnDemandCurve": ("BlockRateBasedOnDemandCurve_EnergyUsePerDemand", "BlockRateBasedOnDemandCurve_EnergyPrice", "Uso de energía por demanda", "Precio de energía"),
    "EnergyPricing_BlockRateCurve": ("BlockRateCurve_EnergyUse", "BlockRateCurve_EnergyPrice", "Uso de energía", "Precio de energía"),
    "EnergyPricing_EnergyPriceCurve": ("EnergyPriceCurve_TimeFromStart", "EnergyPriceCurve_EnergyPrice", "Tiempo desde inicio", "Precio de energía"),
    "EnergyPricing_ClockTimePeakCharges": ("ClockTimePeakCharges_StartTime", "ClockTimePeakCharges_PeakDemandCharge", "Hora de inicio", "Cargo de demanda"),
    "EnergyPricing_SimulationTimePeakCharges": ("SimulationTimePeakCharges_StartTimeFromStart", "SimulationTimePeakCharges_PeakDemandCharge", "Tiempo desde inicio", "Cargo de demanda"),
    "GpvHeadlossCurve_GpvHeadlossFlowCurve": ("GpvHeadlossFlowCurve_GpvFlow", "GpvHeadlossFlowCurve_GpvHeadloss", "Caudal", "Pérdida de carga"),
    "HydropneumaticTank_Hammer_VariableLevelCurve": ("VariableLevelCurve_LiquidLevel", "VariableLevelCurve_EquivalentDiameter", "Nivel de líquido", "Diámetro equivalente"),
    "IdahoPattern_PatternCurve": ("PatternCurve_TimeFromStart", "PatternCurve_Multiplier", "Tiempo desde inicio", "Multiplicador"),
    "IdahoPattern_TransientPumpCurve": ("TransientPumpCurve_TimeFromStart", "TransientPumpCurve_RelativeSpeedMultiplier", "Tiempo desde inicio", "Velocidad relativa"),
    "IdahoPattern_TransientTurbineCurve": ("TransientTurbineCurve_TimeFromStart", "TransientTurbineCurve_GateOpeningPercent", "Tiempo desde inicio", "Apertura de compuerta (%)"),
    "IdahoPattern_TransientValveCurve": ("TransientValveCurve_TimeFromStart", "TransientValveCurve_RelativeClosure", "Tiempo desde inicio", "Cierre relativo"),
    "IdahoPattern_ValveRelativeClosureCurve": ("ValveRelativeClosureCurve_TimeFromStart", "ValveRelativeClosureCurve_RelativeClosure", "Tiempo desde inicio", "Cierre relativo"),
    "IdahoPumpDefinition_DischargeEfficiencyCurve": ("DischargeEfficiencyCurve_Discharge", "DischargeEfficiencyCurve_Efficiency", "Caudal", "Eficiencia (%)"),
    "IdahoPumpDefinition_NPSHCurve": ("NPSHCurve_Flow", "NPSHCurve_NPSHr", "Caudal", "NPSH requerido"),
    "IdahoPumpDefinition_PumpCurve": ("PumpCurve_Discharge", "PumpCurve_Head", "Caudal", "Altura"),
    "IdahoPumpDefinition_SpeedEfficiencyCurve": ("SpeedEfficiencyCurve_Speed", "SpeedEfficiencyCurve_Efficiency", "Velocidad", "Eficiencia"),
    "PressureDependentDemandFunction_PressureFlowCurve": ("PressureFlowCurve_PressurePercent", "PressureFlowCurve_DemandPercent", "Presión (%)", "Demanda (%)"),
    "Turbine_Hammer_ElectricalTorqueCurve": ("ElectricalTorqueCurve_Time", "ElectricalTorqueCurve_Torque", "Tiempo", "Torque eléctrico"),
    "Turbine_Hammer_TubineCurve": ("TubineCurve_Flow", "TubineCurve_Head", "Caudal", "Altura"),
    "ValveCharacteristics_ValveCharacteristicCurve": ("ValveCharacteristicCurve_RelativeClosure", "ValveCharacteristicCurve_RelativeArea", "Cierre relativo", "Área relativa"),
    "TimeSeries_DataTimeSeries": ("DataTimeSeries_TimeFromStart", "DataTimeSeries_Data", "Tiempo desde inicio", "Dato"),
}

EPANET_TYPES = {
    "IdahoPumpDefinition_PumpCurve": "PUMP",
    "IdahoPumpDefinition_DischargeEfficiencyCurve": "EFFICIENCY",
    "GpvHeadlossCurve_GpvHeadlossFlowCurve": "HEADLOSS",
}

TYPE_LABELS = {
    "AirFlowCurve_AirFlowPressureCurve": "Curva aire-presión",
    "CheckValveDynamicCharacteristicsCurve_ReverseVelocityDecelerationCurve": "Curva dinámica de válvula de retención",
    "ConventionalTank_Physical_DepthRatioVolumeRatioCurve": "Curva de tanque (relaciones) ",
    "DischargeToAtmosphere_Hammer_PressureHeadVsFlowCurve": "Curva presión-caudal (transitorio)",
    "EnergyPricing_BlockRateBasedOnDemandCurve": "Tarifa por bloques según demanda",
    "EnergyPricing_BlockRateCurve": "Tarifa por bloques de energía",
    "EnergyPricing_EnergyPriceCurve": "Precio de energía vs tiempo",
    "EnergyPricing_ClockTimePeakCharges": "Cargo por demanda en horario",
    "EnergyPricing_SimulationTimePeakCharges": "Cargo por demanda por tiempo de simulación",
    "GpvHeadlossCurve_GpvHeadlossFlowCurve": "Curva de pérdida de carga GPV",
    "HydropneumaticTank_Hammer_VariableLevelCurve": "Curva de tanque hidroneumático",
    "IdahoPattern_PatternCurve": "Curva de patrón",
    "IdahoPattern_TransientPumpCurve": "Curva transitoria de bomba",
    "IdahoPattern_TransientTurbineCurve": "Curva transitoria de turbina",
    "IdahoPattern_TransientValveCurve": "Curva transitoria de válvula",
    "IdahoPattern_ValveRelativeClosureCurve": "Curva de cierre relativo de patrón",
    "IdahoPumpDefinition_DischargeEfficiencyCurve": "Curva de eficiencia de bomba",
    "IdahoPumpDefinition_NPSHCurve": "Curva NPSH de bomba",
    "IdahoPumpDefinition_PumpCurve": "Curva característica de bomba",
    "IdahoPumpDefinition_SpeedEfficiencyCurve": "Curva velocidad-eficiencia de bomba",
    "PressureDependentDemandFunction_PressureFlowCurve": "Curva presión-demanda",
    "Turbine_Hammer_ElectricalTorqueCurve": "Curva torque eléctrico de turbina",
    "Turbine_Hammer_TubineCurve": "Curva caudal-altura de turbina",
    "ValveCharacteristics_ValveCharacteristicCurve": "Curva característica de válvula",
    "TimeSeries_DataTimeSeries": "Serie temporal (curva)",
}

@dataclass
class Point:
    curve_id: str
    curve_name: str
    table_name: str
    curve_type: str
    source_id: str
    alternative_id: str
    point_no: int
    x_label: str
    y_label: str
    x: Any
    y: Any
    epanet_type: str
    epanet_id: str

@dataclass
class Association:
    curve_id: str
    curve_name: str
    source_id: str
    element_id: str
    element_label: str
    element_type_code: str
    association_table: str
    association_field: str
    epanet_id: str

@dataclass
class CurveInfo:
    curve_id: str
    curve_name: str
    table_name: str
    curve_type: str
    source_id: str
    alternative_id: str
    point_count: int
    x_label: str
    y_label: str
    epanet_type: str
    epanet_id: str
    association_count: int
    conversion_status: str
    conversion_note: str


def qident(s: str) -> str:
    return '"' + s.replace('"', '""') + '"'


def safe_num(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, float):
        return format(v, ".12g")
    return str(v)


def make_id(text: str, used: set[str], maxlen: int = 31) -> str:
    base = re.sub(r"[^A-Za-z0-9_]+", "_", (text or "CURVE")).strip("_") or "CURVE"
    if not base[0].isalpha():
        base = "C_" + base
    base = base[:maxlen]
    candidate = base
    i = 2
    while candidate.casefold() in used:
        suffix = f"_{i}"
        candidate = base[: maxlen-len(suffix)] + suffix
        i += 1
    used.add(candidate.casefold())
    return candidate


class WaterGEMSCurveExtractor:
    def __init__(self, filepath: str, progress=None):
        self.filepath = os.path.abspath(filepath)
        self.progress = progress or (lambda *_: None)
        self.points: list[Point] = []
        self.associations: list[Association] = []
        self.curves: list[CurveInfo] = []
        self.warnings: list[str] = []
        self.curve_tables: list[str] = []
        self.file_size = os.path.getsize(self.filepath)

    def _connect(self):
        uri = Path(self.filepath).as_uri() + "?mode=ro"
        con = sqlite3.connect(uri, uri=True)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA query_only=ON")
        con.execute("PRAGMA temp_store=MEMORY")
        return con

    def extract(self):
        if self.file_size > MAX_INPUT_GB * (1024**3):
            raise ValueError(f"El archivo supera el límite configurado de {MAX_INPUT_GB:.0f} GB.")
        con = self._connect()
        try:
            table_names = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
            if "HMISupportElement" not in table_names or "HMIModelingElement" not in table_names:
                raise ValueError("El archivo no parece ser una base WaterGEMS SQLite: faltan tablas HMI.")
            schema = {t: [r[1] for r in con.execute(f"PRAGMA table_info({qident(t)})")] for t in table_names}
            # Curves are identified from actual point/data tables. Include WaterGEMS' curve
            # families and TimeSeries_DataTimeSeries (time-series object shown as a curve).
            candidates = []
            extra_curve_like_tables = {"TimeSeries_DataTimeSeries", "EnergyPricing_ClockTimePeakCharges", "EnergyPricing_SimulationTimePeakCharges"}
            for t in table_names:
                cols = schema[t]
                if t in extra_curve_like_tables or ("curve" in t.lower()):
                    if "ItemID" in cols and ("SupportElementID" in cols or "DomainElementID" in cols):
                        candidates.append(t)
            candidates.sort()
            self.curve_tables = candidates
            if not candidates:
                self.warnings.append("No se encontraron tablas de puntos de curvas reconocibles.")
                return self
            # Cache all FK relationships that reference an HMI support object.
            incoming_support = []
            for t in table_names:
                try:
                    fks = con.execute(f"PRAGMA foreign_key_list({qident(t)})").fetchall()
                except sqlite3.Error:
                    continue
                for fk in fks:
                    if fk[2] == "HMISupportElement" and fk[4] == "SupportElementID":
                        incoming_support.append((t, fk[3]))

            # Preload element labels for O(1) lookups.
            labels = {}
            element_codes = {}
            for r in con.execute("SELECT ElementID, Label, SmartLabel, ElementType FROM HMIModelingElement"):
                eid = int(r[0])
                labels[eid] = (r[1] or r[2] or f"Elemento {eid}")
                element_codes[eid] = r[3]

            used_epanet_ids: set[str] = set()
            # Each data table represents one curve family. Group points by parent ID and alternative.
            curve_rows: dict[tuple, list] = defaultdict(list)
            total_rows = 0
            for idx, table in enumerate(candidates, 1):
                cols = schema[table]
                xcol, ycol, xlabel, ylabel = AXIS.get(table, (None, None, "X", "Y"))
                if not xcol or not ycol or xcol not in cols or ycol not in cols:
                    # Conservative fallback: numeric fields excluding identity/control columns.
                    ignored = {"ItemID", "SupportElementID", "DomainElementID", "AlternativeID"}
                    numeric = [c for c in cols if c not in ignored and any(k in c.lower() for k in ["time", "flow", "head", "pressure", "level", "volume", "efficiency", "multiplier", "closure", "area", "speed", "torque", "price", "deceleration", "diameter", "opening", "npsh", "demand", "energy", "velocity", "data"])]
                    if len(numeric) < 2:
                        self.warnings.append(f"Se omitió {table}: no se identificaron columnas X/Y de forma segura.")
                        continue
                    xcol, ycol = numeric[0], numeric[1]
                    xlabel, ylabel = xcol, ycol
                parent_col = "SupportElementID" if "SupportElementID" in cols else "DomainElementID"
                alt_col = "AlternativeID" if "AlternativeID" in cols else None
                selected = [c for c in ["ItemID", parent_col, alt_col, xcol, ycol] if c]
                sql = f"SELECT {', '.join(qident(c) for c in selected)} FROM {qident(table)} ORDER BY {qident(parent_col)}" + (f", {qident(alt_col)}" if alt_col else "") + ", " + qident("ItemID")
                cur = con.execute(sql)
                while True:
                    batch = cur.fetchmany(5000)
                    if not batch:
                        break
                    for r in batch:
                        row = dict(r)
                        parent_id = int(row[parent_col]) if row[parent_col] is not None else 0
                        alt = str(row.get(alt_col) if alt_col else "")
                        curve_rows[(table, parent_col, parent_id, alt, xcol, ycol, xlabel, ylabel)].append((row[xcol], row[ycol]))
                        total_rows += 1
                self.progress(f"Leyendo curvas: {idx}/{len(candidates)} tablas", idx / max(1, len(candidates)) * 0.50)

            # Create objects, IDs and points.
            groups = list(curve_rows.items())
            group_epanet_ids = {}
            curve_key_by_id = {}
            for idx, (key, vals) in enumerate(groups, 1):
                table, parent_col, parent_id, alt, xcol, ycol, xlabel, ylabel = key
                model_row = con.execute("SELECT Label, SmartLabel FROM HMIModelingElement WHERE ElementID=?", (parent_id,)).fetchone()
                curve_name = (model_row[0] or model_row[1]) if model_row else None
                curve_name = curve_name or f"{TYPE_LABELS.get(table, table)} {parent_id}"
                curve_type = TYPE_LABELS.get(table, table.replace("_", " "))
                # Distinguish several curve families stored under the same support object.
                family_suffix = table.rsplit("_", 1)[-1]
                if curve_name.casefold().endswith(family_suffix.casefold()) or family_suffix.lower() in curve_name.lower():
                    full_name = curve_name
                else:
                    full_name = f"{curve_name} - {family_suffix}"
                if alt:
                    full_name = f"{full_name} (Alt {alt})"
                ep_type = EPANET_TYPES.get(table, "")
                ep_id = make_id(f"C_{parent_id}_{family_suffix}", used_epanet_ids) if ep_type else ""
                group_epanet_ids[(table, parent_col, parent_id, alt, xcol, ycol, xlabel, ylabel)] = ep_id
                curve_key_by_id[f"{table}:{parent_id}:{alt}"] = key
                source_id = str(parent_id)
                points_sorted = sorted(vals, key=lambda xy: (float(xy[0]) if xy[0] is not None else float("inf")))
                for point_no, (x, y) in enumerate(points_sorted, 1):
                    self.points.append(Point(
                        curve_id=f"{table}:{parent_id}:{alt}", curve_name=full_name,
                        table_name=table, curve_type=curve_type, source_id=source_id,
                        alternative_id=alt, point_no=point_no, x_label=xlabel,
                        y_label=ylabel, x=x, y=y, epanet_type=ep_type, epanet_id=ep_id
                    ))
                conversion_status, conversion_note = self._conversion_status(table, ep_type, len(points_sorted))
                self.curves.append(CurveInfo(
                    curve_id=f"{table}:{parent_id}:{alt}", curve_name=full_name,
                    table_name=table, curve_type=curve_type, source_id=source_id,
                    alternative_id=alt, point_count=len(points_sorted), x_label=xlabel,
                    y_label=ylabel, epanet_type=ep_type, epanet_id=ep_id,
                    association_count=0, conversion_status=conversion_status,
                    conversion_note=conversion_note
                ))
                if idx % 100 == 0 or idx == len(groups):
                    self.progress(f"Organizando curvas: {idx}/{len(groups)}", 0.50 + 0.20 * idx / max(1, len(groups)))

            # Resolve element associations from direct DomainElementID or reverse foreign keys.
            association_cache: dict[tuple[str, int], set[tuple[int, str, str]]] = {}
            for idx, curve in enumerate(self.curves, 1):
                key_group = curve_key_by_id[curve.curve_id]
                table, parent_col, parent_id, alt, *_ = key_group
                assoc_key = (parent_col, parent_id)
                if assoc_key not in association_cache:
                    found: set[tuple[int, str, str]] = set()
                    if parent_col == "DomainElementID":
                        found.add((parent_id, table, parent_col))
                    else:
                        # Special parent object which contains a DomainElementID itself.
                        if table == "TimeSeries_DataTimeSeries":
                            ts = con.execute("SELECT TimeSeries_DomainElementID FROM TimeSeries WHERE SupportElementID=?", (parent_id,)).fetchone()
                            if ts and ts[0] is not None:
                                found.add((int(ts[0]), "TimeSeries", "TimeSeries_DomainElementID"))
                        # Follow all schema-declared foreign keys into HMISupportElement.
                        for child_table, child_col in incoming_support:
                            child_cols = schema.get(child_table, [])
                            if "DomainElementID" not in child_cols:
                                continue
                            if child_table == table and child_col == "SupportElementID":
                                continue
                            try:
                                rows = con.execute(
                                    f"SELECT DISTINCT DomainElementID FROM {qident(child_table)} WHERE {qident(child_col)}=? AND DomainElementID IS NOT NULL",
                                    (parent_id,)
                                ).fetchall()
                            except sqlite3.Error:
                                continue
                            for rr in rows:
                                found.add((int(rr[0]), child_table, child_col))
                    association_cache[assoc_key] = found
                for eid, source_table, source_field in sorted(association_cache[assoc_key]):
                    label = labels.get(eid, f"Elemento {eid}")
                    code = element_codes.get(eid, "")
                    self.associations.append(Association(
                        curve_id=curve.curve_id, curve_name=curve.curve_name,
                        source_id=curve.source_id, element_id=str(eid), element_label=label,
                        element_type_code=str(code), association_table=source_table,
                        association_field=source_field, epanet_id=curve.epanet_id
                    ))
                curve.association_count = len(association_cache[assoc_key])
                if idx % 100 == 0 or idx == len(self.curves):
                    self.progress(f"Relacionando elementos: {idx}/{len(self.curves)}", 0.70 + 0.25 * idx / max(1, len(self.curves)))

            # Some pattern curve families are intentionally not EPANET [CURVES]; they remain in CSV.
            if any(p.table_name.startswith("IdahoPattern_") for p in self.points):
                self.warnings.append("Las curvas asociadas a patrones se conservan en CSV; EPANET las representa mediante [PATTERNS], no como [CURVES].")
            if any(p.table_name == "ConventionalTank_Physical_DepthRatioVolumeRatioCurve" for p in self.points):
                self.warnings.append("Las curvas de tanques están almacenadas como relaciones de profundidad/volumen. No se convierten a VOLUME automáticamente porque requieren dimensiones, niveles y unidades del tanque.")
            if any(p.table_name == "TimeSeries_DataTimeSeries" for p in self.points):
                self.warnings.append("Las series temporales se incluyen en el inventario como datos X/Y, pero no se asignan automáticamente a [CURVES].")
            self.progress("Extracción terminada", 1.0)
            return self
        finally:
            con.close()

    @staticmethod
    def _conversion_status(table, ep_type, n):
        if n < 2:
            return "NO CONVERTIBLE", "La curva tiene menos de dos puntos."
        if ep_type == "PUMP":
            return "CONVERTIBLE", "Curva de caudal-altura compatible con PUMP; verificar unidades del modelo destino."
        if ep_type == "EFFICIENCY":
            return "CONVERTIBLE", "Curva caudal-eficiencia compatible con EFFICIENCY; verificar unidades y porcentaje."
        if ep_type == "HEADLOSS":
            return "CONVERTIBLE", "Curva caudal-pérdida de carga compatible con HEADLOSS; verificar unidades."
        if table == "ConventionalTank_Physical_DepthRatioVolumeRatioCurve":
            return "REQUIERE CONVERSIÓN", "WaterGEMS almacena relaciones; EPANET necesita profundidad y volumen absolutos."
        if table.startswith("IdahoPattern_"):
            return "NO CONVERTIBLE A CURVES", "Pertenece a un patrón/perfil temporal; usar [PATTERNS] o controles según el caso."
        if table == "TimeSeries_DataTimeSeries":
            return "REVISIÓN MANUAL", "Serie temporal; no tiene equivalente directo como curva EPANET."
        return "NO TIENE EQUIVALENCIA DIRECTA", "Se conserva íntegramente en CSV; EPANET 2.2 no ofrece este tipo de curva."

    def summary(self):
        epanet_curves = {c.curve_id for c in self.curves if c.epanet_type and c.conversion_status == "CONVERTIBLE"}
        return {
            "archivo": os.path.basename(self.filepath),
            "tamano_mb": round(self.file_size / 1024**2, 2),
            "curvas": len(self.curves),
            "puntos": len(self.points),
            "asociaciones": len(self.associations),
            "elementos_unicos": len({a.element_id for a in self.associations}),
            "curvas_epanet": len(epanet_curves),
            "puntos_epanet": sum(p.epanet_type != "" for p in self.points),
            "tablas": len(self.curve_tables),
            "advertencias": self.warnings,
        }

    def export(self, outdir: str):
        os.makedirs(outdir, exist_ok=True)
        # Long format: one row per X/Y point (preserves the original table/type).
        with open(os.path.join(outdir, "CURVAS_WATERGEMS.csv"), "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["curve_id", "curve_name", "curve_type", "source_table", "source_id", "alternative_id", "point_no", "x_label", "y_label", "x", "y", "epanet_type", "epanet_id"])
            for p in self.points:
                w.writerow([p.curve_id, p.curve_name, p.curve_type, p.table_name, p.source_id, p.alternative_id, p.point_no, p.x_label, p.y_label, safe_num(p.x), safe_num(p.y), p.epanet_type, p.epanet_id])
        with open(os.path.join(outdir, "RESUMEN_CURVAS.csv"), "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["curve_id", "curve_name", "curve_type", "source_table", "source_id", "alternative_id", "point_count", "x_label", "y_label", "epanet_type", "epanet_id", "association_count", "conversion_status", "conversion_note"])
            for c in self.curves:
                w.writerow(list(asdict(c).values()))
        with open(os.path.join(outdir, "ASOCIACION_CURVAS_ELEMENTOS.csv"), "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["curve_id", "curve_name", "source_id", "element_id", "element_label", "element_type_code", "association_table", "association_field", "epanet_id"])
            for a in self.associations:
                w.writerow(list(asdict(a).values()))
        epanet_path = os.path.join(outdir, "CURVAS_EPANET_2.2.txt")
        with open(epanet_path, "w", encoding="utf-8", newline="\n") as f:
            f.write("; Curvas exportadas desde WaterGEMS por WaterGEMS Curve Extractor\n")
            f.write("; Compatibilidad EPANET 2.2: PUMP, EFFICIENCY y HEADLOSS directas.\n")
            f.write("; Las coordenadas se exportan en las unidades almacenadas por WaterGEMS.\n")
            f.write("; Verifique que coincidan con las unidades del modelo EPANET destino.\n\n[CURVES]\n")
            valid = [c for c in self.curves if c.epanet_type and c.conversion_status == "CONVERTIBLE"]
            by_id = {c.curve_id: c for c in valid}
            points_by_id = defaultdict(list)
            for p in self.points:
                if p.epanet_id and p.epanet_type:
                    points_by_id[p.curve_id].append(p)
            if not valid:
                f.write("; No se identificaron curvas con conversión directa en este archivo.\n")
            for cid, c in by_id.items():
                f.write(f"\n;{c.epanet_type}: {c.curve_name} | origen={c.source_id} | tabla={c.table_name}\n")
                pts = sorted(points_by_id[cid], key=lambda p: float(p.x) if p.x is not None else float("inf"))
                for p in pts:
                    f.write(f"{c.epanet_id:<31} {safe_num(p.x):>18} {safe_num(p.y):>18}\n")
            f.write("\n[END]\n")
        with open(os.path.join(outdir, "INFORME_EXTRACCION.txt"), "w", encoding="utf-8") as f:
            s = self.summary()
            f.write(f"{APP_NAME} {APP_VERSION}\n")
            f.write(f"Archivo: {s['archivo']}\nTamaño: {s['tamano_mb']} MB\n")
            f.write(f"Curvas: {s['curvas']}\nPuntos: {s['puntos']}\nAsociaciones: {s['asociaciones']}\nElementos únicos: {s['elementos_unicos']}\n")
            f.write(f"Curvas exportadas a EPANET: {s['curvas_epanet']}\n\nTablas detectadas:\n")
            for t in self.curve_tables: f.write(f"- {t}\n")
            f.write("\nAdvertencias:\n")
            for warning in self.warnings: f.write(f"- {warning}\n")
        with open(os.path.join(outdir, "EXTRACCION_CURVAS_COMPLETA.json"), "w", encoding="utf-8") as f:
            json.dump({"summary": self.summary(), "curves": [asdict(x) for x in self.curves], "points": [asdict(x) for x in self.points], "associations": [asdict(x) for x in self.associations]}, f, ensure_ascii=False, indent=2)
        return [os.path.join(outdir, n) for n in ["CURVAS_WATERGEMS.csv", "RESUMEN_CURVAS.csv", "ASOCIACION_CURVAS_ELEMENTOS.csv", "CURVAS_EPANET_2.2.txt", "INFORME_EXTRACCION.txt", "EXTRACCION_CURVAS_COMPLETA.json"]]


class App(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title(f"{APP_NAME} {APP_VERSION}")
        self.geometry("1180x760")
        self.minsize(980, 640)
        self.configure(bg="#eef2f7")
        self.file_var = tk.StringVar()
        self.out_var = tk.StringVar(value=str(Path.home() / "WaterGEMS_Curvas_Exportadas"))
        self.status_var = tk.StringVar(value="Selecciona un archivo WaterGEMS SQLite para comenzar.")
        self.progress_var = tk.DoubleVar(value=0)
        self.extractor: Optional[WaterGEMSCurveExtractor] = None
        self._build_style()
        self._build_ui()

    def _build_style(self):
        st = ttk.Style(self)
        try: st.theme_use("clam")
        except tk.TclError: pass
        st.configure("TFrame", background="#eef2f7")
        st.configure("Card.TFrame", background="#ffffff", relief="flat")
        st.configure("TLabel", background="#eef2f7", foreground="#172033", font=("Segoe UI", 10))
        st.configure("Header.TLabel", font=("Segoe UI Semibold", 21), foreground="#10203b", background="#eef2f7")
        st.configure("Sub.TLabel", font=("Segoe UI", 9), foreground="#60708a", background="#eef2f7")
        st.configure("CardTitle.TLabel", font=("Segoe UI Semibold", 10), background="#ffffff", foreground="#526079")
        st.configure("Metric.TLabel", font=("Segoe UI Semibold", 21), background="#ffffff", foreground="#155eef")
        st.configure("Accent.TButton", font=("Segoe UI Semibold", 10), padding=(14, 8))
        st.map("Accent.TButton", background=[("active", "#1d4ed8"), ("!disabled", "#2563eb")], foreground=[("!disabled", "white")])
        st.configure("Treeview", font=("Segoe UI", 9), rowheight=25, background="white", fieldbackground="white")
        st.configure("Treeview.Heading", font=("Segoe UI Semibold", 9))
        st.configure("TNotebook", background="#eef2f7", borderwidth=0)
        st.configure("TNotebook.Tab", padding=(14, 8), font=("Segoe UI Semibold", 9))

    def _build_ui(self):
        root = ttk.Frame(self, padding=18); root.pack(fill="both", expand=True)
        top = ttk.Frame(root); top.pack(fill="x")
        ttk.Label(top, text="WaterGEMS Curve Extractor", style="Header.TLabel").pack(anchor="w")
        ttk.Label(top, text="Extracción de curvas, asociación con elementos y exportación EPANET 2.2", style="Sub.TLabel").pack(anchor="w", pady=(2, 12))

        file_card = ttk.Frame(root, style="Card.TFrame", padding=14); file_card.pack(fill="x", pady=(0, 12))
        ttk.Label(file_card, text="ARCHIVO DE ENTRADA", style="CardTitle.TLabel").grid(row=0, column=0, sticky="w", columnspan=3)
        self.file_entry = ttk.Entry(file_card, textvariable=self.file_var, font=("Segoe UI", 10)); self.file_entry.grid(row=1, column=0, sticky="ew", pady=(7, 0), padx=(0, 8))
        ttk.Button(file_card, text="Examinar…", command=self.browse_file).grid(row=1, column=1, pady=(7, 0), padx=4)
        self.run_btn = ttk.Button(file_card, text="Extraer curvas", style="Accent.TButton", command=self.start_extract); self.run_btn.grid(row=1, column=2, pady=(7, 0), padx=(8, 0))
        file_card.columnconfigure(0, weight=1)
        ttk.Label(file_card, text="Carpeta de salida", style="CardTitle.TLabel").grid(row=2, column=0, sticky="w", pady=(12, 0))
        ttk.Entry(file_card, textvariable=self.out_var).grid(row=3, column=0, sticky="ew", pady=(5, 0), padx=(0, 8))
        ttk.Button(file_card, text="Elegir carpeta…", command=self.browse_out).grid(row=3, column=1, columnspan=2, sticky="w", pady=(5, 0))
        self.progress = ttk.Progressbar(file_card, variable=self.progress_var, maximum=100); self.progress.grid(row=4, column=0, columnspan=3, sticky="ew", pady=(12, 0))
        ttk.Label(file_card, textvariable=self.status_var, style="Sub.TLabel").grid(row=5, column=0, columnspan=3, sticky="w", pady=(6, 0))

        metrics = ttk.Frame(root); metrics.pack(fill="x", pady=(0, 12))
        self.metric_vars = [tk.StringVar(value="—") for _ in range(4)]
        labels = ["CURVAS", "PUNTOS X/Y", "ASOCIACIONES", "EXPORTABLES EPANET"]
        for i, name in enumerate(labels):
            card = ttk.Frame(metrics, style="Card.TFrame", padding=(14, 10)); card.grid(row=0, column=i, sticky="nsew", padx=(0 if i == 0 else 7, 0))
            ttk.Label(card, text=name, style="CardTitle.TLabel").pack(anchor="w")
            ttk.Label(card, textvariable=self.metric_vars[i], style="Metric.TLabel").pack(anchor="w", pady=(2, 0))
            metrics.columnconfigure(i, weight=1)

        self.nb = ttk.Notebook(root); self.nb.pack(fill="both", expand=True)
        self.curve_tree = self._make_tree_tab("Inventario de curvas", ["name", "type", "source", "points", "assoc", "status"], ["Curva", "Tipo", "ID fuente", "Puntos", "Elementos", "Conversión"])
        self.assoc_tree = self._make_tree_tab("Asociación curva-elemento", ["curve", "eid", "label", "type", "source"], ["Curva", "ID elemento", "Etiqueta", "Tipo código", "Tabla de relación"])
        self.epanet_text = tk.Text(self.nb, wrap="none", font=("Consolas", 9), background="#101827", foreground="#dce7f8", insertbackground="white", relief="flat", padx=12, pady=12)
        self.nb.add(self.epanet_text, text="Vista previa EPANET 2.2")
        self.log_text = tk.Text(self.nb, wrap="word", font=("Segoe UI", 9), background="white", foreground="#24324b", relief="flat", padx=12, pady=12)
        self.nb.add(self.log_text, text="Informe y advertencias")

        bottom = ttk.Frame(root); bottom.pack(fill="x", pady=(12, 0))
        self.export_btn = ttk.Button(bottom, text="Exportar CSV + EPANET + JSON (ZIP)", style="Accent.TButton", command=self.export_all, state="disabled")
        self.export_btn.pack(side="left")
        ttk.Label(bottom, text="SQLite en solo lectura · máximo configurado: 3 GB · sin dependencias externas", style="Sub.TLabel").pack(side="right")

    def _make_tree_tab(self, title, keys, headings):
        frame = ttk.Frame(self.nb, padding=6)
        tree = ttk.Treeview(frame, columns=keys, show="headings")
        for k, h in zip(keys, headings):
            tree.heading(k, text=h); tree.column(k, width=150 if k in ("name", "curve", "label") else 110, anchor="w")
        vs = ttk.Scrollbar(frame, orient="vertical", command=tree.yview); hs = ttk.Scrollbar(frame, orient="horizontal", command=tree.xview)
        tree.configure(yscrollcommand=vs.set, xscrollcommand=hs.set)
        tree.grid(row=0, column=0, sticky="nsew"); vs.grid(row=0, column=1, sticky="ns"); hs.grid(row=1, column=0, sticky="ew")
        frame.rowconfigure(0, weight=1); frame.columnconfigure(0, weight=1)
        self.nb.add(frame, text=title)
        return tree

    def browse_file(self):
        path = filedialog.askopenfilename(title="Seleccionar base WaterGEMS", filetypes=[("WaterGEMS SQLite", "*.wtg.sqlite *.sqlite *.db *.wtg"), ("Todos los archivos", "*.*")])
        if path: self.file_var.set(path)

    def browse_out(self):
        path = filedialog.askdirectory(title="Seleccionar carpeta de exportación")
        if path: self.out_var.set(path)

    def start_extract(self):
        path = self.file_var.get().strip()
        if not path or not os.path.isfile(path):
            messagebox.showwarning("Archivo requerido", "Selecciona un archivo WaterGEMS válido."); return
        self.run_btn.config(state="disabled"); self.export_btn.config(state="disabled")
        self.progress_var.set(0); self.status_var.set("Abriendo base SQLite en modo de solo lectura…")
        self._clear_views()
        thread = threading.Thread(target=self._worker_extract, args=(path,), daemon=True); thread.start()

    def _worker_extract(self, path):
        try:
            ex = WaterGEMSCurveExtractor(path, progress=lambda msg, p: self.after(0, self._progress, msg, p))
            ex.extract()
            self.extractor = ex
            self.after(0, self._show_results)
        except Exception as e:
            detail = traceback.format_exc()
            self.after(0, lambda: self._failed(str(e), detail))

    def _progress(self, message, value):
        self.status_var.set(message); self.progress_var.set(max(0, min(100, value * 100)))

    def _clear_views(self):
        for t in (self.curve_tree, self.assoc_tree):
            t.delete(*t.get_children())
        self.epanet_text.delete("1.0", "end"); self.log_text.delete("1.0", "end")

    def _show_results(self):
        ex = self.extractor; s = ex.summary()
        for var, val in zip(self.metric_vars, [s["curvas"], s["puntos"], s["asociaciones"], s["curvas_epanet"]]): var.set(f"{val:,}")
        for c in ex.curves:
            self.curve_tree.insert("", "end", values=(c.curve_name, c.curve_type, c.source_id, c.point_count, c.association_count, c.conversion_status))
        # Keep GUI table responsive on large models: display up to 50,000 association rows.
        for a in ex.associations[:50000]:
            self.assoc_tree.insert("", "end", values=(a.curve_name, a.element_id, a.element_label, a.element_type_code, a.association_table))
        self.epanet_text.insert("1.0", self._epanet_preview())
        log = [f"Archivo: {s['archivo']}", f"Tamaño: {s['tamano_mb']} MB", f"Curvas detectadas: {s['curvas']:,}", f"Puntos: {s['puntos']:,}", f"Asociaciones: {s['asociaciones']:,}", f"Elementos únicos: {s['elementos_unicos']:,}", f"Curvas EPANET: {s['curvas_epanet']:,}", "", "Tablas detectadas:"]
        log += ["  • " + t for t in ex.curve_tables]
        log += ["", "Advertencias:"] + (["  • " + w for w in ex.warnings] or ["  • Sin advertencias."])
        if len(ex.associations) > 50000: log += ["", f"La vista muestra las primeras 50.000 asociaciones; el CSV exporta {len(ex.associations):,} registros completos."]
        self.log_text.insert("1.0", "\n".join(log))
        self.run_btn.config(state="normal"); self.export_btn.config(state="normal")
        self.status_var.set("Extracción finalizada. Puedes revisar las tablas y exportar los resultados.")

    def _epanet_preview(self):
        lines = ["; Curvas exportadas desde WaterGEMS", "; Verifique unidades antes de incorporar a un INP.", "", "[CURVES]"]
        curves = [c for c in self.extractor.curves if c.epanet_type and c.conversion_status == "CONVERTIBLE"]
        bycid = {c.curve_id: c for c in curves}
        pts = defaultdict(list)
        for p in self.extractor.points:
            if p.epanet_id and p.epanet_type: pts[p.curve_id].append(p)
        for cid, c in bycid.items():
            lines += ["", f";{c.epanet_type}: {c.curve_name}"]
            for p in sorted(pts[cid], key=lambda x: float(x.x) if x.x is not None else float("inf")):
                lines.append(f"{c.epanet_id:<31} {safe_num(p.x):>15} {safe_num(p.y):>15}")
        if not curves: lines.append("; No hay curvas con conversión directa.")
        lines += ["", "; Nota: [CURVES] define puntos X/Y; la asignación a bombas/GPV/tanques se realiza en sus secciones correspondientes."]
        return "\n".join(lines)

    def _failed(self, message, details):
        self.run_btn.config(state="normal"); self.export_btn.config(state="disabled")
        self.status_var.set("No se pudo completar la extracción.")
        self.log_text.insert("1.0", details)
        messagebox.showerror("Error de extracción", message)

    def export_all(self):
        if not self.extractor: return
        outdir = self.out_var.get().strip()
        if not outdir:
            messagebox.showwarning("Carpeta de salida", "Selecciona una carpeta de salida."); return
        try:
            files = self.extractor.export(outdir)
            zip_path = os.path.join(outdir, "WaterGEMS_Curves_Export.zip")
            with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
                for p in files: z.write(p, arcname=os.path.basename(p))
            self.status_var.set(f"Exportación terminada: {zip_path}")
            messagebox.showinfo("Exportación completada", f"Se generaron 6 archivos y el paquete ZIP:\n{zip_path}")
        except Exception as e:
            messagebox.showerror("Error al exportar", str(e))


def main():
    app = App(); app.mainloop()

if __name__ == "__main__":
    main()
