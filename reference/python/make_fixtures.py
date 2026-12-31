# -*- coding: utf-8 -*-
"""Genera bases SQLite sintéticas con el esquema que consultan los tres extractores
originales y guarda las salidas de referencia (golden files) producidas por ellos.
Uso: python3 reference/python/make_fixtures.py
"""
import importlib.util, json, os, shutil, sqlite3, sys, types
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "src" / "test" / "fixtures"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


# tkinter no es necesario para el motor; se simula para poder importar el módulo de curvas.
for n in ("tkinter", "tkinter.ttk", "tkinter.filedialog", "tkinter.messagebox"):
    m = types.ModuleType(n)
    m.Tk = object
    sys.modules.setdefault(n, m)
tk = sys.modules["tkinter"]
tk.ttk = sys.modules["tkinter.ttk"]; tk.filedialog = sys.modules["tkinter.filedialog"]; tk.messagebox = sys.modules["tkinter.messagebox"]

control = load("wg_control", HERE / "control" / "core.py")
pattern = load("wg_pattern", HERE / "pattern" / "core.py")
curve = load("wg_curve", HERE / "curve" / "watergems_curve_extractor.py")

BASE = """
CREATE TABLE HMISupportElement (SupportElementID INTEGER PRIMARY KEY, SupportElementTypeID INTEGER);
CREATE TABLE HMIModelingElement (ElementID INTEGER PRIMARY KEY, Label TEXT, SmartLabel TEXT, ElementType INTEGER, IsDeleted INTEGER);
CREATE TABLE HMIDomainElement (DomainElementID INTEGER PRIMARY KEY, DomainElementTypeID INTEGER, IsDeleted INTEGER);
"""

CONTROLS = """
CREATE TABLE IdahoControl (SupportElementID INTEGER PRIMARY KEY, IdahoControl_Description TEXT, IdahoControl_ExpandedDescription TEXT, IdahoControl_ControlCondition INTEGER, IdahoControl_ControlAction INTEGER, ControlType INTEGER, IdahoControl_ControlNotes TEXT);
CREATE TABLE IdahoControlCondition (SupportElementID INTEGER PRIMARY KEY, IdahoControlCondition_Description TEXT, IdahoControlCondition_ExpandedDescription TEXT, ConditionType INTEGER);
CREATE TABLE IdahoControlCondition_ConditionType_SimpleConditionType (SupportElementID INTEGER PRIMARY KEY, SimpleConditionType INTEGER, CompareOperator INTEGER);
CREATE TABLE IdahoControlCondition_SimpleConditionType_ClockTimeType (SupportElementID INTEGER PRIMARY KEY, ClockTimeType_ClockTime REAL);
CREATE TABLE IdahoControlCondition_SimpleConditionType_TimeFromStartType (SupportElementID INTEGER PRIMARY KEY, TimeFromStartType_TimeFromStart REAL);
CREATE TABLE IdahoControlCondition_SimpleConditionType_SystemDemandType (SupportElementID INTEGER PRIMARY KEY, SystemDemandType_SystemDemand REAL);
CREATE TABLE IdahoControlCondition_SimpleConditionType_ElementType (SupportElementID INTEGER PRIMARY KEY, ElementType_Element INTEGER, ElementType INTEGER);
CREATE TABLE IdahoControlCondition_ControlConditionCollection (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER, ControlConditionCollection_ControlCondition INTEGER, LogicalOperator INTEGER);
CREATE TABLE IdahoControlCondition_ConditionType_CompositeConditionType (SupportElementID INTEGER PRIMARY KEY);
CREATE TABLE IdahoControlAction (SupportElementID INTEGER PRIMARY KEY, IdahoControlAction_Description TEXT, IdahoControlAction_ExpandedDescription TEXT, ControlActionType INTEGER);
CREATE TABLE IdahoControlAction_ControlActionType_SimpleActionType (SupportElementID INTEGER PRIMARY KEY, SimpleActionType_Element INTEGER, ElementType INTEGER);
CREATE TABLE IdahoControlAction_ControlActionType_CompositeActionType (SupportElementID INTEGER PRIMARY KEY);
CREATE TABLE IdahoControlAction_ActionCollection (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER, ActionCollection_ControlAction INTEGER);
CREATE TABLE IdahoControlAction_PumpAttribute_ActionPumpStatusType (SupportElementID INTEGER PRIMARY KEY, ActionPumpStatus INTEGER);
CREATE TABLE IdahoControlAction_PumpAttribute_ActionPumpSettingType (SupportElementID INTEGER PRIMARY KEY, ActionPumpSettingType_RelativeSpeedFactor REAL);
CREATE TABLE IdahoControlAction_PipeAttribute_ActionPipeStatusType (SupportElementID INTEGER PRIMARY KEY, ActionPipeStatus INTEGER);
CREATE TABLE IdahoControlAction_TCVAttribute_ActionTCVStatusType (SupportElementID INTEGER PRIMARY KEY, TCVStatus INTEGER);
CREATE TABLE IdahoControlAction_FCVAttribute_ActionFCVStatusType (SupportElementID INTEGER PRIMARY KEY, FCVStatus INTEGER);
CREATE TABLE IdahoControl_ControlType_LogicalType (SupportElementID INTEGER PRIMARY KEY, ControlPriority INTEGER, LogicalType_HasPriority INTEGER, LogicalType_HasElse INTEGER, LogicalType_ElseAction INTEGER);
CREATE TABLE IdahoLogicalControlSet_LogicalControlCollection (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER, LogicalControlCollection_IdahoLogicalControlID INTEGER);
"""

