"""The declared document set: reading it, deriving from it, expanding a scope."""

from __future__ import annotations

import contextlib
import io
import json
import unittest
from pathlib import Path

from support import VaultTestCase, build, figure, table


class LoadProject(VaultTestCase):
    def test_absent_declaration_gives_empty_dict(self):
        self.assertEqual(build.load_project(), {})

    def test_round_trip(self):
        self.write("main.md", figure("one"))
        self.write("si.md", figure("two"))
        self.declare(maintext="main.md", si="si.md")

        project = build.load_project()
        self.assertEqual(project["maintext"], "main.md")
        self.assertEqual(project["si"], "si.md")
        self.assertIsNone(project["frontmatter"])
        self.assertIsNone(project["si_frontmatter"])

    def test_stored_file_records_a_version(self):
        self.declare(maintext="main.md")
        stored = json.loads(Path(".manuscript.json").read_text(encoding="utf-8"))
        self.assertEqual(stored["version"], 1)

    def test_malformed_json_is_reported_not_raised(self):
        Path(".manuscript.json").write_text("{not json", encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            project = build.load_project()
        self.assertEqual(project, {})
        self.assertIn("could not read", out.getvalue())

    def test_non_object_json_is_rejected(self):
        Path(".manuscript.json").write_text("[1, 2, 3]", encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(build.load_project(), {})
        self.assertIn("not an object", out.getvalue())

    def test_blank_values_are_treated_as_absent(self):
        Path(".manuscript.json").write_text(
            json.dumps({"maintext": "  ", "si": "", "frontmatter": None}),
            encoding="utf-8",
        )
        project = build.load_project()
        self.assertIsNone(project["maintext"])
        self.assertIsNone(project["si"])

    def test_missing_target_file_warns(self):
        self.declare(maintext="gone.md")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            build.load_project()
        self.assertIn("missing file", out.getvalue())
        self.assertIn("gone.md", out.getvalue())


class ProjectMembers(VaultTestCase):
    def test_members_are_the_label_bearing_documents(self):
        self.write("main.md", figure("one"))
        self.write("si.md", figure("two"))
        self.write("front.md", "# Title")
        self.declare(maintext="main.md", si="si.md", frontmatter="front.md")

        # Frontmatter is merged into the main text, not a document of its own
        self.assertEqual(build.project_members(build.load_project()), ["main.md", "si.md"])

    def test_missing_files_are_not_members(self):
        self.write("main.md", figure("one"))
        self.declare(maintext="main.md", si="never_written.md")
        with contextlib.redirect_stdout(io.StringIO()):
            project = build.load_project()
        self.assertEqual(build.project_members(project), ["main.md"])

    def test_no_declaration_means_no_members(self):
        self.assertEqual(build.project_members({}), [])


class DeriveSiSettings(VaultTestCase):
    def setUp(self):
        super().setUp()
        self.write("main.md", figure("one"))
        self.write("si.md", figure("two"))
        self.declare(maintext="main.md", si="si.md")
        self.project = build.load_project()

    def derive(self, **overrides):
        config = {"source_file": None, "is_si": None, "include_si_refs": False, "si_file": None}
        config.update(overrides)
        build.resolve_document_set(config, self.project)
        return config

    def test_building_the_si_sets_supplementary_numbering(self):
        self.assertTrue(self.derive(source_file="si.md")["is_si"])

    def test_building_the_main_text_does_not(self):
        self.assertFalse(self.derive(source_file="main.md")["is_si"])

    def test_an_undeclared_file_defaults_to_plain_numbering(self):
        self.assertFalse(self.derive(source_file="draft.md")["is_si"])

    def test_explicit_flag_wins_over_the_declaration(self):
        # --no-si on the SI, --si on the main text
        self.assertFalse(self.derive(source_file="si.md", is_si=False)["is_si"])
        self.assertTrue(self.derive(source_file="main.md", is_si=True)["is_si"])

    def test_si_file_is_derived_for_the_bibliography(self):
        config = self.derive(source_file="main.md", include_si_refs=True)
        self.assertEqual(config["si_file"], "si.md")

    def test_si_file_is_only_derived_when_si_refs_are_wanted(self):
        self.assertIsNone(self.derive(source_file="main.md")["si_file"])

    def test_an_explicit_si_file_is_kept(self):
        config = self.derive(source_file="main.md", include_si_refs=True, si_file="other.md")
        self.assertEqual(config["si_file"], "other.md")


class ExpandScope(VaultTestCase):
    def setUp(self):
        super().setUp()
        self.write("main.md", figure("one"))
        self.write("si.md", figure("two"))
        self.write("front.md", "# Title")
        self.declare(maintext="main.md", si="si.md", frontmatter="front.md")
        self.project = build.load_project()

    def expand(self, scope, **overrides):
        config = {
            "scope": scope,
            "source_file": None,
            "is_si": None,
            "include_si_refs": False,
            "si_file": None,
            "profile": "pdf-default",
        }
        config.update(overrides)
        return build.expand_scope(config, self.project)

    def test_both_builds_main_then_si(self):
        documents = self.expand("both")
        self.assertEqual([d["source_file"] for d in documents], ["main.md", "si.md"])
        self.assertEqual([d["is_si"] for d in documents], [False, True])

    def test_main_text_gets_the_declared_frontmatter(self):
        main, si = self.expand("both")
        self.assertEqual(main["frontmatter_file"], "front.md")
        self.assertIsNone(si["frontmatter_file"])

    def test_the_si_has_no_frontmatter_unless_one_is_declared(self):
        _, si = self.expand("both")
        self.assertIsNone(si["frontmatter_file"])

    def test_the_si_can_have_a_frontmatter_of_its_own(self):
        self.write("si_front.md", "# Supplementary Information for: Title")
        self.declare(
            maintext="main.md", si="si.md",
            frontmatter="front.md", si_frontmatter="si_front.md",
        )
        main, si = build.expand_scope(
            {"scope": "both", "source_file": None, "is_si": None,
             "include_si_refs": False, "si_file": None},
            build.load_project(),
        )
        self.assertEqual(main["frontmatter_file"], "front.md")
        self.assertEqual(si["frontmatter_file"], "si_front.md")

    def test_si_frontmatter_is_used_when_declared(self):
        self.declare(
            maintext="main.md", si="si.md", frontmatter="front.md", si_frontmatter="front.md"
        )
        _, si = build.expand_scope(
            {
                "scope": "both",
                "source_file": None,
                "is_si": None,
                "include_si_refs": False,
                "si_file": None,
            },
            build.load_project(),
        )
        self.assertEqual(si["frontmatter_file"], "front.md")

    def test_single_scopes_build_one_document(self):
        self.assertEqual([d["source_file"] for d in self.expand("main")], ["main.md"])
        self.assertEqual([d["source_file"] for d in self.expand("si")], ["si.md"])

    def test_every_document_carries_the_member_list(self):
        for document in self.expand("both"):
            self.assertEqual(document["members"], ["main.md", "si.md"])

    def test_the_si_does_not_fold_its_own_citations_into_itself(self):
        main, si = self.expand("both", include_si_refs=True)
        self.assertTrue(main["include_si_refs"])
        self.assertEqual(main["si_file"], "si.md")
        self.assertFalse(si["include_si_refs"])

    def test_scope_without_a_declaration_is_an_error(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), self.assertRaises(SystemExit) as caught:
            build.expand_scope({"scope": "both", "source_file": None, "is_si": None}, {})
        self.assertEqual(caught.exception.code, 1)
        self.assertIn(".manuscript.json", out.getvalue())

    def test_scope_naming_an_undeclared_document_is_an_error(self):
        self.declare(maintext="main.md")  # no SI
        out = io.StringIO()
        with contextlib.redirect_stdout(out), self.assertRaises(SystemExit):
            build.expand_scope(
                {"scope": "si", "source_file": None, "is_si": None},
                build.load_project(),
            )
        self.assertIn("declares no 'si'", out.getvalue())

    def test_scope_naming_a_missing_file_is_an_error(self):
        self.declare(maintext="main.md", si="deleted.md")
        out = io.StringIO()
        with contextlib.redirect_stdout(out), self.assertRaises(SystemExit):
            build.expand_scope(
                {"scope": "si", "source_file": None, "is_si": None},
                {"maintext": "main.md", "si": "deleted.md", "frontmatter": None,
                 "si_frontmatter": None},
            )
        self.assertIn("not found", out.getvalue())

    def test_a_single_file_build_still_works_without_a_scope(self):
        documents = self.expand(None, source_file="main.md")
        self.assertEqual(len(documents), 1)
        self.assertEqual(documents[0]["source_file"], "main.md")
        self.assertFalse(documents[0]["is_si"])


if __name__ == "__main__":
    unittest.main()
