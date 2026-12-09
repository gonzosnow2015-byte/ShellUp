// Board store helpers: the one rule behind every board is "upsert, never replace".
//
// Every list on the page (My Shells and Community both draw from these) is a keyed map of rows.
// A background read can add a row or move a row forward (claimed, settled, cancelled, sold, a bigger
// claimed amount, a later claim time). It can never remove a row and never move one backward, so a
// slow, partial, rate-limited or lagging RPC answer cannot make a card vanish or flip back.

export type KeyOf<T> = (row: T) => string;

const FORWARD_NUMBERS = new Set(["claimableAt", "lastCheck", "claimed", "claimable"]);

function isUnresolvedSymbol(value: unknown): boolean {
  return typeof value !== "string" || value === "" || value.startsWith("0x");
}

/** Merge one fresh row into the row we already hold. */
export function mergeRow<T extends object>(old: T, inc: T): T {
  const o = old as Record<string, unknown>;
  const n = inc as Record<string, unknown>;
  const out: Record<string, unknown> = { ...n };
  for (const key of Object.keys(o)) {
    const was = o[key];
    const now = n[key];
    if (now === null || now === undefined) {
      out[key] = was; // a read that could not fetch a field never blanks it
    } else if (key === "createdBlock" && typeof was === "number") {
      out[key] = was; // the create block is write-once, so a later read cannot move the card
    } else if (typeof was === "boolean") {
      out[key] = was || (now as boolean); // claimed / settled / cancelled / sold only move forward
    } else if (typeof was === "bigint" && typeof now === "bigint" && FORWARD_NUMBERS.has(key)) {
      out[key] = was > now ? was : now;
    } else if (typeof was === "number" && typeof now === "number" && FORWARD_NUMBERS.has(key)) {
      out[key] = Math.max(was, now);
    }
  }
  // Keep a resolved token symbol and its decimals if the new row only has the raw address.
  if ("symbol" in o && isUnresolvedSymbol(n.symbol) && !isUnresolvedSymbol(o.symbol)) {
    out.symbol = o.symbol;
    out.decimals = o.decimals;
  }
  if ("name" in o && (!n.name || n.name === "NFT") && o.name && o.name !== "NFT") out.name = o.name;
  return out as T;
}

function sameRow(a: object, b: object): boolean {
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  if (keys.length !== Object.keys(y).length) return false;
  for (const key of keys) if (x[key] !== y[key]) return false;
  return true;
}

/**
 * Upsert `rows` into `prev`. Returns `prev` itself (same reference, so React does not re-render)
 * when nothing changed. Order is stable: newest id first, ties by key.
 */
export function upsertRows<T extends { id: number }>(prev: T[], rows: T[], keyOf: KeyOf<T>): T[] {
  if (!rows.length) return prev;
  const map = new Map<string, T>();
  for (const row of prev) map.set(keyOf(row), row);
  let changed = false;
  for (const row of rows) {
    const key = keyOf(row);
    const old = map.get(key);
    if (!old) {
      map.set(key, row);
      changed = true;
      continue;
    }
    const next = mergeRow(old, row);
    if (!sameRow(old, next)) {
      map.set(key, next);
      changed = true;
    }
  }
  if (!changed) return prev;
  return [...map.entries()].sort((a, b) => b[1].id - a[1].id || (a[0] < b[0] ? -1 : 1)).map((entry) => entry[1]);
}

// ---- cache: bigint-safe JSON in localStorage, so cards paint on landing before any chain read ----

const PREFIX = "shellup:board:v1:";

export function saveBoard<T>(name: string, rows: T[]): void {
  if (typeof localStorage === "undefined" || !rows.length) return;
  try {
    const text = JSON.stringify(rows, (_k, v) => (typeof v === "bigint" ? { __big: v.toString() } : v));
    localStorage.setItem(PREFIX + name, text);
  } catch {
    // Storage full or blocked: the board still works from memory.
  }
}

export function loadBoard<T>(name: string): T[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(PREFIX + name);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw, (_k, v) =>
      v && typeof v === "object" && typeof (v as { __big?: unknown }).__big === "string" ? BigInt((v as { __big: string }).__big) : v,
    );
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

/** Wrap an async refresh so a new tick is skipped while the last one is still running. */
export function singleFlight(fn: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  return () => {
    if (running) return running;
    running = fn().finally(() => {
      running = null;
    });
    return running;
  };
}
