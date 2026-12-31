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
import { ValveControls } from "@/components/app/valve-controls";
import { CodePreview, ExportMenu, Notice, StatCard, StatusBadge } from "@/components/app/parts";
import { SeriesChart } from "@/components/app/series-chart";
import { useModel } from "@/components/model/model-context";
import type { CurveAssociation, CurveInfo } from "@/engine/curves";
import type { CurvesView } from "@/engine/protocol";
import { formatInt, formatValue } from "@/lib/format";

const TABS = ["inventario", "clientes", "valvulas", "asociaciones", "epanet", "informe"] as const;
type Tab = (typeof TABS)[number];
const DESCRIPTION =
  "Inventario de curvas del modelo WaterGEMS, elementos asociados y bloque [CURVES] para EPANET 2.2.";

export const Route = createFileRoute("/curvas")({
  validateSearch: (search: Record<string, unknown>) => parseTab(search, TABS),
  head: () => ({
    meta: [
      { title: "Curvas — Flow Extractor V0.2" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Curvas — Flow Extractor V0.2" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CurvasPage,
});

const curveColumns: Column<CurveInfo>[] = [
  {
    header: "Curva",
    cell: (c) => <span className="font-medium">{c.curve_name}</span>,
    className: "max-w-72 truncate",
  },
  { header: "Tipo", cell: (c) => c.curve_type.trim(), className: "text-muted-foreground" },
  { header: "ID fuente", cell: (c) => c.source_id, align: "right" },
  { header: "Puntos", cell: (c) => formatInt(c.point_count), align: "right" },
  { header: "Elementos", cell: (c) => formatInt(c.association_count), align: "right" },
  { header: "Conversión EPANET", cell: (c) => <StatusBadge status={c.conversion_status} /> },
];

const associationColumns: Column<CurveAssociation>[] = [
  {
    header: "Curva",
    cell: (a) => <span className="font-medium">{a.curve_name}</span>,
    className: "max-w-72 truncate",
  },
  { header: "ID elemento", cell: (a) => a.element_id, align: "right" },
  { header: "Etiqueta", cell: (a) => a.element_label },
  { header: "Tipo (código)", cell: (a) => a.element_type_code, align: "right" },
  {
    header: "Tabla de relación",
    cell: (a) => <span className="tabular text-xs">{a.association_table}</span>,
    className: "text-muted-foreground",
  },
];

const curveSearch = (c: CurveInfo) =>
  `${c.curve_name} ${c.curve_type} ${c.source_id} ${c.conversion_status}`.toLowerCase();
const associationSearch = (a: CurveAssociation) =>
  `${a.curve_name} ${a.element_id} ${a.element_label} ${a.association_table}`.toLowerCase();

function CurveDetailPanel({ curve, onClose }: { curve: CurveInfo | null; onClose: () => void }) {
  const { curveDetail } = useModel();
  const detail = useDetail(curve?.curve_id ?? null, () => curveDetail(curve?.curve_id ?? ""));
  return (
    <DetailSheet
      open={curve !== null}
      onClose={onClose}
      title={curve?.curve_name ?? ""}
      description={curve?.curve_type.trim() ?? ""}
    >
      {curve && (
        <>
          <div className="space-y-2">
            <StatusBadge status={curve.conversion_status} />
            <p className="text-sm text-muted-foreground">{curve.conversion_note}</p>
          </div>
          <DetailLoader state={detail}>
            {(data) => {
              const numeric = data.points
                .filter((p) => typeof p.x === "number" && typeof p.y === "number")
                .map((p) => ({ x: p.x as number, y: p.y as number }));
              return (
                <>
                  <SeriesChart
                    points={numeric}
                    xLabel={curve.x_label}
                    yLabel={curve.y_label}
                    color="var(--curves)"
                  />
                  <Section title="Datos de la curva">
                    <Facts
                      items={[
                        {
                          label: "ID fuente",
                          value: <span className="tabular">{curve.source_id}</span>,
                        },
                        {
                          label: "Alternativa",
                          value: <span className="tabular">{curve.alternative_id || "—"}</span>,
                        },
                        {
                          label: "ID EPANET",
                          value: <span className="tabular">{curve.epanet_id || "—"}</span>,
                        },
                        {
                          label: "Tipo EPANET",
                          value: <span className="tabular">{curve.epanet_type || "—"}</span>,
                        },
                        {
                          label: "Tabla de origen",
                          value: <span className="tabular text-xs">{curve.table_name}</span>,
                        },
                      ]}
                    />
                  </Section>
                  <Section title={`Puntos (${formatInt(data.points.length)})`}>
                    <div className="max-h-64 overflow-y-auto rounded-xl border">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2 text-right font-semibold">#</th>
                            <th className="px-3 py-2 text-right font-semibold">{curve.x_label}</th>
                            <th className="px-3 py-2 text-right font-semibold">{curve.y_label}</th>
                          </tr>
                        </thead>
                        <tbody className="tabular divide-y">
                          {data.points.map((p) => (
                            <tr key={p.point_no}>
                              <td className="px-3 py-1.5 text-right text-muted-foreground">
                                {p.point_no}
                              </td>
                              <td className="px-3 py-1.5 text-right">{formatValue(p.x)}</td>
                              <td className="px-3 py-1.5 text-right">{formatValue(p.y)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Section>
                  <Section title={`Elementos asociados (${formatInt(data.associationsTotal)})`}>
                    <ElementList
                      total={data.associationsTotal}
                      items={data.associations.map((a) => ({
                        key: `${a.element_id}:${a.association_table}:${a.association_field}`,
                        label: a.element_label,
                        meta: `ID ${a.element_id}`,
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

function CurvasContent({ data }: { data: CurvesView }) {
  const { tab = "inventario" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { exportFile } = useModel();
  const [filter, setFilter] = useState<"todas" | "epanet" | "otras">("todas");
  const [selected, setSelected] = useState<CurveInfo | null>(null);
  const s = data.summary;
  const inventory = useMemo(() => {
    const hidden = new Set(data.customers.hidden);
    return data.curves.filter((c) => !hidden.has(c.curve_id));
  }, [data.curves, data.customers]);
  const customerCurves = useMemo(
    () => data.curves.filter((c) => data.customers.counts[c.curve_id]),
    [data.curves, data.customers],
  );
  const customerColumns = useMemo<Column<CurveInfo>[]>(
    () =>
      curveColumns.map((column) =>
        column.header === "Elementos"
          ? {
              ...column,
              header: "Nodos de cliente",
              cell: (c) => formatInt(data.customers.counts[c.curve_id] ?? 0),
            }
          : column,
      ),
    [data.customers],
  );
  const curves = useMemo(() => {
    if (filter === "todas") return inventory;
    const convertible = (c: CurveInfo) => c.conversion_status === "CONVERTIBLE";
    return inventory.filter((c) => (filter === "epanet" ? convertible(c) : !convertible(c)));
  }, [inventory, filter]);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Curvas" value={formatInt(s.curvas)} accent="text-curves" />
        <StatCard label="Puntos X/Y" value={formatInt(s.puntos)} />
        <StatCard
          label="Asociaciones"
          value={formatInt(s.asociaciones)}
          hint={`${formatInt(s.elementos_unicos)} elementos únicos`}
        />
        <StatCard
          label="Exportables EPANET"
          value={formatInt(s.curvas_epanet)}
          hint="PUMP, EFFICIENCY y HEADLOSS"
        />
      </div>

      <ModuleTabs<Tab>
        value={tab}
        onChange={(next) => void navigate({ to: ".", search: { tab: next } })}
        tabs={[
          {
            value: "inventario",
            label: "Inventario de curvas",
            content: (
              <DataTable
                rows={curves}
                columns={curveColumns}
                rowKey={(c) => c.curve_id}
                searchText={curveSearch}
                searchPlaceholder="Buscar por nombre, tipo o ID"
                noun="curvas"
                onRowClick={setSelected}
                selectedKey={selected?.curve_id ?? null}
                toolbar={
                  <FilterChips
                    value={filter}
                    onChange={setFilter}
                    options={[
                      { value: "todas", label: "Todas" },
                      { value: "epanet", label: "Exportables a EPANET" },
                      { value: "otras", label: "Sin conversión directa" },
                    ]}
                  />
                }
                footnote="Selecciona una curva para ver su gráfica, puntos y elementos. Las curvas de nodos de cliente y de válvulas de presión están en sus propias secciones."
              />
            ),
          },
          {
            value: "clientes",
            label: `Nodos de cliente (${formatInt(customerCurves.length)})`,
            content: (
              <div className="space-y-8">
                <DataTable
                  rows={customerCurves}
                  columns={customerColumns}
                  rowKey={(c) => c.curve_id}
                  searchText={curveSearch}
                  searchPlaceholder="Buscar por nombre, tipo o ID"
                  noun="curvas de nodos de cliente"
                  onRowClick={setSelected}
                  selectedKey={selected?.curve_id ?? null}
                />
                <section className="space-y-3">
                  <h2 className="text-base font-semibold">Asociación curva ↔ nodo de cliente</h2>
                  <DataTable
                    rows={data.customers.associations}
                    columns={associationColumns}
                    rowKey={(a, i) => `${i}`}
                    searchText={associationSearch}
                    searchPlaceholder="Buscar por curva, nodo o tabla"
                    noun="asociaciones con nodos de cliente"
                    footnote={
                      data.customers.associationsTotal > data.customers.associations.length
                        ? `La vista muestra las primeras ${formatInt(data.customers.associations.length)} de ${formatInt(data.customers.associationsTotal)} asociaciones; CURVAS_NODOS_CLIENTE.csv las incluye todas.`
                        : undefined
                    }
                  />
                </section>
              </div>
            ),
          },
          {
            value: "valvulas",
            label: `Válvulas de presión → Controles (${formatInt(data.valves.length)})`,
            content: <ValveControls valves={data.valves} preview={data.valvesEpanet} />,
          },
          {
            value: "asociaciones",
            label: "Asociación curva ↔ elemento",
            content: (
              <DataTable
                rows={data.associations}
                columns={associationColumns}
                rowKey={(a, i) => `${i}`}
                searchText={associationSearch}
                searchPlaceholder="Buscar por curva, elemento o tabla"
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
                  Los valores se exportan en las unidades almacenadas por WaterGEMS: verifica que
                  coincidan con las del modelo EPANET de destino.
                </p>
                <CodePreview
                  preview={data.epanet}
                  label="CURVAS_EPANET_2.2.txt"
                  onDownload={() => void exportFile("curvas", "CURVAS_EPANET_2.2.txt")}
                />
              </div>
            ),
          },
          {
            value: "informe",
            label: "Informe y advertencias",
            content: (
              <div className="space-y-4">
                {s.advertencias.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin advertencias.</p>
                ) : (
                  s.advertencias.map((warning) => (
                    <Notice key={warning} title="Advertencia">
                      <p>{warning}</p>
                    </Notice>
                  ))
                )}
                <div className="rounded-xl border bg-card p-5 shadow-panel">
                  <p className="text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
                    Tablas de curvas detectadas ({data.tables.length})
                  </p>
                  <ul className="tabular mt-3 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                    {data.tables.map((t) => (
                      <li key={t} className="truncate">
                        {t}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ),
          },
        ]}
      />
      <CurveDetailPanel curve={selected} onClose={() => setSelected(null)} />
    </>
  );
}

function CurvasPage() {
  return (
    <ModulePage
      module="curvas"
      subtitle="Curvas X/Y del modelo, elementos que las usan y bloque [CURVES] de EPANET 2.2."
      pick={(view) => view.curvas}
      actions={(data) => <ExportMenu module="curvas" files={data.files} />}
    >
      {(data) => <CurvasContent data={data} />}
    </ModulePage>
  );
}
