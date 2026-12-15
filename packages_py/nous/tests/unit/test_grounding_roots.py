"""Grounding's roots are keyed by UID text, as Portal answers them (#36)."""
from src.agent.grounding import QUINTESSENTIAL_ROOTS


def test_the_quintessential_roots_are_keyed_by_uid_text():
    assert QUINTESSENTIAL_ROOTS
    assert all(isinstance(uid, str) and uid.isdigit() for uid in QUINTESSENTIAL_ROOTS)
