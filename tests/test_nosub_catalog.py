"""No-subtitle catalogs keep existing subtitle rows and skip censored duplicates."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_scraper():
    path = ROOT / "addon" / "scrape_nosub.py"
    spec = importlib.util.spec_from_file_location("scrape_nosub", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class NosubIds(unittest.TestCase):
    def test_censored_board_skips_codes_already_in_jav_censored(self):
        mod = load_scraper()
        ids = {"jav:ure-050", "jav:rbd-648"}
        cats = {"URE-050": {"jav-censored"}, "RBD-648": {"jav-censored"}}
        self.assertEqual(mod.choose_nosub_id("URE-050", mod.CENSORED, ids, cats), "")
        self.assertEqual(mod.choose_nosub_id("rbd-648", mod.CENSORED, ids, cats), "")

    def test_new_censored_code_uses_the_plain_id(self):
        mod = load_scraper()
        self.assertEqual(
            mod.choose_nosub_id("HMRK-048", mod.CENSORED, set(), {}),
            "jav:HMRK-048",
        )

    def test_uncensored_crack_keeps_a_separate_row_when_the_code_is_taken(self):
        mod = load_scraper()
        ids = {"jav:ure-050"}
        cats = {"URE-050": {"jav-censored"}}
        self.assertEqual(
            mod.choose_nosub_id("URE-050", mod.UNCENSORED, ids, cats),
            "jav:URE-050~ns",
        )

    def test_already_in_the_target_catalog_is_not_inserted_again(self):
        mod = load_scraper()
        ids = {"jav:ure-050~ns"}
        cats = {"URE-050": {"jav-censored", mod.UNCENSORED}}
        self.assertEqual(mod.choose_nosub_id("URE-050", mod.UNCENSORED, ids, cats), "")

    def test_free_uncensored_code_uses_the_plain_id(self):
        mod = load_scraper()
        self.assertEqual(
            mod.choose_nosub_id("SSPD-172", mod.UNCENSORED, set(), {}),
            "jav:SSPD-172",
        )


if __name__ == "__main__":
    unittest.main()
