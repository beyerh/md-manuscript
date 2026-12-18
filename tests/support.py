"""Shared helpers for the test suite.

The build script lives inside the Obsidian plugin, so it is imported by path
rather than as an installed package.
"""

from __future__ import annotations

import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
BUILD_SCRIPT = (
    REPO_ROOT
    / ".obsidian"
    / "plugins"
    / "obsidian-md-manuscript"
    / "resources"
    / "build.py"
)


def load_build_module():
    """Import build.py by path, once per process."""
    if "md_manuscript_build" in sys.modules:
        return sys.modules["md_manuscript_build"]
    spec = importlib.util.spec_from_file_location("md_manuscript_build", BUILD_SCRIPT)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load build script at {BUILD_SCRIPT}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["md_manuscript_build"] = module
    spec.loader.exec_module(module)
    return module


build = load_build_module()


FIGURE_CALLOUT = """> [!figure] #fig:{label} width=100% align=left
> ![](figures/{label}.pdf)
>
> Caption for {label}.
"""

TABLE_CALLOUT = """> [!table] #tbl:{label} width=100% align=left
>
> Caption for {label}.

| A | B |
| - | - |
| 1 | 2 |
"""


def figure(label: str) -> str:
    return FIGURE_CALLOUT.format(label=label)


def table(label: str) -> str:
    return TABLE_CALLOUT.format(label=label)


class VaultTestCase(unittest.TestCase):
    """A test that runs inside a throwaway vault directory.

    build.py resolves everything relative to the current working directory, so
    each test gets its own directory and the original one is restored after.
    """

    def setUp(self) -> None:
        self._previous_cwd = Path.cwd()
        self._tmp = tempfile.TemporaryDirectory(prefix="md-manuscript-test-")
        self.vault = Path(self._tmp.name)
        (self.vault / ".obsidian").mkdir()
        os.chdir(self.vault)

    def tearDown(self) -> None:
        os.chdir(self._previous_cwd)
        self._tmp.cleanup()

    # -- fixture helpers ---------------------------------------------------

    def write(self, name: str, content: str) -> str:
        """Create a Markdown file in the vault and return its name."""
        path = self.vault / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return name

    def declare(
        self,
        maintext: Optional[str] = None,
        si: Optional[str] = None,
        frontmatter: Optional[str] = None,
        si_frontmatter: Optional[str] = None,
    ) -> None:
        """Write .manuscript.json for this vault."""
        build.save_project(
            {
                "maintext": maintext,
                "si": si,
                "frontmatter": frontmatter,
                "si_frontmatter": si_frontmatter,
            }
        )
