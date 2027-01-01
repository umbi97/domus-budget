"""FastAPI entry point: serves the PWA static files and the sync API.

Run with:  uvicorn main:app --host 0.0.0.0 --port 8321
(0.0.0.0 so phones on the home Wi-Fi can reach it)

One server hosts several budgets, one SQLite file each. A request never names
a budget: it carries a bearer token, and the token decides both which budget
it reaches and whether it may write to it. Tokens are traded for an access
code once, at pairing (POST /api/pair), and last until revoked.
"""

import json
import time
from pathlib import Path

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import inbox
import quotes
import registry
from db import (NewerDatabase, budget_db_path, get_connection,
                upgrade_schema)
from sync import handle_sync

WEBAPP_DIR = Path(__file__).resolve().parent.parent / "webapp"

# --- app identity -------------------------------------------------------
# Three spellings have to agree and none of them can import the others, so
# change them together:
#   - APP_ID here, returned by /api/health
#   - APP_ID in app/src/core/config.js, which compares the two so the pairing
#     screen can tell "wrong address" from "wrong code"
#   - the CACHE prefix in app/build/sw.js
APP_ID = "domus"
APP_NAME = "DOMUS"

app = FastAPI(title=APP_NAME, docs_url=None, redoc_url=None)

registry.init_registry()
inbox.tidy()

# A budget of many years is several megabytes the first time a phone asks for it,
# and about one compressed: the difference counts away from the home Wi-Fi. The
# scripts of the app shrink to a third. A short reply, like that of nearly every
# sync, is sent as it is. Level 6 takes a third of the time of 9, the default, and
# comes out a few per cent larger.
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=6)

# The PWA is installed from one server but may be paired with budgets on
# others, so those requests are cross-origin. Allowing any origin is safe
# here precisely because authentication is a bearer token and not a cookie:
# a hostile page can send a request but has no token to send with it, and
# the browser will not attach one. `allow_credentials` must stay False —
# Starlette forbids combining it with "*", and nothing here needs cookies.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

# Category names and icons are free text that syncs to every device and ends up
# in innerHTML. Each of those places escapes; this is the second line, so that
# something which slipped through does not execute.
#
# app/index.html carries the same policy in a <meta>, which covers serving
# the folder with something other than this server. The header is still worth
# sending: frame-ancestors is *ignored* in a meta tag, so only this delivery can
# actually refuse to be framed.
#
# connect-src has to stay open — a phone may follow budgets on several servers,
# at addresses only its owner knows.
CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self'; "
    "img-src 'self' data:; "
    "connect-src *; "
    "object-src 'none'; "
    "base-uri 'none'; "
    "form-action 'none'; "
    "frame-ancestors 'none'"
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("Content-Security-Policy", CSP)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    # Keep a copy, but ask before using it: the ETag makes that one short
    # round trip. Left unsaid, a browser decides by itself how many days a file
    # stays good, and an update to the app reaches the phone that much later.
    response.headers.setdefault("Cache-Control", "no-cache")
    return response

# --- brute-force protection ---------------------------------------------
# Access codes are short enough to be worth guessing, so failed pairings are
# counted per client address and every answer is slowed to a floor.
# The state is in-process: the server must run as a single worker (it does —
# see run_server.bat). A second worker would halve the effective limit.
PAIR_MAX_FAILURES = 5
PAIR_WINDOW_SECONDS = 15 * 60
PAIR_MIN_SECONDS = 0.7
_pair_failures: dict = {}

# One registry write per device per hour is enough to answer "when was this
# phone last seen"; without the throttle every sync would write, every 30s.
TOUCH_INTERVAL_SECONDS = 3600
_last_touch: dict = {}


class SyncRequest(BaseModel):
    device_id: str
    last_seq: int = Field(ge=0)
    # Which copy of the data last_seq is about; empty from a device that has
    # never been told, absent from an app too old to know. See db.generation.
    generation: str | None = Field(default=None, max_length=64)
    # What the app knows, 1 when it does not say. See sync.KNOWS_IDS and after.
    format: int = Field(default=1, ge=1)
    changes: list = Field(default_factory=list)


class PairRequest(BaseModel):
    code: str
    device_id: str = ""
    device_name: str = ""


class InboxRequest(BaseModel):
    on: bool
    # What the device had before, if it had any: see registry.open_inbox.
    key: str | None = Field(default=None, min_length=32, max_length=100)
    box: str | None = Field(default=None, min_length=24, max_length=100)


class ExchangeRequest(BaseModel):
    decided: list[str] = Field(default_factory=list, max_length=5000)


