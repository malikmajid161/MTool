export { saveOrder } from "../fixed/save-order.js";

export const confirmTotal = (price, quantity, percent) => price * quantity - (price * percent) / 100;
