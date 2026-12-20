"""End-to-end builds of the bundled template manuscript.

These run the real toolchain (pandoc, pandoc-crossref, citeproc, tectonic) and
check what a reader of the finished document would see: that it exists, that
every figure and table is numbered, that cross-document references resolved,
and that no "¿label?" marker survived.

Slow, so they are skipped unless asked for:

    python3 tests/run_tests.py --full
    MD_MANUSCRIPT_FULL=1 python3 -m unittest discover tests
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

from support import BUILD_SCRIPT, REPO_ROOT

FULL = os.environ.get("MD_MANUSCRIPT_FULL") == "1"

REQUIRED_TOOLS = ("pandoc", "pandoc-crossref", "tectonic")
MISSING_TOOLS = [tool for tool in REQUIRED_TOOLS if shutil.which(tool) is None]

# Files the template manuscript is made of
TEMPLATE_FILES = (
    ".manuscript.json",
    "01-md-manuscript-frontmatter.md",
    "02-md-manuscript-maintext.md",
    "03-md-manuscript_supp_info.md",
    "references.json",
)


def pdf_text(path: Path) -> str:
    """The text of a PDF, with non-breaking spaces normalised."""
    result = subprocess.run(
        ["pdftotext", str(path), "-"], capture_output=True, text=True, check=True
    )
    return result.stdout.replace(" ", " ")


# How an unresolved reference shows up in a finished document. Word keeps
# pandoc-crossref's own "¿fig:label?", while LaTeX turns it into an undefined
# \ref and prints "Figure ??" -- so looking only for "¿" misses it in a PDF.
UNRESOLVED_RE = re.compile(
    r"¿[a-zA-Z]+:[a-zA-Z0-9_\-]+\?"
    r"|(?:Figure|Figures|Fig\.|Table|Tables|Tbl\.)\s+\?\?"
)


def unresolved_markers(text: str) -> list:
    """Every unresolved figure/table reference visible in a document."""
    return UNRESOLVED_RE.findall(text)


def docx_text(path: Path) -> tuple[str, int]:
    """The text of a DOCX and how many images it embeds."""
    with zipfile.ZipFile(path) as archive:
        xml = archive.read("word/document.xml").decode("utf-8")
    text = re.sub(r"<[^>]+>", "", xml).replace(" ", " ")
    return text, xml.count("<w:drawing>")


@unittest.skipUnless(FULL, "slow end-to-end build; run tests/run_tests.py --full")
@unittest.skipIf(MISSING_TOOLS, f"missing build tools: {', '.join(MISSING_TOOLS)}")
class TemplateBuild(unittest.TestCase):
    """Build the bundled template in a scratch copy of the vault."""

    vault: Path
    _tmp: tempfile.TemporaryDirectory
    _previous_cwd: Path

    @classmethod
    def setUpClass(cls):
        cls._previous_cwd = Path.cwd()
        cls._tmp = tempfile.TemporaryDirectory(prefix="md-manuscript-smoke-")
        cls.vault = Path(cls._tmp.name) / "vault"
        cls.vault.mkdir()
        (cls.vault / ".obsidian").mkdir()

        for name in TEMPLATE_FILES:
            source = REPO_ROOT / name
            if not source.exists():
                raise unittest.SkipTest(f"template file missing: {name}")
            shutil.copy2(source, cls.vault / name)
        shutil.copytree(REPO_ROOT / "figures", cls.vault / "figures")

        os.chdir(cls.vault)
        cls.pdf_result = cls._build("--scope=both", "--profile=pdf-default")
        cls.docx_result = cls._build("--scope=both", "--profile=docx-manuscript", "--png")

    @classmethod
    def tearDownClass(cls):
        os.chdir(cls._previous_cwd)
        cls._tmp.cleanup()

    @classmethod
    def _build(cls, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, str(BUILD_SCRIPT), *args],
            cwd=cls.vault,
            capture_output=True,
            text=True,
            timeout=900,
        )

    # -- PDF ---------------------------------------------------------------

    def test_pdf_build_succeeds(self):
        self.assertEqual(
            self.pdf_result.returncode, 0,
            msg=f"stdout:\n{self.pdf_result.stdout}\nstderr:\n{self.pdf_result.stderr}",
        )

    def test_pdf_both_documents_are_produced(self):
        for name in ("02-md-manuscript-maintext.pdf", "03-md-manuscript_supp_info.pdf"):
            with self.subTest(document=name):
                output = self.vault / "export" / name
                self.assertTrue(output.exists(), f"{name} was not created")
                self.assertGreater(output.stat().st_size, 10_000)

    def test_pdf_main_text_numbers_its_own_figures_and_tables(self):
        text = pdf_text(self.vault / "export" / "02-md-manuscript-maintext.pdf")
        self.assertRegex(text, r"Figure 1:")
        self.assertRegex(text, r"Figure 2:")
        self.assertRegex(text, r"Table 1:")

    def test_pdf_si_numbers_its_figures_and_tables_with_an_s(self):
        text = pdf_text(self.vault / "export" / "03-md-manuscript_supp_info.pdf")
        self.assertRegex(text, r"Figure S1:")
        self.assertRegex(text, r"Figure S2:")
        self.assertRegex(text, r"Table S1:")
        self.assertNotRegex(text, r"Figure 1:")

    def test_pdf_cross_document_references_resolve(self):
        main = pdf_text(self.vault / "export" / "02-md-manuscript-maintext.pdf")
        si = pdf_text(self.vault / "export" / "03-md-manuscript_supp_info.pdf")
        # Main text -> SI, with the S prefix
        self.assertIn("Figure S1", main)
        self.assertIn("Table S1", main)
        # SI -> main text, with a plain number
        self.assertIn("Figure 1", si)

    def test_pdf_has_no_unresolved_references(self):
        for name in ("02-md-manuscript-maintext.pdf", "03-md-manuscript_supp_info.pdf"):
            with self.subTest(document=name):
                found = unresolved_markers(pdf_text(self.vault / "export" / name))
                self.assertEqual(found, [], f"{name} shows unresolved references: {found}")

    def test_pdf_frontmatter_and_bibliography_are_present(self):
        text = pdf_text(self.vault / "export" / "02-md-manuscript-maintext.pdf")
        self.assertIn("References", text)

    # -- DOCX --------------------------------------------------------------

    def test_docx_build_succeeds(self):
        self.assertEqual(
            self.docx_result.returncode, 0,
            msg=f"stdout:\n{self.docx_result.stdout}\nstderr:\n{self.docx_result.stderr}",
        )

    def test_docx_embeds_its_figures(self):
        _, drawings = docx_text(
            self.vault / "export" / "02-md-manuscript-maintext.docx"
        )
        self.assertGreaterEqual(drawings, 2, "figures are missing from the Word file")

    def test_docx_captions_are_numbered(self):
        text, _ = docx_text(self.vault / "export" / "02-md-manuscript-maintext.docx")
        self.assertIn("Figure 1:", text)
        self.assertIn("Table 1:", text)

        si_text, _ = docx_text(
            self.vault / "export" / "03-md-manuscript_supp_info.docx"
        )
        self.assertIn("Figure S1:", si_text)
        self.assertIn("Table S1:", si_text)

    def test_docx_has_no_unresolved_references(self):
        for name in ("02-md-manuscript-maintext.docx", "03-md-manuscript_supp_info.docx"):
            with self.subTest(document=name):
                text, _ = docx_text(self.vault / "export" / name)
                found = unresolved_markers(text)
                self.assertEqual(found, [], f"{name} shows unresolved references: {found}")


@unittest.skipUnless(FULL, "slow end-to-end build; run tests/run_tests.py --full")
@unittest.skipIf(MISSING_TOOLS, f"missing build tools: {', '.join(MISSING_TOOLS)}")
class SupplementaryFrontmatter(unittest.TestCase):
    """The SI can carry a title page: the main text's, or one of its own."""

    def setUp(self):
        self._previous_cwd = Path.cwd()
        self._tmp = tempfile.TemporaryDirectory(prefix="md-manuscript-sifm-")
        self.vault = Path(self._tmp.name) / "vault"
        self.vault.mkdir()
        (self.vault / ".obsidian").mkdir()
        for name in TEMPLATE_FILES:
            shutil.copy2(REPO_ROOT / name, self.vault / name)
        shutil.copytree(REPO_ROOT / "figures", self.vault / "figures")
        os.chdir(self.vault)

    def tearDown(self):
        os.chdir(self._previous_cwd)
        self._tmp.cleanup()

    def declare_si_frontmatter(self, value):
        path = self.vault / ".manuscript.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        data["si_frontmatter"] = value
        path.write_text(json.dumps(data, indent=2), encoding="utf-8")

    def build_si(self):
        result = subprocess.run(
            [sys.executable, str(BUILD_SCRIPT), "--scope=si", "--profile=pdf-default"],
            cwd=self.vault, capture_output=True, text=True, timeout=900,
        )
        self.assertEqual(result.returncode, 0, msg=result.stdout + result.stderr)
        return pdf_text(self.vault / "export" / "03-md-manuscript_supp_info.pdf")

    def test_by_default_the_si_has_no_title_page(self):
        text = self.build_si()
        self.assertNotIn("First Author", text.split("\f")[0])

    def test_the_si_can_reuse_the_main_frontmatter(self):
        self.declare_si_frontmatter("01-md-manuscript-frontmatter.md")
        first_page = self.build_si().split("\f")[0]
        self.assertIn("Manuscript Title", first_page)
        self.assertIn("First Author", first_page)

    def test_the_si_can_have_its_own_frontmatter(self):
        (self.vault / "si-frontmatter.md").write_text(
            "# Supplementary Information for: Manuscript Title {.unnumbered}\n",
            encoding="utf-8",
        )
        self.declare_si_frontmatter("si-frontmatter.md")
        first_page = self.build_si().split("\f")[0]
        self.assertIn("Supplementary Information for", first_page)

    def test_a_title_page_does_not_disturb_supplementary_numbering(self):
        self.declare_si_frontmatter("01-md-manuscript-frontmatter.md")
        text = self.build_si()
        self.assertIn("Figure S1:", text)
        self.assertIn("Table S1:", text)
        self.assertEqual(unresolved_markers(text), [])


