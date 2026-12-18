"""Cross-document numbering and the unresolved-reference check.

These cover the two failures this system has actually had: a stale copy of a
document silently renumbering every cross-document reference, and an
unresolved reference reaching the finished document as "¿fig:label?".
"""

from __future__ import annotations

import contextlib
import io
import unittest
from pathlib import Path

from support import VaultTestCase, build, figure, table


class ScanExternalLabels(VaultTestCase):
    def setUp(self):
        super().setUp()
        self.write("main.md", figure("one") + "\n" + table("data") + "\n" + figure("two"))
        self.write("si.md", figure("s1") + "\n" + figure("s2") + "\n" + table("s1"))
        self.declare(maintext="main.md", si="si.md")
        self.members = ["main.md", "si.md"]

    def scan(self, source, is_si, members=None):
        with contextlib.redirect_stdout(io.StringIO()):
            labels = build.scan_external_labels(
                source, is_si, self.members if members is None else members
            )
        return {label: value["num"] for label, value in labels.items()}

    def test_main_text_sees_the_si_with_an_s_prefix(self):
        labels = self.scan("main.md", is_si=False)
        self.assertEqual(labels["fig:s1"], "S1")
        self.assertEqual(labels["fig:s2"], "S2")
        self.assertEqual(labels["tbl:s1"], "S1")

    def test_the_si_sees_the_main_text_with_plain_numbers(self):
        labels = self.scan("si.md", is_si=True)
        self.assertEqual(labels["fig:one"], "1")
        self.assertEqual(labels["fig:two"], "2")
        self.assertEqual(labels["tbl:data"], "1")

    def test_a_document_does_not_report_its_own_labels(self):
        self.assertNotIn("fig:one", self.scan("main.md", is_si=False))

    def test_figures_and_tables_are_numbered_separately(self):
        labels = self.scan("si.md", is_si=True)
        self.assertEqual(labels["fig:one"], "1")
        self.assertEqual(labels["tbl:data"], "1")

    def test_without_a_declaration_nothing_is_scanned(self):
        # No guessing from filenames: an undeclared vault yields no external
        # labels at all, and check_references turns that into a clear error.
        self.assertEqual(self.scan("main.md", is_si=False, members=[]), {})

    def test_a_stale_copy_cannot_change_the_numbers(self):
        # The exact shape of the old bug: a duplicate that a filename
        # heuristic misses, sorting before the real file, with an extra
        # figure at the top that shifted every later number by one.
        self.write("si 2.md", figure("injected") + "\n" + Path("si.md").read_text())
        labels = self.scan("main.md", is_si=False)
        self.assertEqual(labels["fig:s1"], "S1")
        self.assertEqual(labels["fig:s2"], "S2")
        self.assertNotIn("fig:injected", labels)

    def test_other_markdown_in_the_vault_is_ignored(self):
        self.write("README.md", figure("readme_example"))
        self.write("notes.md", figure("notes"))
        labels = self.scan("main.md", is_si=False)
        self.assertNotIn("fig:readme_example", labels)
        self.assertNotIn("fig:notes", labels)

    def test_transcluded_files_are_counted_in_place(self):
        # parts.md is pulled into the SI before its own figures, so the SI's
        # figures shift up and the transcluded figure takes S1.
        self.write("parts.md", figure("parts"))
        self.write("si.md", "![[parts.md]]\n\n" + figure("s1") + "\n" + figure("s2"))
        labels = self.scan("main.md", is_si=False)
        self.assertEqual(labels["fig:parts"], "S1")
        self.assertEqual(labels["fig:s1"], "S2")
        self.assertEqual(labels["fig:s2"], "S3")

    def test_a_transcluded_file_is_not_counted_twice(self):
        self.write("parts.md", figure("parts"))
        self.write("si.md", "![[parts.md]]\n\n" + figure("s1"))
        labels = self.scan("main.md", is_si=False, members=["main.md", "si.md", "parts.md"])
        self.assertEqual(labels["fig:parts"], "S1")
        self.assertEqual(labels["fig:s1"], "S2")

    def test_fenced_examples_are_not_labels(self):
        self.write(
            "si.md",
            "```markdown\n" + figure("fenced_example") + "```\n\n" + figure("s1"),
        )
        labels = self.scan("main.md", is_si=False)
        self.assertNotIn("fig:fenced_example", labels)
        self.assertEqual(labels["fig:s1"], "S1")

    def test_a_label_defined_in_both_documents_warns(self):
        self.write("si.md", figure("one"))
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            build.scan_external_labels("other.md", False, self.members)
        self.assertIn("defined in several files", out.getvalue())


