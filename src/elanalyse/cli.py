"""Kommandolinje for elanalyse."""

from pathlib import Path
from typing import Annotated

import typer

from elanalyse.db import init_db

app = typer.Typer(help="Analyse av strømforbruk, spotpriser og nettleie.")


@app.callback()
def main() -> None:
    pass


@app.command("init-db")
def init_db_cmd(path: Annotated[Path, typer.Argument()] = Path("elanalyse.db")) -> None:
    """Opprett SQLite-databasen med skjemaet."""
    init_db(path).close()
    typer.echo(f"Database klar: {path}")
