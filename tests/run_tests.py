#!/usr/bin/env python3
"""Run the md-manuscript test suite.

    python3 tests/run_tests.py           fast checks only (no Pandoc needed)
    python3 tests/run_tests.py --full    also build the template manuscript

The fast checks cover the document set, cross-document numbering and the
unresolved-reference check, and take under a second. --full additionally
builds the bundled template to PDF and Word and inspects the result, which
needs pandoc, pandoc-crossref and tectonic and takes a few minutes.
"""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path

TESTS_DIR = Path(__file__).resolve().parent


def main() -> int:
    full = "--full" in sys.argv
    if full:
        os.environ["MD_MANUSCRIPT_FULL"] = "1"
        print("Running the full suite, including end-to-end builds.\n")
    else:
        print("Running fast checks. Add --full to build the template too.\n")

    sys.path.insert(0, str(TESTS_DIR))
    suite = unittest.defaultTestLoader.discover(str(TESTS_DIR), pattern="test_*.py")
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
