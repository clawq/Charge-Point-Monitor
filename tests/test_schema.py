import sqlite3

import pytest

from elanalyse.db import init_db

MP = "707057500000000001"


@pytest.fixture
def conn(tmp_path):
    c = init_db(tmp_path / "t.db")
    yield c
    c.close()


def test_schema_is_idempotent(tmp_path):
    init_db(tmp_path / "t.db").close()
    init_db(tmp_path / "t.db").close()


def test_forbruk_time_prefers_elhub_and_sums_quarters(conn):
    conn.execute("INSERT INTO malepunkt (malepunkt_id, prisomrade) VALUES (?, 'NO1')", (MP,))
    for i, m in enumerate(("00", "15", "30", "45")):
        conn.execute(
            "INSERT INTO forbruk VALUES (?, ?, 15, ?, 'elhub', 'maalt', '')",
            (MP, f"2026-01-01T10:{m}:00Z", 0.5 + i * 0.1),
        )
    conn.execute(
        "INSERT INTO forbruk VALUES (?, '2026-01-01T10:00:00Z', 60, 9.9, 'tibber', 'maalt', '')",
        (MP,),
    )
    row = conn.execute("SELECT kwh, kilde, komplett FROM v_forbruk_time").fetchone()
    assert row == (pytest.approx(2.6), "elhub", 1)


def test_invalid_malepunkt_rejected(conn):
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO malepunkt (malepunkt_id, prisomrade) VALUES ('123', 'NO1')")
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute("INSERT INTO malepunkt (malepunkt_id, prisomrade) VALUES (?, 'NO9')", (MP,))
