# elanalyse

Verktøy for å analysere eget strømforbruk: forbruksdata fra Elhub eller Tibber,
spotpriser per prisområde (NO1–NO5) og nettleie (energiledd + kapasitetsledd),
samlet i én lokal database så man kan regne ut hva strømmen faktisk kostet, time for time.

**Status:** fase 1, med pakkestruktur og databaseskjema. Ingen importører ennå.

## Kom i gang

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e '.[dev]'
elanalyse init-db elanalyse.db   # oppretter SQLite-databasen
pytest
```

## Struktur

```
pyproject.toml
src/elanalyse/
  cli.py            # CLI (typer): elanalyse init-db
  db/__init__.py    # connect() / init_db()
  db/schema.sql     # databaseskjemaet
tests/test_schema.py
```

## Datamodell (`src/elanalyse/db/schema.sql`)

| Tabell | Innhold |
|---|---|
| `nettselskap` | Nettselskap (Elvia, BKK, …) |
| `malepunkt` | Elhub målepunkt-ID (18 siffer), prisområde, nettselskap, ev. Tibber home id |
| `forbruk` | kWh per intervall (15 eller 60 min), per kilde (`elhub`/`tibber`/`manuell`) |
| `spotpris` | Day-ahead-pris per prisområde og intervall, NOK/kWh eks. mva |
| `nettleie_tariff` | En prisliste fra et nettselskap med gyldighetsperiode |
| `nettleie_energiledd` | NOK/kWh etter måned, hverdag/helg og klokkeslett |
| `nettleie_kapasitetstrinn` | Månedspris per kapasitetstrinn (kW) |
| `malepunkt_tariff` | Hvilken tariff et målepunkt hadde når |
| `avgift` | Forbruksavgift, Enova-påslag og mva med gyldighetsperioder |
| `importlogg` | Logg over importer |
| `v_forbruk_time` (view) | Forbruk summert per time, Elhub foretrukket foran Tibber |

## Antakelser

Disse er valgt for fase 1 og kan endres:

1. **SQLite** som database (enkelt, én fil, ingen server). Skjemaet bruker standard SQL
   bortsett fra `strftime`, `GLOB` og `PRAGMA`, så det kan flyttes til Postgres senere.
2. **Tid lagres i UTC** (`start_utc`, ISO-8601). Lokal tid (Europe/Oslo) regnes ut ved lesing.
   Det unngår problemer med sommertid (23- og 25-timersdøgn).
3. **Både 15- og 60-minuttersintervaller** støttes, ikke bare timer. Spotprisen i Norden har
   vært per kvarter siden oktober 2025, og forbruksdata kan komme som kvartersverdier.
4. **Alle priser og satser lagres eks. mva**. Mva ligger i `avgift` så Nord-Norge-unntak kan håndteres.
5. **Elhub er fasit** for forbruk. Tibber og manuelle verdier brukes der Elhub mangler.
6. **Nettleie** modelleres som energiledd (pris per kWh, kan variere med tid på døgnet,
   helg og sesong) pluss kapasitetsledd (trinn ut fra snittet av de tre høyeste døgnmaksene
   i måneden). Helligdager regnes som helg, og det må håndteres i koden.
7. **Pakkenavn `elanalyse`**, Python 3.11+, avhengigheter `httpx` (Tibber GraphQL, pris-APIer) og
   `typer` (CLI). `pandas` er valgfri (`pip install -e '.[analyse]'`).
8. **Ikke modellert ennå:** strømstøtte og Norgespris, strømavtale/påslag fra strømleverandør,
   egenproduksjon (plusskunde) og flere målepunkt per kunde-konto. Dette kan legges til i fase 2.

## Neste steg (forslag)

- Importør for spotpriser (f.eks. hvakosterstrommen.no eller ENTSO-E)
- Importør for forbruk fra Tibber API og Elhub (CSV-eksport fra Min side først)
- Innlegging av nettleietariff for eget nettselskap
- Kostnadsberegning per time og måned
