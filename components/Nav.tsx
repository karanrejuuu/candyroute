"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./ui";

const ITEMS = [["/", "Today", "today"], ["/calls", "Calls", "calls"], ["/round", "Map", "round"], ["/shops", "Shops", "shops"], ["/ask", "Ask", "ask"]] as const;

export function Nav() {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      <ul>
        {ITEMS.map(([href, label, icon]) => (
          <li key={href}>
            <Link href={href} aria-current={(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined}>
              <Icon name={icon} />{label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
