const express = require("express");
const path = require("path");
const orders = require("./routes/orders");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/api/v1/orders", orders);

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Shop is listening on ${port}`));
