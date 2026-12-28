-- =====================================================================
-- E-Commerce Sales Analytics: business questions answered with SQL
-- Run with:  python run_analysis.py   (or paste into any SQLite client)
-- Revenue counts only delivered + shipped orders.
-- =====================================================================

-- Q1. Overall KPIs
SELECT
    COUNT(*)                                   AS total_orders,
    COUNT(DISTINCT customer_id)                AS active_customers,
    ROUND(SUM(revenue), 0)                     AS total_revenue,
    ROUND(SUM(profit), 0)                      AS total_profit,
    ROUND(100.0 * SUM(profit) / SUM(revenue), 1) AS profit_margin_pct,
    ROUND(AVG(revenue), 0)                     AS avg_order_value
FROM order_summary
WHERE status IN ('delivered','shipped');

-- Q2. Monthly revenue with month-over-month growth (LAG window function)
WITH monthly AS (
    SELECT order_month, ROUND(SUM(revenue), 0) AS revenue
    FROM order_summary
    WHERE status IN ('delivered','shipped')
    GROUP BY order_month
)
SELECT
    order_month,
    revenue,
    LAG(revenue) OVER (ORDER BY order_month) AS prev_month,
    ROUND(100.0 * (revenue - LAG(revenue) OVER (ORDER BY order_month))
          / LAG(revenue) OVER (ORDER BY order_month), 1) AS mom_growth_pct
FROM monthly
ORDER BY order_month;

-- Q3. Revenue and margin by category
SELECT
    c.category_name,
    SUM(oi.quantity)                                                         AS units_sold,
    ROUND(SUM(oi.quantity * oi.unit_price * (1 - oi.discount_pct)), 0)       AS revenue,
    ROUND(100.0 * SUM(oi.quantity * (oi.unit_price * (1 - oi.discount_pct) - p.cost_price))
          / SUM(oi.quantity * oi.unit_price * (1 - oi.discount_pct)), 1)     AS margin_pct
FROM order_items oi
JOIN orders o     ON o.order_id = oi.order_id
JOIN products p   ON p.product_id = oi.product_id
JOIN categories c ON c.category_id = p.category_id
WHERE o.status IN ('delivered','shipped')
GROUP BY c.category_name
ORDER BY revenue DESC;

-- Q4. Top 2 products inside each category (RANK window function)
WITH product_rev AS (
    SELECT c.category_name, p.product_name,
           ROUND(SUM(oi.quantity * oi.unit_price * (1 - oi.discount_pct)), 0) AS revenue
    FROM order_items oi
    JOIN orders o     ON o.order_id = oi.order_id
    JOIN products p   ON p.product_id = oi.product_id
    JOIN categories c ON c.category_id = p.category_id
    WHERE o.status IN ('delivered','shipped')
    GROUP BY c.category_name, p.product_name
)
SELECT category_name, product_name, revenue, rnk
FROM (
    SELECT *, RANK() OVER (PARTITION BY category_name ORDER BY revenue DESC) AS rnk
    FROM product_rev
)
WHERE rnk <= 2
ORDER BY category_name, rnk;

-- Q5. Top 10 customers by lifetime value
SELECT
    cu.customer_id, cu.full_name, cu.city,
    COUNT(os.order_id)          AS orders,
    ROUND(SUM(os.revenue), 0)   AS lifetime_value
FROM order_summary os
JOIN customers cu ON cu.customer_id = os.customer_id
WHERE os.status IN ('delivered','shipped')
GROUP BY cu.customer_id
ORDER BY lifetime_value DESC
LIMIT 10;

-- Q6. Pareto check: what share of revenue comes from the top 20% of customers?
WITH cust AS (
    SELECT customer_id, SUM(revenue) AS rev
    FROM order_summary
    WHERE status IN ('delivered','shipped')
    GROUP BY customer_id
),
ranked AS (
    SELECT rev, NTILE(5) OVER (ORDER BY rev DESC) AS quintile FROM cust
)
SELECT
    quintile,
    COUNT(*)                                                  AS customers,
    ROUND(SUM(rev), 0)                                        AS revenue,
    ROUND(100.0 * SUM(rev) / (SELECT SUM(rev) FROM cust), 1)  AS revenue_share_pct
FROM ranked
GROUP BY quintile
ORDER BY quintile;

-- Q7. RFM segmentation (Recency, Frequency, Monetary)
WITH base AS (
    SELECT customer_id,
           julianday('2026-01-01') - julianday(MAX(order_date)) AS recency_days,
           COUNT(*)      AS frequency,
           SUM(revenue)  AS monetary
    FROM order_summary
    WHERE status IN ('delivered','shipped')
    GROUP BY customer_id
),
scored AS (
    SELECT *,
           NTILE(4) OVER (ORDER BY recency_days DESC) AS r,
           NTILE(4) OVER (ORDER BY frequency)         AS f,
           NTILE(4) OVER (ORDER BY monetary)          AS m
    FROM base
)
SELECT
    CASE
        WHEN r >= 3 AND f >= 3 AND m >= 3 THEN 'Champions'
        WHEN r >= 3 AND f <= 2            THEN 'New / Promising'
        WHEN r <= 2 AND f >= 3            THEN 'At Risk (was loyal)'
        WHEN r <= 1                       THEN 'Lost'
        ELSE 'Needs Attention'
    END                         AS segment,
    COUNT(*)                    AS customers,
    ROUND(AVG(monetary), 0)     AS avg_spend,
    ROUND(AVG(recency_days), 0) AS avg_recency_days
