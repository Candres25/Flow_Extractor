import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { DataTable, type Column } from "@/components/app/data-table";
import { DetailSheet, ElementList, Facts, Section } from "@/components/app/detail";
import { ModulePage, parseTab } from "@/components/app/module-page";
import { FilterChips, ModuleTabs } from "@/components/app/module-tabs";
import { CodePreview, ExportMenu, StatCard, StatusBadge } from "@/components/app/parts";
import { useModel } from "@/components/model/model-context";
import type { ControlAssociation } from "@/engine/controls";
import type { ControlRow, ControlsView } from "@/engine/protocol";
import { formatInt } from "@/lib/format";

const TABS = ["controles", "asociaciones", "epanet"] as const;
type Tab = (typeof TABS)[number];
const DESCRIPTION =
  "Controles del modelo WaterGEMS con sus condiciones, acciones y bloque [CONTROLS] para EPANET 2.2.";

export const Route = createFileRoute("/controles")({
  validateSearch: (search: Record<string, unknown>) => parseTab(search, TABS),
  head: () => ({
    meta: [
      { title: "Controles — Flow Extractor V0.1" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Controles — Flow Extractor V0.1" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ControlesPage,
});

const ROLE_LABELS: Record<string, string> = {
  ACCION: "Acción",
  CONDICION: "Condición",
  "ACCION ELSE": "Acción ELSE",
};

const controlColumns: Column<ControlRow>[] = [
  { header: "ID control", cell: (c) => String(c.control_id), align: "right" },
  { header: "Etiqueta", cell: (c) => c.control_label || "—", className: "text-muted-foreground" },
  { header: "Condición", cell: (c) => c.condition_summary, className: "max-w-64 truncate" },
  {
    header: "Acción",
    cell: (c) => <span className="font-medium">{c.action_summary}</span>,
    className: "max-w-72 truncate",
  },
  { header: "EPANET", cell: (c) => <StatusBadge status={c.epanet_status} /> },
];

const associationColumns: Column<ControlAssociation>[] = [
  { header: "ID control", cell: (a) => String(a.control_id), align: "right" },
  { header: "Rol", cell: (a) => ROLE_LABELS[a.control_role] ?? a.control_role },
  { header: "ID elemento", cell: (a) => String(a.element_id), align: "right" },
  { header: "Etiqueta", cell: (a) => <span className="font-medium">{a.element_label}</span> },
  {
    header: "Tipo de elemento",
    cell: (a) => a.element_type_name,
    className: "text-muted-foreground",
  },
];

function Rule({ keyword, text }: { keyword: string; text: string }) {
  return (
    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 px-4 py-3 text-sm">
      <span className="tabular text-xs font-medium text-controls">{keyword}</span>
      <span className="break-words">{text}</span>
    </div>
  );
}

function ControlDetailPanel({
  control,
  associations,
  onClose,
}: {
  control: ControlRow | null;
  associations: ControlAssociation[];
  onClose: () => void;
}) {
  const related = control ? associations.filter((a) => a.control_id === control.control_id) : [];
  return (
    <DetailSheet
      open={control !== null}
      onClose={onClose}
      title={control ? `Control ${String(control.control_id)}` : ""}
      description={control?.control_label || "Sin etiqueta"}
    >
      {control && (
        <>
          <Section title="Regla">
            <div className="divide-y rounded-xl border bg-card">
              <Rule keyword="SI" text={control.condition_summary} />
              <Rule keyword="ENTONCES" text={control.action_summary} />
              {control.else_action_summary && (
                <Rule keyword="SI NO" text={control.else_action_summary} />
              )}
            </div>
          </Section>
          <Section title="Descripción en WaterGEMS">
            <p className="text-sm break-words">{control.description || "(vacía)"}</p>
          </Section>
          <Section title="Conversión a EPANET 2.2">
            <div className="space-y-2">
              <StatusBadge status={control.epanet_status} />
              <p className="text-sm text-muted-foreground">{control.epanet_reason}</p>
              {control.epanet_line && (
                <pre className="tabular overflow-x-auto rounded-xl bg-code p-3 text-xs text-code-foreground">
                  {control.epanet_line}
                </pre>
              )}
            </div>
          </Section>
          <Section title="Identificadores">
            <Facts
              items={[
                {
                  label: "ID de condición",
                  value: (
                    <span className="tabular">
                      {control.condition_id === null ? "—" : String(control.condition_id)}
                    </span>
                  ),
                },
                {
                  label: "ID de acción",
                  value: (
                    <span className="tabular">
                      {control.action_id === null ? "—" : String(control.action_id)}
                    </span>
                  ),
                },
              ]}
            />
          </Section>
          {control.notes && (
            <Section title="Notas">
              <p className="text-sm break-words whitespace-pre-wrap">{control.notes}</p>
            </Section>
          )}
          <Section title={`Elementos asociados (${formatInt(related.length)})`}>
            <ElementList
              total={related.length}
              items={related.map((a, i) => ({
                key: `${i}`,
                label: a.element_label,
                meta: `${ROLE_LABELS[a.control_role] ?? a.control_role} · ${a.element_type_name} · ID ${String(a.element_id)}`,
              }))}
            />
          </Section>
        </>
      )}
    </DetailSheet>
  );
}

function ControlesContent({ data }: { data: ControlsView }) {
  const { tab = "controles" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { exportFile } = useModel();
  const [filter, setFilter] = useState<"todos" | "convertidos" | "revisar">("todos");
  const [selected, setSelected] = useState<ControlRow | null>(null);
  const s = data.summary;
  const controls = useMemo(() => {
    if (filter === "convertidos") return data.controls.filter((c) => c.epanet_line);
    if (filter === "revisar") return data.controls.filter((c) => !c.epanet_line);
    return data.controls;
  }, [data.controls, filter]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Controles" value={formatInt(s.controls)} accent="text-controls" />
        <StatCard label="Asociaciones" value={formatInt(s.associations)} />
        <StatCard label="Elementos únicos" value={formatInt(s.unique_elements)} />
        <StatCard label="Convertidos EPANET" value={formatInt(s.convertible)} />
        <StatCard label="Para revisar" value={formatInt(s.not_converted)} />
      </div>

      <ModuleTabs<Tab>
        value={tab}
        onChange={(next) => void navigate({ to: ".", search: { tab: next } })}
        tabs={[
          {
            value: "controles",
            label: "Controles WaterGEMS",
            content: (
              <DataTable
                rows={controls}
                columns={controlColumns}
                rowKey={(c) => String(c.control_id)}
                searchText={(c) =>
                  `${String(c.control_id)} ${c.control_label} ${c.description} ${c.condition_summary} ${c.action_summary} ${c.epanet_status}`.toLowerCase()
                }
                searchPlaceholder="Buscar por ID, etiqueta, condición o acción"
                noun="controles"
                onRowClick={setSelected}
                selectedKey={selected ? String(selected.control_id) : null}
                toolbar={
                  <FilterChips
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { value: "todos", label: "Todos" },
                      { value: "convertidos", label: "Convertidos a EPANET" },
                      { value: "revisar", label: "Para revisar" },
                    ]}
                  />
                }
                footnote="Selecciona un control para ver su regla, conversión y elementos."
              />
            ),
          },
          {
            value: "asociaciones",
            label: "Asociación ID ↔ elemento",
            content: (
              <DataTable
                rows={data.associations}
                columns={associationColumns}
                rowKey={(a, i) => `${i}`}
                searchText={(a) =>
                  `${String(a.control_id)} ${a.control_role} ${String(a.element_id)} ${a.element_label} ${a.element_type_name}`.toLowerCase()
                }
                searchPlaceholder="Buscar por control o elemento"
                noun="asociaciones"
              />
            ),
          },
          {
            value: "epanet",
            label: "Vista previa EPANET 2.2",
            content: (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Las líneas usan el ID de elemento de WaterGEMS: exporta la red a EPANET eligiendo
                  ID (no etiqueta) para que coincidan. Incluye las condiciones horarias simples y
                  los controles de válvulas de presión obtenidos de las curvas.
                </p>
                <CodePreview
                  preview={data.epanet}
                  label="CONTROLES_EPANET_2.2.txt"
                  onDownload={() => void exportFile("controles", "CONTROLES_EPANET_2.2.txt")}
                />
              </div>
            ),
          },
        ]}
      />
      <ControlDetailPanel
        control={selected}
        associations={data.associations}
        onClose={() => setSelected(null)}
      />
    </>
  );
}

function ControlesPage() {
  return (
    <ModulePage
      module="controles"
      subtitle="Reglas de operación del modelo, elementos implicados y bloque [CONTROLS] de EPANET 2.2."
      pick={(view) => view.controles}
      actions={(data) => <ExportMenu module="controles" files={data.files} />}
    >
      {(data) => <ControlesContent data={data} />}
    </ModulePage>
  );
}
