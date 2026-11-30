"""JavBus pages supply the genres and cast the catalog already shows."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HTML = """
<html><body>
<h3>EBWH-189 投薬を媚薬にすり替え 二階堂麗</h3>
<div class="col-md-3 info">
  <p><span class="header">識別碼:</span> <span style="color:#CC0000;">EBWH-189</span></p>
  <p><span class="header">發行日期:</span> 2024-12-13</p>
  <p><span class="header">長度:</span> 140分鐘</p>
  <p><span class="header">導演:</span> <a>U吉</a></p>
  <p><span class="header">製作商:</span> <a>E-BODY</a></p>
  <p class="header">類別:</p>
  <p>
    <span class="genre"><a href="/genre/e">巨乳</a></span>
    <span class="genre"><a href="/genre/4">中出</a></span>
  </p>
  <div class="star-name"><a href="/star/12a7">二階堂麗</a></div>
</div>
</body></html>
"""


def load_javbus():
    path = ROOT / "addon" / "javbus.py"
    spec = importlib.util.spec_from_file_location("javbus", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class JavBusParse(unittest.TestCase):
    def test_parses_genres_cast_and_runtime(self):
        mod = load_javbus()
        fields = mod.parse_javbus_html(HTML, "EBWH-189")
        self.assertEqual(fields["number"], "EBWH-189")
        self.assertEqual(fields["genres"], ["巨乳", "中出"])
        self.assertEqual(fields["cast"], ["二階堂麗"])
        self.assertEqual(fields["runtime"], "140 min")
        self.assertEqual(fields["released"], "2024-12-13")
        self.assertEqual(fields["maker"], "E-BODY")
        self.assertEqual(fields["director"], "U吉")
        self.assertIn("二階堂麗", fields["title"])

    def test_canonical_code_strips_the_nosub_suffix(self):
        mod = load_javbus()
        self.assertEqual(mod.canonical_code("jav:ure-050~ns"), "URE-050")
        self.assertEqual(mod.canonical_code("not a code"), "")


if __name__ == "__main__":
    unittest.main()
