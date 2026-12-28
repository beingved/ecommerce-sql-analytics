"""Web server for the e-commerce SQL analytics dashboard.

Every number on the page comes from running analysis.sql against ecommerce.db when the
server starts. Visitors can also run their own read-only SELECT queries.

Run locally:  uvicorn server.main:app --port 7860
"""
from __future__ import annotations

import re
import sqlite3
import time
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "ecommerce.db"
WEB = ROOT / "web"

# How each question is drawn. x = label column, y = value column; unit formats the value.
CHARTS = {
    1: {"type": "kpis"},
    2: {"type": "line", "x": "order_month", "y": "revenue", "unit": "inr"},
    3: {"type": "bars", "x": "category_name", "y": "revenue", "unit": "inr"},
    4: {"type": "bars", "x": "label", "y": "revenue", "unit": "inr", "sort": True},
    5: {"type": "bars", "x": "full_name", "y": "lifetime_value", "unit": "inr"},
    6: {"type": "bars", "x": "quintile", "y": "revenue_share_pct", "unit": "pct",
        "labels": {"1": "Top 20%", "2": "Next 20%", "3": "Middle 20%", "4": "Lower 20%", "5": "Bottom 20%"}},
    7: {"type": "bars", "x": "segment", "y": "customers", "unit": "n"},
    8: {"type": "stat", "y": "repeat_rate_pct", "unit": "pct"},
    9: {"type": "cohort"},
    10: {"type": "bars", "x": "method", "y": "share_pct", "unit": "pct"},
    11: {"type": "bars", "x": "method", "y": "return_rate_pct", "unit": "pct"},
    12: {"type": "bars", "x": "state", "y": "revenue", "unit": "inr"},
    13: {"type": "bars", "x": "discount_band", "y": "avg_rating", "unit": "rating"},
    14: {"type": "bars", "x": "season", "y": "margin_pct", "unit": "pct"},
    15: {"type": "bars", "x": "pair", "y": "times_together", "unit": "n"},
    # 4 shows its category next to each product

}

TECHNIQUES = {
    1: "Aggregates over a view", 2: "CTE + LAG()", 3: "Four-table join", 4: "RANK() OVER (PARTITION BY)",
    5: "Join + LIMIT", 6: "NTILE() + scalar subquery", 7: "Several NTILE()s + CASE", 8: "Conditional aggregation",
    9: "CTEs + date arithmetic", 10: "SUM() OVER ()", 11: "LEFT JOIN + COALESCE", 12: "Running window sum",
    13: "Derived table + banding", 14: "CASE on dates", 15: "Self-join (market basket)",
}


def inr(v: float) -> str:
    """Indian-style short amounts: ₹82.9 L, ₹1.2 Cr."""
    if v >= 1e7:
        return f"₹{v / 1e7:.2f} Cr"
    if v >= 1e5:
        return f"₹{v / 1e5:.1f} L"
    return f"₹{v:,.0f}"


def month_name(ym: str) -> str:
    y, m = ym.split("-")
    return ["January", "February", "March", "April", "May", "June", "July", "August", "September",
            "October", "November", "December"][int(m) - 1] + f" {y}"


def insight(q: int, rows: list[dict]) -> str:
    """One plain-language finding per question, computed from its own result."""
    r = rows
    if q == 1:
        k = r[0]
        return (f"{k['total_orders']:,} completed orders from {k['active_customers']} customers brought in "
                f"{inr(k['total_revenue'])} at a {k['profit_margin_pct']}% margin.")
    if q == 2:
        best = max(r, key=lambda x: x["revenue"])
        y24 = sum(x["revenue"] for x in r if x["order_month"].startswith("2024"))
        y25 = sum(x["revenue"] for x in r if x["order_month"].startswith("2025"))
        return (f"Revenue grew {y25 / y24:.1f}× from 2024 to 2025 and peaks every October–November. "
                f"The best month was {month_name(best['order_month'])}, at {inr(best['revenue'])}.")
    if q == 3:
        top, best_m = r[0], max(r, key=lambda x: x["margin_pct"])
        share = 100 * top["revenue"] / sum(x["revenue"] for x in r)
        return (f"{top['category_name']} brings in {share:.0f}% of revenue, but {best_m['category_name']} "
                f"has the best margin at {best_m['margin_pct']}%.")
    if q == 4:
        top = max(r, key=lambda x: x["revenue"])
        return f"{top['product_name']} is the single biggest product, at {inr(top['revenue'])}."
    if q == 5:
        return (f"The top customer, {r[0]['full_name']} from {r[0]['city']}, has placed {r[0]['orders']} orders "
                f"worth {inr(r[0]['lifetime_value'])}.")
    if q == 6:
        return (f"The top 20% of customers bring in {r[0]['revenue_share_pct']}% of revenue, close to the classic "
                f"80/20 pattern. The bottom 20% bring in {r[-1]['revenue_share_pct']}%.")
    if q == 7:
        risk = next((x for x in r if x["segment"].startswith("At Risk")), None)
        return (f"{risk['customers']} customers used to buy often but haven't ordered in about "
                f"{risk['avg_recency_days']:.0f} days: the best targets for a win-back campaign." if risk else "")
    if q == 8:
        return (f"{r[0]['repeat_rate_pct']}% of buyers come back for a second order "
                f"({r[0]['repeat_customers']} of {r[0]['buying_customers']}).")
    if q == 9:
        big = [x for x in r if x["m0"] >= 10]
        avg = sum(x["m3_retention_pct"] for x in big) / len(big)
        return f"Across cohorts of 10+ customers, about {avg:.0f}% are still buying three months after their first order."
    if q == 10:
        return f"{r[0]['method']} is the most used payment method, at {r[0]['share_pct']}% of payments."
    if q == 11:
        card = next(x for x in r if x["method"] == "Card")
        return (f"{r[0]['method']} orders are returned most often ({r[0]['return_rate_pct']}%, against "
                f"{card['return_rate_pct']}% for cards), which supports nudging customers to prepay.")
    if q == 12:
        n80 = next(i + 1 for i, x in enumerate(r) if x["cumulative_share_pct"] >= 80)
        return f"{r[0]['state']} leads with {inr(r[0]['revenue'])}. The top {n80} states make up 80% of revenue."
    if q == 13:
        return (f"Ratings barely move with discounts: {r[0]['avg_rating']} with no discount against "
                f"{r[-1]['avg_rating']} above 15%. Discounts don't buy happier customers.")
    if q == 14:
        f, rest = r[0], r[1]
        return (f"Festive orders run at a {f['margin_pct']}% margin against {rest['margin_pct']}% the rest of the "
                f"year: discounts drive volume but cost margin.")
    if q == 15:
        return (f"{r[0]['product_a']} and {r[0]['product_b']} are bought together most often "
                f"({r[0]['times_together']} orders): a bundling idea.")
    return ""


