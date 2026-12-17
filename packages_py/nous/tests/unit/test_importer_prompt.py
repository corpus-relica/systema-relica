"""The import menu and prompt (#1273)."""

import pytest

from src.services.importer.menu import INVOLVEMENTS, MENU_METHODS, MenuError, build_menu
from src.services.importer.prompt import build_document_message, build_system_prompt


def rows(names=MENU_METHODS):
    return [{"name": n, "kindUid": "730044", "kindName": "physical object",
             "params": [{"name": "wholeUid", "type": "number", "required": True},
                        {"name": "note", "type": "string", "required": False}],
             "description": "First sentence. Second sentence."} for n in names]


def test_the_menu_lists_its_methods_with_live_params_and_the_involvements():
    text, uids = build_menu(rows())
    for name in MENU_METHODS:
        assert f"- {name}(wholeUid, note?), called on physical object (730044)." in text
    # The involvements, and the kinds the methods are called on (#1298).
    assert uids == {uid for uid, _, _ in INVOLVEMENTS} | {"730044"}
    assert "4761 involvement as performer" in text


def test_a_missing_method_is_an_error():
    with pytest.raises(MenuError, match="show"):
        build_menu(rows([n for n in MENU_METHODS if n != "show"]))


def test_the_prompt_holds_the_menu_and_none_of_the_reference():
    text, _ = build_menu(rows())
    prompt = build_system_prompt(text)
    assert text in prompt and "{menu}" not in prompt
    # The importer is scored against the Matrix reference (#1274); the
    # prompt must not carry its answers.
    for word in ("Matrix", "Cypher", "Trinity", "Morpheus", "Chase", "303", "Big Cop", "radio"):
        assert word not in prompt


def test_the_prompt_is_the_same_bytes_for_every_document():
    text, _ = build_menu(rows())
    assert build_system_prompt(text) == build_system_prompt(text)
    message = build_document_message("INT. OFFICE - DAY", title="A scene")
    assert message.startswith("Import this document: A scene") and "<document>\nINT. OFFICE - DAY\n</document>" in message
