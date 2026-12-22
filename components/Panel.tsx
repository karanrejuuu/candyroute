"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** A form that slides up from the bottom, close to the thumb. Mount it to open it. */
export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="panel" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="head"><h2>{title}</h2><button type="button" className="btn plain" onClick={onClose}>Close</button></div>
      <div className="pad">{children}</div>
    </dialog>
  );
}

/** Blank means "not known", which is different from zero. */
export function Qty({ label, value, onChange, step = 1, blank = false }: {
  label: string; value: number | null; onChange: (v: number | null) => void; step?: number; blank?: boolean;
}) {
  return (
    <div className="step" role="group" aria-label={label}>
      <button type="button" className="btn" aria-label={`Less ${label}`} disabled={!value} onClick={() => onChange(Math.max(0, (value ?? 0) - step))}>−</button>
      <input
        className="input num" inputMode="numeric" aria-label={label} placeholder={blank ? "–" : "0"} value={value ?? ""}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").slice(0, 5);
          onChange(digits === "" ? (blank ? null : 0) : Number(digits));
        }}
      />
      <button type="button" className="btn" aria-label={`More ${label}`} onClick={() => onChange((value ?? 0) + step)}>+</button>
    </div>
  );
}
