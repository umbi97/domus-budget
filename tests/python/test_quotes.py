"""The optional price lookup.

Two things matter here beyond the arithmetic. It must be off until somebody
turns it on, so enabling this project's one outbound network call is always a
decision somebody made. And a symbol arrives from a client and ends up in a URL,
so what counts as a symbol has to be settled before anything is fetched.
"""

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
        quotes.configure(provider="yahoo")
    assert quotes.provider_name() == "stooq"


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
    quotes.configure(enabled=True, provider="stooq")
    assert quotes.lookup("../../etc/passwd") == {
        "provider": "stooq", "prices": {}}


# --- the price scale ---------------------------------------------------
# cents x 1e6, the same scale webapp/js/units.js parses into. The two have to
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
])
def test_a_price_scales_the_way_the_client_scales_it(text, expected):
    assert quotes._to_micro_cents(text) == expected


@pytest.mark.parametrize("bad", ["N/D", "", "abc", "-1", "1,5", None, "1.2.3"])
def test_an_unreadable_price_is_refused(bad):
    with pytest.raises(ValueError):
        quotes._to_micro_cents(bad)


# --- providers, without a network --------------------------------------

def test_stooq_reads_the_close_and_skips_what_it_has_no_price_for(monkeypatch):
    body = (
        "Symbol,Date,Time,Close\r\n"
        "CSPX.UK,2026-08-11,17:35:00,412.3456\r\n"
        "AAPL.US,2026-08-11,21:00:00,N/D\r\n"
        "VWCE.DE,2026-08-11,17:35:00,125.50\r\n"
    )
    monkeypatch.setattr(quotes, "_fetch", lambda url: body)
    quotes.configure(enabled=True, provider="stooq")
    result = quotes.lookup("cspx.uk,aapl.us,vwce.de,nosuch.us")
    assert result["provider"] == "stooq"
    # Asked-for spelling comes back, not the provider's.
    assert result["prices"]["cspx.uk"] == 41234560000
    assert result["prices"]["vwce.de"] == 12550000000
    # No price is an answer, not a failure.
    assert result["prices"]["aapl.us"] is None
    assert result["prices"]["nosuch.us"] is None


def test_coingecko_reads_its_json(monkeypatch):
    monkeypatch.setattr(quotes, "_fetch",
                        lambda url: '{"bitcoin":{"eur":58234.5},'
                                    '"dogecoin":{}}')
    quotes.configure(enabled=True, provider="coingecko")
    result = quotes.lookup("bitcoin,dogecoin")
    assert result["prices"]["bitcoin"] == 5823450000000
    assert result["prices"]["dogecoin"] is None


def test_a_provider_that_answers_with_rubbish_is_unavailable(monkeypatch):
    monkeypatch.setattr(quotes, "_fetch", lambda url: "<html>go away</html>")
    quotes.configure(enabled=True, provider="coingecko")
    with pytest.raises(quotes.QuotesUnavailable):
        quotes.lookup("bitcoin")


def test_an_unreachable_provider_is_unavailable(monkeypatch):
    def boom(url):
        raise quotes.QuotesUnavailable("connection refused")
    monkeypatch.setattr(quotes, "_fetch", boom)
    quotes.configure(enabled=True, provider="stooq")
    with pytest.raises(quotes.QuotesUnavailable):
        quotes.lookup("cspx.uk")


# --- the cache ---------------------------------------------------------

def test_a_price_is_fetched_once_and_then_remembered(monkeypatch):
    calls = []

    def counted(url):
        calls.append(url)
        return "Symbol,Date,Time,Close\r\nCSPX.UK,2026-08-11,17:35:00,412.00\r\n"

    monkeypatch.setattr(quotes, "_fetch", counted)
    quotes.configure(enabled=True, provider="stooq")
    first = quotes.lookup("cspx.uk")
    second = quotes.lookup("cspx.uk")
    assert first == second
    assert len(calls) == 1


def test_a_symbol_nobody_can_price_is_not_asked_about_again(monkeypatch):
    calls = []

    def counted(url):
        calls.append(url)
        return "Symbol,Date,Time,Close\r\n"

    monkeypatch.setattr(quotes, "_fetch", counted)
    quotes.configure(enabled=True, provider="stooq")
    assert quotes.lookup("nosuch.us")["prices"] == {"nosuch.us": None}
    assert quotes.lookup("nosuch.us")["prices"] == {"nosuch.us": None}
    assert len(calls) == 1


def test_changing_the_configuration_drops_the_cache(monkeypatch):
    monkeypatch.setattr(
        quotes, "_fetch",
        lambda url: "Symbol,Date,Time,Close\r\nX.US,2026-08-11,17:35,1.00\r\n")
    quotes.configure(enabled=True, provider="stooq")
    quotes.lookup("x.us")
    assert quotes._cache
    quotes.configure(provider="coingecko")
    assert not quotes._cache
