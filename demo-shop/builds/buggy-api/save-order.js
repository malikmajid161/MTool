export { saveOrder } from "../fixed/save-order.js";

// Seeded bug: the API takes the discount from one unit. The saved total is correct.
export const confirmTotal = (price, quantity, percent) => price * quantity - (price * percent) / 100;
