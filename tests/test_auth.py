"""Password hashing and sign-up checks (api/auth.py). No database needed."""
import pytest
from fastapi import HTTPException

from course_compass.api import auth


def test_password_round_trip():
    stored = auth.hash_password("correct horse")
    assert stored.startswith("scrypt$")
    assert auth.verify_password("correct horse", stored)
    assert not auth.verify_password("wrong horse", stored)


def test_same_password_gets_a_new_salt():
    assert auth.hash_password("correct horse") != auth.hash_password("correct horse")


@pytest.mark.parametrize("stored", [None, "", "not-a-hash", "bcrypt$1$2$3$4$5"])
def test_missing_or_unknown_hash_never_matches(stored):
    assert not auth.verify_password("anything", stored)


def test_new_credentials():
    auth.check_new_credentials("ada.l", "long enough")
    with pytest.raises(HTTPException):
        auth.check_new_credentials("no spaces allowed", "long enough")
    with pytest.raises(HTTPException):
        auth.check_new_credentials("ada.l", "short")
