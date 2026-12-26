# -*- coding: utf-8 -*-
"""Motor local para bases SQLite de WaterGEMS. Solo lectura."""
from __future__ import annotations
import csv, datetime as dt, json, os, re, shutil, sqlite3, zipfile
from pathlib import Path
from urllib.parse import quote

VERSION = "1.0.0"
ACTION_TABLES = [
 "IdahoControlAction_ElementType_ControlActionPumpType","IdahoControlAction_ElementType_ControlActionPipeType",
 "IdahoControlAction_ElementType_ControlActionPressureValveType","IdahoControlAction_ElementType_ControlActionFCVType",
 "IdahoControlAction_ElementType_ControlActionTCVType","IdahoControlAction_ElementType_ControlActionGPVType",
 "IdahoControlAction_PumpAttribute_ActionPumpStatusType","IdahoControlAction_PumpAttribute_ActionPumpSettingType",
 "IdahoControlAction_PumpAttribute_ActionPumpHeadSettingType","IdahoControlAction_PumpAttribute_ActionPumpPressureSettingType",
 "IdahoControlAction_PipeAttribute_ActionPipeStatusType","IdahoControlAction_TCVAttribute_ActionTCVStatusType",
 "IdahoControlAction_TCVAttribute_ActionTCVSettingType","IdahoControlAction_PRVAttribute_ActionPressureValveStatusType",
 "IdahoControlAction_PRVAttribute_ActionPressureValveSettingType","IdahoControlAction_FCVAttribute_ActionFCVStatusType",
 "IdahoControlAction_FCVAttribute_ActionFCVSettingType","IdahoControlAction_GPVAttribute_ActionGPVStatusType"]
TYPE_NAMES = {61:"Válvula",68:"Bomba",69:"Tubería"}
OPERATORS = {0:"=",1:">",2:">=",3:"compuesto",4:"<="}


def number(value):
    n=float(value)
    return str(int(round(n))) if abs(n-round(n))<1e-10 else f"{n:.8f}".rstrip("0").rstrip(".")


def safe_epanet_id(value, fallback="ELEMENTO"):
    s=re.sub(r"\s+","_",str(value or "").strip())
    s=re.sub(r"[^A-Za-z0-9_.-]","_",s).strip("_.-") or fallback
    return s[:31]


