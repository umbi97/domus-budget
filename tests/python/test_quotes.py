"""The optional price lookup.

Two things matter here beyond the arithmetic. It must be off until somebody
turns it on, so enabling this project's one outbound network call is always a
decision somebody made. And a symbol arrives from a client and ends up in a URL,
so what counts as a symbol has to be settled before anything is fetched.
"""

import json

import pytest

import quotes


@pytest.fixture(autouse=True)
def clean_quotes(registry_db, monkeypatch):
    """A registry of its own, the cache emptied, and no network reachable."""
    monkeypatch.setattr(quotes, "registry", registry_db)
    quotes._cache.clear()
    yield
    quotes._cache.clear()


@pytest.fixture
def no_network(monkeypatch):
    """Any fetch is a test failure: these tests must not leave the machine."""
    def refuse(url):
        raise AssertionError(f"a request was made: {url}")
    monkeypatch.setattr(quotes, "_fetch", refuse)


# --- the switch ---------------------------------------------------------

def test_quotes_are_off_until_somebody_turns_them_on(no_network):
    assert quotes.is_enabled() is False
    with pytest.raises(quotes.QuotesDisabled):
        quotes.lookup("cspx.uk")


def test_enabling_and_disabling_sticks(no_network):
    quotes.configure(enabled=True, provider="coingecko")
    assert quotes.is_enabled() is True
    assert quotes.provider_name() == "coingecko"
    quotes.configure(enabled=False)
    assert quotes.is_enabled() is False
    # Disabling does not forget which provider was chosen.
    assert quotes.provider_name() == "coingecko"


def test_an_unknown_provider_is_refused(no_network):
    with pytest.raises(ValueError):
        quotes.configure(provider="somewhere")
    assert quotes.provider_name() == "yahoo"


# --- what counts as a symbol -------------------------------------------

@pytest.mark.parametrize("raw", [
    "../../etc/passwd",
    "http://evil.example/x",
    "a b",
    "sym&f=x",
    "sym?x=1",
    "sym/../y",
    "'; DROP TABLE assets; --",
    "-leading",
    "x" * 21,
    "",
])
def test_a_symbol_that_could_reshape_a_url_is_dropped(raw):
    assert quotes.clean_symbols(raw) == []


def test_the_symbols_a_real_asset_carries_are_kept():
    assert quotes.clean_symbols("cspx.uk,AAPL.US,eurusd,^spx,bitcoin") == [
        "cspx.uk", "AAPL.US", "eurusd", "^spx", "bitcoin"]


def test_symbols_are_deduplicated_case_insensitively_in_order():
    assert quotes.clean_symbols("vwce.de,VWCE.DE, vwce.de ,aapl.us") == [
        "vwce.de", "aapl.us"]


def test_the_number_of_symbols_is_capped():
    many = ",".join(f"s{i}.us" for i in range(200))
    assert len(quotes.clean_symbols(many)) == quotes.MAX_SYMBOLS


def test_junk_does_not_take_the_valid_symbols_down_with_it(no_network):
    # A typo in one asset must not leave every other asset unpriced.
    assert quotes.clean_symbols("cspx.uk,../etc,aapl.us") == [
        "cspx.uk", "aapl.us"]


def test_nothing_is_fetched_when_no_symbol_survives(no_network):
    quotes.configure(enabled=True, provider="yahoo")
    assert quotes.lookup("../../etc/passwd") == {
        "provider": "yahoo", "prices": {}, "currencies": {}}


def test_a_provider_that_is_gone_is_not_quietly_replaced(no_network):
    # Enabled by an earlier version, for a service that no longer answers
    # programs. Sending the symbols to somebody else is not ours to decide.
    quotes.configure(enabled=True)
    quotes.registry.set_setting(quotes.SETTING_PROVIDER, "stooq")
    with pytest.raises(quotes.QuotesDisabled):
        quotes.lookup("VWCE.DE")


# --- the price scale ---------------------------------------------------
# cents x 1e6, the same scale app/src/core/units.js parses into. The two have to
# agree exactly or a fetched price and a typed one mean different amounts.