@unittest.skipUnless(FULL, "slow end-to-end build; run tests/run_tests.py --full")
@unittest.skipIf(MISSING_TOOLS, f"missing build tools: {', '.join(MISSING_TOOLS)}")
class BuildRefusals(unittest.TestCase):
    """The build must fail, loudly, rather than ship a broken document."""

    def setUp(self):
        self._previous_cwd = Path.cwd()
        self._tmp = tempfile.TemporaryDirectory(prefix="md-manuscript-refusal-")
        self.vault = Path(self._tmp.name) / "vault"
        self.vault.mkdir()
        (self.vault / ".obsidian").mkdir()
        for name in TEMPLATE_FILES:
            shutil.copy2(REPO_ROOT / name, self.vault / name)
        shutil.copytree(REPO_ROOT / "figures", self.vault / "figures")
        os.chdir(self.vault)

    def tearDown(self):
        os.chdir(self._previous_cwd)
        self._tmp.cleanup()

    def build(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, str(BUILD_SCRIPT), *args],
            cwd=self.vault,
            capture_output=True,
            text=True,
            timeout=900,
        )

    def test_a_typo_in_a_reference_stops_the_build(self):
        main = self.vault / "02-md-manuscript-maintext.md"
        main.write_text(
            main.read_text(encoding="utf-8").replace("@Fig:s1", "@Fig:s1_typo", 1),
            encoding="utf-8",
        )
        result = self.build("--scope=main", "--profile=pdf-default")
        self.assertEqual(result.returncode, 1, msg=result.stdout)
        self.assertIn("@fig:s1_typo", result.stdout)

    def test_an_undeclared_manuscript_stops_the_build(self):
        (self.vault / ".manuscript.json").unlink()
        result = self.build(
            "--source=02-md-manuscript-maintext.md", "--profile=pdf-default"
        )
        self.assertEqual(result.returncode, 1, msg=result.stdout)
        self.assertIn("declares no document set", result.stdout)

    def test_the_override_lets_a_broken_reference_through(self):
        (self.vault / ".manuscript.json").unlink()
        result = self.build(
            "--source=02-md-manuscript-maintext.md",
            "--profile=pdf-default",
            "--allow-unresolved-refs",
        )
        self.assertEqual(result.returncode, 0, msg=result.stdout)
        self.assertIn("Warning", result.stdout)
        # The override's whole point: the document builds, but the reader sees
        # the damage. In a PDF that shows up as "Figure ??".
        text = pdf_text(self.vault / "export" / "02-md-manuscript-maintext.pdf")
        self.assertTrue(unresolved_markers(text), "expected visible unresolved references")

    def test_scope_without_a_declaration_stops_the_build(self):
        (self.vault / ".manuscript.json").unlink()
        result = self.build("--scope=both", "--profile=pdf-default")
        self.assertEqual(result.returncode, 1, msg=result.stdout)
        self.assertIn(".manuscript.json", result.stdout)

    def test_a_stale_copy_does_not_change_the_numbers(self):
        # The regression this system had twice: a duplicate of the SI that no
        # filename heuristic would catch, sorting before the real file.
        si = self.vault / "03-md-manuscript_supp_info.md"
        extra = (
            "> [!figure] #fig:injected width=100% align=left\n"
            "> ![](figures/figure1.pdf)\n>\n> Injected by a stale copy.\n\n"
        )
        (self.vault / "03-md-manuscript_supp_info 2.md").write_text(
            extra + si.read_text(encoding="utf-8"), encoding="utf-8"
        )
        result = self.build("--scope=main", "--profile=pdf-default")
        self.assertEqual(result.returncode, 0, msg=result.stdout)
        text = pdf_text(self.vault / "export" / "02-md-manuscript-maintext.pdf")
        self.assertIn("Figure S1", text)
        self.assertNotIn("Figure S2", text)


