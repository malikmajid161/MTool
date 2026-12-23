import express from "express";
import Database from "better-sqlite3";

const db = new Database(":memory:");
db.exec("CREATE TABLE items (id INTEGER, name TEXT); INSERT INTO items VALUES (1, 'Tea')");
const app = express();

app.get("/items", (req, res) => {
  // BUG: the query value is glued into the SQL text
  const rows = db.prepare("SELECT * FROM items WHERE name = '" + req.query.name + "'").all();
  res.json(rows);
});

app.listen(process.env.PORT || 3000);
