"""Run every query in analysis.sql against ecommerce.db and print the results.

Usage:  python run_analysis.py
"""
import re
import sqlite3
from pathlib import Path

BASE = Path(__file__).parent


def show(title, cur):
    cols = [d[0] for d in cur.description]
    rows = cur.fetchall()
    widths = [max(len(str(c)), *(len(str(r[i])) for r in rows)) if rows else len(c)
              for i, c in enumerate(cols)]
    print(f"\n{title}")
    print("  ".join(c.ljust(w) for c, w in zip(cols, widths)))
    print("  ".join("-" * w for w in widths))
    for r in rows:
        print("  ".join(str(v).ljust(w) for v, w in zip(r, widths)))


def main():
    db = BASE / "ecommerce.db"
    if not db.exists():
        raise SystemExit("ecommerce.db not found. Run: python generate_data.py")
    con = sqlite3.connect(db)
    sql = (BASE / "analysis.sql").read_text()
    # split on the "-- Qn." headers
    blocks = re.split(r"\n(?=-- Q\d+\.)", sql)
    for block in blocks:
        m = re.match(r"-- (Q\d+\..*)", block)
        if not m:
            continue
        show(m.group(1), con.execute(block))
    con.close()


if __name__ == "__main__":
    main()
