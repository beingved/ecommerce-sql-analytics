---
title: Storefront Analytics
emoji: 📊
colorFrom: green
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
license: mit
short_description: 15 e-commerce business questions answered in SQL
---

# E-Commerce Sales Analytics with SQL

An analytics project on a relational database for an Indian online store. It covers 600 customers, 24 products in 5 categories and 4,000 orders placed between January 2024 and December 2025. Fifteen business questions are answered in SQL using joins, CTEs, views and window functions.

**Live dashboard:** [huggingface.co/spaces/BeingVed/storefront-analytics](https://huggingface.co/spaces/BeingVed/storefront-analytics)

Pick any of the 15 questions to see the finding, a chart and the exact SQL behind it, or write your own
read-only query in the built-in playground.

## Tech stack
- **SQLite**: zero setup, and the queries are portable to PostgreSQL/MySQL with minor changes
- **Python 3** (standard library only): generates the data and runs the queries
- **FastAPI + hand-built HTML/CSS/JS**: the interactive dashboard, with charts drawn as plain SVG

## Run the dashboard locally
```bash
pip install -r requirements.txt
python generate_data.py               # builds ecommerce.db (seeded, so the same every time)
uvicorn server.main:app --port 7860   # open http://localhost:7860
```

## How to run the queries only
```bash
python generate_data.py   # creates ecommerce.db with seeded, reproducible data
python run_analysis.py    # runs all 15 queries in analysis.sql and prints results
```
You can also open `ecommerce.db` in DB Browser for SQLite or DBeaver and run `analysis.sql` there.

## Schema
```
customers ──< orders ──< order_items >── products >── categories
                │
                ├──< payments
                └──< reviews
```
| Table | Purpose |
|---|---|
| customers | Customer profile, city/state, signup date |
| categories / products | Catalogue with selling price and cost price |
| orders | Order header with status (delivered / shipped / cancelled / returned) |
| order_items | Line items with price at the time of sale and discount |
| payments | Payment method and amount (UPI, Card, COD, …) |
| reviews | 1–5 star ratings |

The `order_summary` view pre-computes revenue, profit and units per order. The schema also uses CHECK constraints, foreign keys and indexes on join columns.

## Business questions answered
| # | Question | SQL techniques |
|---|---|---|
| 1 | Overall KPIs (revenue, profit, margin, AOV) | aggregates, view |
| 2 | Month-over-month revenue growth | CTE, `LAG()` |
| 3 | Revenue & margin by category | multi-table joins |
| 4 | Top 2 products per category | `RANK() OVER (PARTITION BY …)` |
| 5 | Top 10 customers by lifetime value | joins, `LIMIT` |
| 6 | Pareto (80/20) check on customer revenue | `NTILE()`, scalar subquery |
| 7 | RFM customer segmentation | multiple `NTILE()`, `CASE` |
| 8 | Repeat-purchase rate | conditional aggregation |
| 9 | Monthly cohort retention | CTEs, date arithmetic |
| 10 | Payment method mix | `SUM() OVER ()` |
| 11 | Return rate by payment method | `LEFT JOIN`, `COALESCE` |
| 12 | Revenue by state with cumulative share | running window sum |
| 13 | Do discounts affect ratings? | derived table, banding |
| 14 | Festive season vs. rest of year | `CASE` on dates |
| 15 | Products frequently bought together | self-join (market basket) |

## Key findings
- **Revenue concentration:** the top 20% of customers bring in about 57% of revenue, close to the classic Pareto pattern.
- **Electronics** is the largest category at about 48% of revenue, while **Beauty** has the best margin at about 45%.
- **Festive discounts cost margin:** Oct–Nov orders run at about 31% margin compared with about 39% in the rest of the year.
- **COD has the highest return rate** (8.5%, against 5.2% for cards), which supports incentives for prepaid payment.
- **UPI** accounts for about 46% of all payments.
- RFM flags about 107 **"At Risk"** customers who used to be loyal and are good targets for a win-back campaign.

## Notes
The data is synthetic and generated with a fixed random seed (`generate_data.py`), so the results are fully reproducible. The patterns in it (festive spikes, a small group of heavy buyers, COD returns) were modelled on typical Indian e-commerce behaviour.

## Possible extensions
- Load the database into Power BI / Tableau, or build a Streamlit dashboard
- Port the schema to PostgreSQL and add stored procedures
- Replace the synthetic data with the public Olist Brazilian e-commerce dataset

## Project layout
```
schema.sql          tables, view, constraints and indexes
generate_data.py    seeded, reproducible synthetic data (standard library only)
analysis.sql        the 15 business questions
run_analysis.py     runs every query and prints the results
server/main.py      FastAPI app: runs analysis.sql at startup, serves the dashboard and a read-only SQL playground
web/                hand-built dashboard (HTML, CSS, vanilla JS, hand-written SVG charts)
```

The playground opens the database in read-only mode and only authorises SELECT statements, with a 2-second
time limit and a 200-row cap.
