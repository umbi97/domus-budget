"""Optional price lookup for investment assets.

Off unless somebody on the host machine turns it on:

    python manage.py quotes --enable --provider stooq
    python manage.py quotes --disable
    python manage.py quotes              # report the state

Why the server and not the app: the household's own machine asks the provider,
so a phone still only ever talks to a server its owner runs. The provider learns
this server's IP address and the list of symbols asked about — not who holds
them, not how many, not what anything is worth. That is the whole reason this is
opt-in and documented in SECURITY.md rather than simply switched on.

What comes back is a suggestion, never the record. The app turns a quote into an
ordinary `valuations` row, which syncs like everything else, so the numbers keep
working with the provider gone, the network down or this feature never enabled.

Standard library only: urllib, no requests, no httpx. Endpoint handlers in this
project are plain `def`, so FastAPI runs them in a threadpool and a blocking
fetch with a short timeout does not hold up the event loop.
"""

import csv
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request

import registry

SETTING_ENABLED = "quotes.enabled"
SETTING_PROVIDER = "quotes.provider"

# A symbol reaches a URL, so it is checked against this and nothing else. The
# client sends symbols; it never sends a host, a path or a provider. There is no
# request field that can point this at an address of the caller's choosing.
#
# A leading `^` is allowed because index tickers really are spelled that way
# (`^spx`). It is a character in a query value, urlencoded like the rest — what
# this pattern is keeping out is slashes, spaces, ampersands and question marks.
SYMBOL_RE = re.compile(r"^[\^A-Za-z0-9][A-Za-z0-9.\-^:]{0,19}$")

MAX_SYMBOLS = 50
TIMEOUT_SECONDS = 5
# Long enough that a screen full of assets is one round trip per quarter of an
# hour, short enough that a price is still today's.
CACHE_TTL_SECONDS = 15 * 60

# In-process, like the pairing counter and the session-touch throttle in
# main.py: this server runs as a single worker by design (see run_server.sh).
_cache: dict = {}


class QuotesDisabled(Exception):
    pass


class QuotesUnavailable(Exception):
    """The provider could not be reached, or answered with nonsense."""


# --- configuration ------------------------------------------------------

def is_enabled() -> bool:
    return registry.get_setting(SETTING_ENABLED, "0") == "1"


def provider_name() -> str:
    return registry.get_setting(SETTING_PROVIDER, "stooq")


def configure(enabled: bool = None, provider: str = None) -> None:
    if provider is not None:
        if provider not in PROVIDERS:
            raise ValueError(f"unknown provider {provider!r}: "
                             f"one of {', '.join(sorted(PROVIDERS))}")
        registry.set_setting(SETTING_PROVIDER, provider)
    if enabled is not None:
        registry.set_setting(SETTING_ENABLED, "1" if enabled else "0")
    _cache.clear()


# --- providers ----------------------------------------------------------
# Each takes a list of validated symbols and returns {symbol: micro_cents}, with
# a symbol left out when the provider had no price for it. Prices are scaled the
# way webapp/js/units.js scales them: cents x 1e6.

def _fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "domus"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as resp:
            return resp.read().decode("utf-8", errors="replace")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise QuotesUnavailable(str(exc)) from exc


def _to_micro_cents(value) -> int:
    """A decimal price -> cents x 1e6, without ever becoming a float in cents.

    The provider hands over a string like "412.3456". Scaling it by moving the
    digits keeps the same arithmetic the client uses (units.js), instead of
    multiplying a double by 1e8 and rounding whatever comes out.
    """
    text = str(value).strip()
    if not re.fullmatch(r"\d+(\.\d*)?|\.\d+", text):
        raise ValueError(f"not a price: {value!r}")
    whole, _, fraction = text.partition(".")
    padded = (fraction + "0" * 9)[:9]
    scaled = int((whole or "0") + padded[:8])
    return scaled + (1 if int(padded[8]) >= 5 else 0)


