import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { Dropzone } from "@/components/app/dropzone";
import { moduleMeta } from "@/components/app/modules";
import { LoadingPanel, Notice } from "@/components/app/parts";
import { useModel } from "@/components/model/model-context";
import type { ModelView, ModuleKey } from "@/engine/protocol";
import { cn } from "@/lib/utils";

interface Props<T> {
  module: ModuleKey;
  subtitle: string;
  pick: (view: ModelView) => { ok: true; data: T } | { ok: false; error: string };
  actions?: (data: T) => ReactNode;
  children: (data: T, view: ModelView) => ReactNode;
}

/** Encabezado común de un extractor y manejo de los estados sin modelo, cargando y con error. */
export function ModulePage<T>({ module, subtitle, pick, actions, children }: Props<T>) {
  const { state } = useModel();
  const meta = moduleMeta(module);
  const picked = state.status === "ready" ? pick(state.view) : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <span
            className={cn(
              "flex size-12 shrink-0 items-center justify-center rounded-xl",
              meta.soft,
              meta.text,
            )}
          >
            <meta.icon className="size-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">{meta.title}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        {picked?.ok && actions?.(picked.data)}
      </header>

      {state.status === "idle" && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Monta un modelo para ver sus {meta.title.toLowerCase()}. Un mismo modelo alimenta los
            tres extractores.
          </p>
          <Dropzone compact />
        </div>
      )}
      {state.status === "loading" && <LoadingPanel />}
      {state.status === "error" && (
        <Notice title={`No se pudo montar ${state.fileName}`}>
          <p>{state.message}</p>
          <Link
            to="/"
            className="mt-2 inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
          >
            <ArrowLeft className="size-3.5" /> Volver al inicio
          </Link>
        </Notice>
      )}
      {picked && !picked.ok && (
        <Notice title={`Este modelo no permite extraer ${meta.title.toLowerCase()}`}>
          <p>{picked.error}</p>
        </Notice>
      )}
      {state.status === "ready" && picked?.ok && children(picked.data, state.view)}
    </div>
  );
}

export function parseTab<T extends string>(
  search: Record<string, unknown>,
  allowed: readonly T[],
): { tab?: T } {
  const raw = search["tab"];
  return typeof raw === "string" && (allowed as readonly string[]).includes(raw)
    ? { tab: raw as T }
    : {};
}
