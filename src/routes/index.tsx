import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  FileArchive,
  FolderOpen,
  HardDrive,
  Loader2,
  Lock,
  PackageCheck,
} from "lucide-react";
import { useRef } from "react";

import { Dropzone } from "@/components/app/dropzone";
import { MODULES, type ModuleMeta } from "@/components/app/modules";
import { LoadingPanel, Notice } from "@/components/app/parts";
import { useModel } from "@/components/model/model-context";
import { Button } from "@/components/ui/button";
import type { ModelView } from "@/engine/protocol";
import { formatBytes, formatInt } from "@/lib/format";
import { cn } from "@/lib/utils";

const DESCRIPTION =
  "Monta un modelo WaterGEMS y extrae sus curvas, patrones y controles con exportación a EPANET 2.2, CSV y JSON.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Flow Extractor V0.1 — Curvas, patrones y controles" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Flow Extractor V0.1" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

interface ModuleStats {
  total: number;
  convertible: number;
  convertibleLabel: string;
  facts: { label: string; value: number }[];
}

function moduleStats(view: ModelView, meta: ModuleMeta): ModuleStats | { error: string } {
  if (meta.key === "curvas") {
    if (!view.curvas.ok) return { error: view.curvas.error };
    const s = view.curvas.data.summary;
    return {
      total: s.curvas,
      convertible: s.curvas_epanet,
      convertibleLabel: "exportables a EPANET",
      facts: [
        { label: "Puntos X/Y", value: s.puntos },
        { label: "Asociaciones", value: s.asociaciones },
        { label: "Familias de curvas", value: s.tablas },
      ],
    };
  }
  if (meta.key === "patrones") {
    if (!view.patrones.ok) return { error: view.patrones.error };
    const s = view.patrones.data.summary;
    return {
      total: s.patterns,
      convertible: s.epanet_patterns,
      convertibleLabel: "exportables a EPANET",
      facts: [
        { label: "Asociaciones", value: s.associations },
        { label: "Sin uso", value: s.unused_patterns },
        { label: "Para revisar", value: s.review_patterns },
      ],
    };
  }
  if (!view.controles.ok) return { error: view.controles.error };
  const s = view.controles.data.summary;
  return {
    total: s.controls,
    convertible: s.convertible,
    convertibleLabel: "convertidos a EPANET",
    facts: [
      { label: "Asociaciones", value: s.associations },
      { label: "Elementos únicos", value: s.unique_elements },
      { label: "Para revisar", value: s.not_converted },
    ],
  };
}