def _stooq(symbols: list) -> dict:
    """Stooq: listed instruments, CSV, no API key.

    Symbols are as Stooq spells them — `cspx.uk`, `aapl.us`, `eurusd`.
    """
    query = urllib.parse.urlencode({
        "s": " ".join(s.lower() for s in symbols),
        "f": "sd2t2c",     # symbol, date, time, close
        "h": "",
        "e": "csv",
    })
    body = _fetch(f"https://stooq.com/q/l/?{query}")
    prices = {}
    lower_to_asked = {s.lower(): s for s in symbols}
    for row in csv.DictReader(body.splitlines()):
        symbol = (row.get("Symbol") or "").strip().lower()
        close = (row.get("Close") or "").strip()
        asked = lower_to_asked.get(symbol)
        if not asked or close in ("", "N/D"):
            continue
        try:
            prices[asked] = _to_micro_cents(close)
        except ValueError:
            continue          # one unreadable line is not a failed request
    return prices


def _coingecko(symbols: list) -> dict:
    """CoinGecko: crypto, JSON, no API key.

    Symbols are CoinGecko ids — `bitcoin`, `ethereum` — not tickers, and the
    currency asked for is the one the budget displays. There is no currency
    column in a budget (amounts are unit-less cents), so this asks in EUR and
    says so in the documentation: a budget kept in another currency should enter
    crypto prices by hand rather than be handed euros silently.
    """
    query = urllib.parse.urlencode({
        "ids": ",".join(s.lower() for s in symbols),
        "vs_currencies": "eur",
    })
    body = _fetch(
        f"https://api.coingecko.com/api/v3/simple/price?{query}")
    try:
        payload = json.loads(body)
    except json.JSONDecodeError as exc:
        raise QuotesUnavailable("provider did not return JSON") from exc
    prices = {}
    lower_to_asked = {s.lower(): s for s in symbols}
    for key, value in (payload or {}).items():
        asked = lower_to_asked.get(str(key).lower())
        price = (value or {}).get("eur") if isinstance(value, dict) else None
        if not asked or price is None:
            continue
        try:
            prices[asked] = _to_micro_cents(price)
        except ValueError:
            continue
    return prices


PROVIDERS = {"stooq": _stooq, "coingecko": _coingecko}


# --- the lookup ---------------------------------------------------------

def clean_symbols(raw: str) -> list:
    """The requested symbols, deduplicated, in order, silently dropping junk.

    A malformed symbol is not an error the family can do anything about from the
    app — it is a typo in an asset — so it comes back as "no price" rather than
    failing the whole request and leaving every other asset unpriced.
    """
    seen = set()
    out = []
    for piece in (raw or "").split(","):
        symbol = piece.strip()
        key = symbol.lower()
        if not symbol or key in seen or not SYMBOL_RE.match(symbol):
            continue
        seen.add(key)
        out.append(symbol)
        if len(out) == MAX_SYMBOLS:
            break
    return out


def lookup(raw_symbols: str) -> dict:
    """{"provider": name, "prices": {symbol: micro_cents | None}}.

    Raises QuotesDisabled when the feature is off, QuotesUnavailable when the
    provider could not be reached at all. A symbol the provider simply does not
    know comes back as None, which is an answer, not a failure.
    """
    if not is_enabled():
        raise QuotesDisabled()
    provider = provider_name()
    fetch = PROVIDERS.get(provider)
    if fetch is None:
        raise QuotesDisabled()

    symbols = clean_symbols(raw_symbols)
    if not symbols:
        return {"provider": provider, "prices": {}}

    now = time.monotonic()
    prices = {}
    missing = []
    for symbol in symbols:
        hit = _cache.get((provider, symbol.lower()))
        if hit and now - hit[0] < CACHE_TTL_SECONDS:
            prices[symbol] = hit[1]
        else:
            missing.append(symbol)

    if missing:
        fetched = fetch(missing)
        for symbol in missing:
            price = fetched.get(symbol)
            # Absences are cached too: a symbol nobody can price must not send
            # a request every time the screen is opened.
            _cache[(provider, symbol.lower())] = (now, price)
            prices[symbol] = price

    return {"provider": provider, "prices": prices}