class WaterGEMSReader:
    def __init__(self,path):
        self.path=str(Path(path).resolve()); self.name=Path(path).name; self.conn=None
        self.tables=set(); self.cache={}; self.elements={}; self.conditions={}; self.actions={}
        self.controls=[]; self.associations=[]

    def open(self):
        uri="file:"+quote(Path(self.path).as_posix(),safe="/:\\")+"?mode=ro"
        self.conn=sqlite3.connect(uri,uri=True,timeout=60,check_same_thread=False)
        self.conn.row_factory=sqlite3.Row
        self.conn.execute("PRAGMA query_only=ON")
        self.conn.execute("PRAGMA busy_timeout=60000")
        self.tables={r[0] for r in self.conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "IdahoControl" not in self.tables: raise ValueError("No se encontró IdahoControl. Selecciona la base SQLite del modelo WaterGEMS (.wtg.sqlite).")
        if "HMIModelingElement" not in self.tables: raise ValueError("No se encontró HMIModelingElement; no se pueden resolver los ID visibles de la red.")

    def close(self):
        if self.conn: self.conn.close(); self.conn=None

    def one(self,table,key,value):
        ck=(table,key,value)
        if ck in self.cache: return self.cache[ck]
        if table not in self.tables or value is None: self.cache[ck]=None; return None
        row=self.conn.execute(f'SELECT * FROM "{table}" WHERE "{key}"=? LIMIT 1',(value,)).fetchone()
        self.cache[ck]=dict(row) if row else None
        return self.cache[ck]

    def many(self,table,key,value):
        ck=("many",table,key,value)
        if ck in self.cache: return self.cache[ck]
        if table not in self.tables or value is None: self.cache[ck]=[]; return []
        rows=self.conn.execute(f'SELECT * FROM "{table}" WHERE "{key}"=? ORDER BY rowid',(value,)).fetchall()
        self.cache[ck]=[dict(r) for r in rows]
        return self.cache[ck]

    def element(self,eid):
        if eid is None: return None
        if eid not in self.elements:
            model=self.one("HMIModelingElement","ElementID",eid) or {}
            domain=self.one("HMIDomainElement","DomainElementID",eid) or {}
            typ=domain.get("DomainElementTypeID")
            self.elements[eid]={"element_id":eid,"label":model.get("Label") or model.get("SmartLabel") or f"ID_{eid}",
                "smart_label":model.get("SmartLabel") or "","element_type":typ,
                "element_type_name":TYPE_NAMES.get(typ,"Elemento de red"),"deleted":domain.get("IsDeleted",model.get("IsDeleted"))}
        return self.elements[eid]

    def condition(self,cid,depth=0):
        if cid is None or depth>12: return None
        if cid in self.conditions: return self.conditions[cid]
        m=self.one("IdahoControlCondition","SupportElementID",cid)
        if not m: return {"id":cid,"kind":"missing","description":"Condición no encontrada","children":[]}
        out={"id":cid,"kind":"simple","description":(m.get("IdahoControlCondition_ExpandedDescription") or m.get("IdahoControlCondition_Description") or "").strip(),"condition_type":m.get("ConditionType"),"children":[]}
        self.conditions[cid]=out
        s=self.one("IdahoControlCondition_ConditionType_SimpleConditionType","SupportElementID",cid) or {}
        out["simple_type"]=s.get("SimpleConditionType"); out["operator_code"]=s.get("CompareOperator")
        out["operator"]=OPERATORS.get(s.get("CompareOperator"),str(s.get("CompareOperator","?")))
        clock=self.one("IdahoControlCondition_SimpleConditionType_ClockTimeType","SupportElementID",cid) or {}
        tfs=self.one("IdahoControlCondition_SimpleConditionType_TimeFromStartType","SupportElementID",cid) or {}
        sysd=self.one("IdahoControlCondition_SimpleConditionType_SystemDemandType","SupportElementID",cid) or {}
        edata=self.one("IdahoControlCondition_SimpleConditionType_ElementType","SupportElementID",cid) or {}
        desc_norm=out["description"].casefold()
        # WaterGEMS creates default rows in the clock-time table even for other
        # condition types. Select the actual table from the condition enum and
        # confirm the stored description so defaults are not mistaken for times.
        if out["simple_type"]==3 and tfs.get("TimeFromStartType_TimeFromStart") is not None and "time from start" in desc_norm:
            out["value_kind"]="time_from_start"; out["value"]=tfs["TimeFromStartType_TimeFromStart"]; out["hours"]=float(out["value"])/3600
        elif out["simple_type"]==2 and clock.get("ClockTimeType_ClockTime") is not None and "clock time" in desc_norm:
            out["value_kind"]="clock_time"; out["value"]=clock["ClockTimeType_ClockTime"]
            try: out["clock_text"]=dt.datetime.fromtimestamp(float(out["value"]),dt.timezone.utc).strftime("%I:%M %p").lstrip("0")
            except Exception: out["clock_text"]=""
        elif sysd.get("SystemDemandType_SystemDemand") is not None:
            out["value_kind"]="system_demand"; out["value"]=sysd["SystemDemandType_SystemDemand"]
        if edata:
            out["element_id"]=edata.get("ElementType_Element"); out["element"]=self.element(out["element_id"])
            out["element_values"]={k:v for k,v in edata.items() if k not in ("SupportElementID","ElementType_Element")}
        children=self.many("IdahoControlCondition_ControlConditionCollection","SupportElementID",cid)
        composite=self.one("IdahoControlCondition_ConditionType_CompositeConditionType","SupportElementID",cid)
        if composite or children:
            out["kind"]="composite"
            for r in children:
                childid=r.get("ControlConditionCollection_ControlCondition")
                out["children"].append({"logical_operator":r.get("LogicalOperator"),"condition":self.condition(childid,depth+1)})
        return out

    def action(self,aid,depth=0):
        if aid is None or depth>12: return None
        if aid in self.actions: return self.actions[aid]
        m=self.one("IdahoControlAction","SupportElementID",aid)
        if not m: return {"id":aid,"kind":"missing","description":"Acción no encontrada","children":[]}
        out={"id":aid,"kind":"simple","description":(m.get("IdahoControlAction_ExpandedDescription") or m.get("IdahoControlAction_Description") or "").strip(),"action_type":m.get("ControlActionType"),"children":[]}
        self.actions[aid]=out
        s=self.one("IdahoControlAction_ControlActionType_SimpleActionType","SupportElementID",aid) or {}
        out["element_id"]=s.get("SimpleActionType_Element"); out["action_element_type"]=s.get("ElementType"); out["element"]=self.element(out["element_id"])
        for table in ACTION_TABLES:
            d=self.one(table,"SupportElementID",aid)
            if d: out.update({k:v for k,v in d.items() if k!="SupportElementID"})
        if out.get("ActionPumpStatus") is not None:
            raw=out["ActionPumpStatus"]; out["status_text"]="ON" if raw==0 else "OFF" if raw==1 else f"Código {raw}"; out["action_attribute"]="Pump Status"
        elif out.get("ActionPipeStatus") is not None:
            raw=out["ActionPipeStatus"]; out["status_text"]="OPEN" if raw==0 else "CLOSED" if raw==1 else f"Código {raw}"; out["action_attribute"]="Pipe Status"
        elif out.get("TCVStatus") is not None:
            raw=out["TCVStatus"]; out["status_text"]="CLOSED" if raw==0 else "INACTIVE" if raw==1 else f"Código {raw}"; out["action_attribute"]="TCV Status"
        elif out.get("ActionPressureValveStatus") is not None:
            out["status_text"]=f"Código {out['ActionPressureValveStatus']}"; out["action_attribute"]="Pressure valve status"
        elif out.get("FCVStatus") is not None:
            out["status_text"]=f"Código {out['FCVStatus']}"; out["action_attribute"]="FCV Status"
        elif out.get("GPVStatus") is not None:
            out["status_text"]=f"Código {out['GPVStatus']}"; out["action_attribute"]="GPV Status"
        children=self.many("IdahoControlAction_ActionCollection","SupportElementID",aid)
        composite=self.one("IdahoControlAction_ControlActionType_CompositeActionType","SupportElementID",aid)
        if composite or children:
            out["kind"]="composite"
            for r in children:
                childid=r.get("ActionCollection_ControlAction"); out["children"].append(self.action(childid,depth+1) if childid else None)
        return out

    def action_associations(self,action,cid,role="ACCION"):
        rows=[]
        if not action: return rows
        el=action.get("element")
        if el and el.get("element_id") is not None:
            rows.append({"control_id":cid,"control_role":role,"element_id":el["element_id"],"element_label":el["label"],"element_type":el.get("element_type"),"element_type_name":el.get("element_type_name"),"action_id":action.get("id"),"condition_id":""})
        for child in action.get("children",[]): rows.extend(self.action_associations(child,cid,role))
        return rows

    def condition_associations(self,cond,cid):
        rows=[]
        if not cond: return rows
        el=cond.get("element")
        if el and el.get("element_id") is not None:
            rows.append({"control_id":cid,"control_role":"CONDICION","element_id":el["element_id"],"element_label":el["label"],"element_type":el.get("element_type"),"element_type_name":el.get("element_type_name"),"action_id":"","condition_id":cond.get("id")})
        for child in cond.get("children",[]): rows.extend(self.condition_associations(child.get("condition"),cid))
        return rows

    def condition_summary(self,c):
        if not c: return "Sin condición vinculada"
        if c.get("kind")=="composite":
            parts=[self.condition_summary(x.get("condition")) for x in c.get("children",[])]
            return " AND ".join(x for x in parts if x) or c.get("description","Condición compuesta")
        if c.get("value_kind")=="clock_time": return f"Hora reloj {c.get('operator','?')} {c.get('clock_text') or c.get('value')}"
        if c.get("value_kind")=="time_from_start": return f"Tiempo desde inicio {c.get('operator','?')} {number(c.get('hours',0))} h"
        return c.get("description") or "Condición sin descripción"

    def action_summary(self,a):
        if not a: return "Sin acción vinculada"
        if a.get("kind")=="composite": return " + ".join(self.action_summary(x) for x in a.get("children",[]) if x)
        el=a.get("element") or {}; target=el.get("label") or (f"ID {a.get('element_id')}" if a.get("element_id") else "Elemento no definido")
        return f"{target} · {a['action_attribute']} = {a.get('status_text','')}" if a.get("action_attribute") else a.get("description") or target

    @staticmethod
    def convert_epanet(control):
        cond=control.get("condition") or {}; action=control.get("action") or {}
        if cond.get("kind")!="simple": return None,"Condición compuesta/no simple; requiere revisión para [RULES]."
        if action.get("kind")!="simple": return None,"Acción compuesta/no simple."
        if cond.get("operator_code")!=0: return None,"El comparador no es igualdad (=); no se fuerza una equivalencia en [CONTROLS]."
        el=action.get("element") or {}
        if el.get("element_id") is None: return None,"La acción no tiene un elemento de red explícito asociado."
        if cond.get("value_kind")=="time_from_start":
            trigger=f"AT TIME {number(float(cond.get('value') or 0)/3600)}"
        elif cond.get("value_kind")=="clock_time":
            try:
                clk=dt.datetime.fromtimestamp(float(cond["value"]),dt.timezone.utc)
                trigger=f"AT CLOCKTIME {clk.strftime('%I:%M %p').lstrip('0')}"
            except Exception: return None,"No se pudo interpretar la hora del reloj."
        else: return None,"Tipo de condición no cubierto por conversión automática."
        status=None; typ=el.get("element_type")
        if typ==68: # bomba WaterGEMS
            raw=action.get("ActionPumpStatus")
            if raw in (0,1): status="OPEN" if raw==0 else "CLOSED"
            elif action.get("ActionPumpSettingType_RelativeSpeedFactor") is not None: status=number(action["ActionPumpSettingType_RelativeSpeedFactor"])
        elif typ==69: # tubería
            raw=action.get("ActionPipeStatus")
            if raw in (0,1): status="OPEN" if raw==0 else "CLOSED"
        elif typ==61: # válvula: el estado CLOSED tiene equivalencia directa; INACTIVE no
            if action.get("TCVStatus")==0: status="CLOSED"
            elif action.get("TCVStatus")==1: return None,"WaterGEMS indica INACTIVE; no se equipara automáticamente con OPEN/ACTIVE en EPANET."
        if status is None: return None,"Atributo/estado de elemento no identificado como equivalente directo EPANET."
        fallback="LINK_"+str(el.get("element_id"))
        linkid=safe_epanet_id(el.get("label"),fallback)
        return f"LINK {linkid} {status} {trigger}","Condición temporal y estado de conexión convertidos directamente."

    def load(self):
        rows=self.conn.execute("SELECT SupportElementID,IdahoControl_Description,IdahoControl_ExpandedDescription,IdahoControl_ControlCondition,IdahoControl_ControlAction,ControlType,IdahoControl_ControlNotes FROM IdahoControl ORDER BY SupportElementID").fetchall()
        logical_sets={}
        if "IdahoLogicalControlSet_LogicalControlCollection" in self.tables:
            for r in self.conn.execute("SELECT SupportElementID,LogicalControlCollection_IdahoLogicalControlID FROM IdahoLogicalControlSet_LogicalControlCollection"):
                if r[1] is not None: logical_sets.setdefault(r[1],[]).append(r[0])
        controls=[]; associations=[]
        for dbrow in rows:
            r=dict(dbrow); cid=r["SupportElementID"]
            cond=self.condition(r.get("IdahoControl_ControlCondition")); action=self.action(r.get("IdahoControl_ControlAction"))
            logical=self.one("IdahoControl_ControlType_LogicalType","SupportElementID",cid) or {}
            else_id=logical.get("LogicalType_ElseAction"); else_action=self.action(else_id) if else_id else None
            control_label=(self.element(cid) or {}).get("label","")
            description=(r.get("IdahoControl_ExpandedDescription") or r.get("IdahoControl_Description") or "").strip()
            if description in ("", "0") or "<none>" in description.casefold():
                description=f"IF {self.condition_summary(cond)} THEN {self.action_summary(action)}"
            item={"control_id":cid,"control_label":control_label,
                "description":description,
                "condition_id":r.get("IdahoControl_ControlCondition"),"condition":cond,"condition_summary":self.condition_summary(cond),
                "action_id":r.get("IdahoControl_ControlAction"),"action":action,"action_summary":self.action_summary(action),
                "else_action_id":else_id,"else_action":else_action,"else_action_summary":self.action_summary(else_action) if else_action else "",
                "control_type":r.get("ControlType"),"notes":(r.get("IdahoControl_ControlNotes") or "").strip(),
                "logical_priority":logical.get("ControlPriority"),"has_priority":logical.get("LogicalType_HasPriority"),
                "has_else":logical.get("LogicalType_HasElse"),"logical_set_ids":logical_sets.get(cid,[])}
            line,reason=self.convert_epanet(item)
            item["epanet_line"]=line; item["epanet_status"]="CONVERTIDO" if line else "REVISAR / NO CONVERTIDO"; item["epanet_reason"]=reason
            controls.append(item)
            associations.extend(self.action_associations(action,cid,"ACCION"))
            associations.extend(self.condition_associations(cond,cid))
            associations.extend(self.action_associations(else_action,cid,"ACCION ELSE"))
        unique=[]; seen=set()
        for a in associations:
            key=(a["control_id"],a["control_role"],a["element_id"])
            if key not in seen: seen.add(key); unique.append(a)
        self.controls=controls; self.associations=unique
        # Assign unique EPANET link IDs once, so duplicate/long WaterGEMS labels
        # are mapped consistently in both the control lines and the comment map.
        epanet_ids=self.epanet_id_map()
        for item in self.controls:
            line=item.get("epanet_line")
            action=item.get("action") or {}
            element=action.get("element") or {}
            eid=element.get("element_id")
            if line and eid in epanet_ids:
                item["epanet_line"]=re.sub(r"^LINK\s+\S+",f"LINK {epanet_ids[eid]}",line,count=1)
        return self.summary()

    def epanet_id_map(self):
        """Map WaterGEMS link element IDs to unique EPANET-safe IDs."""
        labels={}; used=set()
        for a in self.associations:
            if a.get("control_role") not in ("ACCION","ACCION ELSE"):
                continue
            if a.get("element_type") not in (61,68,69):
                continue
            eid=a.get("element_id")
            if eid in labels: continue
            base=safe_epanet_id(a.get("element_label"),"LINK_"+str(eid)); candidate=base; n=2
            while candidate.casefold() in used:
                suffix=f"_{n}"; candidate=base[:31-len(suffix)]+suffix; n+=1
            labels[eid]=candidate; used.add(candidate.casefold())
        return labels

    def summary(self):
        return {"model":self.name,"file_size":os.path.getsize(self.path),"controls":len(self.controls),
            "associations":len(self.associations),"unique_elements":len({x["element_id"] for x in self.associations}),
            "convertible":sum(bool(x.get("epanet_line")) for x in self.controls),
            "not_converted":sum(not bool(x.get("epanet_line")) for x in self.controls),"tables":len(self.tables)}

    def export_controls_txt(self,path):
        with open(path,"w",encoding="utf-8-sig",newline="\n") as f:
            f.write(f"WATERGEMS CONTROL EXTRACTOR {VERSION}\nModelo: {self.name}\nControles extraídos: {len(self.controls)}\n"+"="*96+"\n\n")
            by_control={}
            for a in self.associations: by_control.setdefault(a["control_id"],[]).append(a)
            for i,c in enumerate(self.controls,1):
                f.write(f"CONTROL {i}\nID interno: {c['control_id']}\nEtiqueta: {c['control_label'] or '(sin etiqueta)'}\n")
                f.write(f"Descripción WaterGEMS: {c['description'] or '(vacía)'}\nCondición ID {c['condition_id']}: {c['condition_summary']}\n")
                f.write(f"Acción ID {c['action_id']}: {c['action_summary']}\n")
                if c.get("else_action_id"): f.write(f"Acción ELSE ID {c['else_action_id']}: {c['else_action_summary']}\n")
                f.write(f"EPANET: {c['epanet_status']}\nMotivo: {c['epanet_reason']}\n")
                if c.get("epanet_line"): f.write(f"Sintaxis: {c['epanet_line']}\n")
                if c.get("notes"): f.write(f"Notas: {c['notes']}\n")
                f.write("Elementos asociados:\n")
                related=by_control.get(c["control_id"],[])
                if not related: f.write("  (sin ID explícito de elemento de red)\n")
                for a in related: f.write(f"  - {a['control_role']}: ID={a['element_id']} | Etiqueta={a['element_label']} | Tipo={a['element_type_name']}\n")
                f.write("\n"+"-"*96+"\n\n")

    def export_controls_csv(self,path):
        fields=["control_id","control_label","description","condition_id","condition_summary","action_id","action_summary","else_action_id","else_action_summary","epanet_status","epanet_line","epanet_reason","notes"]
        with open(path,"w",encoding="utf-8-sig",newline="") as f:
            w=csv.DictWriter(f,fieldnames=fields,extrasaction="ignore",delimiter=";"); w.writeheader(); w.writerows(self.controls)

    def export_associations_csv(self,path):
        fields=["control_id","control_role","element_id","element_label","element_type","element_type_name","action_id","condition_id"]
        with open(path,"w",encoding="utf-8-sig",newline="") as f:
            w=csv.DictWriter(f,fieldnames=fields,extrasaction="ignore",delimiter=";"); w.writeheader(); w.writerows(self.associations)

    def export_epanet_txt(self,path):
        converted=[c for c in self.controls if c.get("epanet_line")]; skipped=[c for c in self.controls if not c.get("epanet_line")]
        labels=self.epanet_id_map()
        with open(path,"w",encoding="utf-8-sig",newline="\n") as f:
            f.write("; CONTROLES EXTRAIDOS DE WATERGEMS PARA EPANET 2.2\n")
            f.write(f"; Modelo: {self.name}\n; Solo se incluyen conversiones automáticas inequívocas.\n")
            f.write("; Compruebe que todos los IDs del bloque existen en la red de destino.\n\n[CONTROLS]\n")
            for c in converted: f.write(f"; WaterGEMS Control ID {c['control_id']}: {c['description']}\n{c['epanet_line']}\n")
            if not converted: f.write("; No hay controles convertibles automáticamente.\n")
            f.write("\n; CONTROLES NO CONVERTIDOS AUTOMÁTICAMENTE\n")
            for c in skipped: f.write(f"; ID {c['control_id']}: {c['description']}\n; Motivo: {c['epanet_reason']}\n")
            f.write("\n; MAPEO DE ID WATERGEMS -> ID EPANET (espacios por '_' y máximo 31 caracteres)\n")
            for eid,safe in sorted(labels.items(),key=lambda x:str(x[0])):
                el=self.element(eid) or {}; f.write(f"; {eid} | {el.get('label','')} -> {safe}\n")

    def export_json(self,path):
        with open(path,"w",encoding="utf-8") as f:
            json.dump({"version":VERSION,"source_file":self.name,"summary":self.summary(),"controls":self.controls,"associations":self.associations},f,ensure_ascii=False,indent=2,default=str)

    def export_bundle(self,path):
        temp=Path(path).parent/(Path(path).stem+"_tmp"); temp.mkdir(parents=True,exist_ok=True)
        names=["CONTROLES_WATERGEMS.txt","CONTROLES_WATERGEMS.csv","ASOCIACION_ELEMENTOS_CONTROLES.csv","CONTROLES_EPANET_2.2.txt","EXTRACCION_COMPLETA.json"]
        self.export_controls_txt(temp/names[0]); self.export_controls_csv(temp/names[1]); self.export_associations_csv(temp/names[2]); self.export_epanet_txt(temp/names[3]); self.export_json(temp/names[4])
        with zipfile.ZipFile(path,"w",zipfile.ZIP_DEFLATED) as z:
            for name in names: z.write(temp/name,arcname=name)
        shutil.rmtree(temp,ignore_errors=True)
