"use client";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useEffect, useRef } from "react";

export interface MapPin { id: number; lat: number; lng: number; label: string; name: string; detail: string; colour: string; href?: string }
interface Props { depot: { lat: number; lng: number }; pins: MapPin[]; line?: boolean; onPick?: (p: { lat: number; lng: number }) => void; short?: boolean }

/** Leaflet with OpenStreetMap tiles. Loaded in the browser only, because Leaflet needs a window. */
export function ShopMap({ depot, pins, line, onPick, short }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const fitted = useRef("");

  useEffect(() => {
    let stopped = false;
    void import("leaflet").then(({ default: L }) => {
      if (stopped || !box.current) return;
      if (!map.current) {
        map.current = L.map(box.current, { scrollWheelZoom: false }).setView([depot.lat, depot.lng], 13);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
        map.current.on("click", (e) => pick.current?.({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }));
      }
      const group = layer.current!.clearLayers();
      const icon = (text: string, colour: string, kind = "") => {
        const el = document.createElement("div");
        el.className = `pin ${kind}`;
        el.style.setProperty("--c", colour);
        el.textContent = text;
        return L.divIcon({ html: el, className: "", iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14] });
      };
      L.marker([depot.lat, depot.lng], { icon: icon("⌂", "", "depot"), title: "Your warehouse", alt: "Your warehouse" }).addTo(group).bindPopup("Your warehouse");
      if (line && pins.length) {
        L.polyline([[depot.lat, depot.lng], ...pins.map((p) => [p.lat, p.lng] as [number, number]), [depot.lat, depot.lng]], { color: "#0b5d45", weight: 4, opacity: 0.75, dashArray: "2 8" }).addTo(group);
      }
      for (const p of pins) {
        // Built as elements, never as HTML text, because shop names are typed by people.
        const pop = document.createElement("div");
        const name = pop.appendChild(document.createElement("p"));
        name.appendChild(document.createElement("strong")).textContent = p.name;
        pop.appendChild(document.createElement("p")).textContent = p.detail;
        if (p.href) {
          const a = pop.appendChild(document.createElement("a"));
          a.href = p.href;
          a.textContent = "Open shop";
        }
        L.marker([p.lat, p.lng], { icon: icon(p.label, p.colour), title: p.name, alt: p.name }).addTo(group).bindPopup(pop);
      }
      const key = JSON.stringify([depot, ...pins.map((p) => [p.lat, p.lng])]);
      if (key !== fitted.current && !(onPick && fitted.current)) {
        map.current.fitBounds(L.latLngBounds([[depot.lat, depot.lng], ...pins.map((p) => [p.lat, p.lng] as [number, number])]), { padding: [32, 32], maxZoom: 15 });
      }
      fitted.current = key;
    });
    return () => { stopped = true; };
  }, [depot, pins, line, onPick]);

  useEffect(() => () => {
    map.current?.remove();
    map.current = null;
    fitted.current = "";
  }, []);
  return <div ref={box} className={`map ${short ? "short" : ""}`} role="application" aria-label={onPick ? "Map. Tap to set the position." : "Map of shops"} />;
}