PATTERNS = """
CREATE TABLE IdahoPattern (SupportElementID INTEGER PRIMARY KEY, PatternCategory INTEGER, PatternFormat INTEGER, IdahoPattern_PatternStartTime REAL, IdahoPattern_PatternStartingMultiplier REAL, IdahoPattern_PatternStartingRelativeClosure REAL, IdahoPattern_PatternStartingGateOpening REAL);
CREATE TABLE IdahoPattern_PatternCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), PatternCurve_TimeFromStart REAL, PatternCurve_Multiplier REAL);
CREATE TABLE IdahoPattern_ValveRelativeClosureCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), ValveRelativeClosureCurve_TimeFromStart REAL, ValveRelativeClosureCurve_RelativeClosure REAL);
CREATE TABLE IdahoDemandNode_Demand_DemandCollection (ItemID INTEGER PRIMARY KEY, DomainElementID INTEGER, AlternativeID INTEGER, DemandCollection_BaseFlow REAL, DemandCollection_DemandPattern INTEGER REFERENCES HMISupportElement(SupportElementID));
CREATE TABLE StandardPump_Physical_VSPType_PatternBasedType (DomainElementID INTEGER, AlternativeID INTEGER, PatternBasedType_Pattern INTEGER REFERENCES HMISupportElement(SupportElementID));
CREATE TABLE IdahoReservoir_Physical_Data (DomainElementID INTEGER, AlternativeID INTEGER, Physical_HglPattern INTEGER REFERENCES HMISupportElement(SupportElementID));
CREATE TABLE TCV_Physical_Data (DomainElementID INTEGER, AlternativeID INTEGER, Physical_SettingPattern INTEGER, Physical_RelativeClosurePattern INTEGER);
CREATE TABLE PowerMeter_NonEnergyElementsCollection (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER, NonEnergyElementsCollection_EnergyPattern INTEGER);
"""

CURVES = """
CREATE TABLE IdahoPumpDefinition_PumpCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), PumpCurve_Discharge REAL, PumpCurve_Head REAL);
CREATE TABLE IdahoPumpDefinition_DischargeEfficiencyCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), DischargeEfficiencyCurve_Discharge REAL, DischargeEfficiencyCurve_Efficiency REAL);
CREATE TABLE IdahoPumpDefinition_NPSHCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), NPSHCurve_Flow REAL, NPSHCurve_NPSHr REAL);
CREATE TABLE GpvHeadlossCurve_GpvHeadlossFlowCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), GpvHeadlossFlowCurve_GpvFlow REAL, GpvHeadlossFlowCurve_GpvHeadloss REAL);
CREATE TABLE ConventionalTank_Physical_DepthRatioVolumeRatioCurve (ItemID INTEGER PRIMARY KEY, DomainElementID INTEGER, AlternativeID INTEGER, DepthRatioVolumeRatioCurve_DepthRatio REAL, DepthRatioVolumeRatioCurve_VolumeRatio REAL);
CREATE TABLE TimeSeries (SupportElementID INTEGER PRIMARY KEY, TimeSeries_DomainElementID INTEGER);
CREATE TABLE TimeSeries_DataTimeSeries (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), DataTimeSeries_TimeFromStart REAL, DataTimeSeries_Data REAL);
CREATE TABLE Custom_WearCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), WearCurve_Notes TEXT, WearCurve_Time REAL, WearCurve_Efficiency REAL);
CREATE TABLE Odd_LabelCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER, LabelCurve_Name TEXT);
CREATE TABLE StandardPump_Physical_Data (DomainElementID INTEGER, AlternativeID INTEGER, Physical_PumpDefinition INTEGER REFERENCES HMISupportElement(SupportElementID));
CREATE TABLE GPV_Physical_Data (DomainElementID INTEGER, AlternativeID INTEGER, Physical_HeadlossCurve INTEGER REFERENCES HMISupportElement(SupportElementID));
CREATE TABLE Wear_Assignment (DomainElementID INTEGER, Wear_Curve INTEGER REFERENCES HMISupportElement(SupportElementID));
"""


