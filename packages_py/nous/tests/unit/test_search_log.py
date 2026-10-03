"""The search log's file (#1204): JSON lines, off unless configured, never raises."""

import json
from logging.handlers import RotatingFileHandler

from src.services.search_log import BACKUP_COUNT, MAX_BYTES, SearchLog

RECORD = {"query": "bike", "resultCount": 7, "picked": {"uid": 1, "name": "bicycle"}}


def lines(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def test_without_a_path_it_writes_nothing(tmp_path):
    log = SearchLog(None)
    log.write([RECORD])
    assert not log.enabled
    assert list(tmp_path.iterdir()) == []


def test_an_empty_path_means_off():
    assert not SearchLog("").enabled


def test_one_json_line_per_record(tmp_path):
    path = tmp_path / "searches.jsonl"
    log = SearchLog(str(path))
    log.write([RECORD, {"query": "fiets", "resultCount": 0, "picked": None}])
    log.write([{"query": "wiel"}])
    assert lines(path) == [
        RECORD,
        {"query": "fiets", "resultCount": 0, "picked": None},
        {"query": "wiel"},
    ]


def test_non_ascii_words_are_kept_as_typed(tmp_path):
    path = tmp_path / "searches.jsonl"
    SearchLog(str(path)).write([{"query": "ÉGYPTE"}])
    assert "ÉGYPTE" in path.read_text(encoding="utf-8")


def test_the_file_rotates(tmp_path):
    log = SearchLog(str(tmp_path / "searches.jsonl"))
    log.write([RECORD])
    (handler,) = log._file_logger.handlers
    assert isinstance(handler, RotatingFileHandler)
    assert (handler.maxBytes, handler.backupCount) == (MAX_BYTES, BACKUP_COUNT)


def test_the_lines_stay_out_of_the_console(tmp_path, caplog):
    SearchLog(str(tmp_path / "searches.jsonl")).write([RECORD])
    assert "bike" not in caplog.text


def test_a_path_it_cannot_write_never_raises(tmp_path, caplog):
    log = SearchLog(str(tmp_path / "missing-dir" / "searches.jsonl"))
    log.write([RECORD])
    log.write([RECORD])
    assert caplog.text.count("not written") == 1
