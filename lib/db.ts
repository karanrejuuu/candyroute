import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

const MIGRATIONS = [
  `
  CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
    pack_size INTEGER NOT NULL DEFAULT 1 CHECK (pack_size > 0),
    default_per_day REAL NOT NULL DEFAULT 1 CHECK (default_per_day > 0),
    colour TEXT NOT NULL
  ) STRICT;

  CREATE TABLE shops (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    owner TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    area TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    lat REAL,
    lng REAL,
    language TEXT NOT NULL DEFAULT 'en',
    notes TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    CHECK ((lat IS NULL) = (lng IS NULL))
  ) STRICT;

  CREATE TABLE calls (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    at TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('answered', 'no_answer')),
    note TEXT NOT NULL DEFAULT ''
  ) STRICT;
  CREATE INDEX calls_shop ON calls(shop_id, at);

  CREATE TABLE callbacks (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    due_at TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    done_at TEXT
  ) STRICT;
  CREATE UNIQUE INDEX callbacks_one_open ON callbacks(shop_id) WHERE done_at IS NULL;

  CREATE TABLE stock_counts (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL CHECK (qty >= 0),
    at TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('call', 'visit'))
  ) STRICT;
  CREATE INDEX stock_counts_shop ON stock_counts(shop_id, product_id, at);

  CREATE TABLE deliveries (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    due_on TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'delivered', 'cancelled')),
    position INTEGER,
    delivered_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    request_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    CHECK ((status = 'delivered') = (delivered_at IS NOT NULL))
  ) STRICT;
  -- One open delivery per shop: a second order joins it instead of sending the van twice.
  CREATE UNIQUE INDEX deliveries_one_open ON deliveries(shop_id) WHERE status = 'planned';
  CREATE INDEX deliveries_day ON deliveries(due_on, status);

  CREATE TABLE delivery_items (
    delivery_id INTEGER NOT NULL REFERENCES deliveries(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL CHECK (qty >= 0),
    price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
    PRIMARY KEY (delivery_id, product_id)
  ) STRICT;

  CREATE TABLE payments (
    id INTEGER PRIMARY KEY,
    shop_id INTEGER NOT NULL REFERENCES shops(id),
    delivery_id INTEGER REFERENCES deliveries(id),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    method TEXT NOT NULL CHECK (method IN ('cash', 'upi')),
    at TEXT NOT NULL,
    request_id TEXT UNIQUE
  ) STRICT;
  CREATE INDEX payments_shop ON payments(shop_id);

  -- Warehouse stock is the sum of these rows, so every change has a reason and a time.
  CREATE TABLE stock_moves (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('received', 'delivered', 'recount')),
    delivery_id INTEGER REFERENCES deliveries(id),
    at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

  CREATE TABLE chats (
    id INTEGER PRIMARY KEY,
    messages TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  ) STRICT;

  -- Anything the assistant wants to change waits here for a person to approve it.
  CREATE TABLE proposals (
    id INTEGER PRIMARY KEY,
    chat_id INTEGER REFERENCES chats(id),
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    summary TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    reported INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  ) STRICT;

  INSERT INTO products (id, name, price_paise, pack_size, default_per_day, colour) VALUES
    (1, 'Ginger candy', 4000, 5, 2, '#b85c00'),
    (2, 'Peanut candy', 5000, 5, 2, '#8c2f4b');
  `,
];

export type Row = Record<string, SQLInputValue>;

export class Db {
  readonly raw: DatabaseSync;
  private depth = 0;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.tx(() => {
      const { user_version: version } = this.get<{ user_version: number }>("PRAGMA user_version")!;
      for (let v = version; v < MIGRATIONS.length; v++) {
        this.raw.exec(MIGRATIONS[v]!);
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      }
    });
  }

  all<T>(sql: string, ...args: SQLInputValue[]): T[] {
    return this.raw.prepare(sql).all(...args).map((r) => ({ ...r })) as T[];
  }
  get<T>(sql: string, ...args: SQLInputValue[]): T | undefined {
    const row = this.raw.prepare(sql).get(...args);
    return row ? ({ ...row } as T) : undefined;
  }
  run(sql: string, ...args: SQLInputValue[]): { id: number; changes: number } {
    const r = this.raw.prepare(sql).run(...args);
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }

  /** All or nothing. Nested calls join the outer transaction. */
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.raw.exec("BEGIN IMMEDIATE");
    this.depth++;
    try {
      const out = fn();
      this.raw.exec("COMMIT");
      return out;
    } catch (e) {
      this.raw.exec("ROLLBACK");
      throw e;
    } finally {
      this.depth--;
    }
  }
}

const globalStore = globalThis as unknown as { __candyDb?: Db };

export function db(): Db {
  return (globalStore.__candyDb ??= new Db(process.env.DATABASE_PATH || "data/candyroute.db"));
}