def element(c, eid, label, typ=None, smart=None, etype=None, domain=True):
    c.execute("INSERT INTO HMIModelingElement VALUES (?,?,?,?,0)", (eid, label, smart, etype if etype is not None else typ))
    if domain and typ is not None:
        c.execute("INSERT INTO HMIDomainElement VALUES (?,?,0)", (eid, typ))


def support(c, sid, label=None, smart=None, typ=None):
    c.execute("INSERT INTO HMISupportElement VALUES (?,?)", (sid, typ))
    c.execute("INSERT INTO HMIModelingElement VALUES (?,?,?,?,0)", (sid, label, smart, typ))


def build_a(path):
    con = sqlite3.connect(path); c = con.cursor()
    c.executescript(BASE + CONTROLS + PATTERNS + CURVES)
    # --- red
    for i in range(1, 41): element(c, 100 + i, f"J-{i}", 55)
    element(c, 201, "R-1", 56); element(c, 202, "Embalse Norte", 56)
    element(c, 301, "PMP-1", 68); element(c, 302, "PMP 2 Estación Elevadora Principal Sector Norte", 68)
    element(c, 303, "PMP-1", 68)  # etiqueta duplicada
    element(c, 304, None, 68, smart="PMP-Smart")
    for i in range(1, 31): element(c, 400 + i, f"P-{i}", 69)
    element(c, 501, "TCV-1", 61); element(c, 502, "Válvula Ñandú #2", 61); element(c, 503, "GPV-1", 61)
    element(c, 601, "T-1", 52); element(c, 602, "T-2", 52)
    element(c, 701, "FCV-9", 64)
    # --- patrones
    def pat(pid, label, cat, start, pts, table="IdahoPattern_PatternCurve", epoch=946684800.0, fmt=0):
        support(c, pid, label, typ=900)
        c.execute("INSERT INTO IdahoPattern VALUES (?,?,?,?,?,?,?)", (pid, cat, fmt, epoch, start, 0.0 if cat == 8 else None, None))
        for t, v in pts:
            c.execute(f"INSERT INTO {table} (SupportElementID,{table.split('_',1)[1]}_TimeFromStart,{table.split('_',1)[1]}_{'Multiplier' if 'PatternCurve' in table else 'RelativeClosure'}) VALUES (?,?,?)", (pid, t, v))
    daily = [0.62, 0.55, 0.5, 0.52, 0.68, 0.95, 1.31, 1.48, 1.36, 1.22, 1.15, 1.1, 1.18, 1.12, 1.05, 1.0, 1.08, 1.25, 1.42, 1.33, 1.12, 0.94, 0.8, 0.7]
    pat(1001, "Residencial", 0, 0.7, [((i + 1) * 3600.0, daily[i]) for i in range(24)])
    pat(1002, "Comercial Centro", 0, 1.0, [((i + 1) * 3600.0, 1.0 + 0.125 * ((i % 4) - 1.5)) for i in range(23)] + [(86400.0, 1.0)])
    pat(1003, "Residencial", 0, 0.8, [(i * 3600.0, 0.8 + i * 0.0333333333) for i in range(12)])  # incluye t=0, etiqueta duplicada
    pat(1004, "Nivel Embalse", 2, 1.0, [((i + 1) * 3600.0, 1.0 - 0.01 * i) for i in range(6)])
    pat(1005, "Velocidad VSP", 3, 0.85, [(3600.0, 0.9), (7200.0, 1.0), (10800.0, 0.95)])
    pat(1006, "Ajuste PRV", 7, 1.0, [(3600.0, 1.2)])
    pat(1007, "Cierre TCV", 8, 0.0, [(60.0, 0.25), (120.0, 0.5), (180.0, 1.0)], table="IdahoPattern_ValveRelativeClosureCurve")
    pat(1008, "Irregular", 0, 1.0, [(3600.0, 1.1), (9000.0, 1.2), (10800.0, 0.9)])
    pat(1009, "Sin puntos", 0, 1.0, [])
    pat(1010, None, 0, None, [(3600.0, 1.5), (7200.0, 0.5)], epoch=None)
    pat(1011, "Patrón con espacios y símbolos (%) muy largo para EPANET 2.2", 5, 1.0, [(3600.0, 2.0), (7200.0, 1e-07)])
    for i in range(1, 41):
        c.execute("INSERT INTO IdahoDemandNode_Demand_DemandCollection (DomainElementID,AlternativeID,DemandCollection_BaseFlow,DemandCollection_DemandPattern) VALUES (?,?,?,?)", (100 + i, 8, 1.5 * i, 1001 if i % 3 else 1002))
    c.execute("INSERT INTO IdahoDemandNode_Demand_DemandCollection (DomainElementID,AlternativeID,DemandCollection_BaseFlow,DemandCollection_DemandPattern) VALUES (101,8,2.0,1001)")  # duplicado
    c.execute("INSERT INTO IdahoDemandNode_Demand_DemandCollection (DomainElementID,AlternativeID,DemandCollection_BaseFlow,DemandCollection_DemandPattern) VALUES (102,9,2.0,NULL)")
    c.execute("INSERT INTO IdahoDemandNode_Demand_DemandCollection (DomainElementID,AlternativeID,DemandCollection_BaseFlow,DemandCollection_DemandPattern) VALUES (103,9,2.0,9999)")  # referencia colgante
    c.execute("INSERT INTO IdahoDemandNode_Demand_DemandCollection (DomainElementID,AlternativeID,DemandCollection_BaseFlow,DemandCollection_DemandPattern) VALUES (8888,9,2.0,1003)")  # elemento sin etiqueta
    c.execute("INSERT INTO StandardPump_Physical_VSPType_PatternBasedType VALUES (302,12,1005)")
    c.execute("INSERT INTO IdahoReservoir_Physical_Data VALUES (202,12,1004)")
    c.execute("INSERT INTO IdahoReservoir_Physical_Data VALUES (201,12,NULL)")
    c.execute("INSERT INTO TCV_Physical_Data VALUES (501,12,1006,1007)")
    c.execute("INSERT INTO PowerMeter_NonEnergyElementsCollection (SupportElementID,NonEnergyElementsCollection_EnergyPattern) VALUES (1500,1002)")
    # --- curvas
    support(c, 2001, "Bomba 50HP", typ=910); support(c, 2002, None, smart="Def-Smart", typ=910); support(c, 2003, "GPV Curve", typ=911)
    support(c, 2004, "Serie Nivel", typ=912); support(c, 2005, "Desgaste", typ=913); support(c, 2006, "Bomba PumpCurve", typ=910)
    c.execute("INSERT INTO HMISupportElement VALUES (2007, 910)")  # sin etiqueta
    for sid, k in ((2001, 1.0), (2002, 1.5), (2006, 0.75)):
        for q, h in ((0.0, 60.0), (25.5, 52.25), (50.0, 38.0), (75.0, 15.123456789012345)):
            c.execute("INSERT INTO IdahoPumpDefinition_PumpCurve (SupportElementID,PumpCurve_Discharge,PumpCurve_Head) VALUES (?,?,?)", (sid, q * k, h * k))
    c.execute("INSERT INTO IdahoPumpDefinition_PumpCurve (SupportElementID,PumpCurve_Discharge,PumpCurve_Head) VALUES (2007, 10.0, 20.0)")  # un solo punto
    for q, e in ((50.0, 70.0), (0.0, 0.0), (25.0, 55.5), (75.0, 62.0)):  # desordenada
        c.execute("INSERT INTO IdahoPumpDefinition_DischargeEfficiencyCurve (SupportElementID,DischargeEfficiencyCurve_Discharge,DischargeEfficiencyCurve_Efficiency) VALUES (2001,?,?)", (q, e))
    for q, n in ((0.0, 2.0), (50.0, 3.5)):
        c.execute("INSERT INTO IdahoPumpDefinition_NPSHCurve (SupportElementID,NPSHCurve_Flow,NPSHCurve_NPSHr) VALUES (2001,?,?)", (q, n))
    for q, h in ((0.0, 0.0), (10.0, 0.5), (20.0, 2.0), (1234567.891, 0.000012345)):
        c.execute("INSERT INTO GpvHeadlossCurve_GpvHeadlossFlowCurve (SupportElementID,GpvHeadlossFlowCurve_GpvFlow,GpvHeadlossFlowCurve_GpvHeadloss) VALUES (2003,?,?)", (q, h))
    for alt in (12, 13):
        for d, v in ((0.0, 0.0), (0.5, 0.4), (1.0, 1.0)):
            c.execute("INSERT INTO ConventionalTank_Physical_DepthRatioVolumeRatioCurve (DomainElementID,AlternativeID,DepthRatioVolumeRatioCurve_DepthRatio,DepthRatioVolumeRatioCurve_VolumeRatio) VALUES (601,?,?,?)", (alt, d, v))
    for d, v in ((0.0, 0.0), (1.0, 1.0)):
        c.execute("INSERT INTO ConventionalTank_Physical_DepthRatioVolumeRatioCurve (DomainElementID,AlternativeID,DepthRatioVolumeRatioCurve_DepthRatio,DepthRatioVolumeRatioCurve_VolumeRatio) VALUES (602,NULL,?,?)", (d, v))
    c.execute("INSERT INTO TimeSeries VALUES (2004, 601)")
    for t, v in ((0.0, 3.0), (3600.0, 3.2), (7200.0, None)):
        c.execute("INSERT INTO TimeSeries_DataTimeSeries (SupportElementID,DataTimeSeries_TimeFromStart,DataTimeSeries_Data) VALUES (2004,?,?)", (t, v))
    for t, v in ((0.0, 80.0), (1000.0, 76.0)):
        c.execute("INSERT INTO Custom_WearCurve (SupportElementID,WearCurve_Notes,WearCurve_Time,WearCurve_Efficiency) VALUES (2005,'n',?,?)", (t, v))
    c.execute("INSERT INTO Odd_LabelCurve (SupportElementID,LabelCurve_Name) VALUES (2005,'x')")
    c.execute("INSERT INTO StandardPump_Physical_Data VALUES (301,12,2001)"); c.execute("INSERT INTO StandardPump_Physical_Data VALUES (302,12,2001)")
    c.execute("INSERT INTO StandardPump_Physical_Data VALUES (303,12,2002)"); c.execute("INSERT INTO StandardPump_Physical_Data VALUES (301,13,2001)")
    c.execute("INSERT INTO GPV_Physical_Data VALUES (503,12,2003)"); c.execute("INSERT INTO Wear_Assignment VALUES (304,2005)")
    # --- controles
    def cond_simple(cid, desc, stype, op, clock=None, tfs=None, demand=None, elem=None):
        c.execute("INSERT INTO IdahoControlCondition VALUES (?,?,?,0)", (cid, desc, desc))
        c.execute("INSERT INTO IdahoControlCondition_ConditionType_SimpleConditionType VALUES (?,?,?)", (cid, stype, op))
        c.execute("INSERT INTO IdahoControlCondition_SimpleConditionType_ClockTimeType VALUES (?,?)", (cid, clock if clock is not None else 0.0))  # fila por defecto
        if tfs is not None: c.execute("INSERT INTO IdahoControlCondition_SimpleConditionType_TimeFromStartType VALUES (?,?)", (cid, tfs))
        if demand is not None: c.execute("INSERT INTO IdahoControlCondition_SimpleConditionType_SystemDemandType VALUES (?,?)", (cid, demand))
        if elem is not None: c.execute("INSERT INTO IdahoControlCondition_SimpleConditionType_ElementType VALUES (?,?,?)", (cid, elem, 4))
    def act_simple(aid, desc, elem, pump=None, pipe=None, tcv=None, speed=None, fcv=None):
        c.execute("INSERT INTO IdahoControlAction VALUES (?,?,?,0)", (aid, desc, desc))
        c.execute("INSERT INTO IdahoControlAction_ControlActionType_SimpleActionType VALUES (?,?,?)", (aid, elem, 1))
        if pump is not None: c.execute("INSERT INTO IdahoControlAction_PumpAttribute_ActionPumpStatusType VALUES (?,?)", (aid, pump))
        if pipe is not None: c.execute("INSERT INTO IdahoControlAction_PipeAttribute_ActionPipeStatusType VALUES (?,?)", (aid, pipe))
        if tcv is not None: c.execute("INSERT INTO IdahoControlAction_TCVAttribute_ActionTCVStatusType VALUES (?,?)", (aid, tcv))
        if speed is not None: c.execute("INSERT INTO IdahoControlAction_PumpAttribute_ActionPumpSettingType VALUES (?,?)", (aid, speed))
        if fcv is not None: c.execute("INSERT INTO IdahoControlAction_FCVAttribute_ActionFCVStatusType VALUES (?,?)", (aid, fcv))
    def ctrl(cid, cond, act, desc="", notes=None, label=None, else_action=None):
        support(c, cid, label, typ=920)
        c.execute("INSERT INTO IdahoControl VALUES (?,?,?,?,?,1,?)", (cid, desc, desc, cond, act, notes))
        c.execute("INSERT INTO IdahoControl_ControlType_LogicalType VALUES (?,?,?,?,?)", (cid, 3, 1, 1 if else_action else 0, else_action))
    cond_simple(3101, "Clock time = 6:00 AM", 2, 0, clock=21600.0)
    cond_simple(3102, "Clock time = 10:30 PM", 2, 0, clock=81000.0)
    cond_simple(3103, "Time from start = 2.5 hours", 3, 0, tfs=9000.0)
    cond_simple(3104, "Time from start >= 12 hours", 3, 2, tfs=43200.0)
    cond_simple(3105, "T-1 Hydraulic Grade < 12.5 m", 0, 4, elem=601)
    cond_simple(3106, "System demand > 100 L/s", 1, 1, demand=100.0)
    c.execute("INSERT INTO IdahoControlCondition VALUES (3107,'(T-1 level AND clock)','(T-1 Hydraulic Grade < 12.5 m AND Clock time = 6:00 AM)',1)")
    c.execute("INSERT INTO IdahoControlCondition_ConditionType_CompositeConditionType VALUES (3107)")
    c.execute("INSERT INTO IdahoControlCondition_ControlConditionCollection (SupportElementID,ControlConditionCollection_ControlCondition,LogicalOperator) VALUES (3107,3105,0)")
    c.execute("INSERT INTO IdahoControlCondition_ControlConditionCollection (SupportElementID,ControlConditionCollection_ControlCondition,LogicalOperator) VALUES (3107,3101,0)")
    cond_simple(3108, "Time from start = 24 hours", 3, 0, tfs=86400.0)
    act_simple(3201, "PMP-1 Pump Status = On", 301, pump=0)
    act_simple(3202, "PMP 2 Pump Status = Off", 302, pump=1)
    act_simple(3203, "P-5 Pipe Status = Closed", 405, pipe=1)
    act_simple(3204, "TCV-1 Status = Closed", 501, tcv=0)
    act_simple(3205, "Válvula Status = Inactive", 502, tcv=1)
    act_simple(3206, "PMP-1 (dup) Relative Speed = 0.85", 303, speed=0.85)
    act_simple(3207, "FCV-9 status", 701, fcv=2)
    c.execute("INSERT INTO IdahoControlAction VALUES (3208,'PMP-1 On + P-5 Closed','PMP-1 On + P-5 Closed',1)")
    c.execute("INSERT INTO IdahoControlAction_ControlActionType_CompositeActionType VALUES (3208)")
    c.execute("INSERT INTO IdahoControlAction_ActionCollection (SupportElementID,ActionCollection_ControlAction) VALUES (3208,3201)")
    c.execute("INSERT INTO IdahoControlAction_ActionCollection (SupportElementID,ActionCollection_ControlAction) VALUES (3208,3203)")
    act_simple(3209, "PMP-1 (dup) Pump Status = On", 303, pump=0)
    c.execute("INSERT INTO IdahoControlAction VALUES (3210,'Sin elemento','Sin elemento',0)")
    c.execute("INSERT INTO IdahoControlAction_ControlActionType_SimpleActionType VALUES (3210,NULL,1)")
    ctrl(3001, 3101, 3201, "IF Clock time = 6:00 AM THEN PMP-1 Pump Status = On", label="LC-1")
    ctrl(3002, 3102, 3202, "IF Clock time = 10:30 PM THEN PMP 2 Pump Status = Off", notes="Turno nocturno; revisar", label="LC-2")
    ctrl(3003, 3103, 3203, "IF Time from start = 2.5 hours THEN P-5 Pipe Status = Closed")
    ctrl(3004, 3104, 3201, "IF Time from start >= 12 hours THEN PMP-1 On")
    ctrl(3005, 3105, 3202, "IF T-1 Hydraulic Grade < 12.5 m THEN PMP 2 Off", else_action=3201)
    ctrl(3006, 3106, 3204, "")
    ctrl(3007, 3107, 3208, "<None>")
    ctrl(3008, 3108, 3204, "IF Time from start = 24 hours THEN TCV-1 Closed")
    ctrl(3009, 3103, 3205, "0")
    ctrl(3010, 3101, 3206, "IF Clock THEN speed 0.85")
    ctrl(3011, 3101, 3207, "FCV rule")
    ctrl(3012, 3108, 3209, "IF 24h THEN PMP-1 dup On")
    ctrl(3013, 3101, 3210, "Acción sin elemento")
    ctrl(3014, 7777, 8888, "Referencias rotas")
    ctrl(3015, None, None, "")
    c.execute("INSERT INTO IdahoLogicalControlSet_LogicalControlCollection (SupportElementID,LogicalControlCollection_IdahoLogicalControlID) VALUES (3900,3001)")
    c.execute("INSERT INTO IdahoLogicalControlSet_LogicalControlCollection (SupportElementID,LogicalControlCollection_IdahoLogicalControlID) VALUES (3901,3001)")
    c.execute("INSERT INTO IdahoLogicalControlSet_LogicalControlCollection (SupportElementID,LogicalControlCollection_IdahoLogicalControlID) VALUES (3900,3005)")
    con.commit(); con.close()


