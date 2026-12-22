"use client";
import { useMemo, useState } from "react";
import { parseLocation } from "@/lib/geo";
import { ShopMap } from "./ShopMap";

type Point = { lat: number; lng: number };

export function LocationField({ value, onChange, centre, label, required }: { value: Point | null; onChange: (p: Point | null) => void; centre: Point; label: string; required?: boolean }) {
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const pins = useMemo(() => (value ? [{ id: 0, ...value, label: "•", name: label, detail: "Tap elsewhere to move it", colour: "#b42318" }] : []), [value, label]);

  function paste(s: string) {
    setText(s);
    const p = parseLocation(s);
    setMessage(p || !s.trim() ? "" : "No position found there. Short links do not work: open it, then copy the full address, or tap the map.");
    if (p) onChange(p);
  }
  function here() {
    if (!window.isSecureContext) return setMessage("Phones only share location over https. Tap the map instead.");
    setMessage("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (g) => { onChange({ lat: +g.coords.latitude.toFixed(6), lng: +g.coords.longitude.toFixed(6) }); setMessage(`Set, accurate to about ${Math.round(g.coords.accuracy)} m.`); },
      () => setMessage("Could not get your location. Tap the map instead."),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }
  return (
    <div className="field">
      <span className="legend">{label}</span>
      <ShopMap short depot={centre} pins={pins} onPick={onChange} />
      <p className="muted small">{value ? `Set at ${value.lat}, ${value.lng}. Tap the map to move it.` : "Tap the map to set the position."}</p>
      <div className="wrap">
        <button type="button" className="btn" onClick={here}>I am there now</button>
        {value && !required && <button type="button" className="btn plain" onClick={() => onChange(null)}>Remove position</button>}
      </div>
      <input className="input" aria-label="Paste a Google Maps link or coordinates" placeholder="Or paste a Google Maps link" value={text} onChange={(e) => paste(e.target.value)} />
      {message && <p className="note warn" role="status">{message}</p>}
    </div>
  );
}