FROM scored
GROUP BY segment
ORDER BY avg_spend DESC;

-- Q8. Repeat-purchase rate
WITH c AS (
    SELECT customer_id, COUNT(*) AS n
    FROM orders
    WHERE status IN ('delivered','shipped')
    GROUP BY customer_id
)
SELECT
    COUNT(*)                                             AS buying_customers,
    SUM(n > 1)                                           AS repeat_customers,
    ROUND(100.0 * SUM(n > 1) / COUNT(*), 1)              AS repeat_rate_pct
FROM c;

-- Q9. Monthly cohort retention (customers grouped by first purchase month)
WITH first_order AS (
    SELECT customer_id, MIN(order_month) AS cohort
    FROM order_summary
    WHERE status IN ('delivered','shipped')
    GROUP BY customer_id
),
activity AS (
    SELECT DISTINCT os.customer_id, fo.cohort,
           (CAST(substr(os.order_month,1,4) AS INT) - CAST(substr(fo.cohort,1,4) AS INT)) * 12
         + (CAST(substr(os.order_month,6,2) AS INT) - CAST(substr(fo.cohort,6,2) AS INT)) AS month_n
    FROM order_summary os
    JOIN first_order fo ON fo.customer_id = os.customer_id
    WHERE os.status IN ('delivered','shipped')
)
SELECT
    cohort,
    SUM(month_n = 0) AS m0,
    SUM(month_n = 1) AS m1,
    SUM(month_n = 2) AS m2,
    SUM(month_n = 3) AS m3,
    ROUND(100.0 * SUM(month_n = 3) / SUM(month_n = 0), 1) AS m3_retention_pct
FROM activity
WHERE cohort <= '2025-06'
GROUP BY cohort
ORDER BY cohort;

-- Q10. Payment method mix
SELECT
    method,
    COUNT(*)                                                      AS payments,
    ROUND(SUM(amount), 0)                                         AS amount,
    ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1)            AS share_pct
FROM payments
GROUP BY method
ORDER BY payments DESC;

-- Q11. Cancellation and return rate by payment method (is COD riskier?)
SELECT
    COALESCE(p.method, 'No payment (cancelled)')                          AS method,
    COUNT(*)                                                              AS orders,
    ROUND(100.0 * SUM(o.status = 'returned') / COUNT(*), 1)               AS return_rate_pct
FROM orders o
LEFT JOIN payments p ON p.order_id = o.order_id
GROUP BY method
ORDER BY return_rate_pct DESC;

-- Q12. Revenue by state, with running total share
WITH s AS (
    SELECT cu.state, ROUND(SUM(os.revenue), 0) AS revenue
    FROM order_summary os
    JOIN customers cu ON cu.customer_id = os.customer_id
    WHERE os.status IN ('delivered','shipped')
    GROUP BY cu.state
)
SELECT state, revenue,
       ROUND(100.0 * SUM(revenue) OVER (ORDER BY revenue DESC) / SUM(revenue) OVER (), 1) AS cumulative_share_pct
FROM s
ORDER BY revenue DESC;

-- Q13. Does discounting hurt ratings? Avg rating by discount band
SELECT
    CASE WHEN max_disc = 0 THEN 'No discount'
         WHEN max_disc <= 0.15 THEN '1-15%'
         ELSE '>15%' END                AS discount_band,
    COUNT(*)                            AS reviewed_orders,
    ROUND(AVG(r.rating), 2)             AS avg_rating
FROM reviews r
JOIN (SELECT order_id, MAX(discount_pct) AS max_disc FROM order_items GROUP BY order_id) d
  ON d.order_id = r.order_id
GROUP BY discount_band
ORDER BY avg_rating DESC;

-- Q14. Festive season (Oct-Nov) vs rest of year
SELECT
    CASE WHEN CAST(strftime('%m', order_date) AS INT) IN (10,11) THEN 'Festive (Oct-Nov)'
         ELSE 'Rest of year' END          AS season,
    COUNT(*)                              AS orders,
    ROUND(AVG(revenue), 0)                AS avg_order_value,
    ROUND(100.0 * SUM(profit) / SUM(revenue), 1) AS margin_pct
FROM order_summary
WHERE status IN ('delivered','shipped')
GROUP BY season;

-- Q15. Products frequently bought together (self-join market basket)
SELECT
    p1.product_name AS product_a,
    p2.product_name AS product_b,
    COUNT(*)        AS times_together
FROM order_items a
JOIN order_items b ON a.order_id = b.order_id AND a.product_id < b.product_id
JOIN products p1   ON p1.product_id = a.product_id
JOIN products p2   ON p2.product_id = b.product_id
GROUP BY a.product_id, b.product_id
ORDER BY times_together DESC
LIMIT 10;