def build_b(path):
    """Variante: intervalos de patrón distintos, tablas opcionales ausentes, sin curvas EPANET."""
    con = sqlite3.connect(path); c = con.cursor()
    c.executescript(BASE)
    c.executescript("""
CREATE TABLE IdahoControl (SupportElementID INTEGER PRIMARY KEY, IdahoControl_Description TEXT, IdahoControl_ExpandedDescription TEXT, IdahoControl_ControlCondition INTEGER, IdahoControl_ControlAction INTEGER, ControlType INTEGER, IdahoControl_ControlNotes TEXT);
CREATE TABLE IdahoPattern (SupportElementID INTEGER PRIMARY KEY, PatternCategory INTEGER, PatternFormat INTEGER, IdahoPattern_PatternStartTime REAL, IdahoPattern_PatternStartingMultiplier REAL);
CREATE TABLE IdahoPattern_PatternCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), PatternCurve_TimeFromStart REAL, PatternCurve_Multiplier REAL);
CREATE TABLE CustomerNode_Demand_Data (DomainElementID INTEGER, Demand_DemandPattern INTEGER, Demand_UnitDemandPatternID INTEGER);
""")
    element(c, 11, "J-1", 55); element(c, 12, "CN-1", 73); element(c, 13, "X-1", 99)
    for pid, label, step in ((21, "Horario", 3600.0), (22, "Cada 2 h", 7200.0), (23, "Semanal", 3600.0)):
        support(c, pid, label, typ=900)
        c.execute("INSERT INTO IdahoPattern VALUES (?,0,0,?,1.0)", (pid, 946684800.5))
        n = 168 if pid == 23 else 4
        for i in range(n):
            c.execute("INSERT INTO IdahoPattern_PatternCurve (SupportElementID,PatternCurve_TimeFromStart,PatternCurve_Multiplier) VALUES (?,?,?)", (pid, (i + 1) * step, 1.0 if i == n - 1 else 1.0 + (i % 5) * 0.1))
    c.execute("INSERT INTO CustomerNode_Demand_Data VALUES (12,21,22)")
    c.execute("INSERT INTO CustomerNode_Demand_Data VALUES (13,23,NULL)")
    con.commit(); con.close()