@pytest.mark.parametrize("text,expected", [
    ("1", 100000000),
    ("0.01", 1000000),
    ("412.3456", 41234560000),
    ("98.7654", 9876540000),
    ("0.000034", 3400),
    ("0", 0),
    ("0.07", 7000000),          # 0.07 * 1e8 is 7000000.000000001 in doubles
    (".5", 50000000),
    ("1.234567895", 123456790),  # ninth decimal rounds half-up
    ("1.234567894", 123456789),
    ("2.85e-06", 285),          # how most programs spell a small number
    ("3.4E-5", 3400),
    ("1.5e+3", 150000000000),
    ("0.000000001", 0),         # less than the scale can hold
])
def test_a_price_scales_the_way_the_client_scales_it(text, expected):
    assert quotes._to_micro_cents(text) == expected


@pytest.mark.parametrize("bad", ["N/D", "", "abc", "-1", "1,5", None, "1.2.3",
                                 "nan", "inf", "1_0", "1e", "1e99", True])
def test_an_unreadable_price_is_refused(bad):
    with pytest.raises(ValueError):
        quotes._to_micro_cents(bad)


def test_a_price_in_pence_becomes_a_price_in_pounds():
    # 74.52 pence is 0.7452 pounds.
    assert quotes._to_micro_cents("74.52", per_unit=100) == 74520000


# --- providers, without a network --------------------------------------

def yahoo_answers(monkeypatch, by_symbol):
    """Yahoo, answering from a dict: a (price, currency), or an exception."""
    asked = []

    def fetch(url):
        symbol = url.split("/chart/")[1].split("?")[0]
        asked.append(symbol)
        answer = by_symbol.get(symbol, quotes.NoSuchSymbol(symbol))
        if isinstance(answer, Exception):
            raise answer
        # Numbers written the way they arrive, not through json.dumps.
        return ('{"chart":{"result":[{"meta":{"currency":"%s",'
                '"regularMarketPrice":%s}}],"error":null}}'
                % (answer[1], answer[0]))
    monkeypatch.setattr(quotes, "_fetch", fetch)
    quotes.configure(enabled=True, provider="yahoo")
    return asked


def test_yahoo_says_which_currency_each_price_is_in(monkeypatch):
    yahoo_answers(monkeypatch, {
        "VWCE.DE": ("172.16", "EUR"), "AAPL": ("231", "USD")})
    result = quotes.lookup("VWCE.DE,AAPL,NOSUCH")
    assert result == {
        "provider": "yahoo",
        # No price is an answer, not a failure.
        "prices": {"VWCE.DE": 17216000000, "AAPL": 23100000000, "NOSUCH": None},
        "currencies": {"VWCE.DE": "EUR", "AAPL": "USD"},
    }


def test_a_share_quoted_in_pence_is_not_worth_a_hundred_times_more(monkeypatch):
    yahoo_answers(monkeypatch, {"VOD.L": ("74.52", "GBp")})
    result = quotes.lookup("VOD.L")
    assert result["prices"]["VOD.L"] == 74520000
    assert result["currencies"]["VOD.L"] == "GBP"


def test_one_symbol_failing_leaves_the_others_their_prices(monkeypatch):
    slow = quotes.QuotesUnavailable("timed out")
    asked = yahoo_answers(monkeypatch, {
        "VWCE.DE": ("172.16", "EUR"), "SLOW.DE": slow})
    result = quotes.lookup("VWCE.DE,SLOW.DE,NOSUCH")
    assert result["prices"]["VWCE.DE"] == 17216000000
    assert result["prices"]["SLOW.DE"] is None
    # What could not be asked is asked again; what does not exist is not.
    asked.clear()
    quotes.lookup("VWCE.DE,SLOW.DE,NOSUCH")
    assert asked == ["SLOW.DE"]


def test_every_symbol_failing_is_an_unreachable_provider(monkeypatch):
    slow = quotes.QuotesUnavailable("timed out")
    yahoo_answers(monkeypatch, {"A": slow, "B": slow})
    with pytest.raises(quotes.QuotesUnavailable):
        quotes.lookup("A,B")


