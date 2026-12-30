import { FileUp } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useModel } from "@/components/model/model-context";
import { cn } from "@/lib/utils";

export function Dropzone({ compact = false }: { compact?: boolean }) {
  const { openFile } = useModel();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) openFile(file);
      }}
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-card/80 text-center transition-colors",
        compact ? "gap-3 px-6 py-8" : "gap-4 px-6 py-12",
        over ? "border-primary bg-primary/5" : "border-input",
      )}
    >
      <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <FileUp className="size-6" />
      </span>
      <div>
        <p className="text-base font-semibold">Arrastra aquí tu modelo WaterGEMS</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Base SQLite del proyecto (<span className="tabular text-xs">.wtg.sqlite</span>,{" "}
          <span className="tabular text-xs">.sqlite</span> o{" "}
          <span className="tabular text-xs">.db</span>), hasta 3 GB
        </p>
      </div>
      <Button size="lg" onClick={() => input.current?.click()}>
        Montar modelo
      </Button>
      <input
        ref={input}
        type="file"
        accept=".sqlite,.db,.wtg"
        aria-label="Archivo del modelo WaterGEMS"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) openFile(file);
          e.target.value = "";
        }}
      />
    </div>
  );
}
