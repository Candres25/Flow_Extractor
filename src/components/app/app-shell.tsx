import { Link } from "@tanstack/react-router";
import { House, Lock, X } from "lucide-react";
import type { ReactNode } from "react";

import { APP_NAME, BrandMark } from "@/components/app/brand";
import { MODULES } from "@/components/app/modules";
import { useModel } from "@/components/model/model-context";
import { formatBytes, formatInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ModelView, ModuleKey } from "@/engine/protocol";

function moduleCount(view: ModelView, key: ModuleKey): number | null {
  if (key === "curvas") return view.curvas.ok ? view.curvas.data.summary.curvas : null;
  if (key === "patrones") return view.patrones.ok ? view.patrones.data.summary.patterns : null;
  return view.controles.ok ? view.controles.data.summary.controls : null;
}

const navBase =
  "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";
const navActive = "bg-sidebar-accent text-sidebar-accent-foreground";

export function AppShell({ children }: { children: ReactNode }) {
  const { state, closeModel } = useModel();
  const view = state.status === "ready" ? state.view : null;

  return (
    <div className="flex min-h-screen flex-col bg-background md:h-screen md:flex-row md:overflow-hidden">
      <aside className="flex shrink-0 flex-col bg-sidebar text-sidebar-foreground md:w-64">
        <Link to="/" className="flex items-center gap-3 px-5 pt-5 pb-4">
          <BrandMark className="size-9 shrink-0" />
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-semibold text-sidebar-accent-foreground">
              {APP_NAME}
            </span>
            <span className="block truncate text-xs text-sidebar-foreground/60">
              CAQJ
            </span>
            <span className="mt-1 block text-[10px] leading-relaxed text-sidebar-foreground/60">
              General Public License v3.0.
            </span>
          </span>
        </Link>

        <nav
          aria-label="Secciones"
          className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-visible"
        >
          <Link
            to="/"
            className={navBase}
            activeProps={{ className: navActive }}
            activeOptions={{ exact: true }}
          >
            <House className="size-4 shrink-0" />
            <span>Inicio</span>
          </Link>
          <p className="hidden px-3 pt-4 pb-1 text-[11px] font-semibold tracking-widest text-sidebar-foreground/40 uppercase md:block">
            Extractores
          </p>
          {MODULES.map((m) => {
            const count = view ? moduleCount(view, m.key) : null;
            return (
              <Link
                key={m.key}
                to={m.to}
                className={navBase}
                activeProps={{ className: navActive }}
              >
                <m.icon className="size-4 shrink-0" />
                <span className="flex-1">{m.title}</span>
                {count !== null && (
                  <span className="tabular rounded-md bg-sidebar-border px-1.5 py-0.5 text-[11px] text-sidebar-foreground/80">
                    {formatInt(count)}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto hidden space-y-3 p-4 md:block">
          {view ? (
            <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/50 p-3">
              <p className="text-[11px] font-semibold tracking-widest text-sidebar-foreground/45 uppercase">
                Modelo montado
              </p>
              <p className="mt-1 text-sm font-medium break-all text-sidebar-accent-foreground">
                {view.overview.fileName}
              </p>
              <p className="tabular mt-0.5 text-xs text-sidebar-foreground/60">
                {formatBytes(view.overview.fileSize)}
              </p>
              <button
                type="button"
                onClick={closeModel}
                className="mt-3 inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-sidebar-foreground/70 hover:text-sidebar-accent-foreground"
              >
                <X className="size-3.5" /> Cerrar modelo
              </button>
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-sidebar-foreground/50">
              Ningún modelo montado.
            </p>
          )}
          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-sidebar-foreground/45">
            <Lock className="mt-0.5 size-3 shrink-0" />
            Solo lectura. El modelo se procesa en este equipo y no se envía a Internet.
          </p>
        </div>
      </aside>

      <main className={cn("min-w-0 flex-1 md:overflow-y-auto")}>
        <div className="mx-auto w-full max-w-6xl px-5 py-6 md:px-8 md:py-8">{children}</div>
      </main>
      <span className="sr-only">{APP_NAME}</span>
    </div>
  );
}