def build_c(path):
    """Variante: patrones de válvulas de presión y de nodos de cliente."""
    con = sqlite3.connect(path); c = con.cursor()
    c.executescript(BASE + CONTROLS)
    c.executescript("""
CREATE TABLE IdahoPattern (SupportElementID INTEGER PRIMARY KEY, PatternCategory INTEGER, PatternFormat INTEGER, IdahoPattern_PatternStartTime REAL, IdahoPattern_PatternStartingMultiplier REAL);
CREATE TABLE IdahoPattern_PatternCurve (ItemID INTEGER PRIMARY KEY, SupportElementID INTEGER REFERENCES HMISupportElement(SupportElementID), PatternCurve_TimeFromStart REAL, PatternCurve_Multiplier REAL);
CREATE TABLE CustomerNode_Demand_Data (DomainElementID INTEGER, AlternativeID INTEGER, Demand_DemandPattern INTEGER REFERENCES HMISupportElement(SupportElementID));
CREATE TABLE IdahoDemandNode_Demand_DemandCollection (ItemID INTEGER PRIMARY KEY, DomainElementID INTEGER, AlternativeID INTEGER, DemandCollection_DemandPattern INTEGER REFERENCES HMISupportElement(SupportElementID));
CREATE TABLE PressureValve_Physical_Data (DomainElementID INTEGER, AlternativeID INTEGER, Physical_SettingPattern INTEGER REFERENCES HMISupportElement(SupportElementID));
CREATE TABLE PressureValve_InitialSettings_Data (DomainElementID INTEGER, AlternativeID INTEGER, InitialSettings_PressureSetting REAL);
""")
    element(c, 11, "J-1", 55); element(c, 12, "CN-1", 73); element(c, 13, "CN-2", 73); element(c, 14, "PMP-1", 68)
    for eid in (31, 32, 33): element(c, eid, f"PRV-{eid - 30}", 64)
    c.execute("UPDATE HMIDomainElement SET IsDeleted=1 WHERE DomainElementID=33")
    # 21: ciclo diario; 22: 3 h, sin repetición; 23: solo clientes; 24: clientes y nodos
    for pid, label, cat, pts in ((21, "PRV noche", 7, ((21600, 1.2), (43200, 1.2), (79200, 0.8), (86400, 0.8))), (22, "PRV corta", 7, ((5400, 0.5), (10800, 1.5))),
                                 (23, "Clientes", 0, ((3600, 1.1), (7200, 0.9))), (24, "Mixto", 0, ((3600, 1.3), (7200, 0.7)))):
        support(c, pid, label, typ=900)
        c.execute("INSERT INTO IdahoPattern VALUES (?,?,0,946684800.0,?)", (pid, cat, 0.8 if pid == 21 else 1.0))
        for t, v in pts:
            c.execute("INSERT INTO IdahoPattern_PatternCurve (SupportElementID,PatternCurve_TimeFromStart,PatternCurve_Multiplier) VALUES (?,?,?)", (pid, float(t), v))
    c.executemany("INSERT INTO CustomerNode_Demand_Data VALUES (?,?,?)", ((12, 5, 23), (13, 5, 24)))
    c.execute("INSERT INTO IdahoDemandNode_Demand_DemandCollection VALUES (1,11,5,24)")
    c.executemany("INSERT INTO PressureValve_Physical_Data VALUES (?,?,?)", ((31, 5, 21), (31, 6, 22), (32, 5, 22), (33, 5, 21)))
    c.execute("INSERT INTO PressureValve_InitialSettings_Data VALUES (31,5,350.0)")
    support(c, 41, "LC-1", typ=920)
    c.execute("INSERT INTO IdahoControl VALUES (41,'PMP-1 On','PMP-1 On',42,43,1,NULL)")
    c.execute("INSERT INTO IdahoControlCondition VALUES (42,'Clock time = 6:00 AM','Clock time = 6:00 AM',0)")
    c.execute("INSERT INTO IdahoControlCondition_ConditionType_SimpleConditionType VALUES (42,2,0)")
    c.execute("INSERT INTO IdahoControlCondition_SimpleConditionType_ClockTimeType VALUES (42,21600.0)")
    c.execute("INSERT INTO IdahoControlAction VALUES (43,'PMP-1 On','PMP-1 On',0)")
    c.execute("INSERT INTO IdahoControlAction_ControlActionType_SimpleActionType VALUES (43,14,1)")
    c.execute("INSERT INTO IdahoControlAction_PumpAttribute_ActionPumpStatusType VALUES (43,0)")
    con.commit(); con.close()


