DROP TABLE IF EXISTS orders, products, coupons;
CREATE TABLE products (id text PRIMARY KEY, name text NOT NULL, price numeric(12,2) NOT NULL);
CREATE TABLE coupons (code text PRIMARY KEY, percent int NOT NULL);
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id text NOT NULL REFERENCES products(id),
  quantity int NOT NULL CHECK (quantity > 0),
  coupon text REFERENCES coupons(code),
  total numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO products VALUES ('notebook', 'Notebook', 500);
INSERT INTO coupons VALUES ('SAVE10', 10);
CREATE INDEX ON orders (product_id);
CREATE INDEX ON orders (coupon);