function ModuleCard({ meta, view }: { meta: ModuleMeta; view: ModelView | null }) {
  const stats = view ? moduleStats(view, meta) : null;
  const ready = stats && !("error" in stats) ? stats : null;
  const share = ready && ready.total > 0 ? Math.round((ready.convertible / ready.total) * 100) : 0;

  return (
    <Link
      to={meta.to}
      className={cn(
        "group flex flex-col rounded-2xl border bg-card p-5 shadow-panel transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden",
        meta.ring,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span
          className={cn(
            "flex size-11 items-center justify-center rounded-xl",
            meta.soft,
            meta.text,
          )}
        >
          <meta.icon className="size-5" />
        </span>
        <span className="tabular rounded-md bg-muted px-2 py-1 text-[11px] text-muted-foreground">
          {meta.epanet}
        </span>
      </div>
      <h3 className="mt-4 text-lg font-semibold">{meta.title}</h3>

      {ready ? (
        <>
          <p
            className={cn("tabular mt-1 text-4xl font-medium", meta.text)}
            data-testid={`total-${meta.key}`}
          >
            {formatInt(ready.total)}
          </p>
          <div className="mt-4">
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full", meta.solid)}
                style={{ width: `${share}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              <span className="tabular font-medium text-foreground">
                {formatInt(ready.convertible)}
              </span>{" "}
              {ready.convertibleLabel}
            </p>
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-2 border-t pt-4">
            {ready.facts.map((f) => (
              <div key={f.label} className="min-w-0">
                <dd className="tabular text-sm font-medium">{formatInt(f.value)}</dd>
                <dt className="text-[11px] leading-tight text-muted-foreground">{f.label}</dt>
              </div>
            ))}
          </dl>
        </>
      ) : stats && "error" in stats ? (
        <p className="mt-2 flex-1 text-sm text-muted-foreground">
          No disponible en este modelo: {stats.error}
        </p>
      ) : (
        <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{meta.blurb}</p>
      )}

      <span className={cn("mt-5 inline-flex items-center gap-1.5 text-sm font-medium", meta.text)}>
        {view ? `Abrir ${meta.title.toLowerCase()}` : "Ver extractor"}
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

function ModelSummary({ view }: { view: ModelView }) {
  const { openFile, exportFile, exporting } = useModel();
  const input = useRef<HTMLInputElement>(null);
  const o = view.overview;
  const max = Math.max(1, ...o.elementGroups.map((g) => g.active));
  const facts = [
    { label: "Elementos de red", value: formatInt(o.activeElements) },
    { label: "Tablas", value: formatInt(o.tableCount) },
    { label: "Escenarios", value: o.scenarios === null ? "—" : formatInt(o.scenarios) },
    { label: "Alternativas", value: o.alternatives === null ? "—" : formatInt(o.alternatives) },
  ];

  return (
    <section
      aria-labelledby="resumen"
      className="overflow-hidden rounded-2xl border bg-card shadow-panel"
    >
      <div className="bg-blueprint flex flex-wrap items-start justify-between gap-4 border-b p-6">
        <div className="min-w-0">
          <p
            id="resumen"
            className="text-[11px] font-semibold tracking-widest text-muted-foreground uppercase"
          >
            Resumen del modelo
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight break-all">{o.fileName}</h2>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <HardDrive className="size-3.5" />{" "}
              <span className="tabular">{formatBytes(o.fileSize)}</span>
            </span>
            {o.projectName && <span>Proyecto: {o.projectName}</span>}
            {o.schemaVersion && (
              <span>
                Esquema <span className="tabular">{o.schemaVersion}</span>
              </span>
            )}
            <span>
              Leído en <span className="tabular">{view.seconds.toFixed(1)} s</span>
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => input.current?.click()}>
            <FolderOpen /> Cambiar modelo
          </Button>
          <Button disabled={exporting !== null} onClick={() => void exportFile("todo", null)}>
            {exporting === "todo:zip" ? <Loader2 className="animate-spin" /> : <FileArchive />}
            Exportar todo (ZIP)
          </Button>
          <input
            ref={input}
            type="file"
            accept=".sqlite,.db,.wtg"
            aria-label="Cambiar archivo del modelo"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) openFile(file);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <dl className="grid grid-cols-2 gap-3 self-start">
          {facts.map((f) => (
            <div key={f.label} className="rounded-xl bg-muted/60 p-4">
              <dt className="text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
                {f.label}
              </dt>
              <dd className="tabular mt-1 text-2xl font-medium">{f.value}</dd>
            </div>
          ))}
        </dl>
        <div>
          <p className="text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
            Elementos de red por tipo
          </p>
          {o.elementGroups.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              El modelo no declara elementos de red.
            </p>
          ) : (
            <ul className="mt-3 space-y-2.5">
              {o.elementGroups.map((g) => (
                <li
                  key={String(g.typeId)}
                  className="grid grid-cols-[9.5rem_minmax(0,1fr)_5rem] items-center gap-3 text-sm"
                >
                  <span className="truncate">{g.name}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-muted">
                    <span
                      className="block h-full rounded-full bg-primary/70"
                      style={{
                        width: `${Math.max(g.active > 0 ? 1.5 : 0, (g.active / max) * 100)}%`,
                      }}
                    />
                  </span>
                  <span className="tabular text-right text-sm">{formatInt(g.active)}</span>
                </li>
              ))}
            </ul>
          )}
          {o.deletedElements > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              No se cuentan <span className="tabular">{formatInt(o.deletedElements)}</span>{" "}
              elementos marcados como eliminados en el modelo.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Index() {
  const { state } = useModel();
  const view = state.status === "ready" ? state.view : null;

  return (
    <div className="space-y-8">
      {state.status === "ready" ? (
        <ModelSummary view={state.view} />
      ) : (
        <section className="space-y-6">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold tracking-tight text-balance">
              Curvas, patrones y controles de tu modelo WaterGEMS, en un solo lugar
            </h1>
            <p className="mt-3 text-base text-muted-foreground">
              Monta el modelo una vez: se analiza completo y queda listo para revisar y exportar a
              EPANET 2.2, CSV y JSON.
            </p>
          </div>
          {state.status === "loading" ? <LoadingPanel /> : <Dropzone />}
          {state.status === "error" && (
            <Notice title={`No se pudo montar ${state.fileName}`}>
              <p>{state.message}</p>
            </Notice>
          )}
          <ul className="grid gap-3 text-sm text-muted-foreground sm:grid-cols-3">
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
              El archivo se abre en modo de solo lectura; nunca se modifica.
            </li>
            <li className="flex items-start gap-2.5">
              <HardDrive className="mt-0.5 size-4 shrink-0 text-primary" />
              Todo se procesa en este equipo, sin conexión a Internet.
            </li>
            <li className="flex items-start gap-2.5">
              <PackageCheck className="mt-0.5 size-4 shrink-0 text-primary" />
              Mismos archivos de salida que los tres extractores originales.
            </li>
          </ul>
        </section>
      )}

      <section aria-label="Extractores" className="space-y-4">
        {view && <h2 className="text-lg font-semibold tracking-tight">Extractores</h2>}
        <div className="grid gap-4 md:grid-cols-3">
          {MODULES.map((meta) => (
            <ModuleCard key={meta.key} meta={meta} view={view} />
          ))}
        </div>
      </section>
    </div>
  );
}
