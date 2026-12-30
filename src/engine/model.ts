// Resumen general del modelo montado (independiente de los tres extractores).
import type { Db } from "./db";

export interface ElementGroup {
  typeId: number | null;
  name: string;
  active: number;
  deleted: number;
}

export interface ModelOverview {
  fileName: string;
  fileSize: number;
  tableCount: number;
  projectName: string | null;
  schemaVersion: string | null;
  scenarios: number | null;
  alternatives: number | null;
  activeElements: number;
  deletedElements: number;
  elementGroups: ElementGroup[];
}

// Nombres visibles de los tipos de elemento de red de WaterGEMS.
const ELEMENT_NAMES: Record<number, string> = {
  26: "Nodos",
  52: "Tanques",
  55: "Nodos de unión",
  56: "Reservorios",
  60: "Válvulas FCV",
  61: "Válvulas",
  64: "Válvulas de presión",
  68: "Bombas",
  69: "Tuberías",
  73: "Nodos de cliente",
};

export async function readOverview(
  db: Db,
  fileName: string,
  fileSize: number,
): Promise<ModelOverview> {
  const tables = new Set(db.tables);
  const overview: ModelOverview = {
    fileName,
    fileSize,
    tableCount: tables.size,
    projectName: null,
    schemaVersion: null,
    scenarios: null,
    alternatives: null,
    activeElements: 0,
    deletedElements: 0,
    elementGroups: [],
  };
  const safe = async <T>(run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch {
      return null;
    }
  };

  if (tables.has("HMIDomainElement")) {
    const cols = await db.columns("HMIDomainElement");
    const deletedExpr = cols.includes("IsDeleted")
      ? "SUM(CASE WHEN IsDeleted THEN 1 ELSE 0 END)"
      : "0";
    const rows = await safe(() =>
      db.rows(
        `SELECT DomainElementTypeID, COUNT(*), ${deletedExpr} FROM HMIDomainElement GROUP BY 1`,
      ),
    );
    for (const r of rows ?? []) {
      const typeId = typeof r[0] === "number" ? r[0] : null;
      const total = Number(r[1] ?? 0);
      const deleted = Number(r[2] ?? 0);
      overview.elementGroups.push({
        typeId,
        name:
          (typeId !== null ? ELEMENT_NAMES[typeId] : undefined) ??
          (typeId !== null ? `Tipo ${typeId}` : "Sin tipo"),
        active: total - deleted,
        deleted,
      });
      overview.activeElements += total - deleted;
      overview.deletedElements += deleted;
    }
    overview.elementGroups.sort((a, b) => b.active - a.active);
  }
  if (tables.has("HMIDomainDataSet")) {
    const rows = await safe(() => db.rows("SELECT Name FROM HMIDomainDataSet LIMIT 1"));
    const name = rows?.[0]?.[0];
    if (typeof name === "string" && name.trim()) overview.projectName = name.trim();
  }
  if (tables.has("HMISchemaVersionInfo")) {
    const rows = await safe(() =>
      db.rows("SELECT Value FROM HMISchemaVersionInfo WHERE Name='HMICoreSchemaVersion' LIMIT 1"),
    );
    const value = rows?.[0]?.[0];
    if (value !== null && value !== undefined) overview.schemaVersion = String(value);
  }
  const countActive = async (table: string) => {
    if (!tables.has(table)) return null;
    const cols = await db.columns(table);
    const where = cols.includes("IsDeleted") ? " WHERE NOT IsDeleted OR IsDeleted IS NULL" : "";
    const rows = await safe(() => db.rows(`SELECT COUNT(*) FROM ${table}${where}`));
    return rows ? Number(rows[0]?.[0] ?? 0) : null;
  };
  overview.scenarios = await countActive("HMIScenario");
  overview.alternatives = await countActive("HMIAlternative");
  return overview;
}
