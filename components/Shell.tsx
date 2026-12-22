import type { ReactNode } from "react";
import { Nav } from "./Nav";
import { Outbox } from "./Outbox";

export function Shell({ title, sub, action, children }: { title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <>
      <Outbox />
      <main className="page">
        <header className="top">
          <div><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>
          {action}
        </header>
        {children}
      </main>
      <Nav />
    </>
  );
}
