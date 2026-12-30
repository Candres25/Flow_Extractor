import { useState } from "react";

import { DataTable, type Column } from "@/components/app/data-table";
import { CodePreview, Notice, StatusBadge } from "@/components/app/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useModel } from "@/components/model/model-context";
import type { ValveControl } from "@/engine/derived";
import type { TextPreview } from "@/engine/protocol";
import { formatInt, formatValue } from "@/lib/format";

/** Presión escrita con punto o coma decimal: vacío → null; texto no válido → undefined. */
function parsePressure(text: string): number | null | undefined {
  const clean = text.trim().replace(",", ".");
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

function BaseInput({ valve }: { valve: ValveControl }) {
  const { setValveBases } = useModel();
  const [text, setText] = useState(valve.base === null ? "" : String(valve.base));
  const parsed = parsePressure(text);
  const commit = () => {
    if (parsed !== undefined && parsed !== valve.base)
      void setValveBases({ [valve.element_id]: parsed });
  };
  return (
    <Input
      value={text}
      inputMode="decimal"
      placeholder="Presión"
      aria-label={`Ajuste base de ${valve.element_label}`}
      aria-invalid={parsed === undefined}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      className="h-8 w-28 text-right aria-invalid:border-destructive"
    />
  );
}

const columns: Column<ValveControl>[] = [
  { header: "ID elemento", cell: (v) => v.element_id, align: "right" },
  { header: "Válvula", cell: (v) => <span className="font-medium">{v.element_label}</span> },
  { header: "Patrón", cell: (v) => v.pattern_label, className: "max-w-56 truncate" },
  { header: "Controles", cell: (v) => formatInt(v.steps.length), align: "right" },
  {
    header: "Valor en el modelo",
    cell: (v) => (
      <span title={v.stored_source}>
        {v.stored_setting === null ? "—" : formatValue(v.stored_setting)}
      </span>
    ),
    align: "right",
  },
  // La clave recrea el campo cuando el ajuste cambia desde fuera (acciones para todas).
  {
    header: "Ajuste base (m o psi)",
    cell: (v) => (v.active ? <BaseInput key={`${v.element_id}:${v.base ?? ""}`} valve={v} /> : "—"),
  },
  {
    header: "EPANET",
    cell: (v) => (
      <StatusBadge
        status={
          !v.active
            ? "REVISAR ALTERNATIVA"
            : v.base === null
              ? "REVISAR: FALTA AJUSTE"
              : "CONVERTIDO"
        }
      />
    ),
  },
];

const searchText = (v: ValveControl) =>
  `${v.element_id} ${v.element_label} ${v.pattern_label}`.toLowerCase();

/** Curvas de válvulas de presión convertidas en líneas [CONTROLS]. */
export function ValveControls({
  valves,
  preview,
}: {
  valves: ValveControl[];
  preview: TextPreview;
}) {
  const { exportFile, setValveBases } = useModel();
  const [all, setAll] = useState("");
  const allValue = parsePressure(all);
  const active = valves.filter((v) => v.active);
  const pending = active.filter((v) => v.base === null).length;
  const stored = active.filter((v) => v.stored_setting !== null);
  const file = "CONTROLES_VALVULAS_PRESION_EPANET_2.2.txt";

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Cada cambio del patrón se convierte en un control: ajuste = multiplicador × ajuste base. Se
        añaden también a la vista previa de Controles.
      </p>
      {pending > 0 && (
        <Notice title={`Falta el ajuste base de ${formatInt(pending)} válvula(s)`}>
          <p>
            Escribe la presión de ajuste en la unidad de tu modelo EPANET (m o psi). Si el patrón ya
            contiene presiones y no multiplicadores, escribe 1. Hasta entonces sus líneas quedan
            comentadas y EPANET las ignora.
          </p>
        </Notice>
      )}
      <DataTable
        rows={valves}
        columns={columns}
        rowKey={(v) => `${v.element_id}:${v.pattern_id}`}
        searchText={searchText}
        searchPlaceholder="Buscar por válvula, ID o patrón"
        noun="curvas de válvulas de presión"
        toolbar={
          active.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={all}
                inputMode="decimal"
                placeholder="Presión"
                aria-label="Ajuste base para todas las válvulas"
                aria-invalid={allValue === undefined}
                onChange={(e) => setAll(e.target.value)}
                className="w-28 bg-card text-right aria-invalid:border-destructive"
              />
              <Button
                variant="outline"
                size="sm"
                disabled={typeof allValue !== "number"}
                onClick={() =>
                  void setValveBases(
                    Object.fromEntries(active.map((v) => [v.element_id, allValue ?? null])),
                  )
                }
              >
                Aplicar a todas
              </Button>
              {stored.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void setValveBases(
                      Object.fromEntries(stored.map((v) => [v.element_id, v.stored_setting])),
                    )
                  }
                >
                  Usar valores del modelo
                </Button>
              )}
            </div>
          )
        }
        footnote={
          stored.length > 0
            ? "El valor del modelo está en la unidad interna de WaterGEMS: compruébala antes de usarlo."
            : undefined
        }
      />
      <CodePreview
        preview={preview}
        label={file}
        onDownload={() => void exportFile("curvas", file)}
      />
    </div>
  );
}
