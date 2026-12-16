# Markdown Writing Guide

This guide will help you write scientific manuscripts, theses, and notes using Markdown. Here you will find general Markdown guidelines and template-specific tips.

---

## Part 1: Introduction to Markdown

### What is Markdown?

Markdown is a simple way to format text that can be converted to PDF, Word, HTML, and more. It's designed to be easy to read and write.

### Basic Formatting

#### Headers

Create headers using hash symbols (`#`). More hashes = smaller heading:

```markdown
# Heading 1 (largest)
## Heading 2
### Heading 3
#### Heading 4
```

**Result:** Creates hierarchical section headings in your document.

#### Text Formatting

```markdown
*italic text* or _italic text_
**bold text** or __bold text__
***bold and italic***
~~strikethrough~~
==highlighted text==
```

**Examples:**
- *This is italic*
- **This is bold**
- ***This is bold and italic***
- ~~This is crossed out~~
- ==highlighted text==

#### Lists

**IMPORTANT:** Pandoc requires a **blank line before the first list item**. If you forget this, the list may not be recognized and will appear as continuation text of the previous paragraph.

**Unordered lists** use asterisks, plus signs, or hyphens:

```markdown
Some text before the list.

* Item 1
* Item 2
  * Sub-item 2.1 (indent with 2+ spaces)
  * Sub-item 2.2
* Item 3
```

**Ordered lists** use numbers:

```markdown
Introduction paragraph.

1. First item
2. Second item
3. Third item
```

**Tight vs. Loose lists:**

Pandoc distinguishes between "tight" (compact) and "loose" (paragraph-spaced) lists:

```markdown
<!-- TIGHT list (no blank lines between items) -->

- Item A
- Item B
- Item C

<!-- LOOSE list (blank lines between items) -->

- Item A

- Item B

- Item C
```

**Multi-line list items:**

Indent continuation lines by 2+ spaces to keep them part of the same item:

```markdown
- First item that continues
  on the next line with proper indentation
- Second item with multiple paragraphs:
  
  This is a second paragraph within the same list item.
  Indent it by 2+ spaces.
  
- Third item
```

**Common mistakes:**
- Forgetting the blank line before the list → list won't be recognized
- Not indenting continuation lines → breaks the list structure
- Mixing tight and loose styles → inconsistent spacing

#### Links and Images

```markdown
[Link text](https://www.example.com)
![Image alt text](path/to/image.png)
```

#### Block Quotes

```markdown
> This is a quote.
> It can span multiple lines.
```

**Result:**
> This is a quote.
> It can span multiple lines.

#### Code

**Inline code** uses single backticks:
```markdown
The `print()` function outputs text.
```

**Code blocks** use triple backticks:
````markdown
```python
def hello():
    print("Hello, world!")
```
````

#### Paragraphs and Line Breaks

Pandoc Markdown has **three different mechanisms** for controlling line breaks and spacing:

**1. Hard line break (no extra spacing):**
- End a line with `\` (backslash) **OR** two trailing spaces
- Both methods are identical — use whichever you prefer
- Creates a line break without starting a new paragraph
- No extra vertical space is added

```markdown
Line one\
Line two\
Line three
```

**2. New paragraph (adds paragraph spacing):**
- Leave a blank line between paragraphs
- Adds vertical space controlled by the profile's paragraph spacing setting

```markdown
This is paragraph one.

This is paragraph two.
```

**3. Manual spacing:**
- Use `<br>` for an explicit line break in HTML-compatible output

**Common use cases:**
- **Addresses:** Use `\` to keep lines together without paragraph gaps
- **Poetry/lyrics:** Use `\` for line breaks within stanzas
- **Normal text:** Use blank lines to separate paragraphs

---

## Part 2: Scientific Writing using md-manuscript
### Figures

**Easiest method:** Use the **Templater** plugin (click the `< %` icon in Obsidian's left ribbon). It inserts a ready-to-use template.

The templates live in `resources/templater/` and look like this:

```markdown
> [!figure] #fig:yourfigurelabel width=100% align=center
> ![](figures/yourfigure.pdf)
>
> **Figure Title.** Caption text.
```

**How to use:**
1. Click the `< %` icon and select the figure template
2. Change `yourfigurelabel` to something descriptive (e.g., `results`)
3. Change `yourfigure.pdf` to your actual file name
4. Write your title and caption
5. (Optional) Adjust size/alignment if needed

**Reference in text:** `See **@Fig:yourfigurelabel**` → automatically becomes "See Figure 1"

**Tips:**
- Use PDF figures when possible. For Word they are converted automatically: to SVG by default, which stays vector (Word 2016+), or to PNG with the "Convert Figures to PNG" option. Photo-heavy figures make much larger Word files as SVG, so prefer PNG for those.
- Keep figures in the `figures/` folder
- The options (width, align) are optional - defaults work fine and you can delete them if you want

**Advanced Placement Options:**
- **Position (LaTeX only):** Use `pos=h|t|b|p|H` to control float placement.
  - `h` (here), `t` (top), `b` (bottom), `p` (page), `H` (forced here).
  - Example: `> [!figure] #fig:myfig pos=b` forces figure to bottom of page.
