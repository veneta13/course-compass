#!/usr/bin/env python3
"""Set up or refresh everything needed to run Course Compass locally.

Run it from anywhere with Python 3.10+ (it only uses the standard library):

    python setup_dev.py               # first time, or refresh after a pull
    python setup_dev.py --reset-db    # also reload the course dump (keeps profiles and plans)

Steps, each safe to run again:

 1. .venv            create it if missing, install the project with [dev,documents]
 2. .env             copy .env.example, or add keys that are new in .env.example
 3. Database         restore the course dump if the database is missing or empty,
                     apply schema updates (setup_db), load the recommender data
                     when it's missing or the shared file changed
 4. Ollama models    pull the models the recommender and transcript reader use
 5. Frontend         npm install

Needs a running PostgreSQL server and its client tools (psql, pg_restore). The
script looks for them on PATH and in the usual install folders.
"""

from __future__ import annotations

import argparse
import glob
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VENV = ROOT / ".venv"
ENV_FILE = ROOT / ".env"
ENV_EXAMPLE = ROOT / ".env.example"
FRONTEND = ROOT / "frontend"
COURSE_DUMP = ROOT / "database" / "dumps" / "tum_courses_with_grades.dump"
REC_DUMP = ROOT / "database" / "dumps" / "recommender.sql.gz"
STATE_FILE = VENV / ".setup_state.json"  # inside .venv, so it's never committed

WINDOWS = os.name == "nt"
OLLAMA_MODELS = ("bge-m3", "qwen2.5:3b", "llama3.1:8b")


# ---------------------------------------------------------------- output

def step(title: str) -> None:
    print(f"\n== {title}")


def info(msg: str) -> None:
    print(f"   {msg}")


def warn(msg: str) -> None:
    print(f"   WARNING: {msg}")


class SetupError(Exception):
    pass


def run(cmd: list[str], **kwargs) -> subprocess.CompletedProcess:
    """Run a command, echoing it, and fail loudly."""
    shown = " ".join(str(c) for c in cmd)
    info(f"$ {shown}")
    result = subprocess.run([str(c) for c in cmd], **kwargs)
    if result.returncode != 0:
        raise SetupError(f"Command failed ({result.returncode}): {shown}")
    return result


# ---------------------------------------------------------------- state

def load_state() -> dict:
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_state(state: dict) -> None:
    try:
        STATE_FILE.write_text(json.dumps(state, indent=2), encoding="utf-8")
    except OSError as e:
        warn(f"Couldn't save {STATE_FILE}: {e}")


