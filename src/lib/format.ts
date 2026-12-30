const integer = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 6 });

export const formatInt = (value: number) => integer.format(value);

export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return decimal.format(value);
  return String(value);
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export type Tone = "success" | "warning" | "muted";

/** Color del estado de conversión a EPANET de curvas, patrones y controles. */
export function statusTone(status: string): Tone {
  const s = status.toUpperCase();
  if (s.startsWith("CONVERTI") || s.startsWith("DEFINICIÓN")) return "success";
  if (s.startsWith("REVIS") || s.startsWith("REQUIERE")) return "warning";
  return "muted";
}
