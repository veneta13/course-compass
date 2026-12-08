"""Accounts: password hashing, login sessions and the logged-in user.

Passwords are hashed with scrypt (Python's standard library). A session is a
random token in an HttpOnly cookie; the database stores only its SHA-256.

Accounts without a password (e.g. created before logins existed) can be given
one from the command line:

    python -m course_compass.api.auth set-password student
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import secrets
from datetime import timedelta

import asyncpg
from fastapi import HTTPException, Request, Response
from pydantic import BaseModel

SESSION_COOKIE = "cc_session"
SESSION_LIFETIME = timedelta(days=30)
# Set COURSE_COMPASS_SECURE_COOKIES=true when the site is served over HTTPS.
SECURE_COOKIES = os.getenv("COURSE_COMPASS_SECURE_COOKIES", "false").lower() == "true"

USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_.-]{3,40}$")
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 200

# scrypt cost: n=2**14, r=8, p=1 uses 16 MB and takes ~50 ms.
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2 ** 14, 8, 1


# --------------------------------------------------------------------------
# Passwords
# --------------------------------------------------------------------------

def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, dklen=32)


def hash_password(password: str) -> str:
    """'scrypt$n$r$p$salt$hash', all that is needed to check the password later."""
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str | None) -> bool:
    if not stored:
        return False
    try:
        scheme, n, r, p, salt, digest = stored.split("$")
        if scheme != "scrypt":
            return False
        actual = _scrypt(password, base64.b64decode(salt), int(n), int(r), int(p))
    except ValueError:
        return False
    return hmac.compare_digest(actual, base64.b64decode(digest))


# Checked when the username doesn't exist, so a wrong username takes as long as a wrong password.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def check_new_credentials(username: str, password: str) -> None:
    if not USERNAME_PATTERN.match(username):
        raise HTTPException(422, "Usernames are 3 to 40 letters, digits, '.', '_' or '-'.")
    if not MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH:
        raise HTTPException(422, f"Passwords need at least {MIN_PASSWORD_LENGTH} characters.")


# --------------------------------------------------------------------------
# Sessions
# --------------------------------------------------------------------------

def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


CREATE_SESSION_SQL = """
INSERT INTO accounts.sessions (token_hash, user_id, expires_at)
VALUES ($1, $2, CURRENT_TIMESTAMP + $3::interval)
"""
FIND_SESSION_SQL = """
SELECT s.user_id, u.username
FROM accounts.sessions s JOIN accounts.users u USING (user_id)
WHERE s.token_hash = $1 AND s.expires_at > CURRENT_TIMESTAMP
"""
DELETE_SESSION_SQL = "DELETE FROM accounts.sessions WHERE token_hash = $1"
DELETE_EXPIRED_SQL = "DELETE FROM accounts.sessions WHERE user_id = $1 AND expires_at <= CURRENT_TIMESTAMP"


async def start_session(db, response: Response, user_id: int) -> None:
    token = secrets.token_urlsafe(32)
    await db.execute(DELETE_EXPIRED_SQL, user_id)
    await db.execute(CREATE_SESSION_SQL, _token_hash(token), user_id, SESSION_LIFETIME)
    response.set_cookie(
        SESSION_COOKIE, token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        httponly=True, samesite="lax", secure=SECURE_COOKIES, path="/",
    )


async def end_session(db, request: Request, response: Response) -> None:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        await db.execute(DELETE_SESSION_SQL, _token_hash(token))
    response.delete_cookie(SESSION_COOKIE, path="/")


async def session_user(request: Request) -> tuple[int, str] | None:
    """(user_id, username) of the logged-in user, or None."""
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    try:
        row = await request.app.state.pool.fetchrow(FIND_SESSION_SQL, _token_hash(token))
    except asyncpg.UndefinedTableError as e:
        raise HTTPException(503, "The account tables are missing. Run python -m course_compass.live.setup_db.") from e
    return (row["user_id"], row["username"]) if row else None


async def current_user_id(request: Request) -> int:
    """The logged-in user's id; 401 if nobody is logged in. Use it as a FastAPI dependency."""
    user = await session_user(request)
    if user is None:
        raise HTTPException(401, "Please log in.")
    return user[0]


# --------------------------------------------------------------------------
# Logging in and signing up
# --------------------------------------------------------------------------

class Credentials(BaseModel):
    username: str
    password: str


FIND_LOGIN_SQL = "SELECT user_id, username, password_hash FROM accounts.users WHERE lower(username) = lower($1)"
CREATE_USER_SQL = """
INSERT INTO accounts.users (username, password_hash) VALUES ($1, $2)
ON CONFLICT ((lower(username))) DO NOTHING
RETURNING user_id, username
"""


async def log_in(db, response: Response, credentials: Credentials) -> dict:
    row = await db.fetchrow(FIND_LOGIN_SQL, credentials.username.strip())
    stored = row["password_hash"] if row else None
    if not verify_password(credentials.password, stored or _DUMMY_HASH) or row is None or stored is None:
        raise HTTPException(401, "Wrong username or password.")
    await start_session(db, response, row["user_id"])
    return {"username": row["username"]}


async def sign_up(db, response: Response, credentials: Credentials) -> dict:
    username = credentials.username.strip()
    check_new_credentials(username, credentials.password)
    row = await db.fetchrow(CREATE_USER_SQL, username, hash_password(credentials.password))
    if row is None:
        raise HTTPException(409, "That username is taken.")
    await start_session(db, response, row["user_id"])
    return {"username": row["username"]}


# --------------------------------------------------------------------------
# Command line: give an existing account a (new) password
# --------------------------------------------------------------------------

async def _set_password(username: str, password: str) -> bool:
    from ..live.database import DATABASE_URL
    conn = await asyncpg.connect(DATABASE_URL)
    try:
        result = await conn.execute(
            "UPDATE accounts.users SET password_hash = $2 WHERE lower(username) = lower($1)",
            username, hash_password(password),
        )
        # Log out everywhere so the old password's sessions stop working.
        await conn.execute(
            "DELETE FROM accounts.sessions WHERE user_id = "
            "(SELECT user_id FROM accounts.users WHERE lower(username) = lower($1))", username)
        return result.endswith(" 1")
    finally:
        await conn.close()


def main(argv: list[str] | None = None) -> int:
    import argparse
    import asyncio
    import getpass

    parser = argparse.ArgumentParser(prog="python -m course_compass.api.auth")
    commands = parser.add_subparsers(dest="command", required=True)
    set_pw = commands.add_parser("set-password", help="set the password of an existing account")
    set_pw.add_argument("username")
    args = parser.parse_args(argv)

    password = getpass.getpass(f"New password for {args.username}: ")
    if len(password) < MIN_PASSWORD_LENGTH:
        print(f"Passwords need at least {MIN_PASSWORD_LENGTH} characters.")
        return 1
    if getpass.getpass("Repeat it: ") != password:
        print("The passwords don't match.")
        return 1
    if not asyncio.run(_set_password(args.username, password)):
        print(f"No account called {args.username}.")
        return 1
    print(f"Password set for {args.username}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