def file_hash(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------- 1. venv

def venv_python() -> Path:
    return VENV / ("Scripts/python.exe" if WINDOWS else "bin/python")


def setup_venv(args) -> None:
    step("Python environment")
    if sys.version_info < (3, 10):
        raise SetupError(f"Python 3.10 or newer is needed, this is {sys.version.split()[0]}.")

    py = venv_python()
    if not py.exists():
        info(f"Creating {VENV}")
        run([sys.executable, "-m", "venv", VENV])
    else:
        info(f"Using existing {VENV}")

    if args.skip_install:
        info("Skipping pip install (--skip-install)")
        return
    run([py, "-m", "pip", "install", "--quiet", "--upgrade", "pip"])
    run([py, "-m", "pip", "install", "--quiet", "-e", ".[dev,documents]"], cwd=ROOT)
    info("Backend packages are installed")


# ---------------------------------------------------------------- 2. .env

ENV_LINE = re.compile(r"^\s*#?\s*([A-Za-z_][A-Za-z0-9_]*)\s*=")


def env_keys(text: str, include_commented: bool) -> set[str]:
    keys = set()
    for line in text.splitlines():
        if not include_commented and line.lstrip().startswith("#"):
            continue
        m = ENV_LINE.match(line)
        if m:
            keys.add(m.group(1))
    return keys


def setup_env() -> None:
    step(".env")
    if not ENV_EXAMPLE.exists():
        raise SetupError(f"{ENV_EXAMPLE} is missing.")

    if not ENV_FILE.exists():
        shutil.copyfile(ENV_EXAMPLE, ENV_FILE)
        info("Created .env from .env.example")
        info("Check DATABASE_URL and DB_PASSWORD match your PostgreSQL server.")
        return

    # Add settings that were added to .env.example since this .env was made.
    # Existing values, commented or not, are never changed.
    current = ENV_FILE.read_text(encoding="utf-8")
    have = env_keys(current, include_commented=True)
    missing = []
    for line in ENV_EXAMPLE.read_text(encoding="utf-8").splitlines():
        m = ENV_LINE.match(line)
        if m and m.group(1) not in have:
            missing.append(line)
            have.add(m.group(1))
    if missing:
        with ENV_FILE.open("a", encoding="utf-8") as f:
            if not current.endswith("\n"):
                f.write("\n")
            f.write("\n# Added by setup_dev.py from .env.example\n")
            f.write("\n".join(missing) + "\n")
        info("Added to .env: " + ", ".join(ENV_LINE.match(l).group(1) for l in missing))
    else:
        info(".env is up to date with .env.example")


def read_env() -> dict[str, str]:
    values = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


# ---------------------------------------------------------------- 3. database

class Postgres:
    """Connection settings (same rules as live/setup_db.py) and the client tools."""

    def __init__(self, env: dict[str, str], bin_dir: Path | None):
        url = env.get("DATABASE_URL")
        if url:
            p = urllib.parse.urlparse(url)
            self.host = p.hostname or "localhost"
            self.port = str(p.port or 5432)
            self.user = urllib.parse.unquote(p.username) if p.username else "postgres"
            self.password = urllib.parse.unquote(p.password) if p.password else "postgres"
            self.db = urllib.parse.unquote(p.path.lstrip("/")) or "course_compass"
        else:
            self.host = env.get("DB_HOST", "localhost")
            self.port = env.get("DB_PORT", "5432")
            self.user = env.get("DB_USER", "postgres")
            self.password = env.get("DB_PASSWORD", "postgres")
            self.db = env.get("DB_NAME", "course_compass")
        self.bin_dir = bin_dir
        self.env = {**os.environ, "PGPASSWORD": self.password}

    def tool(self, name: str) -> str:
        return str(self.bin_dir / name) if self.bin_dir else name

    def conn_args(self) -> list[str]:
        return ["-h", self.host, "-p", self.port, "-U", self.user]

    def query(self, sql: str, db: str | None = None) -> str:
        """Run one statement and return the output (raises on error)."""
        result = subprocess.run(
            [self.tool("psql"), *self.conn_args(), "-d", db or self.db,
             "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-c", sql],
            env=self.env, capture_output=True, text=True,
        )
        if result.returncode != 0:
            raise SetupError(result.stderr.strip() or f"psql failed: {sql}")
        return result.stdout.strip()

    def tool_run(self, name: str, *args, **kwargs) -> subprocess.CompletedProcess:
        return run([self.tool(name), *self.conn_args(), *args], env=self.env, **kwargs)


def find_pg_bin() -> Path | None:
    """Folder with psql and pg_restore, or None when they're on PATH."""
    if shutil.which("psql") and shutil.which("pg_restore"):
        return None
    exe = ".exe" if WINDOWS else ""
    patterns = [
        r"C:\Program Files\PostgreSQL\*\bin",
        "/Applications/Postgres.app/Contents/Versions/*/bin",
        "/opt/homebrew/opt/postgresql@*/bin",
        "/opt/homebrew/opt/libpq/bin",
        "/usr/local/opt/postgresql@*/bin",
        "/usr/local/opt/libpq/bin",
        "/usr/lib/postgresql/*/bin",
    ]
    candidates = []
    for pattern in patterns:
        for d in glob.glob(pattern):
            d = Path(d)
            if (d / f"psql{exe}").exists() and (d / f"pg_restore{exe}").exists():
                candidates.append(d)

    def version(d: Path) -> tuple:
        return tuple(int(n) for n in re.findall(r"\d+", str(d))[-2:] or [0])

    if not candidates:
        raise SetupError(
            "Couldn't find psql and pg_restore. Install PostgreSQL "
            "(https://www.postgresql.org/download/) or add its bin folder to PATH."
        )
    return max(candidates, key=version)


def backup_accounts(pg: Postgres) -> Path | None:
    """Dump the user data (accounts schema) so a database reset keeps it."""
    has_accounts = pg.query(
        "SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'accounts')"
    ) == "t"
    if not has_accounts:
        return None
    if pg.query("SELECT count(*) FROM accounts.users") == "0":
        return None
    path = Path(tempfile.gettempdir()) / f"course_compass_accounts_{os.getpid()}.dump"
    info("Saving profiles and plans (accounts schema) before the reset")
    pg.tool_run("pg_dump", "--data-only", "-n", "accounts", "-Fc", "-f", path, pg.db)
    return path


def restore_course_dump(pg: Postgres, exists: bool) -> None:
    if not COURSE_DUMP.exists():
        raise SetupError(f"{COURSE_DUMP} is missing. Is Git LFS / the full repo checked out?")
    ident = '"' + pg.db.replace('"', '""') + '"'
    if exists:
        info(f"Dropping database {pg.db}")
        pg.query(f"DROP DATABASE {ident} WITH (FORCE)", db="postgres")
    info(f"Creating database {pg.db}")
    pg.query(f"CREATE DATABASE {ident}", db="postgres")
    info(f"Restoring {COURSE_DUMP.name} (takes a minute)")
    pg.tool_run("pg_restore", "--no-owner", "--no-privileges", "-d", pg.db, COURSE_DUMP)


def load_recommender_dump(pg: Postgres) -> None:
    info(f"Loading {REC_DUMP.name}")
    with gzip.open(REC_DUMP, "rb") as f:
        sql_bytes = f.read()
    result = subprocess.run(
        [pg.tool("psql"), *pg.conn_args(), "-d", pg.db, "-X", "-q", "-v", "ON_ERROR_STOP=0"],
        input=sql_bytes, env=pg.env, capture_output=True,
    )
    errors = [
        line for line in result.stderr.decode("utf-8", "replace").splitlines()
        # psql before August 2025 doesn't know \restrict; the data still loads.
        if "ERROR" in line or ("invalid command" in line and "restrict" not in line)
    ]
    if result.returncode != 0 or errors:
        raise SetupError("Loading the recommender data failed:\n" + "\n".join(errors[:10]))


def setup_database(args, state: dict) -> None:
    step("Database")
    pg = Postgres(read_env(), find_pg_bin())
    if pg.bin_dir:
        info(f"Using PostgreSQL tools in {pg.bin_dir}")
    info(f"Server {pg.host}:{pg.port}, user {pg.user}, database {pg.db}")

    try:
        pg.query("SELECT 1", db="postgres")
    except SetupError as e:
        raise SetupError(
            f"Can't connect to PostgreSQL at {pg.host}:{pg.port} as {pg.user}.\n"
            f"   {e}\n"
            "   Start the server and check DATABASE_URL / DB_PASSWORD in .env."
        ) from None

    exists = pg.query(
        f"SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = '{pg.db.replace(chr(39), chr(39) * 2)}')",
        db="postgres",
    ) == "t"
    has_courses = exists and pg.query("SELECT to_regclass('public.courses') IS NOT NULL") == "t"

    course_hash = file_hash(COURSE_DUMP) if COURSE_DUMP.exists() else None
    restored = False
    accounts_backup = None

    if not exists or not has_courses or args.reset_db:
        if exists and has_courses:
            accounts_backup = backup_accounts(pg)
        restore_course_dump(pg, exists)
        restored = True
        state["course_dump"] = course_hash
    else:
        info(f"Database {pg.db} already has the courses")
        if state.get("course_dump") and state["course_dump"] != course_hash:
            warn(
                f"{COURSE_DUMP.name} changed since your last setup. Run "
                "'python setup_dev.py --reset-db' to reload it (profiles and plans are kept)."
            )
        elif "course_dump" not in state:
            # First run of this script on an existing database: remember the dump
            # it's assumed to come from, so later changes are noticed.
            state["course_dump"] = course_hash

    info("Applying schema updates (live.setup_db)")
    run([venv_python(), "-m", "course_compass.live.setup_db"], cwd=ROOT)

    if accounts_backup:
        info("Restoring profiles and plans")
        try:
            pg.tool_run("pg_restore", "--data-only", "-d", pg.db, accounts_backup)
            accounts_backup.unlink(missing_ok=True)
        except SetupError:
            warn(f"Some user data didn't restore. The backup is kept at {accounts_backup}")

    if REC_DUMP.exists():
        has_rec = pg.query("SELECT to_regclass('public.rec_items') IS NOT NULL") == "t"
        rec_hash = file_hash(REC_DUMP)
        if restored or not has_rec or state.get("rec_dump") != rec_hash:
            load_recommender_dump(pg)
            state["rec_dump"] = rec_hash
        else:
            info("Recommender data is up to date")
    else:
        warn(f"{REC_DUMP} is missing; recommendations won't work until it's built.")

    count = pg.query("SELECT count(*) FROM courses")
    info(f"Database ready: {count} courses")


# ---------------------------------------------------------------- 4. ollama

def setup_ollama(args) -> None:
    step("Ollama models")
    if args.skip_ollama:
        info("Skipping (--skip-ollama)")
        return
    ollama = shutil.which("ollama")
    if not ollama and WINDOWS:
        local = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe"
        ollama = str(local) if local.exists() else None
    if not ollama:
        warn(
            "Ollama isn't installed. The app runs without it, but recommendations and "
            "transcript upload need it: https://ollama.com/download, then run this again."
        )
        return
    listed = subprocess.run([ollama, "list"], capture_output=True, text=True)
    if listed.returncode != 0:
        warn("Ollama is installed but not running. Start it ('ollama serve') and run this again.")
        return
    have = {line.split()[0] for line in listed.stdout.splitlines()[1:] if line.strip()}
    for model in OLLAMA_MODELS:
        if model in have or f"{model}:latest" in have:
            info(f"{model} is already downloaded")
        else:
            run([ollama, "pull", model])


# ---------------------------------------------------------------- 5. frontend

def setup_frontend(args) -> None:
    step("Frontend")
    if args.skip_install:
        info("Skipping npm install (--skip-install)")
        return
    npm = shutil.which("npm")
    if not npm:
        raise SetupError("npm isn't installed. Install Node.js (https://nodejs.org) and run this again.")
    run([npm, "install", "--no-fund", "--no-audit"], cwd=FRONTEND)
    info("Frontend packages are installed")


# ---------------------------------------------------------------- main

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reset-db", action="store_true",
                        help="drop the database and restore the course dump again; profiles and plans are kept")
    parser.add_argument("--skip-db", action="store_true", help="don't touch the database")
    parser.add_argument("--skip-ollama", action="store_true", help="don't download Ollama models (~8 GB)")
    parser.add_argument("--skip-install", action="store_true", help="don't run pip install / npm install")
    args = parser.parse_args()

    os.chdir(ROOT)
    sys.stdout.reconfigure(line_buffering=True)  # keep our lines in order with the tools' output
    try:
        setup_venv(args)
        state = load_state()
        setup_env()
        if args.skip_db:
            step("Database")
            info("Skipping (--skip-db)")
        else:
            setup_database(args, state)
            save_state(state)
        setup_ollama(args)
        setup_frontend(args)
    except SetupError as e:
        print(f"\nSetup stopped: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nSetup interrupted.", file=sys.stderr)
        return 130

    activate = r".venv\Scripts\activate" if WINDOWS else "source .venv/bin/activate"
    print(
        "\nAll set. Start the app in two terminals:\n"
        f"   {activate}\n"
        "   uvicorn course_compass.api.app:app --reload --port 8000\n"
        "\n"
        "   cd frontend\n"
        "   npm run dev\n"
        "\nThen open http://localhost:5173"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
