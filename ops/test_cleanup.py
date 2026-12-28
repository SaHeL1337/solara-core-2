import unittest
from datetime import datetime, timedelta, timezone

from cleanup import Image, plan

NOW = datetime(2026, 12, 28, tzinfo=timezone.utc)


def build(i, repo="frontend", tag=None, days=None):
    tag = tag or f"dev-{i}"
    return Image(str(i), NOW - timedelta(days=i if days is None else days),
                 (f"solara-core-{repo}:{tag}",))


class Retention(unittest.TestCase):
    def test_two_per_service_and_all_referenced_ids(self):
        items = [build(i, repo) for repo, offset in [("frontend", 0), ("backend", 10)]
                 for i in range(offset, offset+4)]
        self.assertEqual(plan(items[::-1], {"0", "13"}, set(), NOW), [items[3], items[6]])

    def test_protect_latest_unknown_mixed_and_non_game(self):
        keep = [build(3, tag="latest"), build(4, tag="before-hardening"), build(5, tag="release"),
                build(6, repo="other"), Image("7", NOW-timedelta(days=60),
                ("solara-core-backend:dev-7", "important:keep"))]
        self.assertEqual(plan([build(1), build(2), *keep], set(), set(), NOW, True), [])

    def test_grace_period_only_waived_for_initial_legacy_tags(self):
        new = [build(i, days=0) for i in range(3)]
        old = build(3, tag="rifts", days=0.5)
        self.assertEqual(plan(new+[old], set(), set(), NOW), [])
        self.assertEqual(plan(new+[old], set(), set(), NOW, True), [old])

    def test_dangling_ages_pins_and_rollback(self):
        items = [Image(str(i), NOW-timedelta(days=i), (), component, pinned)
                 for i, component, pinned in [(1,"backend",False),(2,"backend",False),(3,"backend",False),
                                               (29,"",False),(31,"",False),(50,"",True),(51,"",False)]]
        self.assertEqual(plan(items, set(), {v.ident for v in items[:-1]}, NOW), [items[2],items[4]])


if __name__ == "__main__":
    unittest.main()