def parse_questions(sql: str) -> list[dict]:
    out = []
    for block in re.split(r"\n(?=-- Q\d+\.)", sql):
        m = re.match(r"-- Q(\d+)\.\s*(.*)", block)
        if m:
            title = re.sub(r"\s*\(.*?\)\s*$", "", m.group(2)).strip()
            out.append({"id": int(m.group(1)), "title": title, "sql": block.split("\n", 1)[1].strip()})
    return out


def run(con: sqlite3.Connection, sql: str):
    cur = con.execute(sql)
    cols = [d[0] for d in cur.description]
    return cols, [dict(zip(cols, row)) for row in cur.fetchall()]


def build() -> dict:
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    questions = []
    for q in parse_questions((ROOT / "analysis.sql").read_text()):
        cols, rows = run(con, q["sql"])
        if q["id"] == 15:
            for r in rows:
                r["pair"] = f"{r['product_a']} + {r['product_b']}"
        if q["id"] == 4:
            for r in rows:
                r["label"] = f"{r['product_name']} ({r['category_name']})"
        questions.append({**q, "columns": cols, "rows": rows, "chart": CHARTS.get(q["id"], {"type": "table"}),
                          "technique": TECHNIQUES.get(q["id"], ""), "insight": insight(q["id"], rows)})
    schema = [{"table": t, "columns": [c[1] for c in con.execute(f"PRAGMA table_info({t})")],
               "rows": con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]}
              for (t,) in con.execute("SELECT name FROM sqlite_master WHERE type IN ('table','view') ORDER BY type, name")]
    con.close()
    return {"questions": questions, "schema": schema}


DATA = build()
app = FastAPI(title="E-Commerce SQL Analytics", docs_url="/api/docs", redoc_url=None)


@app.get("/api/questions")
def questions():
    return DATA


# ------------------------------------------------------------------ playground
class Query(BaseModel):
    sql: str


ALLOWED = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION, sqlite3.SQLITE_RECURSIVE}
MAX_ROWS, MAX_SECONDS, MAX_CHARS = 200, 2.0, 5000


def _authorizer(action, *_):
    return sqlite3.SQLITE_OK if action in ALLOWED else sqlite3.SQLITE_DENY


@app.post("/api/query")
def query(q: Query):
    sql = q.sql.strip().rstrip(";")
    if not sql:
        return JSONResponse({"error": "Write a query first."}, 400)
    if len(sql) > MAX_CHARS:
        return JSONResponse({"error": "That query is too long. Keep it under 5,000 characters."}, 400)
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)  # read-only file, plus an authorizer below
    con.set_authorizer(_authorizer)
    deadline = time.monotonic() + MAX_SECONDS
    con.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 10_000)
    try:
        t = time.perf_counter()
        cur = con.execute(sql)
        cols = [d[0] for d in cur.description] if cur.description else []
        rows = cur.fetchmany(MAX_ROWS + 1)
        took = (time.perf_counter() - t) * 1000
    except sqlite3.DatabaseError as e:
        msg = str(e)
        if "interrupted" in msg:
            msg = "That query took longer than 2 seconds and was stopped."
        elif "not authorized" in msg:
            msg = "Only SELECT queries can run here; the data is read-only."
        return JSONResponse({"error": msg}, 400)
    except sqlite3.Warning as e:
        return JSONResponse({"error": f"{e}. Run one statement at a time."}, 400)
    finally:
        con.close()
    return {"columns": cols, "rows": [list(r) for r in rows[:MAX_ROWS]],
            "truncated": len(rows) > MAX_ROWS, "ms": round(took, 2)}


@app.get("/")
def index():
    return FileResponse(WEB / "index.html")


app.mount("/", StaticFiles(directory=WEB), name="web")
