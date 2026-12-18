"""BuildSettings: the one description of what a build is."""

from __future__ import annotations

import unittest

from support import build

BuildSettings = build.BuildSettings


class Defaults(unittest.TestCase):
    def test_a_fresh_build_targets_pdf(self):
        self.assertEqual(BuildSettings().profile, "pdf-default")

    def test_checks_are_on_by_default(self):
        self.assertFalse(BuildSettings().allow_unresolved_refs)

    def test_supplementary_numbering_is_off_by_default(self):
        self.assertFalse(BuildSettings().is_si)


class RoundTrip(unittest.TestCase):
    def test_to_config_covers_every_field(self):
        config = BuildSettings().to_config()
        self.assertEqual(sorted(config), sorted(BuildSettings.field_names()))

    def test_config_survives_a_round_trip(self):
        original = BuildSettings(
            source_file="main.md",
            profile="docx-manuscript",
            is_si=True,
            use_png=True,
            citation_style="nature",
            members=["main.md", "si.md"],
            linenumbers=False,
        )
        restored = BuildSettings.from_config(original.to_config())
        self.assertEqual(restored, original)

    def test_a_false_value_is_not_mistaken_for_absent(self):
        # linenumbers=False must stay False, not fall back to the default None
        restored = BuildSettings.from_config({"linenumbers": False, "pagenumbers": False})
        self.assertIs(restored.linenumbers, False)
        self.assertIs(restored.pagenumbers, False)

    def test_unknown_keys_are_ignored(self):
        # An older or newer .build_config.json must still load
        settings = BuildSettings.from_config(
            {"source_file": "main.md", "doc_type": "legacy", "margins": "narrow"}
        )
        self.assertEqual(settings.source_file, "main.md")

    def test_missing_keys_keep_their_defaults(self):
        settings = BuildSettings.from_config({"source_file": "main.md"})
        self.assertEqual(settings.profile, "pdf-default")
        self.assertEqual(settings.caption_style, "plain")

    def test_an_empty_config_is_the_defaults(self):
        self.assertEqual(BuildSettings.from_config({}), BuildSettings())


class CoversTheStoredConfiguration(unittest.TestCase):
    """The keys the plugin writes must be the keys the build script reads."""

    PLUGIN_KEYS = {
        "scope", "source_file", "frontmatter_file", "profile", "use_png",
        "include_si_refs", "si_file", "is_si", "tex_mode", "font", "fontsize",
        "citation_style", "linespacing", "paragraph_style", "linenumbers",
        "pagenumbers", "numbered_headings", "language", "figure_format",
        "figure_background", "papersize", "margin_top", "margin_bottom",
        "margin_left", "margin_right", "visualize_captions", "caption_style",
        "digital_garden",
    }

    def test_every_key_the_plugin_writes_is_understood(self):
        unknown = self.PLUGIN_KEYS - set(BuildSettings.field_names())
        self.assertEqual(unknown, set(), f"build script ignores: {sorted(unknown)}")


if __name__ == "__main__":
    unittest.main()
