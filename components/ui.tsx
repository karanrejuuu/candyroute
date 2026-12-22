import type { ReactNode } from "react";
import type { Level, Product } from "@/lib/store";

export function Candy({ product, qty }: { product: Pick<Product, "name" | "colour">; qty: number }) {
  return (
    <span className="candy num" style={{ "--c": product.colour } as React.CSSProperties}>
      <span>{qty} {product.name.replace(/ candy$/i, "")}</span>
    </span>
  );
}

const LEVELS: Record<Level, [string, string]> = {
  out: ["out", "Probably empty"], soon: ["soon", "Running low"], ok: ["ok", "Enough stock"], unknown: ["", "Never counted"],
};
export const LEVEL_COLOUR: Record<Level, string> = { out: "#b42318", soon: "#b97700", ok: "#1c6b3c", unknown: "#52615a" };

export function LevelTag({ level }: { level: Level }) {
  const [tone, label] = LEVELS[level];
  return <span className={`tag ${tone}`}>{label}</span>;
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <header><h2>{title}</h2>{aside}</header>
      {children}
    </section>
  );
}

const PATHS = {
  today: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
  calls: "M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z",
  round: "M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z",
  shops: "M4 10v10h16V10M3 9l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5",
  ask: "M4 5h16v11H11l-5 4v-4H4z",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z",
  mic: "M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4",
} as const;
export function Icon({ name, size = 24 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
