// Runs visitor SQL in a Web Worker with sql.js (SQLite compiled to WebAssembly).
// Each query gets a fresh in-memory copy of the database, so nothing a visitor runs can change
// the data for the next query. The page stops this worker if a query runs longer than 2 seconds.
importScripts("vendor/sql-wasm.js");

const MAX_ROWS = 200;
let SQL = null;
let bytes = null;

const ready = (async () => {
  SQL = await initSqlJs({ locateFile: (f) => `vendor/${f}` });
  const r = await fetch("ecommerce.db");
  if (!r.ok) throw new Error("Couldn't load the database.");
  bytes = new Uint8Array(await r.arrayBuffer());
  postMessage({ ready: true });
})();

// Strip comments so we can look at the first real keyword.
const firstWord = (sql) =>
  sql.replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").trim().split(/\s+/)[0].toUpperCase();

onmessage = async ({ data: { id, sql } }) => {
  let db;
  try {
    await ready;
    sql = sql.trim().replace(/;\s*$/, "");
    if (!sql) throw new Error("Write a query first.");
    if (sql.length > 5000) throw new Error("That query is too long. Keep it under 5,000 characters.");
    if (!["SELECT", "WITH", "VALUES", "EXPLAIN"].includes(firstWord(sql)))
      throw new Error("Only SELECT queries can run here; the data is read-only.");

    db = new SQL.Database(bytes);
    let n = 0;
    for (const _ of db.iterateStatements(sql)) if (++n > 1) throw new Error("Run one statement at a time.");

    const t = performance.now();
    const stmt = db.prepare(sql);
    const columns = stmt.getColumnNames();
    const rows = [];
    while (rows.length <= MAX_ROWS && stmt.step()) rows.push(stmt.get());
    stmt.free();
    const ms = Math.round((performance.now() - t) * 100) / 100;
    postMessage({ id, columns, rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS, ms });
  } catch (e) {
    postMessage({ id, error: String(e.message || e) });
  } finally {
    if (db) db.close();
  }
};