- **Text Wrapping:** Use `wrap=l|r` to wrap text around the figure.
  - `l` (left), `r` (right), `o` (outer), `i` (inner).
  - Example: `> [!figure] #fig:myfig wrap=r width=50%` places figure on right with text wrapping around it.

### Tables

**Easiest method:** Use the **Templater** plugin (click the `< %` icon) for a ready-to-use template.

The table template looks like this:

```markdown
> [!table] #tbl:yourtablelabel width=100% align=center columns=0.25,0.45,0.30 colsep=4pt fontsize=footnotesize spacing=1.1
>
> **Table Title.** Caption text.

| Column A | Column B | Column C |
|---|---|---|
|   |   |   |
```

**How to use**
1. Insert the template via Templater.
2. Change `yourtablelabel` to your label.
3. Write your caption.
4. Edit the Markdown table (Obsidian’s table editor works).
5. (Optional) Adjust options or delete them if you want:
   - `width=80%` or `width=\textwidth`
   - `align=left|center|right`
   - `span=full` for full-width tables in two-column layouts
   - `fontsize=small` or `footnotesize`
   - `columns=0.3,0.7` (relative widths)
   - `colsep=4pt` (column spacing)
   - `spacing=1.2` (row spacing)

**Reference in text:** `**@Tbl:yourtablelabel**` → “Table 1”

**Tips**
- Column alignment in the table uses `:---` (left), `:---:` (center), `---:` (right).
- Options are optional; defaults work fine and you could delete them.

### Cross-References

```markdown
**@Fig:results**   → "Figure 1"
**@Tbl:data**      → "Table 1"
[@smith2023]       → "(Smith 2023)"
```

**Sub-figure labels:** Add a single letter after the reference (no space is inserted in the output):

```markdown
@Fig:results b              → "Figure 1b"
(@Fig:results c)            → "(Figure 1c)"
(@Fig:data and @Fig:results d) → "(Figure 2 and Figure 1d)"
```

**References in captions:** You can reference other figures/tables inside a figure caption, e.g.:

```markdown
> [!figure] #fig:assembly width=100% align=left
> ![](figures/assembly.pdf)
>
> **Assembly steps.** Wiring as depicted in @Fig:schematic.
```

**Cross-document references (main text ↔ supplementary information):** Figures and tables can be referenced across the main text and the SI file. References to figures/tables defined in the *other* document are resolved automatically at build time and rendered as plain text (separate PDFs cannot be hyperlinked):

- In the **SI**, references to main-text figures/tables render with plain numbers: `@Fig:figure2 b` → "Figure 2b"
- In the **main text**, references to SI figures/tables render with the S prefix: `@Fig:homogeneity` → "Figure S5", `@Tbl:parts` → "Table S1"

This works for all output formats (PDF, LaTeX, Word, flattened Markdown) and requires no configuration: the build script scans the other Markdown files in the vault root for `[!figure]`/`[!table]` labels on every build, so numbers always stay in sync. Keep labels unique across the main text and SI.

The scan ignores anything that would make those numbers wrong:

- **Backup copies** are skipped — a file whose name contains `backup`, `bak`, `old`, `orig`, `copy`, `alt` or `draft` (e.g. `02_maintext_backup.md`), or that ends in `~`. A stale copy of the SI left in the vault root would otherwise repeat its labels and silently override the live document.
- **Fenced code blocks** are skipped, so example callouts in README.md and WRITING.md are not counted as real labels.
- **Transcluded files** are counted in place, not twice: a file pulled in with `![[parts_list.md]]` contributes its figures and tables at the point of transclusion, so tables that follow it are numbered correctly, and it is not scanned again as a document of its own.

