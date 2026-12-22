export { saveOrder } from "../fixed/save-order.js";

// Seeded bug: for more than one unit the page shows the total without the discount.
export const changePage = (html) =>
  html.replace("body.confirmed_total.toFixed(2)", '(Number(data.get("quantity")) > 1 ? 500 * Number(data.get("quantity")) : body.confirmed_total).toFixed(2)');
