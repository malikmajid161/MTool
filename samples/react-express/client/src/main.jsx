import { useState } from "react";
import { createRoot } from "react-dom/client";

const API = import.meta.env.VITE_API_URL || "http://localhost:5000";

function Booking() {
  const [guest, setGuest] = useState("");
  const [nights, setNights] = useState(1);
  const [breakfast, setBreakfast] = useState(false);
  const [answer, setAnswer] = useState(null);

  async function book(event) {
    event.preventDefault();
    const response = await fetch(`${API}/api/bookings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ guest, nights: Number(nights), breakfast }) });
    setAnswer(await response.json());
  }

  return (
    <main>
      <h1>Book a room</h1>
      <form onSubmit={book}>
        <p><label>Name <input value={guest} onChange={(e) => setGuest(e.target.value)} /></label></p>
        <p><label>Nights <input type="number" min="1" value={nights} onChange={(e) => setNights(e.target.value)} /></label></p>
        <p><label><input type="checkbox" checked={breakfast} onChange={(e) => setBreakfast(e.target.checked)} /> Breakfast</label></p>
        <button>Book</button>
      </form>
      {answer && <p id="message">{answer.message}</p>}
      {answer?.booking && <p id="total">Total: Rs {answer.booking.total}</p>}
    </main>
  );
}

createRoot(document.getElementById("root")).render(<Booking />);