If the same label is defined in two scanned files, the first one wins and the build prints a warning naming both.

### Mathematical Equations

**Inline math** uses single dollar signs:
```markdown
The p-value was $p < 0.05$.
```

**Display equations** use double dollar signs:
```markdown
$$
E = mc^2
$$
```

**More complex example:**
```markdown
$$
\sigma = \sqrt{\frac{\sum(x_i - \mu)^2}{N}}
$$
```

### Subscripts and Superscripts

```markdown
H~2~O          → H₂O
E=mc^2^        → E=mc²
CO~2~ levels   → CO₂ levels
```

### Special Typography

**Non-breaking spaces:** Use backslash + space (`\ `) to keep numbers and units together:
```markdown
10\ kg, p\ <\ 0.05, 25\ °C
```

**En-dash for ranges:** Use double hyphens:
```markdown
10--20%   → 10–20%
2020--2024 → 2020–2024
```

### Citations

Use Zotero citation keys in square brackets:
```markdown
Previous studies [@smith2023] showed that...
Multiple citations [@smith2023; @jones2024] demonstrate...
Smith et al. [-@smith2023] reported...
```

### Highlighting and Colored Text

**Yellow highlighting** (works in PDF and DOCX):
```markdown
The results show ==significant improvement== in all metrics.
```
You can use the Toolbar button to apply highlighting.

**Colored text** (PDF only):
```markdown
This is <font color="red">red text</font>.
This is <font color="#0000ff">blue text</font>.
This is <font color="green">green text</font>.
```
You can use the Toolbar button to apply colors.

**Note:** Colored text works in PDF/LaTeX but **not in DOCX**. For Word documents, apply colors manually after export, or use highlighting which works in both formats.

### Footnotes

```markdown
This statement needs clarification^[This is the footnote text.].
```

---

## Part 3: Template-Specific Use Cases

The `examples/` folder contains ready-to-use templates for different document types. Each template is optimized for specific use cases and profiles.

# Full-width Elements (Two-Column Layouts)

For two-column profiles, add `span=full` to make figures or tables span both columns:

```markdown
> [!figure] #fig:label span=full width=90% align=center
> ![](figures/image.pdf)
>
> **Figure Title.** Caption.
```

```markdown
> [!table] #tbl:label span=full align=center
>
> **Table Title.** Caption.

| A | B |
|---|---|
| 1 | 2 |
```

---

## Part 4: Managing Large Projects

For theses, dissertations, or books, you might want to split your work into multiple files (e.g., one file per chapter). This plugin supports a **Master File** approach.

### Master File Structure

Create a "Master" Markdown file (e.g., `Master.md`) that serves as the backbone of your manuscript. Use Obsidian's **transclusion** syntax (`![[filename]]`) to include other files.

**Example `Master.md`:**

```markdown
# Introduction
![[01-Introduction.md]]

# Methods
![[02-Methods.md]]

# Results
![[03-Results.md]]

# Discussion
![[04-Discussion.md]]
```

When you build this `Master.md` file using the plugin, it will automatically:
1.  **Resolve Transclusions:** Replace `![[01-Introduction.md]]` with the actual content of that file.
2.  **Adjust Heading Levels:** (Optional) If your chapters start with H1 (`#`), you can structure your Master file to respect that or shift levels if needed.
3.  **Merge Bibliography:** Collect citations from all included files into a single reference list.

### Single File Export (PDF/DOCX)

You can use the same `Master.md` to generate a standard single-file output (PDF or Word):

1.  Open `Master.md`.
2.  Open the **Command Palette** (`Cmd/Ctrl + P`) and run `MD Manuscript: Build current file`.
3.  Select a profile (e.g., `pdf-default` or `docx-manuscript`).
4.  The plugin will merge all chapters and produce a single `Master.pdf` or `Master.docx`.

### Digital Garden Export (HTML/Web)

If you want to publish your notes as a **Digital Garden** (e.g., using Obsidian Publish or a static site generator), you might want to keep the files separate but updated with the correct links.

Use the **"Digital Garden Mode"**:

1.  Enable the plugin `Digital Garden Mode`
2.  The plugin will:
    *   Process each included file independently.
    *   Resolve internal links between chapters.
    *   Generate individual HTML-ready Markdown files in the `export/` folder.
    *   Preserve the file structure for web navigation.

