"""Pages of a read (tools/shaping.py, #999).

A page is only useful if it is honest: it says which rows it holds, how many
there are, and the offset that continues exactly where it stopped. And an
offset only means something if the same rows always come in the same order.
"""

import random

from src.tools.shaping import (
    DEFAULT_LIMIT,
    MAX_LIMIT,
    PAGE_CHARS,
    clamp_limit,
    clamp_offset,
    cone_order,
    distinct_subtypes,
    page,
    size_of,
)


def spec(fact_uid, sub, sup):
    """A 1146 row: `sub` is a specialization of `sup`."""
    return {
        "fact_uid": str(fact_uid),
        "lh_object_uid": str(sub),
        "lh_object_name": f"kind {sub}",
        "rel_type_uid": "1146",
        "rel_type_name": "is a specialization of",
        "rh_object_uid": str(sup),
        "rh_object_name": f"kind {sup}",
    }


class TestClamping:
    def test_limit_defaults_and_stays_within_bounds(self):
        assert clamp_limit(None) == DEFAULT_LIMIT
        assert clamp_limit(0) == 1
        assert clamp_limit(-5) == 1
        assert clamp_limit(10_000) == MAX_LIMIT
        assert clamp_limit("20") == 20

    def test_offset_defaults_to_zero_and_is_never_negative(self):
        assert clamp_offset(None) == 0
        assert clamp_offset(-3) == 0
        assert clamp_offset(7) == 7


class TestPage:
    def test_a_whole_list_from_the_start_carries_only_its_count(self):
        rows = list(range(5))
        kept, meta = page(rows)
        assert kept == rows
        assert meta == {"totalCount": 5}

    def test_a_list_cut_by_count_says_the_range_and_the_next_offset(self):
        kept, meta = page(list(range(350)), limit=100, offset=100)
        assert kept == list(range(100, 200))
        assert meta["totalCount"] == 350
        assert meta["offset"] == 100
        assert meta["shown"] == 100
        assert meta["truncated"] is True
        assert meta["nextOffset"] == 200
        assert "101 to 200 of 350" in meta["note"]
        assert "offset=200" in meta["note"]

    def test_the_last_page_says_so_and_offers_no_next(self):
        kept, meta = page(list(range(350)), limit=100, offset=300)
        assert kept == list(range(300, 350))
        assert meta["truncated"] is False
        assert "nextOffset" not in meta
        assert "last page" in meta["note"]

    def test_pages_join_into_the_whole_list_with_no_gaps_or_repeats(self):
        rows = list(range(350))
        seen, offset = [], 0
        while True:
            kept, meta = page(rows, limit=120, offset=offset)
            seen += kept
            if "nextOffset" not in meta:
                break
            offset = meta["nextOffset"]
        assert seen == rows

    def test_a_page_cut_by_size_reports_where_it_really_stopped(self):
        rows = [{"text": "x" * 1_000, "n": i} for i in range(100)]
        kept, meta = page(rows, limit=100)
        assert len(kept) < 100
        assert size_of(kept) <= PAGE_CHARS
        assert meta["shown"] == len(kept)
        assert meta["nextOffset"] == len(kept)
        assert "to stay under" in meta["note"]

        following, _ = page(rows, limit=100, offset=meta["nextOffset"])
        assert following[0] == rows[len(kept)]

    def test_one_row_too_big_for_any_page_still_comes_through(self):
        kept, meta = page([{"text": "x" * (PAGE_CHARS * 2)}, {"text": "y"}])
        assert len(kept) == 1
        assert meta["nextOffset"] == 1

    def test_an_offset_past_the_end_gives_an_empty_page_and_the_total(self):
        kept, meta = page(list(range(10)), offset=50)
        assert kept == []
        assert meta["totalCount"] == 10
        assert meta["truncated"] is False
        assert "there are 10" in meta["note"]

    def test_an_empty_list_is_just_a_zero_count(self):
        assert page([]) == ([], {"totalCount": 0})

    def test_the_noun_names_what_is_paged(self):
        _, meta = page(list(range(20)), limit=5, noun="hits")
        assert meta["note"].startswith("Showing hits 1 to 5 of 20.")


class TestConeOrder:
    ROOT = "100"

    def tree(self):
        return [
            spec(9, 300, 200),  # step 2
            spec(1, 200, self.ROOT),  # step 1
            spec(5, 210, self.ROOT),  # step 1
            spec(7, 400, 300),  # step 3
            spec(8, 300, 210),  # 300's second parent, also step 2
            spec(6, 500, 999),  # 500's only parent is outside the cone
            spec(4, 300, 300),  # a loop on itself
        ]

    def test_nearest_subtypes_come_first(self):
        ordered = cone_order(self.tree(), self.ROOT)
        subs = [r["lh_object_uid"] for r in ordered]
        assert subs[:2] == ["200", "210"]
        assert subs.index("300") < subs.index("400")

    def test_unreached_subtypes_come_last(self):
        ordered = cone_order(self.tree(), self.ROOT)
        assert ordered[-1]["lh_object_uid"] == "500"

    def test_one_subtype_s_rows_sit_together_by_supertype_then_fact(self):
        ordered = cone_order(self.tree(), self.ROOT)
        threes = [(r["rh_object_uid"], r["fact_uid"]) for r in ordered if r["lh_object_uid"] == "300"]
        assert threes == [("200", "9"), ("210", "8"), ("300", "4")]

    def test_arrival_order_never_changes_the_result(self):
        expected = cone_order(self.tree(), self.ROOT)
        for seed in range(20):
            shuffled = self.tree()
            random.Random(seed).shuffle(shuffled)
            assert cone_order(shuffled, self.ROOT) == expected

    def test_uids_order_lowest_first_not_as_text(self):
        # #36: UIDs are text, and "20" < "3" as text; a `#` number sorts after
        # every digit UID, and nothing is turned into a number on the way.
        rows = [spec(3, "#34E-1", "100"), spec(2, "20", "100"), spec(1, "3", "100")]
        assert [r["lh_object_uid"] for r in cone_order(rows, "100")] == ["3", "20", "#34E-1"]

    def test_distinct_subtypes_counts_kinds_not_rows(self):
        assert distinct_subtypes(self.tree()) == 5
