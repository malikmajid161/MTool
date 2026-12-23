const form = document.getElementById("order");
const money = (n) => `Rs ${n.toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = { productId: Number(form.productId.value), customer: form.customer.value, qty: Number(form.qty.value), expressDelivery: form.expressDelivery.checked };
  const response = await fetch("/api/v1/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const { message, data } = await response.json();
  document.querySelector(".message").textContent = message;
  if (data) document.querySelector(".summary span").textContent = money(data.order.totalAmount);
});