@unittest.skipUnless(FULL, "slow end-to-end build; run tests/run_tests.py --full")
class PortableLatexExport(unittest.TestCase):
    """A .tex export has to carry its figures.

    LaTeX resolves an image path against the .tex that names it, not against
    the directory the build ran in, so an export whose figures stayed behind
    in the manuscript folder cannot be compiled anywhere.
    """

    vault: Path
    _tmp: tempfile.TemporaryDirectory
    _previous_cwd: Path

    @classmethod
    def setUpClass(cls):
        cls._previous_cwd = Path.cwd()
        cls._tmp = tempfile.TemporaryDirectory(prefix="md-manuscript-tex-")
        cls.vault = Path(cls._tmp.name) / "vault"
        cls.vault.mkdir()
        (cls.vault / ".obsidian").mkdir()
        for name in TEMPLATE_FILES:
            source = REPO_ROOT / name
            if not source.exists():
                raise unittest.SkipTest(f"template file missing: {name}")
            shutil.copy2(source, cls.vault / name)
        shutil.copytree(REPO_ROOT / "figures", cls.vault / "figures")
        os.chdir(cls.vault)
        cls.result = subprocess.run(
            [sys.executable, str(BUILD_SCRIPT), "--scope=both", "--tex"],
            cwd=cls.vault, capture_output=True, text=True, timeout=900,
        )

    @classmethod
    def tearDownClass(cls):
        os.chdir(cls._previous_cwd)
        cls._tmp.cleanup()

    def tex_files(self):
        found = sorted((self.vault / "export").glob("*.tex"))
        self.assertTrue(found, msg=self.result.stdout)
        return found

    def test_the_export_succeeds(self):
        self.assertEqual(self.result.returncode, 0, msg=self.result.stdout)

    def test_both_documents_are_exported(self):
        self.assertEqual(len(self.tex_files()), 2)

    def test_every_referenced_figure_sits_beside_the_tex(self):
        pattern = re.compile(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}")
        for tex in self.tex_files():
            refs = sorted(set(pattern.findall(tex.read_text(encoding="utf-8"))))
            self.assertTrue(refs, msg=f"{tex.name} references no figures")
            for ref in refs:
                self.assertTrue(
                    (tex.parent / ref).exists(),
                    msg=f"{tex.name} references {ref}, which is not beside it",
                )

    def test_the_figures_are_copied_not_moved(self):
        # The manuscript must still be buildable afterwards.
        self.assertTrue((self.vault / "figures").is_dir())
        self.assertTrue(any((self.vault / "figures").iterdir()))

    def test_the_copies_match_the_originals(self):
        copied = self.vault / "export" / "figures"
        self.assertTrue(copied.is_dir())
        for figure in copied.rglob("*"):
            if figure.is_file():
                original = self.vault / figure.relative_to(self.vault / "export")
                self.assertTrue(original.exists(), msg=f"no original for {figure}")
                self.assertEqual(
                    figure.read_bytes(), original.read_bytes(),
                    msg=f"{figure.name} differs from the original",
                )


if __name__ == "__main__":
    unittest.main()
