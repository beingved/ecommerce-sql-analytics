"""Generate a realistic synthetic dataset and load it into ecommerce.db.

Usage:  python generate_data.py
Only uses the Python standard library.
"""
import random
import sqlite3
from datetime import date, timedelta
from pathlib import Path

random.seed(42)
BASE = Path(__file__).parent
DB = BASE / "ecommerce.db"

FIRST = ["Aarav", "Vivaan", "Aditya", "Ananya", "Diya", "Ishaan", "Kavya", "Rohan",
         "Saanvi", "Arjun", "Meera", "Kabir", "Priya", "Rahul", "Sneha", "Vikram",
         "Neha", "Karan", "Pooja", "Aryan", "Riya", "Siddharth", "Tanvi", "Yash"]
LAST = ["Sharma", "Iyer", "Reddy", "Patel", "Gupta", "Nair", "Singh", "Mehta",
        "Rao", "Kumar", "Joshi", "Das", "Menon", "Verma", "Pillai", "Bose"]
CITIES = [("Chennai", "Tamil Nadu"), ("Bengaluru", "Karnataka"), ("Mumbai", "Maharashtra"),
          ("Pune", "Maharashtra"), ("Delhi", "Delhi"), ("Hyderabad", "Telangana"),
          ("Kolkata", "West Bengal"), ("Jaipur", "Rajasthan"), ("Kochi", "Kerala"),
          ("Ahmedabad", "Gujarat")]
CATALOG = {
    "Electronics": [("Wireless Earbuds", 1999), ("Smartwatch", 3499), ("Power Bank 20000mAh", 1499),
                    ("Bluetooth Speaker", 2499), ("USB-C Charger", 899), ("Mechanical Keyboard", 4299)],
    "Fashion":     [("Cotton T-Shirt", 499), ("Denim Jeans", 1299), ("Running Shoes", 2799),
                    ("Kurta", 999), ("Backpack", 1599)],
    "Home":        [("Non-stick Pan", 1199), ("Bedsheet Set", 899), ("LED Desk Lamp", 749),
                    ("Water Bottle 1L", 399), ("Wall Clock", 649)],
    "Books":       [("Python for Data Analysis", 599), ("SQL Cookbook", 549),
                    ("Atomic Habits", 399), ("Clean Code", 699)],
    "Beauty":      [("Face Wash", 249), ("Sunscreen SPF50", 449), ("Hair Oil", 199), ("Perfume", 1299)],
}
START, END = date(2024, 1, 1), date(2025, 12, 31)
N_CUSTOMERS, N_ORDERS = 600, 4000


def rand_date(a, b):
    return a + timedelta(days=random.randint(0, (b - a).days))


def main():
    if DB.exists():
        DB.unlink()
    con = sqlite3.connect(DB)
    con.executescript((BASE / "schema.sql").read_text())

    # customers
    customers = []
    for cid in range(1, N_CUSTOMERS + 1):
        f, l = random.choice(FIRST), random.choice(LAST)
        city, state = random.choice(CITIES)
        signup = rand_date(START, END - timedelta(days=30))
        customers.append((cid, f"{f} {l}", f"{f.lower()}.{l.lower()}{cid}@example.com", city, state, signup))
    con.executemany("INSERT INTO customers VALUES (?,?,?,?,?,?)",
                    [c[:5] + (c[5].isoformat(),) for c in customers])

    # categories + products
    pid = 0
    products = []
    for cat_id, (cat, items) in enumerate(CATALOG.items(), start=1):
        con.execute("INSERT INTO categories VALUES (?,?)", (cat_id, cat))
        for name, price in items:
            pid += 1
            cost = round(price * random.uniform(0.45, 0.7), 2)
            products.append((pid, name, cat_id, price, cost))
    con.executemany("INSERT INTO products VALUES (?,?,?,?,?)", products)

    # orders: a minority of loyal customers place most orders; Oct-Nov festive spike
    weights = [random.paretovariate(1.5) for _ in customers]
    order_rows, item_rows, pay_rows, review_rows = [], [], [], []
    item_id = 0
    for oid in range(1, N_ORDERS + 1):
        c = random.choices(customers, weights=weights)[0]
        while True:
            d = rand_date(c[5], END)
            if d.month in (10, 11) or random.random() < 0.75:
                break
        status = random.choices(["delivered", "shipped", "cancelled", "returned"], [80, 6, 8, 6])[0]
        order_rows.append((oid, c[0], d.isoformat(), status))

        total = 0.0
        for p in random.sample(products, k=random.choices([1, 2, 3, 4], [55, 28, 12, 5])[0]):
            item_id += 1
            qty = random.choices([1, 2, 3], [75, 20, 5])[0]
            disc = random.choice([0, 0, 0, 0.05, 0.1, 0.15, 0.2]) + (0.1 if d.month in (10, 11) else 0)
            item_rows.append((item_id, oid, p[0], qty, p[3], round(disc, 2)))
            total += qty * p[3] * (1 - disc)

        if status != "cancelled":
            method = random.choices(["UPI", "Card", "NetBanking", "COD", "Wallet"], [45, 22, 8, 18, 7])[0]
            pay_rows.append((len(pay_rows) + 1, oid, method, round(total, 2), d.isoformat()))
        if status == "delivered" and random.random() < 0.6:
            rating = random.choices([1, 2, 3, 4, 5], [5, 7, 15, 35, 38])[0]
            review_rows.append((len(review_rows) + 1, oid, rating, (d + timedelta(days=random.randint(3, 15))).isoformat()))

    con.executemany("INSERT INTO orders VALUES (?,?,?,?)", order_rows)
    con.executemany("INSERT INTO order_items VALUES (?,?,?,?,?,?)", item_rows)
    con.executemany("INSERT INTO payments VALUES (?,?,?,?,?)", pay_rows)
    con.executemany("INSERT INTO reviews VALUES (?,?,?,?)", review_rows)
    con.commit()

    for t in ["customers", "categories", "products", "orders", "order_items", "payments", "reviews"]:
        print(f"{t:<12} {con.execute(f'SELECT COUNT(*) FROM {t}').fetchone()[0]:>6} rows")
    con.close()
    print(f"\nDatabase created: {DB.name}")


if __name__ == "__main__":
    main()