def golden(db, out):
    if out.exists(): shutil.rmtree(out)
    out.mkdir(parents=True)
    # Controles
    r = control.WaterGEMSReader(db)
    try:
        r.open(); s = r.load(); d = out / "controles"; d.mkdir()
        r.export_controls_txt(d / "CONTROLES_WATERGEMS.txt"); r.export_controls_csv(d / "CONTROLES_WATERGEMS.csv")
        r.export_associations_csv(d / "ASOCIACION_ELEMENTOS_CONTROLES.csv"); r.export_epanet_txt(d / "CONTROLES_EPANET_2.2.txt")
        r.export_json(d / "EXTRACCION_COMPLETA.json"); (d / "summary.json").write_text(json.dumps(s))
    except ValueError as e:
        (out / "controles_error.txt").write_text(str(e), encoding="utf-8")
    finally:
        r.close()
    # Patrones
    p = pattern.WaterGEMSPatternReader(db)
    try:
        p.open(); s = p.load(); d = out / "patrones"; d.mkdir()
        p.export_patterns_csv(d / "PATRONES_WATERGEMS.csv"); p.export_values_detail_csv(d / "VALORES_PATRONES_DETALLE.csv")
        p.export_associations_csv(d / "ASOCIACION_PATRONES_ELEMENTOS.csv"); p.export_epanet_txt(d / "PATRONES_EPANET_2.2.txt")
        p.export_json(d / "EXTRACCION_PATRONES_COMPLETA.json"); (d / "summary.json").write_text(json.dumps(s))
    except ValueError as e:
        (out / "patrones_error.txt").write_text(str(e), encoding="utf-8")
    finally:
        p.close()
    # Curvas
    try:
        ex = curve.WaterGEMSCurveExtractor(str(db)); ex.extract(); d = out / "curvas"
        ex.export(str(d)); (d / "summary.json").write_text(json.dumps(ex.summary(), ensure_ascii=False), encoding="utf-8")
    except ValueError as e:
        (out / "curvas_error.txt").write_text(str(e), encoding="utf-8")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, builder in (("modelo_a.wtg.sqlite", build_a), ("modelo_b.wtg.sqlite", build_b), ("modelo_c.wtg.sqlite", build_c)):
        db = OUT / name
        if db.exists(): db.unlink()
        builder(db)
        golden(db, OUT / "expected" / name.split(".")[0])
        print("ok", name, db.stat().st_size)