def _client_key(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _pair_retry_after(key: str) -> int:
    """Seconds the caller must wait, or 0 if it may try now."""
    now = time.monotonic()
    failures = [t for t in _pair_failures.get(key, ())
                if now - t < PAIR_WINDOW_SECONDS]
    if failures:
        _pair_failures[key] = failures
    else:
        _pair_failures.pop(key, None)
    if len(failures) < PAIR_MAX_FAILURES:
        return 0
    return int(PAIR_WINDOW_SECONDS - (now - failures[0])) + 1


def _bearer_or_401(authorization: str) -> str:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(status_code=401, detail="missing token")
    return token.strip()


def _session_or_401(authorization: str):
    session = registry.resolve_token(_bearer_or_401(authorization))
    if session is None:
        raise HTTPException(status_code=401, detail="invalid token")
    return session


def _editor_or_403(authorization: str):
    session = _session_or_401(authorization)
    if session["role"] != "editor":
        raise HTTPException(status_code=403, detail="read-only device")
    return session


# --- API ----------------------------------------------------------------
# Everything here must stay above the static mount at the bottom of the file:
# it catches every path, and a route registered after it silently 404s.

@app.get("/api/health")
def health() -> dict:
    # `app` lets the pairing screen tell "wrong address" from "wrong code".
    return {"status": "ok", "app": APP_ID}


@app.post("/api/pair")
def pair(request: PairRequest, http_request: Request) -> dict:
    started = time.monotonic()
    key = _client_key(http_request)

    retry_after = _pair_retry_after(key)
    if retry_after:
        raise HTTPException(status_code=429, detail="too many attempts",
                            headers={"Retry-After": str(retry_after)})

    match = registry.verify_code(request.code)
    if match is None:
        _pair_failures.setdefault(key, []).append(time.monotonic())
        elapsed = time.monotonic() - started
        if elapsed < PAIR_MIN_SECONDS:
            time.sleep(PAIR_MIN_SECONDS - elapsed)
        raise HTTPException(status_code=401, detail="invalid code")

    budget_id, code_id, role = match
    _pair_failures.pop(key, None)
    budget = registry.get_budget(budget_id)
    token = registry.create_session(budget_id, code_id, role,
                                    request.device_id, request.device_name)
    return {"token": token, "budget_id": budget_id,
            "budget_uid": budget["uid"], "budget_name": budget["name"],
            "role": role}


@app.get("/api/session")
def session_info(authorization: str = Header(None)) -> dict:
    """Re-check a token: how a device notices a revocation or a role change."""
    session = _session_or_401(authorization)
    return {"budget_id": session["budget_id"],
            "budget_uid": session["budget_uid"],
            "budget_name": session["budget_name"],
            "role": session["role"]}


@app.post("/api/sync")
def sync(request: SyncRequest, authorization: str = Header(None)) -> dict:
    session = _session_or_401(authorization)

    token_hash = session["token_hash"]
    now = time.monotonic()
    if now - _last_touch.get(token_hash, 0) > TOUCH_INTERVAL_SECONDS:
        _last_touch[token_hash] = now
        registry.touch_session(token_hash)

    conn = get_connection(budget_db_path(session["budget_id"]))
    try:
        # Before any work: a budget file written by an older version lacks
        # whatever was added since, and the first SELECT that needs it would
        # fail the whole sync.
        upgrade_schema(conn)
        return handle_sync(conn, request.last_seq, request.changes,
                           session["role"], request.generation,
                           request.format)
    except NewerDatabase as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    finally:
        conn.close()


@app.get("/api/quotes")
def get_quotes(symbols: str = "", currency: str = "EUR",
               authorization: str = Header(None)) -> dict:
    """Prices for the given symbols, when this server has been told to fetch.

    Off unless an administrator enabled it (python manage.py quotes --enable),
    and the provider is a server setting: the caller sends symbols and the
    currency its budget is kept in, and nothing else, so no request can aim this
    at an address of its choosing.

    Reading is allowed for a read-only device too — it is a lookup, not a write,
    and writing the resulting price is refused by /api/sync as usual.
    """
    _session_or_401(authorization)
    try:
        return quotes.lookup(symbols, currency)
    except quotes.QuotesDisabled:
        # 501: the server understood and has no such capability turned on. Not
        # 404, which the app would read as "wrong address".
        raise HTTPException(status_code=501, detail="quotes not enabled")
    except quotes.QuotesUnavailable:
        raise HTTPException(status_code=502, detail="provider unreachable")


# --- payments handed in by a phone: see inbox.py -------------------------

@app.post("/api/inbox/key")
def inbox_key(request: InboxRequest, authorization: str = Header(None)) -> dict:
    """Turn it on or off for the device that asks, which gets the key to give to
    its shortcut."""
    token_hash = _editor_or_403(authorization)["token_hash"]
    if not request.on:
        registry.close_inbox(token_hash)
        inbox.tidy()
        return {"key": None, "box": None}
    key, box = registry.open_inbox(token_hash, request.key, request.box)
    return {"key": key, "box": box}


@app.post("/api/inbox/exchange")
def inbox_exchange(request: ExchangeRequest,
                   authorization: str = Header(None)) -> dict:
    """What the phone has decided, for what is still waiting for it."""
    box = registry.inbox_of(_editor_or_403(authorization)["token_hash"])
    if box is None:
        return {"on": False, "waiting": [], "heard_at": None}
    return {"on": True, **inbox.exchange(box, request.decided)}


@app.post("/api/inbox", response_class=PlainTextResponse)
async def deliver_payments(request: Request,
                           authorization: str = Header(None)) -> str:
    """What a shortcut sends. The only request its key is good for."""
    box = await run_in_threadpool(registry.inbox_for_key,
                                  _bearer_or_401(authorization))
    if box is None:
        raise HTTPException(status_code=401, detail="invalid key")
    # Read here and not by FastAPI, which would take in any length of it, and
    # only once it is known whose it is.
    body = bytearray()
    async for part in request.stream():
        body += part
        if len(body) > inbox.MAX_BYTES:
            raise HTTPException(status_code=413, detail="too long")
    try:
        payments = json.loads(body)["payments"]
    except (ValueError, KeyError, TypeError, RecursionError):
        payments = None
    if not isinstance(payments, str):
        raise HTTPException(status_code=400,
                            detail="send JSON with a text called payments")
    try:
        await run_in_threadpool(inbox.deliver, box, payments)
    except inbox.Full:
        raise HTTPException(status_code=507, detail="too many undecided")
    await run_in_threadpool(inbox.tidy)
    return inbox.RECEIVED


# Mounted last so /api/* wins; html=True serves index.html at /
app.mount("/", StaticFiles(directory=WEBAPP_DIR, html=True), name="webapp")
