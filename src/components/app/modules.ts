import { Activity, ChartSpline, SlidersHorizontal, type LucideIcon } from "lucide-react";

import type { ModuleKey } from "@/engine/protocol";

export interface ModuleMeta {
  key: ModuleKey;
  to: "/curvas" | "/patrones" | "/controles";
  title: string;
  icon: LucideIcon;
  blurb: string;
  epanet: string;
  /** Clases de color del módulo (texto, fondo suave, barra). */
  text: string;
  soft: string;
  solid: string;
  ring: string;
}

export const MODULES: ModuleMeta[] = [
  {
    key: "curvas",
    to: "/curvas",
    title: "Curvas",
    icon: ChartSpline,
    blurb: "Curvas de bombas, eficiencia, GPV, tanques y series X/Y con sus elementos asociados.",
    epanet: "[CURVES]",
    text: "text-curves",
    soft: "bg-curves/10",
    solid: "bg-curves",
    ring: "hover:border-curves/50",
  },
  {
    key: "patrones",
    to: "/patrones",
    title: "Patrones",
    icon: Activity,
    blurb: "Patrones de demanda, nivel, velocidad y ajuste, con los elementos que los usan.",
    epanet: "[PATTERNS]",
    text: "text-patterns",
    soft: "bg-patterns/10",
    solid: "bg-patterns",
    ring: "hover:border-patterns/50",
  },
  {
    key: "controles",
    to: "/controles",
    title: "Controles",
    icon: SlidersHorizontal,
    blurb: "Controles lógicos con sus condiciones, acciones y elementos de la red.",
    epanet: "[CONTROLS]",
    text: "text-controls",
    soft: "bg-controls/10",
    solid: "bg-controls",
    ring: "hover:border-controls/50",
  },
];

export const moduleMeta = (key: ModuleKey): ModuleMeta =>
  MODULES.find((m) => m.key === key) ?? MODULES[0]!;
