// Utilidades de formato que reproducen el comportamiento de los programas
// originales en Python, para que los archivos exportados sean idénticos.

export type Scalar = string | number | null | undefined | Uint8Array;

/** str() de Python para valores escalares leídos de SQLite. */
export function pyStr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "number") return String(value);
  return String(value);
}

/** repr() de un float de Python (p. ej. 1.0, 0.85, 1e-07). */
export function pyFloat(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "number") return String(value);
  if (Number.isNaN(value)) return "nan";
  if (!Number.isFinite(value)) return value > 0 ? "inf" : "-inf";
  if (Number.isInteger(value) && Math.abs(value) < 1e16) return `${value}.0`;
  const text = String(value);
  const match = /^(-?[\d.]+)e([+-])(\d+)$/.exec(text);
  if (!match) return text;
  const mantissa = match[1] ?? "";
  const sign = match[2] ?? "+";
  const digits = (match[3] ?? "").padStart(2, "0");
  return `${mantissa}e${sign}${digits}`;
}

function stripZeros(text: string): string {
  if (!text.includes(".")) return text;
  return text.replace(/0+$/, "").replace(/\.$/, "");
}

/** Equivalente a number() de los extractores: entero si lo es, o decimales fijos sin ceros finales. */
export function fixedNumber(value: unknown, decimals: number, emptyOnInvalid: boolean): string {
  if (value === null || value === undefined) {
    if (emptyOnInvalid) return "";
    throw new TypeError("valor nulo");
  }
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (Number.isNaN(n) && !(typeof value === "number")) {
    if (emptyOnInvalid) return String(value);
    throw new TypeError("valor no numérico");
  }
  if (!Number.isFinite(n)) {
    if (emptyOnInvalid) return "";
    throw new TypeError("valor no finito");
  }
  const rounded = Math.round(n);
  if (Math.abs(n - rounded) < 1e-10) return String(rounded === 0 ? 0 : rounded);
  return stripZeros(n.toFixed(decimals));
}

/** format(v, ".12g") de Python. */
export function g12(value: number): string {
  if (Number.isNaN(value)) return "nan";
  if (!Number.isFinite(value)) return value > 0 ? "inf" : "-inf";
  if (value === 0) return Object.is(value, -0) ? "-0" : "0";
  const exponential = value.toExponential(11);
  const [mantissa = "", expText = "0"] = exponential.split("e");
  const exp = Number(expText);
  if (exp < -4 || exp >= 12) {
    const sign = exp < 0 ? "-" : "+";
    return `${stripZeros(mantissa)}e${sign}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  return stripZeros(value.toFixed(Math.max(0, 11 - exp)));
}

/** math.isclose de Python. */
export function isClose(a: number, b: number, relTol = 1e-9, absTol = 0): boolean {
  if (a === b) return true;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const diff = Math.abs(b - a);
  return diff <= Math.abs(relTol * b) || diff <= Math.abs(relTol * a) || diff <= absTol;
}

/** round() de Python (mitad al par) a entero. */
export function pyRound(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** float() de Python: lanza si no es convertible. */
export function pyFloatOf(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim());
    if (!Number.isNaN(n)) return n;
  }
  throw new TypeError(`no se puede convertir a número: ${String(value)}`);
}

interface UtcParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  micro: number;
}

/** datetime.fromtimestamp(seconds, utc); lanza fuera del rango de años 1..9999. */
export function utcFromTimestamp(seconds: number): UtcParts {
  if (!Number.isFinite(seconds)) throw new RangeError("marca de tiempo no válida");
  const totalMicro = Math.round(seconds * 1e6);
  const wholeSeconds = Math.floor(totalMicro / 1e6);
  const micro = totalMicro - wholeSeconds * 1e6;
  const date = new Date(wholeSeconds * 1000);
  const year = date.getUTCFullYear();
  if (Number.isNaN(year) || year < 1 || year > 9999) throw new RangeError("año fuera de rango");
  return {
    year,
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    micro,
  };
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** datetime.isoformat() en UTC. */
export function utcIso(seconds: number): string {
  const p = utcFromTimestamp(seconds);
  const frac = p.micro ? `.${pad(p.micro, 6)}` : "";
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${frac}+00:00`;
}

/** strftime("%I:%M %p").lstrip("0") en UTC, p. ej. "6:30 AM". */
export function clockText(seconds: number): string {
  const p = utcFromTimestamp(seconds);
  const hour12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${pad(hour12)}:${pad(p.minute)} ${p.hour < 12 ? "AM" : "PM"}`.replace(/^0+/, "");
}

/** Comparación de cadenas por punto de código, como sorted() de Python. */
export function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function csvCell(value: unknown, delimiter: string): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "string" ? value : String(value);
  if (
    text.includes(delimiter) ||
    text.includes('"') ||
    text.includes("\n") ||
    text.includes("\r")
  ) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** csv.writer de Python (QUOTE_MINIMAL, fin de línea \r\n). */
export class CsvWriter {
  private readonly parts: string[] = [];
  constructor(private readonly delimiter: string) {}
  row(values: readonly unknown[]): void {
    const line =
      values.length === 1 && (values[0] === "" || values[0] === null || values[0] === undefined)
        ? '""'
        : values.map((v) => csvCell(v, this.delimiter)).join(this.delimiter);
    this.parts.push(line, "\r\n");
  }
  toString(): string {
    return this.parts.join("");
  }
}

export const BOM = "\uFEFF";
