import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatInt } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  align?: "right";
}

interface Props<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T, index: number) => string;
  /** Texto en minúsculas sobre el que se busca. */
  searchText: (row: T) => string;
  searchPlaceholder: string;
  noun: string;
  onRowClick?: (row: T) => void;
  selectedKey?: string | null;
  toolbar?: ReactNode;
  footnote?: ReactNode;
  pageSize?: number;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchText,
  searchPlaceholder,
  noun,
  onRowClick,
  selectedKey,
  toolbar,
  footnote,
  pageSize = 50,
}: Props<T>) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((row) => searchText(row).includes(q)) : rows;
  }, [rows, query, searchText]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  useEffect(() => setPage(0), [query, rows]);
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * pageSize, (current + 1) * pageSize);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="bg-card pl-9"
          />
        </div>
        {toolbar}
        <p className="tabular ml-auto text-xs text-muted-foreground">
          {formatInt(filtered.length)} {noun}
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-panel">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/60 hover:bg-muted/60">
              {columns.map((c) => (
                <TableHead
                  key={c.header}
                  className={cn(
                    "h-10 text-xs font-semibold whitespace-nowrap",
                    c.align === "right" && "text-right",
                  )}
                >
                  {c.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="py-10 text-center text-sm text-muted-foreground"
                >
                  {rows.length === 0
                    ? `El modelo no contiene ${noun}.`
                    : "Ningún resultado coincide con la búsqueda."}
                </TableCell>
              </TableRow>
            )}
            {visible.map((row, i) => {
              const key = rowKey(row, current * pageSize + i);
              return (
                <TableRow
                  key={key}
                  data-state={selectedKey === key ? "selected" : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                  tabIndex={onRowClick ? 0 : undefined}
                  className={cn(
                    onRowClick &&
                      "cursor-pointer focus-visible:bg-accent focus-visible:outline-hidden",
                  )}
                >
                  {columns.map((c) => (
                    <TableCell
                      key={c.header}
                      className={cn(
                        "py-2.5 text-sm",
                        c.align === "right" && "tabular text-right",
                        c.className,
                      )}
                    >
                      {c.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted-foreground">{footnote}</div>
        {pages > 1 && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft /> Anterior
            </Button>
            <span className="tabular text-xs text-muted-foreground">
              Página {formatInt(current + 1)} de {formatInt(pages)}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={current >= pages - 1}
              onClick={() => setPage(current + 1)}
            >
              Siguiente <ChevronRight />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
