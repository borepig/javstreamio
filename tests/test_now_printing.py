"""DMM's missing-jacket redirect must count as a NOW PRINTING stub."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "addon"))

from probe_posters import response_is_stub  # noqa: E402


class NowPrintingStub(unittest.TestCase):
    def test_redirect_to_now_printing_is_a_stub(self):
        url = "https://imgsrc.dmm.com/pics/mono/movie/n/now_printing/now_printing.jpg?w=147"
        self.assertTrue(response_is_stub(url, 3424))

    def test_a_real_dmm_file_is_kept(self):
        url = "https://pics.dmm.co.jp/digital/video/hbad00700/hbad00700ps.jpg"
        self.assertFalse(response_is_stub(url, 20000))

    def test_a_tiny_file_is_a_stub(self):
        self.assertTrue(response_is_stub("https://pics.dmm.co.jp/digital/video/x/xps.jpg", 100))


if __name__ == "__main__":
    unittest.main()