class CheckReferences(VaultTestCase):
    def check(self, content, external=None, members=("main.md", "si.md"), allow=False,
              extra_known=None):
        self.write("document.md", content)
        out = io.StringIO()
        exit_code = None
        with contextlib.redirect_stdout(out):
            try:
                build.check_references(
                    "document.md",
                    external or {},
                    list(members) if members else None,
                    allow,
                    extra_known,
                )
            except SystemExit as caught:
                exit_code = caught.code
        return exit_code, out.getvalue()

    def test_a_reference_to_an_own_figure_passes(self):
        code, output = self.check(figure("one") + "\nSee @Fig:one.")
        self.assertIsNone(code)
        self.assertEqual(output, "")

    def test_a_reference_to_an_external_figure_passes(self):
        code, _ = self.check("See @Fig:s1.", external={"fig:s1": {"num": "S1"}})
        self.assertIsNone(code)

    def test_an_unknown_reference_fails_the_build(self):
        code, output = self.check("See @Fig:nowhere.")
        self.assertEqual(code, 1)
        self.assertIn("@fig:nowhere", output)
        self.assertIn("Error", output)

    def test_the_message_counts_occurrences(self):
        _, output = self.check("@Fig:ghost once, @Fig:ghost twice, @Fig:ghost again.")
        self.assertIn("3 times", output)

    def test_a_single_bad_reference_reads_grammatically(self):
        _, output = self.check("See @Fig:ghost.")
        self.assertIn("1 reference points", output)
        self.assertIn("(once)", output)

    def test_an_undeclared_manuscript_is_told_to_declare_its_set(self):
        _, output = self.check("See @Fig:s1.", members=None)
        self.assertIn("declares no document set", output)
        self.assertIn(".manuscript.json", output)

    def test_a_declared_manuscript_is_told_to_check_the_label(self):
        _, output = self.check("See @Fig:typo.")
        self.assertIn("declared document set is", output)
        self.assertIn("typo", output)

    def test_the_override_downgrades_the_error_to_a_warning(self):
        code, output = self.check("See @Fig:ghost.", allow=True)
        self.assertIsNone(code)
        self.assertIn("Warning", output)
        self.assertIn("Building anyway", output)

    def test_table_references_are_checked_too(self):
        code, output = self.check("See @Tbl:ghost.")
        self.assertEqual(code, 1)
        self.assertIn("@tbl:ghost", output)

    def test_bracketed_and_suppressed_forms_are_recognised(self):
        code, output = self.check("See [@fig:ghost] and -@fig:other.")
        self.assertEqual(code, 1)
        self.assertIn("@fig:ghost", output)
        self.assertIn("@fig:other", output)

    def test_sub_letters_do_not_break_the_label(self):
        code, _ = self.check(figure("one") + "\nSee @Fig:one a-b.")
        self.assertIsNone(code)

    def test_references_inside_code_fences_are_examples_not_references(self):
        code, _ = self.check("```markdown\nSee @Fig:example_in_fence.\n```\n")
        self.assertIsNone(code)

    def test_references_inside_inline_code_are_examples_too(self):
        code, _ = self.check("Write `@Fig:example_inline` to reference a figure.")
        self.assertIsNone(code)

    def test_garden_labels_count_as_known(self):
        # A Digital Garden build resolves references through its own global
        # label map rather than the document set.
        code, _ = self.check("See @Fig:elsewhere.", extra_known={"fig:elsewhere"})
        self.assertIsNone(code)

    def test_a_transcluded_figure_counts_as_defined(self):
        # check_references runs on the merged input, after transclusions have
        # been resolved, so the transcluded callout is present in the text.
        self.write("parts.md", figure("parts"))
        resolved = build.resolve_transclusions(
            "![[parts.md]]\n\nSee @Fig:parts.", Path(".")
        )
        code, output = self.check(resolved)
        self.assertIsNone(code, msg=output)

    def test_an_unresolved_transclusion_does_not_hide_a_bad_reference(self):
        code, output = self.check("See @Fig:parts.")
        self.assertEqual(code, 1)
        self.assertIn("@fig:parts", output)

    def test_an_unreadable_input_is_not_fatal(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            build.check_references("no_such_file.md", {}, ["main.md"], False)
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
