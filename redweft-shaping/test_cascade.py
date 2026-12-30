"""Offline integration checks for the optional Chrome font compiler."""
import base64
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from xml.etree import ElementTree

from fontTools.ttLib import TTFont
from PIL import Image

import cascade
from fixtures import cascade_sample


class Cascade(unittest.TestCase):
    def test_cumulative_budget_counts_shared_svg_once_and_rejects_before_append(self):
        source = io.BytesIO()
        cascade_sample().save(source)
        source.seek(0)
        font = TTFont(source)
        table = font["SVG "]
        docs = cascade.SvgDocuments(font)
        svg = table.docList[0].data
        docs.add(svg, 1, 2)
        first_size = docs.size
        docs.add(svg, 3, 3)
        self.assertEqual(docs.size, first_size + 12)
        self.assertIs(docs.entries[0][0], docs.entries[1][0])
        table.docList = docs.entries
        saved = io.BytesIO()
        font.save(saved)
        self.assertEqual(len(saved.getbuffer()), (docs.size + 3) & ~3)
        with patch.object(cascade, "FONT_LIMIT", docs.size + 12):
            with self.assertRaisesRegex(ValueError, "output exceeds 32 MiB"):
                docs.add("<svg/>", 4, 4)
            self.assertEqual(len(docs.entries), 2)
            self.assertEqual(len(docs.unique), 1)

    def test_reuse_another_glyph_without_painting_its_original(self):
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "source.ttf"
            dst = Path(directory) / "result.ttf"
            font = cascade_sample()
            svg = """<svg xmlns="http://www.w3.org/2000/svg">
                <g id="glyph5" style="display:inline!important"><rect width="100" height="100" fill="red"/></g>
                <g id="glyph4"><use href="#glyph5" x="350"/></g>
            </svg>"""
            font.font["SVG "].docList = [(svg, 4, 5, False)]
            font.save(src)
            result = subprocess.run(
                ["uv", "run", "--offline", str(Path(__file__).with_name("cascade.py")),
                 str(src), str(dst), "--glyph", "4"], cwd=directory, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            doc = TTFont(dst)["SVG "].docList[0]
            image = ElementTree.fromstring(doc.data).find(".//{*}image")
            self.assertIsNotNone(image)
            self.assertAlmostEqual(float(image.get("x")), 350, delta=6)
            self.assertAlmostEqual(float(image.get("width")), 100, delta=6)

    def test_layered_animation_and_shared_glyphs(self):
        with tempfile.TemporaryDirectory() as directory:
            src = Path(directory) / "source.ttf"
            dst = Path(directory) / "compiled.ttf"
            cascade_sample().save(src)
            cmd = ["uv", "run", "--offline", str(Path(__file__).with_name("cascade.py"))]
            compile_args = [str(src), str(dst), "--glyph", "4", "--glyph", "5",
                            "--frames", "3", "--duration-ms", "1501"]

            def run(*args):
                return subprocess.run(cmd + list(args), cwd=directory, capture_output=True)

            invalid = run(*compile_args, "--glyph", "99")
            self.assertNotEqual(invalid.returncode, 0)
            self.assertIn(b"no SVG for glyphs", invalid.stderr)
            self.assertFalse(dst.exists())
            result = run(*compile_args)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout, b"")
            original = dst.read_bytes()
            self.assertNotEqual(run(*compile_args).returncode, 0)
            self.assertEqual(dst.read_bytes(), original)
            compiled = TTFont(dst)
            self.assertEqual(compiled.getTableData("RWsv"), TTFont(src).getTableData("SVG "))
            docs = compiled["SVG "].docList
            self.assertEqual([(d.startGlyphID, d.endGlyphID) for d in docs],
                             [(1, 2), (3, 3), (4, 4), (5, 5), (6, 6)])
            self.assertEqual(docs[-1].data, TTFont(src)["SVG "].docList[-1].data)
            root = ElementTree.fromstring(docs[2].data)
            frames = root.findall(".//{*}image")
            self.assertEqual(len(frames), 3)
            self.assertEqual(root.find(".//{*}animate").get("keyTimes"),
                             f"0.0;{500/1501};{1000/1501}")
            for frame, x in zip(frames[1:], (58, 83), strict=True):
                uri = frame.get("{http://www.w3.org/1999/xlink}href")
                pixels = Image.open(io.BytesIO(base64.b64decode(uri.split(",")[1])))
                self.assertEqual(pixels.getpixel((x, 37)), (255, 195, 87, 255))
                self.assertEqual(pixels.getpixel((0, 0))[3], 0)
            dots = ElementTree.fromstring(docs[3].data).findall(".//{*}image")
            self.assertEqual(len(dots), 3)
            self.assertTrue(all(float(dot.get("width")) < 100 for dot in dots))
            self.assertAlmostEqual(float(dots[1].get("x")), 166, delta=6)

            # Recompiling a still at another time must use the source animation.
            stripped = Path(directory) / "stripped.ttf"
            result = run(str(dst), str(stripped), "--glyph", "4", "--time-ms", "250", "--strip-source")
            self.assertEqual(result.returncode, 0, result.stderr)
            static = TTFont(stripped)
            self.assertNotIn("RWsv", static)
            self.assertEqual(static["SVG "].docList[3].data, docs[3].data)
            still = ElementTree.fromstring(static["SVG "].docList[2].data)
            self.assertIsNone(still.find(".//{*}animate"))
            uri = still.find(".//{*}image").get("{http://www.w3.org/1999/xlink}href")
            self.assertNotIn(uri, [f.get("{http://www.w3.org/1999/xlink}href") for f in frames])


if __name__ == "__main__":
    unittest.main()
