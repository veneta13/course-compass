from __future__ import annotations

import os
import re

import asyncpg
from dotenv import load_dotenv
from fastapi import HTTPException, Request

load_dotenv()

DEFAULT_USERNAME = "student"
USERNAME_PATTERN = re.compile(r"^[A-Za-z0-9_.-]{3,40}$")

ENSURE_USER_SQL = """
INSERT INTO accounts.users (username) VALUES ($1)
ON CONFLICT ((lower(username))) DO NOTHING
"""
FIND_USER_SQL = "SELECT user_id FROM accounts.users WHERE lower(username) = lower($1)"


def configured_username() -> str:
    username = os.getenv("COURSE_COMPASS_USER", DEFAULT_USERNAME).strip()
    if not USERNAME_PATTERN.match(username):
        raise HTTPException(500, "COURSE_COMPASS_USER must be 3-40 letters, digits, '.', '_' or '-'.")
    return username


async def current_user_id(request: Request) -> int:
    """The user_id of the configured user. Use it as a FastAPI dependency."""
    cache = request.app.state
    username = configured_username()
    cached = getattr(cache, "current_user", None)
    if cached and cached[0] == username:
        return cached[1]
    db = request.app.state.pool
    try:
        async with db.acquire() as conn, conn.transaction():
            await conn.execute(ENSURE_USER_SQL, username)
            user_id = await conn.fetchval(FIND_USER_SQL, username)
    except asyncpg.UndefinedTableError as e:
        raise HTTPException(503, "The user tables are missing. Run python -m course_compass.live.setup_db.") from e
    cache.current_user = (username, user_id)
    return user_id
