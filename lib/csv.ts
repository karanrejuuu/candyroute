export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  // Spreadsheet copy-paste is tab-separated.
  const sep = src.split("\n", 1)[0]!.includes("\t") ? "\t" : ",";
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

const COLUMNS: Record<string, RegExp> = {
  name: /^(shop|shop ?name|name|store)$/, owner: /^(owner|owner ?name|contact|person)$/, phone: /^(phone|mobile|number|phone ?number|mobile ?number|contact ?number)$/,
  area: /^(area|locality|route)$/, address: /^address$/, lat: /^(lat|latitude)$/, lng: /^(lng|lon|long|longitude)$/, notes: /^(notes?|remarks?)$/,
};

/** Without a header row the columns are name, phone, area. */
export function shopsFromCsv(text: string): Record<string, unknown>[] {
  const rows = parseCsv(text);
  const head = rows[0]?.map((h) => Object.keys(COLUMNS).find((k) => COLUMNS[k]!.test(h.toLowerCase())) ?? null) ?? [];
  const hasHeader = head.includes("name");
  const cols = hasHeader ? head : ["name", "phone", "area"];
  return rows.slice(hasHeader ? 1 : 0).map((r) => {
    const out: Record<string, unknown> = {};
    cols.forEach((c, i) => {
      const v = r[i];
      if (!c || !v) return;
      out[c] = c === "lat" || c === "lng" ? Number(v) : v;
    });
    return out;
  });
}

export function toCsv(rows: (string | number | null)[][]): string {
  return rows.map((r) => r.map((v) => {
    let s = String(v ?? "");
    // A cell starting with = + - @ would run as a formula in Excel.
    if (typeof v === "string" && /^[=+\-@\t]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  }).join(",")).join("\r\n");
}
