import {
  Check,
  ChevronDown,
  Copy,
  Download,
  FileArchive,
  FileText,
  Loader2,
  TriangleAlert,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { useModel } from "@/components/model/model-context";
import type { ModuleKey, TextPreview } from "@/engine/protocol";
import { formatBytes, statusTone, type Tone } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONES: Record<Tone, string> = {
  success: "bg-success/12 text-success",
  warning: "bg-warning/15 text-warning",
  muted: "bg-muted text-muted-foreground",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-wide whitespace-nowrap",
        TONES[statusTone(status)],
        className,
      )}
    >
      {status}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-panel">
      <p className="text-[11px] font-semibold tracking-widest text-muted-foreground uppercase">
        {label}
      </p>
      <p className={cn("tabular mt-1.5 text-2xl font-medium", accent)}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <div className="mt-1 text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

export function LoadingPanel() {
  const { state } = useModel();
  if (state.status !== "loading") return null;
  const percent = Math.round(state.fraction * 100);
  return (
    <div className="rounded-2xl border bg-card p-8 shadow-panel" aria-live="polite">
      <div className="flex items-center gap-3">
        <Loader2 className="size-5 animate-spin text-primary" />
        <p className="text-base font-semibold">Montando el modelo…</p>
      </div>
      <p className="mt-1 text-sm break-all text-muted-foreground">
        {state.fileName} · {formatBytes(state.fileSize)}
      </p>
      <Progress value={percent} className="mt-6 h-2" aria-label="Avance de la extracción" />
      <div className="mt-2 flex justify-between gap-4 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">{state.message}</span>
        <span className="tabular shrink-0">{percent}%</span>
      </div>
    </div>
  );
}

export function ExportMenu({ module, files }: { module: ModuleKey; files: string[] }) {
  const { exportFile, exporting } = useModel();
  const busy = exporting !== null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
          Exportar
          <ChevronDown className="opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuItem onSelect={() => void exportFile(module, null)}>
          <FileArchive />
          <span className="font-medium">Paquete ZIP con todo</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Archivos individuales
        </DropdownMenuLabel>
        {files.map((file) => (
          <DropdownMenuItem key={file} onSelect={() => void exportFile(module, file)}>
            <FileText />
            <span className="tabular truncate text-xs">{file}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CodePreview({
  preview,
  label,
  onDownload,
}: {
  preview: TextPreview;
  label: string;
  onDownload?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(preview.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="overflow-hidden rounded-xl border bg-code shadow-panel">
      <div className="flex items-center justify-between gap-3 border-b border-code-foreground/10 px-4 py-2">
        <span className="tabular truncate text-xs text-code-foreground/70">{label}</span>
        <div className="flex shrink-0 gap-1">
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-code-foreground/80 hover:bg-code-foreground/10"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copiado" : "Copiar"}
          </button>
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-code-foreground/80 hover:bg-code-foreground/10"
            >
              <Download className="size-3.5" /> Descargar
            </button>
          )}
        </div>
      </div>
      <pre className="tabular max-h-[60vh] overflow-auto p-4 text-xs leading-relaxed text-code-foreground">
        {preview.text}
      </pre>
      {preview.truncated && (
        <p className="border-t border-code-foreground/10 px-4 py-2 text-xs text-code-foreground/60">
          Vista previa recortada. El archivo descargado está completo.
        </p>
      )}
    </div>
  );
}
