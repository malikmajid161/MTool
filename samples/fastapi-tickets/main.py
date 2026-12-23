import os

import psycopg
from fastapi import FastAPI
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://localhost/tickets")
SEAT_PRICE = 1200

app = FastAPI()


class Order(BaseModel):
    visitor: str = Field(min_length=1)
    seats: int = Field(ge=1)
    student: bool = False


@app.get("/")
def page():
    return FileResponse("static/index.html")


@app.post("/tickets", status_code=201)
def buy(order: Order):
    total = order.seats * SEAT_PRICE
    if order.student:
        total = total * 80 // 100
    with psycopg.connect(DATABASE_URL) as db:
        row = db.execute(
            """INSERT INTO tickets (visitor, seats, student, total)
               VALUES (%s, %s, %s, %s) RETURNING id""",
            (order.visitor, order.seats, order.student, order.seats * SEAT_PRICE),
        ).fetchone()
    return {"id": row[0], "total": total, "message": "Your tickets are reserved"}
