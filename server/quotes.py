"""Optional price lookup for investment assets.

Off unless somebody on the host machine turns it on:

    python manage.py quotes --enable --provider yahoo
    python manage.py quotes --disable
    python manage.py quotes              # report the state

Why the server and not the app: the household's own machine asks the provider,
so a phone still only ever talks to a server its owner runs. The provider learns
this server's IP address and the list of symbols asked about — not who holds
them, not how many, not what anything is worth. That is the whole reason this is
opt-in and documented in SECURITY.md rather than simply switched on.

What comes back is a suggestion, never the record. The app shows each price with
its currency, and turns the ones the household accepts into ordinary `valuations`
rows, which sync like everything else. So the numbers keep working with the
provider gone, the network down or this feature never enabled.

Standard library only: urllib, no requests, no httpx. Endpoint handlers in this
project are plain `def`, so FastAPI runs them in a threadpool and a blocking
fetch with a short timeout does not hold up the event loop.
"""

import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from decimal import ROUND_HALF_UP, Decimal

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

CURRENCY_RE = re.compile(r"^[A-Z]{3}$")

MAX_SYMBOLS = 50
TIMEOUT_SECONDS = 5
# For the provider that answers about one symbol at a time: enough to keep a
# screen full of assets to a few seconds, few enough not to look like a flood.
PARALLEL_REQUESTS = 4
DEFAULT_PROVIDER = "yahoo"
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


class NoSuchSymbol(Exception):
    """The provider answered, and does not know this one."""


# --- configuration ------------------------------------------------------

def is_enabled() -> bool:
    return registry.get_setting(SETTING_ENABLED, "0") == "1"


def provider_name() -> str:
    return registry.get_setting(SETTING_PROVIDER, DEFAULT_PROVIDER)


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
# Each takes a list of validated symbols and the currency the budget is kept in,
# and returns {symbol: (micro_cents, currency)}: None in place of the pair when
# the provider has no price for it, and no entry at all when it could not be
# asked. The first is remembered for a while, the second is not. Prices are
# scaled the way app/src/core/units.js scales them: cents x 1e6.
#
# The currency is part of the answer because a price means nothing without it. A
# provider that can quote in the budget's own does; one that cannot says which
# one it used, and the app will not record it as something else.

def _fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "domus"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as resp:
            return resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            raise NoSuchSymbol(url) from exc
        raise QuotesUnavailable(str(exc)) from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise QuotesUnavailable(str(exc)) from exc


def _json(body: str):
    """The body, with every number that has a decimal point kept as its text.

    json.loads would hand over a float, and a float is neither the price that was
    sent nor spelled like it: 0.00000285 comes back as '2.85e-06'.
    """
    try:
        return json.loads(body, parse_float=str)
    except json.JSONDecodeError as exc:
        raise QuotesUnavailable("provider did not return JSON") from exc


PRICE_RE = re.compile(r"(\d+(\.\d*)?|\.\d+)([eE][+-]?\d{1,2})?")
# The largest whole number that survives JSON into JavaScript; sync.py refuses
# anything above it.
MAX_MICRO_CENTS = 2 ** 53 - 1


def _to_micro_cents(value, per_unit: int = 1) -> int:
    """A decimal price -> cents x 1e6, without ever becoming a float.

    `per_unit` is how many of what was quoted make one unit of the currency: 100
    for a London share, which is quoted in pence.

    Both spellings of a small number are read, 0.00000285 and 2.85e-06. The
    second is how most programs write it, and refusing it once meant that every
    coin worth less than a hundredth of a cent had no price.
    """
    text = str(value).strip()
    if not PRICE_RE.fullmatch(text):
        raise ValueError(f"not a price: {value!r}")
    micro = int((Decimal(text) * 10 ** 8 / per_unit)
                .to_integral_value(rounding=ROUND_HALF_UP))
    if micro > MAX_MICRO_CENTS:
        raise ValueError(f"price out of range: {value!r}")
    return micro


# Exchanges that quote in a hundredth of their currency, by the code Yahoo uses.
MINOR_UNITS = {"GBp": "GBP", "GBX": "GBP", "ZAc": "ZAR", "ILA": "ILS"}


def _yahoo_one(symbol: str):
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/"
           + urllib.parse.quote(symbol, safe="") + "?range=1d&interval=1d")
    try:
        payload = _json(_fetch(url))
        meta = payload["chart"]["result"][0]["meta"]
        quoted_in = str(meta["currency"])
        currency = MINOR_UNITS.get(quoted_in, quoted_in)
        micro = _to_micro_cents(meta["regularMarketPrice"],
                                100 if quoted_in in MINOR_UNITS else 1)
    except NoSuchSymbol:
        return None
    except (KeyError, IndexError, TypeError, ValueError):
        return None           # an answer without a price in it
    return (micro, currency) if CURRENCY_RE.match(currency) else None


