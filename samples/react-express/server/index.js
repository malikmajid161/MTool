import express from "express";
import pg from "pg";

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL || "postgres://localhost/bookings" });
const app = express();
app.use(express.json(), (req, res, next) => {
  res.set({ "Access-Control-Allow-Origin": "http://localhost:5173", "Access-Control-Allow-Headers": "content-type" });
  return req.method === "OPTIONS" ? res.sendStatus(204) : next();
});

app.post("/api/bookings", async (req, res) => {
  const { guest, nights, breakfast } = req.body;
  if (!guest || !(nights > 0)) return res.status(400).json({ message: "Name and nights are needed" });
  const total = nights * 5000 + (breakfast ? nights * 800 : 0);
  const { rows } = await db.query("INSERT INTO bookings (guest, nights, breakfast, total) VALUES ($1, $2, $3, $4) RETURNING id, guest", [guest, nights, breakfast, nights * 5000 + (breakfast ? 800 : 0)]);
  res.status(201).json({ message: "Your room is booked", booking: { id: rows[0].id, guest: rows[0].guest, total } });
});

const port = process.env.PORT || 5000;
app.listen(port, () => console.log(`API on ${port}`));
