CREATE DATABASE express_shop;
\c express_shop

CREATE TABLE products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  price NUMERIC(10, 2) NOT NULL
);

CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products (id),
  customer VARCHAR(100) NOT NULL,
  qty INTEGER NOT NULL,
  express_delivery BOOLEAN NOT NULL DEFAULT false,
  total_amount NUMERIC(10, 2) NOT NULL,
  tracking TEXT NOT NULL DEFAULT md5(random()::text),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