def _yahoo(symbols: list, _currency: str) -> dict:
    """Yahoo Finance: shares, ETFs and funds on most exchanges, no API key.

    Symbols carry the exchange: `VWCE.DE` for Xetra, `VWCE.MI` for Milan, `AAPL`
    for New York. Each is quoted in the currency of that exchange, whatever the
    budget is kept in.

    This is the address Yahoo's own pages use, not a service it offers to
    programs. It can change or stop answering without notice, which is part of
    why a price is never more than a suggestion.
    """
    def ask(symbol):
        try:
            return symbol, _yahoo_one(symbol), None
        except QuotesUnavailable as exc:
            return symbol, None, exc

    with ThreadPoolExecutor(max_workers=PARALLEL_REQUESTS) as pool:
        answers = list(pool.map(ask, symbols))
    failures = [exc for _, _, exc in answers if exc]
    # One symbol timing out leaves the others their prices. It is a failure only
    # when nothing was answered at all.
    if len(failures) == len(symbols):
        raise failures[0]
    return {symbol: quote for symbol, quote, exc in answers if not exc}


def _coingecko(symbols: list, currency: str) -> dict:
    """CoinGecko: crypto, JSON, no API key.

    Symbols are CoinGecko ids — `bitcoin`, `ethereum` — not tickers. It quotes in
    whatever currency it is asked for, so it is asked for the budget's.
    """
    wanted = currency.lower()
    query = urllib.parse.urlencode({
        "ids": ",".join(s.lower() for s in symbols),
        "vs_currencies": wanted,
        "precision": "full",
    })
    try:
        payload = _json(_fetch(
            f"https://api.coingecko.com/api/v3/simple/price?{query}"))
    except NoSuchSymbol as exc:
        raise QuotesUnavailable("provider moved its address") from exc
    if not isinstance(payload, dict):
        raise QuotesUnavailable("provider answered with something else")
    prices = dict.fromkeys(symbols)
    lower_to_asked = {s.lower(): s for s in symbols}
    for key, value in payload.items():
        asked = lower_to_asked.get(str(key).lower())
        price = value.get(wanted) if isinstance(value, dict) else None
        if not asked or price is None:
            continue
        try:
            prices[asked] = (_to_micro_cents(price), currency)
        except ValueError:
            continue          # one unreadable price is not a failed request
    return prices


PROVIDERS = {"yahoo": _yahoo, "coingecko": _coingecko}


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


def lookup(raw_symbols: str, currency: str = "EUR") -> dict:
    """{"provider": name,
        "prices": {symbol: micro_cents | None},
        "currencies": {symbol: "EUR"}}   # for the symbols that have a price.

    `currency` is the one the budget is kept in, as the app knows it.

    Raises QuotesDisabled when the feature is off, QuotesUnavailable when the
    provider could not be reached at all. A symbol the provider simply does not
    know comes back as None, which is an answer, not a failure.
    """
    if not is_enabled():
        raise QuotesDisabled()
    provider = provider_name()
    fetch = PROVIDERS.get(provider)
    if fetch is None:
        # Set by an earlier version, for a provider that is gone. Not replaced by
        # another one here: which third party gets to see the symbols is for
        # whoever runs the server to say.
        raise QuotesDisabled()
    if not CURRENCY_RE.match(currency):
        currency = "EUR"

    symbols = clean_symbols(raw_symbols)
    if not symbols:
        return {"provider": provider, "prices": {}, "currencies": {}}

    now = time.monotonic()
    found = {}
    missing = []
    for symbol in symbols:
        hit = _cache.get((provider, currency, symbol.lower()))
        if hit and now - hit[0] < CACHE_TTL_SECONDS:
            found[symbol] = hit[1]
        else:
            missing.append(symbol)

    if missing:
        try:
            fetched = fetch(missing, currency)
        except QuotesUnavailable:
            if not any(found.values()):
                raise
            fetched = {}      # the prices already in hand are still good
        for symbol in missing:
            found[symbol] = fetched.get(symbol)
            # Absences are cached too: a symbol nobody can price must not send
            # a request every time the screen is opened.
            if symbol in fetched:
                _cache[(provider, currency, symbol.lower())] = (
                    now, found[symbol])

    return {
        "provider": provider,
        "prices": {s: quote[0] if quote else None for s, quote in found.items()},
        "currencies": {s: quote[1] for s, quote in found.items() if quote},
    }
