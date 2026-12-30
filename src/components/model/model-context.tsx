import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import type {
  CurveDetail,
  ExportResult,
  ExportTarget,
  ModelView,
  PatternDetail,
  Request,
  Response,
  ValveUpdate,
} from "@/engine/protocol";
import type { SqlValue } from "@/engine/db";

export type ModelState =
  | { status: "idle" }
  | { status: "loading"; fileName: string; fileSize: number; message: string; fraction: number }
  | { status: "ready"; view: ModelView }
  | { status: "error"; fileName: string; message: string };

interface ModelContextValue {
  state: ModelState;
  openFile: (file: File) => void;
  closeModel: () => void;
  /** Genera y descarga un archivo (o el ZIP del módulo si file es null). */
  exportFile: (target: ExportTarget, file: string | null) => Promise<void>;
  exporting: string | null;
  curveDetail: (curveId: string) => Promise<CurveDetail>;
  patternDetail: (patternId: SqlValue) => Promise<PatternDetail>;
  /** Ajuste base por ID de válvula de presión; null lo quita. */
  setValveBases: (bases: Record<string, number | null>) => Promise<void>;
}

const ModelContext = createContext<ModelContextValue | null>(null);

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type Ask = Request extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never;

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function ModelProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ModelState>({ status: "idle" });
  const [exporting, setExporting] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, Pending>());
  const nextId = useRef(1);
  const loadingName = useRef("");

  const dropWorker = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
    for (const p of pending.current.values()) p.reject(new Error("El modelo se cerró."));
    pending.current.clear();
  }, []);

  useEffect(() => dropWorker, [dropWorker]);

  const startWorker = useCallback(() => {
    const worker = new Worker(new URL("../../engine/worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (event: MessageEvent<Response>) => {
      const message = event.data;
      if (message.type === "progress") {
        setState((prev) =>
          prev.status === "loading"
            ? { ...prev, message: message.message, fraction: message.fraction }
            : prev,
        );
      } else if (message.type === "loaded") {
        setState({ status: "ready", view: message.view });
      } else if (message.type === "failed") {
        setState({ status: "error", fileName: loadingName.current, message: message.message });
      } else {
        const entry = pending.current.get(message.id);
        pending.current.delete(message.id);
        if (!entry) return;
        if (message.ok) entry.resolve(message.result);
        else entry.reject(new Error(message.error));
      }
    };
    worker.onerror = (event) => {
      setState((prev) =>
        prev.status === "loading"
          ? {
              status: "error",
              fileName: prev.fileName,
              message: event.message || "No se pudo leer el modelo.",
            }
          : prev,
      );
    };
    workerRef.current = worker;
    return worker;
  }, []);

  const openFile = useCallback(
    (file: File) => {
      dropWorker();
      loadingName.current = file.name;
      setState({
        status: "loading",
        fileName: file.name,
        fileSize: file.size,
        message: "Preparando…",
        fraction: 0,
      });
      const request: Request = { type: "open", file };
      startWorker().postMessage(request);
    },
    [dropWorker, startWorker],
  );

  const closeModel = useCallback(() => {
    dropWorker();
    setState({ status: "idle" });
  }, [dropWorker]);

  const ask = useCallback(<T,>(request: Ask): Promise<T> => {
    const worker = workerRef.current;
    if (!worker) return Promise.reject(new Error("No hay ningún modelo montado."));
    const id = nextId.current++;
    return new Promise<T>((resolve, reject) => {
      pending.current.set(id, { resolve: resolve as (value: unknown) => void, reject });
      worker.postMessage({ ...request, id } as Request);
    });
  }, []);

  const exportFile = useCallback(
    async (target: ExportTarget, file: string | null) => {
      const label = file ?? (target === "todo" ? "paquete completo" : "paquete ZIP");
      setExporting(`${target}:${file ?? "zip"}`);
      try {
        const result = await ask<ExportResult>({ type: "export", target, file });
        download(result.blob, result.fileName);
        toast.success("Exportación lista", { description: result.fileName });
      } catch (error) {
        toast.error(`No se pudo exportar ${label}`, {
          description: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setExporting(null);
      }
    },
    [ask],
  );

  const curveDetail = useCallback(
    (curveId: string) => ask<CurveDetail>({ type: "curveDetail", curveId }),
    [ask],
  );
  const patternDetail = useCallback(
    (patternId: SqlValue) => ask<PatternDetail>({ type: "patternDetail", patternId }),
    [ask],
  );

  const setValveBases = useCallback(
    async (bases: Record<string, number | null>) => {
      try {
        const update = await ask<ValveUpdate>({ type: "valveBases", bases });
        setState((prev) => {
          if (prev.status !== "ready") return prev;
          const { curvas, controles } = prev.view;
          return {
            status: "ready",
            view: {
              ...prev.view,
              curvas: curvas.ok
                ? {
                    ok: true,
                    data: {
                      ...curvas.data,
                      valves: update.valves,
                      valvesEpanet: update.valvesEpanet,
                    },
                  }
                : curvas,
              controles:
                controles.ok && update.controlsEpanet
                  ? { ok: true, data: { ...controles.data, epanet: update.controlsEpanet } }
                  : controles,
            },
          };
        });
      } catch (error) {
        toast.error("No se pudo aplicar el ajuste base", {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [ask],
  );

  const value = useMemo(
    () => ({
      state,
      openFile,
      closeModel,
      exportFile,
      exporting,
      curveDetail,
      patternDetail,
      setValveBases,
    }),
    [state, openFile, closeModel, exportFile, exporting, curveDetail, patternDetail, setValveBases],
  );
  return <ModelContext.Provider value={value}>{children}</ModelContext.Provider>;
}

export function useModel(): ModelContextValue {
  const value = useContext(ModelContext);
  if (!value) throw new Error("useModel debe usarse dentro de ModelProvider");
  return value;
}
