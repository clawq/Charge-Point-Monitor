-- elanalyse – skjema fase 1 (SQLite)
--
-- Konvensjoner
--   * Tidspunkt for måleverdier/priser: start_utc som ISO-8601 i UTC ('2026-01-01T23:00:00Z').
--     Intervallet er [start_utc, start_utc + opplosning_min). Lokal tid (Europe/Oslo) regnes ut ved lesing.
--   * Gyldighetsperioder for tariffer/avgifter: lokale datoer ('YYYY-MM-DD'), gyldig_til er eksklusiv, NULL = åpen.
--   * Beløp i NOK. Priser per kWh i NOK/kWh. Alle satser lagres EKS. mva; mva legges på i analysen.
--   * Oppløsning: 60 (time) eller 15 (kvarter). Spotpris i Norden er 15 min fra okt. 2025,
--     og forbruk kan komme som time- eller kvartersverdier.

PRAGMA foreign_keys = ON;

-- Nettselskap (DSO), f.eks. Elvia, BKK, Tensio.
CREATE TABLE IF NOT EXISTS nettselskap (
    id          INTEGER PRIMARY KEY,
    navn        TEXT NOT NULL UNIQUE,
    org_nr      TEXT UNIQUE
);

-- Målepunkt (Elhub målepunkt-ID, 18 siffer).
CREATE TABLE IF NOT EXISTS malepunkt (
    malepunkt_id    TEXT PRIMARY KEY CHECK (length(malepunkt_id) = 18 AND malepunkt_id NOT GLOB '*[^0-9]*'),
    navn            TEXT,
    adresse         TEXT,
    prisomrade      TEXT NOT NULL CHECK (prisomrade IN ('NO1','NO2','NO3','NO4','NO5')),
    nettselskap_id  INTEGER REFERENCES nettselskap(id),
    tibber_home_id  TEXT UNIQUE,              -- Tibber "home id" hvis data hentes derfra
    opprettet_utc   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- Forbruk per intervall. Samme intervall kan finnes fra flere kilder (Elhub er fasit).
CREATE TABLE IF NOT EXISTS forbruk (
    malepunkt_id    TEXT NOT NULL REFERENCES malepunkt(malepunkt_id) ON DELETE CASCADE,
    start_utc       TEXT NOT NULL,
    opplosning_min  INTEGER NOT NULL CHECK (opplosning_min IN (15, 60)),
    kwh             REAL NOT NULL CHECK (kwh >= 0),
    kilde           TEXT NOT NULL CHECK (kilde IN ('elhub','tibber','manuell')),
    kvalitet        TEXT NOT NULL DEFAULT 'maalt' CHECK (kvalitet IN ('maalt','estimert','foreløpig')),
    hentet_utc      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    PRIMARY KEY (malepunkt_id, start_utc, opplosning_min, kilde)
);
CREATE INDEX IF NOT EXISTS ix_forbruk_tid ON forbruk (start_utc);

-- Spotpris (day-ahead) per prisområde.
CREATE TABLE IF NOT EXISTS spotpris (
    prisomrade      TEXT NOT NULL CHECK (prisomrade IN ('NO1','NO2','NO3','NO4','NO5')),
    start_utc       TEXT NOT NULL,
    opplosning_min  INTEGER NOT NULL CHECK (opplosning_min IN (15, 60)),
    nok_per_kwh     REAL NOT NULL,            -- eks. mva, kan være negativ
    eur_per_mwh     REAL,                     -- originalpris hvis kjent
    kilde           TEXT NOT NULL,            -- f.eks. 'hvakosterstrommen', 'entsoe', 'tibber'
    hentet_utc      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    PRIMARY KEY (prisomrade, start_utc, opplosning_min)
);

-- Nettleietariff (en prisliste fra et nettselskap i en periode).
CREATE TABLE IF NOT EXISTS nettleie_tariff (
    id              INTEGER PRIMARY KEY,
    nettselskap_id  INTEGER NOT NULL REFERENCES nettselskap(id),
    navn            TEXT NOT NULL,            -- f.eks. 'Husholdning 2026'
    gyldig_fra      TEXT NOT NULL,
    gyldig_til      TEXT,
    UNIQUE (nettselskap_id, navn, gyldig_fra)
);

-- Energiledd: pris per kWh etter måned, dagtype og klokkeslett (lokal tid).
CREATE TABLE IF NOT EXISTS nettleie_energiledd (
    id              INTEGER PRIMARY KEY,
    tariff_id       INTEGER NOT NULL REFERENCES nettleie_tariff(id) ON DELETE CASCADE,
    fra_maaned      INTEGER NOT NULL DEFAULT 1  CHECK (fra_maaned BETWEEN 1 AND 12),
    til_maaned      INTEGER NOT NULL DEFAULT 12 CHECK (til_maaned BETWEEN 1 AND 12),  -- inklusiv, kan gå over nyttår
    dagtype         TEXT NOT NULL DEFAULT 'alle' CHECK (dagtype IN ('alle','hverdag','helg')),  -- helg inkl. helligdager
    fra_time        INTEGER NOT NULL DEFAULT 0  CHECK (fra_time BETWEEN 0 AND 23),
    til_time        INTEGER NOT NULL DEFAULT 24 CHECK (til_time BETWEEN 1 AND 24),          -- eksklusiv
    nok_per_kwh     REAL NOT NULL
);

-- Kapasitetsledd (fastledd): månedspris per trinn, ut fra snitt av de 3 høyeste døgnmaksene i måneden.
CREATE TABLE IF NOT EXISTS nettleie_kapasitetstrinn (
    tariff_id       INTEGER NOT NULL REFERENCES nettleie_tariff(id) ON DELETE CASCADE,
    trinn           INTEGER NOT NULL,
    fra_kw          REAL NOT NULL,            -- inklusiv
    til_kw          REAL,                     -- eksklusiv, NULL = ingen øvre grense
    nok_per_maaned  REAL NOT NULL,
    PRIMARY KEY (tariff_id, trinn)
);

-- Hvilken tariff et målepunkt har hatt over tid.
CREATE TABLE IF NOT EXISTS malepunkt_tariff (
    malepunkt_id    TEXT NOT NULL REFERENCES malepunkt(malepunkt_id) ON DELETE CASCADE,
    tariff_id       INTEGER NOT NULL REFERENCES nettleie_tariff(id),
    gyldig_fra      TEXT NOT NULL,
    gyldig_til      TEXT,
    PRIMARY KEY (malepunkt_id, gyldig_fra)
);

-- Offentlige avgifter og satser som legges på nettleien: forbruksavgift (elavgift), Enova-påslag, mva.
CREATE TABLE IF NOT EXISTS avgift (
    id              INTEGER PRIMARY KEY,
    type            TEXT NOT NULL CHECK (type IN ('forbruksavgift','enova','mva')),
    sats            REAL NOT NULL,            -- NOK/kWh for forbruksavgift/enova, andel (0.25) for mva
    gyldig_fra      TEXT NOT NULL,
    gyldig_til      TEXT,
    fra_maaned      INTEGER CHECK (fra_maaned BETWEEN 1 AND 12),  -- for sesongsatser, NULL = hele året
    til_maaned      INTEGER CHECK (til_maaned BETWEEN 1 AND 12),
    unntak          TEXT,                     -- f.eks. 'nord-norge' for redusert/fritatt sats; NULL = ordinær
    merknad         TEXT
);

-- Logg over importer, for feilsøking og inkrementell henting.
CREATE TABLE IF NOT EXISTS importlogg (
    id              INTEGER PRIMARY KEY,
    kilde           TEXT NOT NULL,
    malepunkt_id    TEXT,
    prisomrade      TEXT,
    fra_utc         TEXT,
    til_utc         TEXT,
    rader           INTEGER,
    status          TEXT NOT NULL CHECK (status IN ('ok','feil')),
    melding         TEXT,
    kjort_utc       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- Forbruk per time, én kilde per målepunkt og time (Elhub foran Tibber foran manuell).
CREATE VIEW IF NOT EXISTS v_forbruk_time AS
WITH per_kilde AS (
    SELECT malepunkt_id,
           strftime('%Y-%m-%dT%H:00:00Z', start_utc) AS time_utc,
           kilde,
           SUM(kwh) AS kwh,
           SUM(opplosning_min) AS minutter
    FROM forbruk
    GROUP BY malepunkt_id, time_utc, kilde, opplosning_min
), rangert AS (
    SELECT *, ROW_NUMBER() OVER (
        PARTITION BY malepunkt_id, time_utc
        ORDER BY CASE kilde WHEN 'elhub' THEN 1 WHEN 'tibber' THEN 2 ELSE 3 END, minutter DESC
    ) AS rn
    FROM per_kilde
)
SELECT malepunkt_id, time_utc, kwh, kilde, minutter = 60 AS komplett
FROM rangert WHERE rn = 1;
