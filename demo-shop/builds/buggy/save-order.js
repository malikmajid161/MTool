// Seeded bug: the discount is taken from one unit, whatever the quantity.
export async function saveOrder(db, { product, quantity, coupon }) {
  const { rows } = await db.query(
    `INSERT INTO orders (product_id, quantity, coupon, total)
     VALUES ($1, $2::int, $3, $4::numeric * $2::int - $4::numeric * $5::int / 100) RETURNING id`,
    [product.id, quantity, coupon?.code ?? null, product.price, coupon?.percent ?? 0],
  );
  return rows[0].id;
}
