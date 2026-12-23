const { Router } = require("express");
const db = require("../db");

const router = Router();
const DELIVERY = 300;

router.post("/", async (req, res) => {
  const { productId, customer, qty, expressDelivery } = req.body;
  if (!customer) return res.status(400).json({ success: false, message: "Customer is required" });

  const { rows: products } = await db.query("SELECT * FROM products WHERE id = $1", [productId]);
  const product = products[0];
  const subtotal = Number(product.price) * qty;
  const total = subtotal + (expressDelivery ? DELIVERY : 0);

  const { rows } = await db.query(
    `INSERT INTO orders (product_id, customer, qty, express_delivery, total_amount)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, tracking`,
    [product.id, customer, qty, expressDelivery, subtotal],
  );
  res.status(201).json({
    success: true,
    message: "Thank you for your order",
    data: { order: { id: rows[0].id, tracking: rows[0].tracking, customer, totalAmount: total }, items: [{ name: product.name, qty }] },
  });
});

module.exports = router;
