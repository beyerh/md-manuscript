"""Lua filter behaviour, checked by running pandoc on a small document.

These need pandoc and pandoc-crossref but not a LaTeX engine, so they run in
the fast suite whenever those two are installed.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from support import REPO_ROOT

FILTERS = REPO_ROOT / ".obsidian/plugins/obsidian-md-manuscript/resources"
MISSING = [t for t in ("pandoc", "pandoc-crossref") if shutil.which(t) is None]


def to_latex(markdown: str, *filters: str) -> str:
    """Run pandoc over `markdown` with the named Lua filters, return LaTeX."""
    with tempfile.TemporaryDirectory(prefix="md-manuscript-filter-") as tmp:
        src = Path(tmp) / "doc.md"
        src.write_text(markdown, encoding="utf-8")
        cmd = [ "pandoc", str(src)]
        for f in filters:
            cmd += ["-L", str(FILTERS / f)]
        cmd += ["-F", "pandoc-crossref", "-t", "latex"]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        if result.returncode != 0:
            raise AssertionError(result.stderr)
        return " ".join(result.stdout.split())


FIGURE = """\
> [!figure] #fig:one width=50% align=left
> ![](x.png)
>
> First figure.

"""


@unittest.skipIf(MISSING, f"missing: {', '.join(MISSING)}")
class SubFigureLabelSpacing(unittest.TestCase):
    """"@Fig:one a-c" must render as "Figure 1a-c", never "Figure 1 a-c".

    The space before the sub-figure label is part of the Markdown citation
    syntax, not something the reader should see. It was being left in place
    for references wrapped in bold inside a figure caption, because a caption
    is processed before the handlers that unwrap bold text ever see it.
    """

    SPACED = re.compile(r"ref\{fig:one\}\s+[a-z]")

    def render(self, body):
        return to_latex(FIGURE + body, "figure-callouts.lua")

    def test_plain_reference_in_body_text(self):
        self.assertNotRegex(self.render("Text @Fig:one e-f here."), self.SPACED)

    def test_bold_reference_in_body_text(self):
        self.assertNotRegex(self.render("Text **@Fig:one e-f** here."), self.SPACED)

    def test_plain_reference_in_a_caption(self):
        out = self.render(
            "> [!figure] #fig:two width=50% align=left\n"
            "> ![](y.png)\n>\n> See @Fig:one e-f here.\n"
        )
        self.assertNotRegex(out, self.SPACED)

    def test_bold_reference_in_a_caption(self):
        # The regression: bold inside a caption kept the space.
        out = self.render(
            "> [!figure] #fig:two width=50% align=left\n"
            "> ![](y.png)\n>\n> See **@Fig:one e-f** here.\n"
        )
        self.assertNotRegex(out, self.SPACED)

    def test_italic_reference_in_a_caption(self):
        out = self.render(
            "> [!figure] #fig:two width=50% align=left\n"
            "> ![](y.png)\n>\n> See *@Fig:one e-f* here.\n"
        )
        self.assertNotRegex(out, self.SPACED)

    def test_bold_reference_in_a_table_caption(self):
        out = to_latex(
            FIGURE
            + "> [!table] #tbl:t1 width=100% align=left\n"
              "> \n> See **@Fig:one e-f** here.\n\n"
              "| a | b |\n|---|---|\n| 1 | 2 |\n",
            "figure-callouts.lua", "table-callouts.lua",
        )
        self.assertNotRegex(out, self.SPACED)

    def test_the_label_itself_survives(self):
        out = self.render("Text **@Fig:one e-f** here.")
        self.assertIn("e-f", out)

    def test_a_reference_without_a_sublabel_is_untouched(self):
        out = self.render("Text **@Fig:one** here.")
        self.assertIn("ref{fig:one}", out)

    def test_an_ordinary_following_word_keeps_its_space(self):
        # "and" is not a sub-figure label and must not be glued on.
        out = self.render("Text @Fig:one and more here.")
        self.assertRegex(out, r"ref\{fig:one\}\}?\s+and")


if __name__ == "__main__":
    unittest.main()
