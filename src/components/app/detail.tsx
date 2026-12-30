import { Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/** Panel lateral con el detalle del registro seleccionado. */
export function DetailSheet({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b p-6 text-left">
          <SheetTitle className="break-words">{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="space-y-6 p-6">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ElementList({
  items,
  total,
}: {
  items: { key: string; label: string; meta: string }[];
  total: number;
}) {
  if (total === 0)
    return <p className="text-sm text-muted-foreground">Sin elementos de red asociados.</p>;
  return (
    <div>
      <ul className="max-h-64 divide-y overflow-y-auto rounded-xl border text-sm">
        {items.map((item) => (
          <li key={item.key} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="min-w-0 truncate font-medium">{item.label}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{item.meta}</span>
          </li>
        ))}
      </ul>
      {total > items.length && (
        <p className="mt-2 text-xs text-muted-foreground">
          Se muestran {items.length} de {total.toLocaleString("es-CO")}. La exportación incluye
          todos.
        </p>
      )}
    </div>
  );
}

type Loaded<T> =
  { status: "loading" } | { status: "ready"; data: T } | { status: "error"; message: string };

/** Pide el detalle al motor cada vez que cambia la clave seleccionada. */
export function useDetail<T>(key: string | null, load: () => Promise<T>): Loaded<T> | null {
  const [state, setState] = useState<Loaded<T> | null>(null);
  useEffect(() => {
    if (key === null) {
      setState(null);
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    load().then(
      (data) => !cancelled && setState({ status: "ready", data }),
      (error: unknown) =>
        !cancelled &&
        setState({
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        }),
    );
    return () => {
      cancelled = true;
    };
    // load depende solo de la clave seleccionada
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export function DetailLoader<T>({
  state,
  children,
}: {
  state: Loaded<T> | null;
  children: (data: T) => ReactNode;
}) {
  if (!state || state.status === "loading") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Cargando detalle…
      </p>
    );
  }
  if (state.status === "error") return <p className="text-sm text-destructive">{state.message}</p>;
  return <>{children(state.data)}</>;
}