@pytest.mark.parametrize("body", [
    '{"chart":{"result":null}}', '{"chart":{"result":[]}}', '{}', '[]',
    '{"chart":{"result":[{"meta":{"currency":"EUR"}}]}}',
    '{"chart":{"result":[{"meta":{"regularMarketPrice":1.5}}]}}',
    '{"chart":{"result":[{"meta":{"currency":null,"regularMarketPrice":1}}]}}',
    '{"chart":{"result":[{"meta":{"currency":"EUR","regularMarketPrice":null}}]}}',
])
def test_an_answer_without_a_price_and_a_currency_is_no_price(monkeypatch, body):
    monkeypatch.setattr(quotes, "_fetch", lambda url: body)
    quotes.configure(enabled=True, provider="yahoo")
    assert quotes.lookup("VWCE.DE")["prices"] == {"VWCE.DE": None}


def test_coingecko_quotes_in_the_currency_of_the_budget(monkeypatch):
    urls = []

    def fetch(url):
        urls.append(url)
        # 2.85e-06: what it really answers for a coin worth that little.
        return ('{"bitcoin":{"chf":45059},"shiba-inu":{"chf":2.85e-06},'
                '"dogecoin":{}}')
    monkeypatch.setattr(quotes, "_fetch", fetch)
    quotes.configure(enabled=True, provider="coingecko")
    result = quotes.lookup("Bitcoin,shiba-inu,dogecoin", "CHF")
    assert "vs_currencies=chf" in urls[0]
    # Asked-for spelling comes back, not the provider's.
    assert result["prices"] == {
        "Bitcoin": 4505900000000, "shiba-inu": 285, "dogecoin": None}
    assert result["currencies"] == {"Bitcoin": "CHF", "shiba-inu": "CHF"}


def test_a_currency_that_could_reshape_a_url_is_not_used(monkeypatch):
    urls = []
    monkeypatch.setattr(quotes, "_fetch",
                        lambda url: urls.append(url) or "{}")
    quotes.configure(enabled=True, provider="coingecko")
    quotes.lookup("bitcoin", "eur&ids=x")
    assert "vs_currencies=eur&" in urls[0]
    assert "ids=x" not in urls[0]


def test_a_provider_that_answers_with_rubbish_is_unavailable(monkeypatch):
    monkeypatch.setattr(quotes, "_fetch", lambda url: "<html>go away</html>")
    for provider in quotes.PROVIDERS:
        quotes.configure(enabled=True, provider=provider)
        with pytest.raises(quotes.QuotesUnavailable):
            quotes.lookup("bitcoin")


def test_an_unreachable_provider_is_unavailable(monkeypatch):
    def boom(url):
        raise quotes.QuotesUnavailable("connection refused")
    monkeypatch.setattr(quotes, "_fetch", boom)
    for provider in quotes.PROVIDERS:
        quotes.configure(enabled=True, provider=provider)
        with pytest.raises(quotes.QuotesUnavailable):
            quotes.lookup("bitcoin")


# --- the cache ---------------------------------------------------------

def test_a_price_is_fetched_once_and_then_remembered(monkeypatch):
    asked = yahoo_answers(monkeypatch, {"VWCE.DE": ("172.16", "EUR")})
    first = quotes.lookup("VWCE.DE")
    second = quotes.lookup("VWCE.DE")
    assert first == second
    assert asked == ["VWCE.DE"]


def test_a_symbol_nobody_can_price_is_not_asked_about_again(monkeypatch):
    asked = yahoo_answers(monkeypatch, {})
    assert quotes.lookup("NOSUCH")["prices"] == {"NOSUCH": None}
    assert quotes.lookup("NOSUCH")["prices"] == {"NOSUCH": None}
    assert asked == ["NOSUCH"]


def test_a_price_in_one_currency_is_not_remembered_as_another(monkeypatch):
    def fetch(url):
        wanted = "usd" if "=usd" in url else "eur"
        return json.dumps({"bitcoin": {wanted: 2 if wanted == "usd" else 1}})
    monkeypatch.setattr(quotes, "_fetch", fetch)
    quotes.configure(enabled=True, provider="coingecko")
    assert quotes.lookup("bitcoin", "EUR")["prices"]["bitcoin"] == 100000000
    assert quotes.lookup("bitcoin", "USD")["prices"]["bitcoin"] == 200000000


def test_changing_the_configuration_drops_the_cache(monkeypatch):
    yahoo_answers(monkeypatch, {"X": ("1.00", "EUR")})
    quotes.lookup("X")
    assert quotes._cache
    quotes.configure(provider="coingecko")
    assert not quotes._cache
