# A seeded benchmark target with known, labelled bugs. Not for production.
import os, sqlite3
from fastapi import FastAPI
from fastapi.responses import HTMLResponse, PlainTextResponse

app = FastAPI()
db = sqlite3.connect(":memory:", check_same_thread=False)
db.execute("CREATE TABLE users (id INTEGER, name TEXT)")
db.execute("INSERT INTO users VALUES (1, 'Ali'), (2, 'Sana')")


@app.get("/users")
def users(name: str = ""):
    return {"rows": db.execute("SELECT id, name FROM users WHERE name = '" + name + "'").fetchall()}


@app.get("/hello", response_class=HTMLResponse)
def hello(who: str = "friend"):
    return "<h1>Hello " + who + "</h1>"


@app.get("/file", response_class=PlainTextResponse)
def read_file(name: str = "notes.txt"):
    with open(os.path.join("static", name)) as f:
        return f.read()


@app.get("/price")
def price(qty: int):
    return {"total": 100 // qty}
