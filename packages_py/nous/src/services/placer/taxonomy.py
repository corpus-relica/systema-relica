"""The 1146 spine the placer walks (#1427): a port of ctx `place-eval/placelab/taxonomy.py`
(#1426), built from the rows Archivist sends instead of read from Postgres.

Archivist reads every 1146 fact in the caller's collections and global ones, by fact
UID, and sends them as `[kind, kind's name, supertype, supertype's name, definition]`
(`full_definition`, else `partial_definition`), the "to occur" verb tree already left
out. Kinds, children and definitions keep that order, because the questions show the
first few children: the order is part of what was measured.

Built per request and never kept: the spine is the caller's view, and a kept one would
show the next caller kinds they can't see.
"""
import re

# UIDs are text, as Archivist sends them (#36): the spine's rows, the search's
# `found` and the answer's candidates all name kinds by the same text.
ROOT = "730000"  # "anything"
# Most-specific first, as Archivist's _getCategoryImpl (the roots nest).
CATEGORY_ROOTS = [
    ("physical object", "730044"),
    ("role", "160170"),
    ("information", "970002"),
    ("aspect", "790229"),
    ("occurrence", "193671"),
    ("state", "790123"),
    ("relation", "2850"),
]


def kinds_from_rows(rows):
    """The kinds of a spine, as place-eval's snapshot builds them from the same rows."""
    kinds = {}

    def ensure(uid, name):
        if uid not in kinds:
            kinds[uid] = {"uid": uid, "name": name, "parents": [], "def": "", "defs": []}
        return kinds[uid]

    for lh, lh_name, rh, rh_name, text in rows:
        # Kept as sent: `int()` here made every kind a number, so the search's
        # text UIDs found none of them and the answer's candidates came back
        # as numbers Archivist's schema refuses.
        if lh == rh:
            continue
        k = ensure(lh, lh_name)
        ensure(rh, rh_name)
        if rh not in k["parents"]:
            k["parents"].append(rh)
        if not k["def"] and text:
            k["def"] = text
        if text and not any(d["parent"] == rh for d in k["defs"]):
            k["defs"].append({"parent": rh, "text": text})
    return list(kinds.values())


STOP = set(("the and for that with which from this are was has have can may not its his her their "
            "into than then also such used use being been other when where what who how one two "
            "any all each more most some typically usually something someone thing things kind "
            "type").split())


def tokens(text):
    return [t for t in re.findall(r"[a-z][a-z-]{2,}", text.lower()) if t not in STOP]


class Taxonomy:
    def __init__(self, kinds):
        self.kinds = {k["uid"]: k for k in kinds}
        self.children = {}
        for k in self.kinds.values():
            for p in k["parents"]:
                if p in self.kinds:
                    self.children.setdefault(p, []).append(k["uid"])
        self._by_name = None

    @classmethod
    def from_rows(cls, rows):
        tax = cls(kinds_from_rows(rows))
        tax.genus("")  # builds the name index now: concepts are placed in parallel
        return tax

    def has(self, uid):
        return uid in self.kinds

    def get(self, uid):
        if uid not in self.kinds:
            raise KeyError(f"unknown kind {uid}")
        return self.kinds[uid]

    def children_of(self, uid):
        return [self.kinds[c] for c in self.children.get(uid, [])]

    def gone_with(self, uid):
        """`uid` and everything left with no surviving parent once it goes (the hold-out)."""
        gone, queue = {uid}, [uid]
        while queue:
            for c in self.children.get(queue.pop(), []):
                if c in gone:
                    continue
                if all(p in gone or p not in self.kinds for p in self.kinds[c]["parents"]):
                    gone.add(c)
                    queue.append(c)
        return gone

    def without(self, uid):
        gone = self.gone_with(uid)
        kept = [{**k, "parents": [p for p in k["parents"] if p not in gone],
                 "defs": [d for d in k["defs"] if d["parent"] not in gone]}
                for k in self.kinds.values() if k["uid"] not in gone]
        return Taxonomy(kept)

    def ancestors(self, uid):
        dist, frontier, d = {}, [uid], 1
        while frontier:
            nxt = []
            for u in frontier:
                for p in self.kinds.get(u, {}).get("parents", []):
                    if p not in dist:
                        dist[p] = d
                        nxt.append(p)
            frontier, d = nxt, d + 1
        return dist

    def lineage(self, uid):
        """Names from the root down to `uid`, following first parents."""
        names, seen, cur = [], set(), uid
        while cur is not None and cur not in seen:
            seen.add(cur)
            k = self.kinds.get(cur)
            if not k:
                break
            names.insert(0, k["name"])
            cur = k["parents"][0] if k["parents"] else None
        return names

    def depth(self, uid):
        return self.ancestors(uid).get(ROOT, len(self.lineage(uid)) - 1)

    def category(self, uid):
        anc = self.ancestors(uid)
        for name, root in CATEGORY_ROOTS:
            if uid == root or root in anc:
                return name
        return "anything"

    def genus(self, definition):
        """The genus phrase a Gellish-style definition names ("is a MOVEMENT of ...")."""
        if self._by_name is None:
            self._by_name = {}
            for k in self.kinds.values():
                self._by_name.setdefault(k["name"].lower(), []).append(k)
        found = {}
        for m in re.finditer(r"\bis (?:an?|the|one of the) ([^.;/]+)", definition, re.I):
            words = m.group(1).strip().split()[:8]
            for n in range(len(words), 0, -1):
                hit = self._by_name.get(re.sub(r"[,:]$", "", " ".join(words[:n]).lower()))
                if hit:
                    for k in hit:
                        found[k["uid"]] = k
                    break
        return list(found.values())
