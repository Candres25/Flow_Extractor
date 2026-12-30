import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { DataTable, type Column } from "@/components/app/data-table";
import {
  DetailLoader,
  DetailSheet,
  ElementList,
  Facts,
  Section,
  useDetail,
} from "@/components/app/detail";
import { ModulePage, parseTab } from "@/components/app/module-page";
import { FilterChips, ModuleTabs } from "@/components/app/module-tabs";
import { CodePreview, ExportMenu, StatCard, StatusBadge } from "@/components/app/parts";
import { SeriesChart } from "@/components/app/series-chart";
import { useModel } from "@/components/model/model-context";
import type { PatternAssociation } from "@/engine/patterns";
import type { PatternRow, PatternsView } from "@/engine/protocol";
import { formatInt, formatValue } from "@/lib/format";

const TABS = ["patrones", "clientes", "asociaciones", "epanet"] as const;
type Tab = (typeof TABS)[number];
const DESCRIPTION =
  "Patrones del modelo WaterGEMS, elementos que los usan y bloque [PATTERNS] para EPANET 2.2.";

export const Route = createFileRoute("/patrones")({
  validateSearch: (search: Record<string, unknown>) => parseTab(search, TABS),
  head: () => ({
    meta: [
      { title: "Patrones — Flow Extractor V0.1" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Patrones — Flow Extractor V0.1" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PatronesPage,
});

const patternColumns: Column<PatternRow>[] = [
  { header: "ID patrón", cell: (p) => String(p.pattern_id), align: "right" },
  {
    header: "Etiqueta",
    cell: (p) => <span className="font-medium">{p.pattern_label}</span>,
    className: "max-w-64 truncate",
  },
  { header: "Categoría", cell: (p) => p.category_name, className: "text-muted-foreground" },
  { header: "Puntos", cell: (p) => formatInt(p.point_count), align: "right" },
  { header: "Serie", cell: (p) => p.series_label, className: "text-muted-foreground" },
  { header: "Mult. inicial", cell: (p) => formatValue(p.starting_multiplier), align: "right" },
  { header: "Asociaciones", cell: (p) => formatInt(p.association_count), align: "right" },
  { header: "EPANET", cell: (p) => <StatusBadge status={p.epanet_status} /> },
];

const associationColumns: Column<PatternAssociation>[] = [
  { header: "ID patrón", cell: (a) => String(a.pattern_id), align: "right" },
  {
    header: "Patrón",
    cell: (a) => <span className="font-medium">{a.pattern_label}</span>,
    className: "max-w-56 truncate",
  },
  { header: "ID elemento", cell: (a) => String(a.element_id), align: "right" },
  { header: "Etiqueta", cell: (a) => a.element_label },
  {
    header: "Tipo de elemento",
    cell: (a) => a.element_type_name,
    className: "text-muted-foreground",
  },
  { header: "Relación", cell: (a) => a.relationship },
  {
    header: "Alternativa",
    cell: (a) => (a.alternative_id === null ? "—" : String(a.alternative_id)),
    align: "right",
  },
];

const patternSearch = (p: PatternRow) =>
  `${String(p.pattern_id)} ${p.pattern_label} ${p.category_name} ${p.series_label} ${p.epanet_status}`.toLowerCase();
const associationSearch = (a: PatternAssociation) =>
  `${String(a.pattern_id)} ${a.pattern_label} ${String(a.element_id)} ${a.element_label} ${a.element_type_name} ${a.relationship}`.toLowerCase();

function PatternDetailPanel({
  pattern,
  onClose,
}: {
  pattern: PatternRow | null;
  onClose: () => void;
}) {
  const { patternDetail } = useModel();
  const detail = useDetail(pattern ? String(pattern.pattern_id) : null, () =>
    patternDetail(pattern?.pattern_id ?? null),
  );
  return (
    <DetailSheet
      open={pattern !== null}
      onClose={onClose}
      title={pattern?.pattern_label ?? ""}
      description={pattern?.category_name ?? ""}
    >
      {pattern && (
        <>
          <div className="space-y-2">
            <StatusBadge status={pattern.epanet_status} />
            <p className="text-sm text-muted-foreground">{pattern.epanet_reason}</p>
          </div>
          <DetailLoader state={detail}>
            {(data) => {
              const numeric = data.points
                .filter((p) => typeof p.time_hours === "number" && typeof p.value === "number")
                .map((p) => ({ x: p.time_hours as number, y: p.value as number }))
                .sort((a, b) => a.x - b.x);
              return (
                <>
                  <SeriesChart
                    points={numeric}
                    xLabel="Tiempo (h)"
                    yLabel={pattern.series_label}
                    color="var(--patterns)"
                    step
                  />
                  <Section title="Datos del patrón">
                    <Facts
                      items={[
                        {
                          label: "ID WaterGEMS",
                          value: <span className="tabular">{String(pattern.pattern_id)}</span>,
                        },
                        {
                          label: "ID EPANET",
                          value: <span className="tabular">{pattern.epanet_pattern_id}</span>,
                        },
                        {
                          label: "Multiplicador inicial",
                          value: (
                            <span className="tabular">
                              {formatValue(pattern.starting_multiplier)}
                            </span>
                          ),
                        },
                        {
                          label: "Intervalo",
                          value: (
                            <span className="tabular">
                              {pattern.step_hours === null
                                ? "—"
                                : `${formatValue(pattern.step_hours)} h`}
                            </span>
                          ),
                        },
                        {
                          label: "Formato",
                          value: <span className="tabular">{formatValue(pattern.format)}</span>,
                        },
                        {
                          label: "Inicio (UTC)",
                          value: (
                            <span className="tabular text-xs">{pattern.start_time_utc || "—"}</span>
                          ),
                        },
                      ]}
                    />
                  </Section>
                  {data.epanetValues && (
                    <Section
                      title={`Multiplicadores EPANET (${formatInt(data.epanetValues.length)} periodos)`}
                    >
                      <p className="tabular max-h-40 overflow-y-auto rounded-xl border bg-muted/50 p-3 text-xs leading-relaxed">
                        {data.epanetValues
                          .map((v) => formatValue(Number(v.toPrecision(10))))
                          .join("   ")}
                      </p>
                    </Section>
                  )}
                  <Section title={`Elementos que lo usan (${formatInt(data.associationsTotal)})`}>
                    <ElementList
                      total={data.associationsTotal}
                      items={data.associations.map((a, i) => ({
                        key: `${i}`,
                        label: a.element_label,
                        meta: `${a.relationship} · ID ${String(a.element_id)}`,
                      }))}
                    />
                  </Section>
                </>
              );
            }}
          </DetailLoader>
        </>
      )}
    </DetailSheet>
  );
}

function PatronesContent({ data }: { data: PatternsView }) {
  const { tab = "patrones" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { exportFile } = useModel();
  const [filter, setFilter] = useState<"todos" | "epanet" | "revisar" | "sin-uso">("todos");
  const [selected, setSelected] = useState<PatternRow | null>(null);
  const s = data.summary;
  const inventory = useMemo(() => {
    const hidden = new Set(data.customers.hidden);
    return data.patterns.filter((p) => !hidden.has(String(p.pattern_id)));
  }, [data.patterns, data.customers]);
  const customerPatterns = useMemo(
    () => data.patterns.filter((p) => data.customers.counts[String(p.pattern_id)]),
    [data.patterns, data.customers],
  );
  const customerColumns = useMemo<Column<PatternRow>[]>(
    () =>
      patternColumns.map((column) =>
        column.header === "Asociaciones"
          ? {
              ...column,
              header: "Asoc. con clientes",
              cell: (p) => formatInt(data.customers.counts[String(p.pattern_id)] ?? 0),
            }
          : column,
      ),
    [data.customers],
  );
  const patterns = useMemo(() => {
    if (filter === "epanet") return inventory.filter((p) => p.convertible);
    if (filter === "revisar") return inventory.filter((p) => !p.convertible);
    if (filter === "sin-uso") return inventory.filter((p) => p.association_count === 0);
    return inventory;
  }, [inventory, filter]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Patrones" value={formatInt(s.patterns)} accent="text-patterns" />
        <StatCard label="Asociaciones" value={formatInt(s.associations)} />
        <StatCard label="Elementos únicos" value={formatInt(s.unique_elements)} />
        <StatCard label="Exportables EPANET" value={formatInt(s.epanet_patterns)} />
        <StatCard
          label="Para revisar"
          value={formatInt(s.review_patterns)}
          hint={`${formatInt(s.unused_patterns)} sin uso`}
        />
      </div>

      <ModuleTabs<Tab>
        value={tab}
        onChange={(next) => void navigate({ to: ".", search: { tab: next } })}
        tabs={[
          {
            value: "patrones",
            label: "Patrones WaterGEMS",
            content: (
              <DataTable
                rows={patterns}
                columns={patternColumns}
                rowKey={(p) => String(p.pattern_id)}
                searchText={patternSearch}
                searchPlaceholder="Buscar por ID, etiqueta o categoría"
                noun="patrones"
                onRowClick={setSelected}
                selectedKey={selected ? String(selected.pattern_id) : null}
                toolbar={
                  <FilterChips
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { value: "todos", label: "Todos" },
                      { value: "epanet", label: "Exportables a EPANET" },
                      { value: "revisar", label: "Para revisar" },
                      { value: "sin-uso", label: "Sin uso" },
                    ]}
                  />
                }
                footnote="Selecciona un patrón para ver su serie, multiplicadores y elementos. Los patrones que solo usan los nodos de cliente están en su propia sección."
              />
            ),
          },
          {
            value: "clientes",
            label: `Nodos de cliente (${formatInt(customerPatterns.length)})`,
            content: (
              <div className="space-y-8">
                <DataTable
                  rows={customerPatterns}
                  columns={customerColumns}
                  rowKey={(p) => String(p.pattern_id)}
                  searchText={patternSearch}
                  searchPlaceholder="Buscar por ID, etiqueta o categoría"
                  noun="patrones de nodos de cliente"
                  onRowClick={setSelected}
                  selectedKey={selected ? String(selected.pattern_id) : null}
                />
                <section className="space-y-3">
                  <h2 className="text-base font-semibold">Asociación patrón ↔ nodo de cliente</h2>
                  <DataTable
                    rows={data.customers.associations}
                    columns={associationColumns}
                    rowKey={(a, i) => `${i}`}
                    searchText={associationSearch}
                    searchPlaceholder="Buscar por patrón, nodo o relación"
                    noun="asociaciones con nodos de cliente"
                    footnote={
                      data.customers.associationsTotal > data.customers.associations.length
                        ? `La vista muestra las primeras ${formatInt(data.customers.associations.length)} de ${formatInt(data.customers.associationsTotal)} asociaciones; PATRONES_NODOS_CLIENTE.csv las incluye todas.`
                        : undefined
                    }
                  />
                </section>
              </div>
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
                searchText={associationSearch}
                searchPlaceholder="Buscar por patrón, elemento o relación"
                noun="asociaciones"
                footnote={
                  data.associationsTotal > data.associations.length
                    ? `La vista muestra las primeras ${formatInt(data.associations.length)} de ${formatInt(data.associationsTotal)} asociaciones; el CSV exportado las incluye todas.`
                    : undefined
                }
              />
            ),
          },
          {
            value: "epanet",
            label: "Vista previa EPANET 2.2",
            content: (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Todos los patrones de EPANET comparten el intervalo PATTERN TIMESTEP de [TIMES]:
                  debe coincidir con el intervalo indicado en el encabezado.
                </p>
                <CodePreview
                  preview={data.epanet}
                  label="PATRONES_EPANET_2.2.txt"
                  onDownload={() => void exportFile("patrones", "PATRONES_EPANET_2.2.txt")}
                />
              </div>
            ),
          },
        ]}
      />
      <PatternDetailPanel pattern={selected} onClose={() => setSelected(null)} />
    </>
  );
}

function PatronesPage() {
  return (
    <ModulePage
      module="patrones"
      subtitle="Series multiplicadoras del modelo, elementos que las usan y bloque [PATTERNS] de EPANET 2.2."
      pick={(view) => view.patrones}
      actions={(data) => <ExportMenu module="patrones" files={data.files} />}
    >
      {(data) => <PatronesContent data={data} />}
    </ModulePage>
  );
}
