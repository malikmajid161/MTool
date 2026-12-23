import http from "node:http";
import { readFile } from "node:fs/promises";
import pg from "pg";

const build = process.env.SHOP_BUILD;
const BUILDS = ["buggy", "buggy-api", "buggy-screen", "fixed"];
if (!BUILDS.includes(build)) throw new Error(`SHOP_BUILD must be one of: ${BUILDS.join(", ")}`);
const correctTotal = (price, quantity, percent) => (price * quantity * (100 - percent)) / 100;
const { saveOrder, confirmTotal = correctTotal, changePage = (html) => html } = await import(`./builds/${build}/save-order.js`);
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
db.on("error", (error) => console.error(error));
const page = changePage(await readFile(new URL("./public/index.html", import.meta.url), "utf8"));

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

async function placeOrder(req, res) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 10_000) return send(res, 413, { error: "Request is too large" });
  }
  let input;
  try { input = JSON.parse(text); } catch { return send(res, 400, { error: "Invalid JSON" }); }
  const quantity = Number(input?.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) return send(res, 400, { error: "Quantity must be 1 to 100" });

  const product = (await db.query("SELECT id, price FROM products WHERE id = 'notebook'")).rows[0];
  const coupon = input.coupon ? (await db.query("SELECT code, percent FROM coupons WHERE code = $1", [String(input.coupon)])).rows[0] : null;
  if (input.coupon && !coupon) return send(res, 400, { error: "Unknown coupon" });

  const confirmedTotal = confirmTotal(Number(product.price), quantity, coupon?.percent ?? 0);
  const orderId = await saveOrder(db, { product, quantity, coupon });
  console.log(JSON.stringify({ event: "order_placed", order_id: orderId, quantity, coupon: coupon?.code ?? null, confirmed_total: confirmedTotal }));
  send(res, 201, { order_id: orderId, confirmed_total: confirmedTotal });
}

http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(page);
  }
  if (req.method === "POST" && req.url === "/api/orders") {
    return placeOrder(req, res).catch((error) => {
      console.error(error);
      if (!res.headersSent) send(res, 500, { error: "Order could not be saved" });
    });
  }
  res.writeHead(404).end();
}).listen(Number(process.env.PORT), "127.0.0.1");
