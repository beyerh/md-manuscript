import {
	App,
	Modal,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
	TFile,
	DropdownComponent,
	ToggleComponent,
	ButtonComponent,
	FuzzySuggestModal,
} from "obsidian";
import { spawn, ChildProcess } from "child_process";
import * as path from "path";

// ============================================================================
// Types & Interfaces
// ============================================================================

interface ManuscriptBuildSettings {
	pythonPath: string;
	buildScriptPath: string;
	bibliographyPath: string;
	defaultProfile: string;
	defaultFont: string;
	defaultFontSize: string;
	defaultCitationStyle: string;
	defaultVisualizeCaptions: boolean;
	defaultCaptionStyle: string;
	showNotifications: boolean;
	autoOpenExport: boolean;
	allowUnresolvedRefs: boolean;
}

/**
 * Which documents a build covers.
 *
 * "both" | "main" | "si" build the manuscript's declared document set, so
 * supplementary numbering and cross-document references follow from the
 * declaration instead of from a switch the user has to remember. "file"
 * builds one arbitrary Markdown file, for drafts and one-off documents.
 */
type BuildScope = "both" | "main" | "si" | "file";

/**
 * The documents a manuscript is made of, declared once in .manuscript.json
 * and stored with the manuscript rather than in the last-used build settings.
 */
interface DocumentSet {
	frontmatter: string | null;
	maintext: string | null;
	si: string | null;
	siFrontmatter: string | null;
}

const EMPTY_DOCUMENT_SET: DocumentSet = {
	frontmatter: null,
	maintext: null,
	si: null,
	siFrontmatter: null,
};

interface BuildConfig {
	scope: BuildScope;
	sourceFile: string;
	frontmatterFile: string | null;
	profile: string;
	usePng: boolean;
	includeSiRefs: boolean;
	texMode: "" | "source" | "portable" | "body";
	font: string;
	fontSize: string;
	citationStyle: string;
	lineSpacing: string;
	paragraphStyle: string;
	lineNumbers: boolean | null;
	pageNumbers: boolean | null;
	numberedHeadings: boolean | null;
	language: string;
	figureFormat: string;
	figureBackground: string;
	paperSize: string;
	margins: string;
	marginTop: string;
	marginBottom: string;
	marginLeft: string;
	marginRight: string;
	visualizeCaptions: boolean;
	captionStyle: string;
	digitalGarden: boolean;
}

interface ProfileInfo {
	id: string;
	name: string;
	format: string;
	category: string;
}

// ============================================================================
// Constants
// ============================================================================

const DEFAULT_SETTINGS: ManuscriptBuildSettings = {
	pythonPath: "python3",
	buildScriptPath: "", // Empty defaults to internal script
	bibliographyPath: "references.json",
	defaultProfile: "pdf-default",
	defaultFont: "",
	defaultFontSize: "11pt",
	defaultCitationStyle: "vancouver",
	defaultVisualizeCaptions: false,
	defaultCaptionStyle: "plain",
	showNotifications: true,
	allowUnresolvedRefs: false,
	autoOpenExport: false,
};

const FONT_PRESETS: Record<string, string> = {
	libertinus: "Libertinus (Default)",
	"libertinus-serif": "Libertinus Serif",
	"libertinus-sans": "Libertinus Sans",
	inter: "Inter",
	"ibm-plex-sans": "IBM Plex Sans",
	"ibm-plex-serif": "IBM Plex Serif",
	switzer: "Switzer",
	times: "Times/TeX Gyre Termes",
	palatino: "Palatino/TeX Gyre Pagella",
	arial: "Arial",
	helvetica: "Helvetica-like (TeX Gyre Heros)",
	charter: "Charter",
	"computer-modern": "LaTeX Default (Compatibility)",
};

const FONT_SIZES = ["9pt", "10pt", "11pt", "12pt", "13pt", "14pt", "15pt", "16pt"];

// Line spacing presets
const LINE_SPACING_PRESETS: Record<string, string> = {
	"": "Profile Default",
	single: "Single (1.0)",
	compact: "Compact (1.15)",
	normal: "Normal (1.25)",
	relaxed: "Relaxed (1.5)",
	double: "Double (2.0)",
};

// Paragraph style presets
const PARAGRAPH_STYLE_PRESETS: Record<string, string> = {
	"": "Profile Default",
	indent: "Indented (American)",
	gap: "Gap (European)",
	both: "Gap + Indent (Both)",
};

// Language presets
const LANGUAGE_PRESETS: Record<string, string> = {
	"": "Default (English)",
	en: "English",
	de: "German (Deutsch)",
	fr: "French (Français)",
	es: "Spanish (Español)",
	it: "Italian (Italiano)",
	pt: "Portuguese (Português)",
	nl: "Dutch (Nederlands)",
	pl: "Polish (Polski)",
	ru: "Russian (Русский)",
	zh: "Chinese (中文)",
	ja: "Japanese (日本語)",
};

const PAPER_SIZE_PRESETS: Record<string, string> = {
	"": "Profile Default",
	a4: "A4",
	letter: "US Letter",
};

interface MarginPreset {
	name: string;
	top: string;
	bottom: string;
	left: string;
	right: string;
}

const MARGIN_PRESETS: Record<string, MarginPreset> = {
	"": { name: "Profile Default", top: "", bottom: "", left: "", right: "" },
	standard: { name: "Standard (2.5cm)", top: "2.5cm", bottom: "2.5cm", left: "2.5cm", right: "2.5cm" },
	narrow: { name: "Narrow (1.27cm)", top: "1.27cm", bottom: "1.27cm", left: "1.27cm", right: "1.27cm" },
	wide: { name: "Wide (3.0cm)", top: "3cm", bottom: "3cm", left: "3cm", right: "3cm" },
	custom: { name: "Custom", top: "", bottom: "", left: "", right: "" },
};

// Citation styles are loaded dynamically from resources/citation_styles/
// This is a fallback map for display names of common styles
const CITATION_STYLE_NAMES: Record<string, string> = {
	vancouver: "Vancouver",
	nature: "Nature",
	cell: "Cell",
	science: "Science",
	pnas: "PNAS",
	plos: "PLOS",
	apa: "APA 7th Edition",
	"apa-7th-edition": "APA 7th Edition",
	chicago: "Chicago Author-Date",
	"chicago-author-date": "Chicago Author-Date",
	"acs-synthetic-biology": "ACS Synthetic Biology",
	"angewandte-chemie": "Angewandte Chemie",
	"nucleic-acids-research": "Nucleic Acids Research",
};

// Profiles are loaded dynamically from resources/profiles/
// This is a fallback in case dynamic loading fails
const FALLBACK_PROFILES: ProfileInfo[] = [
	{ id: "docx-manuscript", name: "Word Manuscript", format: "docx", category: "General" },
	{ id: "pdf-default", name: "PDF Default", format: "pdf", category: "General" },
];

// ============================================================================
// Main Plugin Class
// ============================================================================

export default class ManuscriptBuildPlugin extends Plugin {
	settings: ManuscriptBuildSettings;
	private buildProcess: ChildProcess | null = null;

	async onload() {
		await this.loadSettings();

		// Add ribbon icon - Open Build Dialog
		this.addRibbonIcon("file-output", "Build Manuscript", async () => {
			const lastConfig = await this.loadLastBuildConfig();
			new BuildModal(this.app, this, lastConfig).open();
		});

		// Add command: Open Build Modal
		this.addCommand({
			id: "open-build-modal",
			name: "Open Build Dialog",
			callback: async () => {
				const lastConfig = await this.loadLastBuildConfig();
				new BuildModal(this.app, this, lastConfig).open();
			},
		});

		// Add command: Build current file
		this.addCommand({
			id: "build-current-file",
			name: "Build Current File",
			callback: () => {
				const activeFile = this.app.workspace.getActiveFile();
				if (activeFile && activeFile.extension === "md") {
					this.buildWithDefaults(activeFile.path);
				} else {
					new Notice("No markdown file is currently active");
				}
			},
		});

		// Add settings tab
		this.addSettingTab(new ManuscriptBuildSettingTab(this.app, this));
	}

	onunload() {
		if (this.buildProcess) {
			this.buildProcess.kill();
		}
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	getVaultPath(): string {
		const adapter = this.app.vault.adapter as any;
		return adapter.basePath || "";
	}

	getBuildScriptPath(): string {
		if (this.settings.buildScriptPath && this.settings.buildScriptPath.trim() !== "") {
			return this.settings.buildScriptPath;
		}
		// Fallback to internal script
		// this.manifest.dir is relative to vault root
		return path.join(this.manifest.dir || "", "resources", "build.py");
	}

	getInstallFontsScriptPath(): string {
		return path.join(this.manifest.dir || "", "resources", "install-fonts.py");
	}

	async installCssSnippets() {
		const fs = require("fs");
		const vaultPath = this.getVaultPath();
		const snippetsDir = path.join(vaultPath, ".obsidian", "snippets");
		const resourcesDir = path.join(vaultPath, this.manifest.dir || "", "resources");

		if (!fs.existsSync(resourcesDir)) {
			new Notice("❌ Resources directory not found!");
			return;
		}

		if (!fs.existsSync(snippetsDir)) {
			fs.mkdirSync(snippetsDir, { recursive: true });
		}

		let count = 0;
		try {
			const files = fs.readdirSync(resourcesDir);
			for (const file of files) {
				if (file.endsWith(".css")) {
					const src = path.join(resourcesDir, file);
					const dest = path.join(snippetsDir, file);
					fs.copyFileSync(src, dest);
					count++;
				}
			}
			new Notice(`✓ Installed ${count} CSS snippets to .obsidian/snippets/`);
			new Notice("Please enable them in Settings > Appearance > CSS Snippets");
		} catch (e) {
			console.error("Failed to install snippets:", e);
			new Notice("❌ Failed to install snippets");
		}
	}

	installFonts() {
		const scriptPath = this.getInstallFontsScriptPath();
		const vaultPath = this.getVaultPath();
		
		new Notice("Launching font installer...");
		
		// Spawn in new terminal window if possible, or just run and show output?
		// install-fonts.py is interactive. We cannot run it in background easily without a terminal emulator.
		// The obsidian-terminal plugin might help, but we can't assume it's installed.
		// For now, we'll try to run it and capture output, but if it needs input it will hang.
		// Wait, install-fonts.py IS interactive ("Press Enter").
		// So we MUST open a terminal.
		
		// Platform specific terminal opening
		let cmd = "";
		let args: string[] = [];
		
		if (process.platform === "darwin") {
			cmd = "open";
			args = ["-a", "Terminal", scriptPath]; // This just opens the file? It needs to run with python.
			// Better: open -a Terminal "python3 path/to/script" -> tricky with quoting
			// Make a temporary wrapper script?
			// Or just tell user to run it.
			
			// Let's try to detect if we can just run it non-interactively?
			// The script has input() calls.
			
			// Alternative: Copy command to clipboard
			const command = `python "${scriptPath}"`;
			navigator.clipboard.writeText(command);
			new Notice("Command copied to clipboard! Paste in terminal.");
			return;
		} else if (process.platform === "win32") {
			const command = `python "${scriptPath}"`;
			navigator.clipboard.writeText(command);
			new Notice("Command copied to clipboard! Paste in PowerShell.");
			return;
		} else {
			const command = `python3 "${scriptPath}"`;
			navigator.clipboard.writeText(command);
			new Notice("Command copied to clipboard! Paste in terminal.");
			return;
		}
	}

	getMarkdownFiles(): string[] {
		const files = this.app.vault.getMarkdownFiles();
		return files
			.filter((f) => !f.name.startsWith("_") && f.name.toLowerCase() !== "readme.md")
			.sort((a, b) => {
				// Sort root files first, then alphabetically by path
				const aIsRoot = !a.path.includes("/");
				const bIsRoot = !b.path.includes("/");
				
				if (aIsRoot && !bIsRoot) return -1;
				if (!aIsRoot && bIsRoot) return 1;
				
				return a.path.localeCompare(b.path);
			})
			.map((f) => f.path);
	}

	getCitationStyles(): Record<string, string> {
		const styles: Record<string, string> = {};
		const vaultPath = this.getVaultPath();
		const stylesDir = path.join(vaultPath, this.manifest.dir || "", "resources", "citation_styles");
		
		try {
			const fs = require("fs");
			if (fs.existsSync(stylesDir)) {
				const files = fs.readdirSync(stylesDir) as string[];
				files
					.filter((f: string) => f.endsWith(".csl"))
					.forEach((f: string) => {
						const id = f.replace(".csl", "");
						// Use known display name or generate from filename
						const displayName = CITATION_STYLE_NAMES[id] || this.formatStyleName(id);
						styles[id] = displayName;
					});
			}
		} catch (e) {
			console.error("Failed to read citation styles:", e);
		}
		
		// If no styles found, return fallback defaults
		if (Object.keys(styles).length === 0) {
			return { vancouver: "Vancouver", nature: "Nature" };
		}
		
		// Sort alphabetically by display name
		const sorted: Record<string, string> = {};
		Object.entries(styles)
			.sort((a, b) => a[1].localeCompare(b[1]))
			.forEach(([k, v]) => { sorted[k] = v; });
		
		return sorted;
	}

	private formatStyleName(id: string): string {
		// Convert "acs-synthetic-biology" to "ACS Synthetic Biology"
		return id
			.split("-")
			.map(word => {
				// Keep acronyms uppercase
				if (word.length <= 3 && word === word.toLowerCase()) {
					return word.toUpperCase();
				}
				return word.charAt(0).toUpperCase() + word.slice(1);
			})
			.join(" ");
	}

	getProfiles(): ProfileInfo[] {
		const profiles: ProfileInfo[] = [];
		const vaultPath = this.getVaultPath();
		const profilesDir = path.join(vaultPath, this.manifest.dir || "", "resources", "profiles");

		try {
			const fs = require("fs");
			if (fs.existsSync(profilesDir)) {
				const files = fs.readdirSync(profilesDir) as string[];
				files
					.filter((f: string) => f.endsWith(".yaml") && !f.startsWith("_"))
					.forEach((f: string) => {
						const id = f.replace(".yaml", "");
						const filePath = path.join(profilesDir, f);
						try {
							const content = fs.readFileSync(filePath, "utf8") as string;
							const profileInfo = this.parseProfileYaml(id, content);
							if (profileInfo) {
								profiles.push(profileInfo);
							}
						} catch (e) {
							// Skip files that can't be read
							console.error(`Failed to read profile ${f}:`, e);
						}
					});
			}
		} catch (e) {
			console.error("Failed to read profiles directory:", e);
		}

		// If no profiles found, return fallback defaults
		if (profiles.length === 0) {
			return FALLBACK_PROFILES;
		}

		// Sort by category then name
		return profiles.sort((a, b) => {
			const catOrder: Record<string, number> = { General: 0, Thesis: 1, Journals: 2 };
			const catA = catOrder[a.category] ?? 99;
			const catB = catOrder[b.category] ?? 99;
			if (catA !== catB) return catA - catB;
			return a.name.localeCompare(b.name);
		});
	}

	private parseProfileYaml(id: string, content: string): ProfileInfo | null {
		// Parse profile metadata from YAML content
		// Look for profile: block with name, description, format
		const nameMatch = content.match(/^\s*name:\s*["']?([^"'\n]+)["']?\s*$/m);
		const formatMatch = content.match(/^\s*format:\s*["']?([^"'\n]+)["']?\s*$/m);

		if (!nameMatch) {
			// No profile metadata, generate from filename
			return {
				id,
				name: this.formatStyleName(id),
				format: id.startsWith("docx") ? "docx" : "pdf",
				category: this.inferCategory(id),
			};
		}

		const name = nameMatch[1].trim();
		const format = formatMatch ? formatMatch[1].trim() : (id.startsWith("docx") ? "docx" : "pdf");

		return {
			id,
			name,
			format,
			category: this.inferCategory(id),
		};
	}

	private inferCategory(id: string): string {
		if (id.includes("thesis")) return "Thesis";
		if (id.includes("nature") || id.includes("cell") || id.includes("journal")) return "Journals";
		return "General";
	}

	/** Read the manuscript's declared document set from .manuscript.json. */
	loadDocumentSet(): DocumentSet {
		try {
			const fs = require("fs");
			const setPath = path.join(this.getVaultPath(), ".manuscript.json");
			if (fs.existsSync(setPath)) {
				const data = JSON.parse(fs.readFileSync(setPath, "utf8"));
				return {
					frontmatter: data.frontmatter || null,
					maintext: data.maintext || null,
					si: data.si || null,
					siFrontmatter: data.si_frontmatter || null,
				};
			}
		} catch (e) {
			console.error("Failed to read .manuscript.json:", e);
		}
		return { ...EMPTY_DOCUMENT_SET };
	}

	/** Write the declared document set, so the build script can derive from it. */
	saveDocumentSet(set: DocumentSet) {
		try {
			const fs = require("fs");
			const setPath = path.join(this.getVaultPath(), ".manuscript.json");
			const data = {
				version: 1,
				frontmatter: set.frontmatter,
				maintext: set.maintext,
				si: set.si,
				si_frontmatter: set.siFrontmatter,
			};
			fs.writeFileSync(setPath, JSON.stringify(data, null, 2) + "\n", "utf8");
		} catch (e) {
			console.error("Failed to write .manuscript.json:", e);
			new Notice("Could not save the document set (.manuscript.json)");
		}
	}

	async buildWithDefaults(sourceFile: string) {
		const config: BuildConfig = {
			scope: "file",
			sourceFile,
			frontmatterFile: null,
			profile: this.settings.defaultProfile,
			usePng: false,
			includeSiRefs: false,
			texMode: "",
			font: this.settings.defaultFont,
			fontSize: this.settings.defaultFontSize,
			citationStyle: this.settings.defaultCitationStyle,
			lineSpacing: "",
			paragraphStyle: "",
			lineNumbers: null,
			pageNumbers: null,
			numberedHeadings: null,
			language: "",
			figureFormat: "png",
			figureBackground: "white",
			paperSize: "",
			margins: "",
			marginTop: "",
			marginBottom: "",
			marginLeft: "",
			marginRight: "",
			visualizeCaptions: false,
			captionStyle: "plain",
			digitalGarden: false,
		};
		this.executeBuild(config);
	}

	async loadLastBuildConfig(): Promise<BuildConfig | null> {
		try {
			const configPath = path.join(this.getVaultPath(), ".build_config.json");
			const fs = require("fs");
			if (fs.existsSync(configPath)) {
				const content = fs.readFileSync(configPath, "utf8");
				const data = JSON.parse(content);
				return {
					// Builds saved before document sets existed named a single
					// file; they reopen as a single-file build.
					scope: (data.scope as BuildScope) || "file",
					sourceFile: data.source_file || "",
					frontmatterFile: data.frontmatter_file || null,
					profile: data.profile || this.settings.defaultProfile,
					usePng: data.use_png || false,
					includeSiRefs: data.include_si_refs || false,
					texMode: (data.tex_mode as BuildConfig["texMode"]) || (data.output_tex ? "portable" : ""),
					font: data.font !== undefined ? data.font : this.settings.defaultFont,
					fontSize: data.fontsize || this.settings.defaultFontSize,
					citationStyle: data.citation_style || this.settings.defaultCitationStyle,
					lineSpacing: data.linespacing || "",
					paragraphStyle: data.paragraph_style || "",
					lineNumbers: data.linenumbers !== undefined ? data.linenumbers : null,
					pageNumbers: data.pagenumbers !== undefined ? data.pagenumbers : null,
					numberedHeadings: data.numbered_headings !== undefined ? data.numbered_headings : null,
					language: data.language || "",
					figureFormat: data.figure_format || "png",
					figureBackground: data.figure_background || "white",
					paperSize: data.papersize || "",
					margins: data.margins || "",
					marginTop: data.margin_top || "",
					marginBottom: data.margin_bottom || "",
					marginLeft: data.margin_left || "",
					marginRight: data.margin_right || "",
					visualizeCaptions: data.visualize_captions || false,
					captionStyle: data.caption_style || "plain",
					digitalGarden: data.digital_garden || false,
				};
			}
		} catch (e) {
			console.error("Failed to load last build config:", e);
		}
		return null;
	}

	saveBuildConfig(config: BuildConfig) {
		const fs = require("fs");
		const configPath = path.join(this.getVaultPath(), ".build_config.json");
		const data = {
			scope: config.scope === "file" ? null : config.scope,
			source_file: config.scope === "file" ? config.sourceFile : null,
			frontmatter_file: config.scope === "file" ? config.frontmatterFile : null,
			profile: config.profile,
			use_png: config.usePng,
			include_si_refs: config.includeSiRefs,
			tex_mode: config.texMode || null,
			font: config.font || null,
			fontsize: config.fontSize,
			citation_style: config.citationStyle,
			linespacing: config.lineSpacing || null,
			paragraph_style: config.paragraphStyle || null,
			linenumbers: config.lineNumbers,
			pagenumbers: config.pageNumbers,
			numbered_headings: config.numberedHeadings,
			language: config.language || null,
			figure_format: config.figureFormat || null,
			figure_background: config.figureBackground || null,
			papersize: config.paperSize || null,
			margins: config.margins || null,
			margin_top: config.marginTop || null,
			margin_bottom: config.marginBottom || null,
			margin_left: config.marginLeft || null,
			margin_right: config.marginRight || null,
			visualize_captions: config.visualizeCaptions || false,
			caption_style: config.captionStyle || "plain",
			digital_garden: config.digitalGarden || false,
		};
		try {
			fs.writeFileSync(configPath, JSON.stringify(data, null, 2));
		} catch (e) {
			console.error("Failed to save build config:", e);
		}
	}

	/** What this build is called in notices and the output window. */
	private describeBuild(config: BuildConfig): string {
		switch (config.scope) {
			case "both":
				return "main text + supplementary information";
			case "main":
				return "main text";
			case "si":
				return "supplementary information";
			default:
				return config.sourceFile;
		}
	}

	executeBuild(config: BuildConfig) {
		// Save config immediately so settings are preserved
		this.saveBuildConfig(config);

		const vaultPath = this.getVaultPath();
		const args = this.buildCommandArgs(config);
		const label = this.describeBuild(config);

		if (this.settings.showNotifications) {
			new Notice(`Building ${label}...`);
		}

		const outputModal = new BuildOutputModal(this.app, label);
		outputModal.open();

		this.buildProcess = spawn(this.settings.pythonPath, args, {
			cwd: vaultPath,
			env: { ...process.env, PAGER: "cat" },
		});

		let stdout = "";
		let stderr = "";

		this.buildProcess.stdout?.on("data", (data) => {
			const text = data.toString();
			stdout += text;
			outputModal.appendOutput(text);
		});

		this.buildProcess.stderr?.on("data", (data) => {
			const text = data.toString();
			stderr += text;
			outputModal.appendOutput(text, true);
		});

		this.buildProcess.on("close", (code) => {
			this.buildProcess = null;
			if (code === 0) {
				outputModal.setSuccess();
				if (this.settings.showNotifications) {
					new Notice("✓ Build complete!");
				}
				if (this.settings.autoOpenExport) {
					this.openExportFolder();
				}
			} else {
				outputModal.setError();
				if (this.settings.showNotifications) {
					new Notice("✗ Build failed. Check output for details.");
				}
			}
		});

		this.buildProcess.on("error", (err) => {
			this.buildProcess = null;
			outputModal.appendOutput(`\nError: ${err.message}`, true);
			outputModal.setError();
			new Notice(`Build error: ${err.message}`);
		});
	}

	private buildCommandArgs(config: BuildConfig): string[] {
		const scriptPath = this.getBuildScriptPath();
		const args = [scriptPath];

		if (config.scope === "file") {
			args.push(`--source=${config.sourceFile}`);
			if (config.frontmatterFile) {
				args.push(`--frontmatter=${config.frontmatterFile}`);
			}
		} else {
			// The declared document set supplies the documents, their
			// frontmatter and their figure/table numbering.
			args.push(`--scope=${config.scope}`);
		}

		args.push(`--profile=${config.profile}`);

		if (config.usePng) {
			args.push("--png");
		}

		if (config.includeSiRefs) {
			// The SI file itself comes from the declared document set.
			args.push("--include-si-refs");
		}

		if (this.settings.allowUnresolvedRefs) {
			args.push("--allow-unresolved-refs");
		}

		if (config.texMode === "source") {
			args.push("--tex-source");
		} else if (config.texMode === "portable") {
			args.push("--tex");
		} else if (config.texMode === "body") {
			args.push("--tex-body");
		}

		if (config.font) {
			args.push(`--font=${config.font}`);
		}

		if (config.fontSize) {
			args.push(`--fontsize=${config.fontSize}`);
		}

		if (config.lineSpacing) {
			args.push(`--linespacing=${config.lineSpacing}`);
		}

		if (config.paragraphStyle) {
			args.push(`--paragraph-style=${config.paragraphStyle}`);
		}

		if (config.lineNumbers === true) {
			args.push("--linenumbers");
		} else if (config.lineNumbers === false) {
			args.push("--no-linenumbers");
		}

		if (config.pageNumbers === true) {
			args.push("--pagenumbers");
		} else if (config.pageNumbers === false) {
			args.push("--no-pagenumbers");
		}

		if (config.numberedHeadings === true) {
			args.push("--numbered-headings");
		} else if (config.numberedHeadings === false) {
			args.push("--no-numbered-headings");
		}

		if (config.language) {
			args.push(`--lang=${config.language}`);
		}

		if (config.paperSize) {
			args.push(`--papersize=${config.paperSize}`);
		}

		if (config.marginTop) {
			args.push(`--margin-top=${config.marginTop}`);
		}
		if (config.marginBottom) {
			args.push(`--margin-bottom=${config.marginBottom}`);
		}
		if (config.marginLeft) {
			args.push(`--margin-left=${config.marginLeft}`);
		}
		if (config.marginRight) {
			args.push(`--margin-right=${config.marginRight}`);
		}

		if (config.citationStyle) {
			args.push(`--csl=${config.citationStyle}`);
		}

		// Flattened markdown options
		if (config.profile === "md-flattened") {
			if (config.digitalGarden) {
				args.push("--digital-garden");
			}
			if (config.figureFormat) {
				args.push(`--figure-format=${config.figureFormat}`);
			}
			if (config.figureBackground) {
				args.push(`--figure-bg=${config.figureBackground}`);
			}
			if (config.visualizeCaptions) {
				args.push("--captions");
			}
			if (config.captionStyle === "html") {
				args.push("--html-captions");
			}
		}

		return args;
	}

	openExportFolder() {
		const exportPath = path.join(this.getVaultPath(), "export");
		const { shell } = require("electron");
		shell.openPath(exportPath);
	}

	openCitationStylesFolder() {
		const stylesPath = path.join(this.getVaultPath(), this.manifest.dir || "", "resources", "citation_styles");
		const fs = require("fs");
		// Create folder if it doesn't exist
		if (!fs.existsSync(stylesPath)) {
			fs.mkdirSync(stylesPath, { recursive: true });
		}
		const { shell } = require("electron");
		shell.openPath(stylesPath);
	}
	getBuildCommand() {
		const scriptPath = this.getBuildScriptPath();
		const command = `python "${scriptPath}"`;
		navigator.clipboard.writeText(command);
		new Notice("Command copied to clipboard!");
	}
}

// ============================================================================
// File Suggest Modal
// ============================================================================
class FileSuggestModal extends FuzzySuggestModal<string> {
	files: string[];
	onChoose: (file: string) => void;

	constructor(app: App, files: string[], onChoose: (file: string) => void) {
		super(app);
		this.files = files;
		this.onChoose = onChoose;
	}

	getItems(): string[] {
		return this.files;
	}

	getItemText(item: string): string {
		return item;
	}

	onChooseItem(item: string, evt: MouseEvent | KeyboardEvent): void {
		this.onChoose(item);
	}
}

// ============================================================================
// Build Modal
// ============================================================================

class BuildModal extends Modal {
	plugin: ManuscriptBuildPlugin;
	config: BuildConfig;
	private lastConfig: BuildConfig | null = null;

	// UI Components
	private sourceButton: ButtonComponent;
	private frontmatterButton: ButtonComponent;
	private formatDropdown: DropdownComponent;
	private profileDropdown: DropdownComponent;
	private fontDropdown: DropdownComponent;
	private fontSizeDropdown: DropdownComponent;
	private lineSpacingDropdown: DropdownComponent;
	private paragraphStyleDropdown: DropdownComponent;
	private lineNumbersDropdown: DropdownComponent;
	private pageNumbersDropdown: DropdownComponent;
	private numberedHeadingsDropdown: DropdownComponent;
	private languageDropdown: DropdownComponent;
	private paperSizeDropdown: DropdownComponent;
	private marginsDropdown: DropdownComponent;
	private marginTopInput: any;
	private marginBottomInput: any;
	private marginLeftInput: any;
	private marginRightInput: any;
	private citationDropdown: DropdownComponent;
	private siRefsToggle: ToggleComponent;
	private scopeDropdown: DropdownComponent;
	private maintextButton: ButtonComponent;
	private siButton: ButtonComponent;
	private siFrontmatterButton: ButtonComponent;
	private fileFrontmatterButton: ButtonComponent;
	private documentSetContainer: HTMLElement;
	private singleFileContainer: HTMLElement;
	private pngToggle: ToggleComponent;
	private pngContainer: HTMLElement;
	private latexModeContainer: HTMLElement;
	private flattenedMdContainer: HTMLElement;
	private figureFormatDropdown: DropdownComponent;
	private figureBackgroundDropdown: DropdownComponent;
	private figureBackgroundContainer: HTMLElement;
	private digitalGardenToggle: ToggleComponent;
	private visualizeCaptionsToggle: ToggleComponent;
	private captionStyleToggle: ToggleComponent;
	private typographySection: HTMLElement;
	private citationsSection: HTMLElement;
	private showAllFiles: boolean = false;
	private allFiles: string[] = [];
	private documentSet: DocumentSet;

	constructor(app: App, plugin: ManuscriptBuildPlugin, lastConfig: BuildConfig | null = null) {
		super(app);
		this.plugin = plugin;
		this.lastConfig = lastConfig;
		this.documentSet = plugin.loadDocumentSet();

		// Use last config if available, otherwise fall back to plugin defaults
		if (lastConfig) {
			this.config = { ...lastConfig };
		} else {
			this.config = {
				scope: "both",
				sourceFile: "",
				frontmatterFile: null,
				profile: plugin.settings.defaultProfile,
				usePng: false,
				includeSiRefs: false,
				texMode: "",
				font: plugin.settings.defaultFont,
				fontSize: plugin.settings.defaultFontSize,
				citationStyle: plugin.settings.defaultCitationStyle,
				lineSpacing: "",
				paragraphStyle: "",
				lineNumbers: null,
				pageNumbers: null,
				numberedHeadings: null,
				language: "",
				figureFormat: "png",
				figureBackground: "white",
				paperSize: "",
				margins: "",
				marginTop: "",
				marginBottom: "",
				marginLeft: "",
				marginRight: "",
				visualizeCaptions: plugin.settings.defaultVisualizeCaptions,
				captionStyle: plugin.settings.defaultCaptionStyle,
				digitalGarden: false,
			};
		}
	}

	private updateFileSelectors() {
		const visibleFiles = this.showAllFiles
			? this.allFiles
			: this.allFiles.filter(f => !f.includes("/"));
		
		const update = (button: ButtonComponent, currentValue: string | null, allowNone: boolean = false) => {
			if (!button) return;
			const displayValue = currentValue ? currentValue : (allowNone ? "None" : "Select File...");
			button.setButtonText(displayValue);
		};

		update(this.sourceButton, this.config.sourceFile);
		update(this.frontmatterButton, this.documentSet.frontmatter, true);
		update(this.maintextButton, this.documentSet.maintext);
		update(this.siButton, this.documentSet.si, true);
		update(this.siFrontmatterButton, this.documentSet.siFrontmatter, true);
		update(this.fileFrontmatterButton, this.config.frontmatterFile, true);
	}

	/** Show the controls that belong to the chosen build scope. */
	private updateScopeVisibility() {
		const singleFile = this.config.scope === "file";
		if (this.documentSetContainer) {
			this.documentSetContainer.style.display = singleFile ? "none" : "block";
		}
		if (this.singleFileContainer) {
			this.singleFileContainer.style.display = singleFile ? "block" : "none";
		}
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("manuscript-build-modal");

		// Header
		contentEl.createEl("h2", { text: "Build Manuscript", cls: "modal-title" });

		this.allFiles = this.plugin.getMarkdownFiles();
		const mdFiles = this.allFiles; // Alias for convenience in initialization logic

		// Initialize defaults if needed
		if (mdFiles.length > 0) {
			// Document set: on a manuscript that has never declared one, guess
			// from the filenames, the way the dialog used to. The guess is only
			// a starting point -- it is written to .manuscript.json on build,
			// and from then on the declaration is what counts.
			if (!this.documentSet.maintext) {
				this.documentSet.maintext =
					mdFiles.find((f) => f.includes("maintext")) || mdFiles[0];
			}
			if (!this.documentSet.si) {
				this.documentSet.si = mdFiles.find((f) => f.includes("supp")) || null;
			}
			if (!this.documentSet.frontmatter) {
				this.documentSet.frontmatter =
					mdFiles.find((f) => f.includes("frontmatter")) || null;
			}

			// Single-file builds keep naming their own source
			if (this.lastConfig?.sourceFile && mdFiles.includes(this.lastConfig.sourceFile)) {
				this.config.sourceFile = this.lastConfig.sourceFile;
			} else if (!this.config.sourceFile || !mdFiles.includes(this.config.sourceFile)) {
				this.config.sourceFile = this.documentSet.maintext || mdFiles[0];
			}
		}

		// A manuscript with no SI cannot be built as "both" or "si"
		if (!this.documentSet.si && (this.config.scope === "both" || this.config.scope === "si")) {
			this.config.scope = "main";
		}

		// ─────────────────────────────────────────────────────────────────────
		// Document Selection Section
		// ─────────────────────────────────────────────────────────────────────
		this.createSectionHeader(contentEl, "Document");

		// Show Subfolders Toggle
		new Setting(contentEl)
			.setName("Show files in subfolders")
			.setDesc("Toggle visibility of files located in subdirectories")
			.addToggle((toggle) => {
				toggle.setValue(this.showAllFiles);
				toggle.onChange((value) => {
					this.showAllFiles = value;
					this.updateFileSelectors();
				});
			});

		// What to build. The manuscript's documents are declared once, below;
		// this chooses which of them this build covers.
		new Setting(contentEl)
			.setName("Build")
			.setDesc("Which documents of this manuscript to build")
			.addDropdown((dropdown) => {
				this.scopeDropdown = dropdown;
				dropdown.addOption("both", "Whole manuscript (main text + SI)");
				dropdown.addOption("main", "Main text only");
				dropdown.addOption("si", "Supplementary information only");
				dropdown.addOption("file", "Single file...");
				dropdown.setValue(this.config.scope);
				dropdown.onChange((value) => {
					this.config.scope = value as BuildScope;
					this.updateScopeVisibility();
				});
			});

		// ── The manuscript's document set (written to .manuscript.json) ──
		this.documentSetContainer = contentEl.createDiv();

		const pickFile = (
			allowNone: boolean,
			apply: (file: string | null) => void,
			shortcuts: Record<string, () => string | null> = {},
		) => {
			const visibleFiles = this.showAllFiles
				? this.allFiles
				: this.allFiles.filter((f) => !f.includes("/"));
			const options = [
				...(allowNone ? ["None"] : []),
				...Object.keys(shortcuts),
				...visibleFiles,
			];
			new FileSuggestModal(this.app, options, (choice) => {
				// A shortcut resolves to a real filename straight away, so the
				// button shows the file that will actually be used rather than
				// a label that could drift out of date.
				if (choice in shortcuts) {
					apply(shortcuts[choice]());
				} else {
					apply(choice === "None" ? null : choice);
				}
				this.updateFileSelectors();
			}).open();
		};

		new Setting(this.documentSetContainer)
			.setName("Main Text")
			.setDesc("The manuscript's main document")
			.addButton((btn) => {
				this.maintextButton = btn;
				btn.onClick(() => pickFile(false, (file) => {
					this.documentSet.maintext = file;
				}));
			});

		new Setting(this.documentSetContainer)
			.setName("Frontmatter")
			.setDesc("Optional file prepended to the main text (title, authors, etc.)")
			.addButton((btn) => {
				this.frontmatterButton = btn;
				btn.onClick(() => pickFile(true, (file) => {
					this.documentSet.frontmatter = file;
				}));
			});

		new Setting(this.documentSetContainer)
			.setName("Supplementary Information")
			.setDesc("Figures and tables here are numbered S1, S2, ...")
			.addButton((btn) => {
				this.siButton = btn;
				btn.onClick(() => pickFile(true, (file) => {
					this.documentSet.si = file;
					if (!file && (this.config.scope === "both" || this.config.scope === "si")) {
						this.config.scope = "main";
						this.scopeDropdown?.setValue("main");
						this.updateScopeVisibility();
					}
				}));
			});

		new Setting(this.documentSetContainer)
			.setName("SI Frontmatter")
			.setDesc(
				"Optional file prepended to the supplementary information. " +
				"Pick the main text's frontmatter to reuse the same title page, " +
				"or a separate file for an SI-specific one."
			)
			.addButton((btn) => {
				this.siFrontmatterButton = btn;
				btn.onClick(() =>
					pickFile(
						true,
						(file) => {
							this.documentSet.siFrontmatter = file;
						},
						{
							"Same as main text": () => this.documentSet.frontmatter,
						},
					)
				);
			});

		// ── Single-file builds (drafts, chapters, anything outside the set) ──
		this.singleFileContainer = contentEl.createDiv();

		new Setting(this.singleFileContainer)
			.setName("Source File")
			.setDesc("The document to build")
			.addButton((btn) => {
				this.sourceButton = btn;
				btn.onClick(() => pickFile(false, (file) => {
					this.config.sourceFile = file || "";
				}));
			});

		new Setting(this.singleFileContainer)
			.setName("Frontmatter")
			.setDesc("Optional file to prepend (title, authors, etc.)")
			.addButton((btn) => {
				this.fileFrontmatterButton = btn;
				btn.onClick(() => pickFile(true, (file) => {
					this.config.frontmatterFile = file;
				}));
			});

		this.updateScopeVisibility();

		// ─────────────────────────────────────────────────────────────────────
		// Output Section
		// ─────────────────────────────────────────────────────────────────────
		this.createSectionHeader(contentEl, "Output");

		const outputGrid = contentEl.createDiv({ cls: "manuscript-settings-grid" });

		// Format selection
		// Determine current format: docx, pdf, md (flattened), or latex (pdf with texMode set)
		let currentFormat = this.config.profile.startsWith("docx") ? "docx" :
			this.config.profile === "md-flattened" ? "md" : "pdf";
		if (currentFormat === "pdf" && this.config.texMode) {
			currentFormat = "latex";
		}
		new Setting(outputGrid)
			.setClass("manuscript-setting-compact")
			.setName("Format")
			.setDesc("Output document format")
			.addDropdown((dropdown) => {
				this.formatDropdown = dropdown;
				dropdown.addOption("pdf", "PDF");
				dropdown.addOption("latex", "LaTeX");
				dropdown.addOption("docx", "Word Document (DOCX)");
				dropdown.addOption("md", "Flattened Markdown (Digital Garden)");
				dropdown.setValue(currentFormat);
				dropdown.onChange((value) => {
					// LaTeX uses PDF profiles but outputs .tex
					// Flattened markdown uses its own profile
					let profileFormat = value;
					if (value === "latex") {
						profileFormat = "pdf";
					} else if (value === "md") {
						this.config.profile = "md-flattened";
					}
					if (value !== "latex") {
						this.config.texMode = "";
					} else if (!this.config.texMode) {
						this.config.texMode = "portable";
					}
					if (value !== "md") {
						this.updateProfilesForFormat(profileFormat);
					}
					this.updateFormatOptions(value);
				});
			});

		// LaTeX mode selection (only relevant when format is LaTeX)
		this.latexModeContainer = outputGrid.createDiv();
		this.latexModeContainer.addClass("manuscript-setting-compact");
		
		new Setting(this.latexModeContainer)
			.setClass("manuscript-setting-compact")
			.setName("LaTeX Mode")
			.setDesc("Choose how LaTeX is exported")
			.addDropdown((dropdown) => {
				dropdown.addOption("source", "LaTeX Source (profile exact)");
				dropdown.addOption("portable", "Portable LaTeX");
				dropdown.addOption("body", "Body-only (paste into journal templates)");
				dropdown.setValue(this.config.texMode || "portable");
				dropdown.onChange((value) => {
					this.config.texMode = value as BuildConfig["texMode"];
				});
			});

		// Profile selection
		const profileFormat = currentFormat === "latex" ? "pdf" : currentFormat;
		new Setting(outputGrid)
			.setClass("manuscript-setting-compact")
			.setName("Profile")
			.setDesc("Document style and layout")
			.addDropdown((dropdown) => {
				this.profileDropdown = dropdown;
				this.populateProfiles(dropdown, profileFormat);
				dropdown.setValue(this.config.profile);
				dropdown.onChange((value) => {
					this.config.profile = value;
				});
			});

		// PNG conversion (DOCX only)
		this.pngContainer = outputGrid.createDiv();
		new Setting(this.pngContainer)
			.setClass("manuscript-setting-compact")
			.setName("Convert Figures to PNG")
			.setDesc("Rasterise figures to PNG. Off: figures stay vector (SVG, Word 2016+)")
			.addToggle((toggle) => {
				this.pngToggle = toggle;
				toggle.setValue(this.config.usePng);
				toggle.onChange((value) => {
					this.config.usePng = value;
				});
			});

		// Flattened Markdown options container
		this.flattenedMdContainer = contentEl.createDiv({ cls: "manuscript-settings-grid" });
		
		// Digital Garden Mode (Flattened Markdown only)
		new Setting(this.flattenedMdContainer)
			.setClass("manuscript-setting-compact")
			.setName("Digital Garden Mode")
			.setDesc("Build separate linked pages")
			.addToggle((toggle) => {
				this.digitalGardenToggle = toggle;
				toggle.setValue(this.config.digitalGarden || false);
				toggle.onChange((value) => {
					this.config.digitalGarden = value;
				});
			});

		// Figure format (Flattened Markdown only)
		new Setting(this.flattenedMdContainer)
			.setClass("manuscript-setting-compact")
			.setName("Figure Format")
			.setDesc("Output format for figures")
			.addDropdown((dropdown) => {
				this.figureFormatDropdown = dropdown;
				dropdown.addOption("png", "PNG");
				dropdown.addOption("webp", "WebP");
				dropdown.addOption("jpg", "JPEG");
				dropdown.addOption("original", "Keep Original");
				dropdown.setValue(this.config.figureFormat || "png");
				dropdown.onChange((value) => {
					this.config.figureFormat = value;
					if (this.figureBackgroundContainer) {
						this.figureBackgroundContainer.style.display = value !== "original" ? "block" : "none";
					}
				});
			});

		// Figure background (Flattened Markdown only, not for original format)
		this.figureBackgroundContainer = this.flattenedMdContainer.createDiv();
		new Setting(this.figureBackgroundContainer)
			.setClass("manuscript-setting-compact")
			.setName("Figure Background")
			.setDesc("Background color for converted figures")
			.addDropdown((dropdown) => {
				this.figureBackgroundDropdown = dropdown;
				dropdown.addOption("white", "White");
				dropdown.addOption("transparent", "Transparent");
				dropdown.setValue(this.config.figureBackground || "white");
				dropdown.onChange((value) => {
					this.config.figureBackground = value;
				});
			});
		this.figureBackgroundContainer.style.display = this.config.figureFormat !== "original" ? "block" : "none";

		// Visualize Captions (Flattened Markdown only)
		new Setting(this.flattenedMdContainer)
			.setClass("manuscript-setting-compact")
			.setName("Visualize Captions")
			.setDesc("Output visible captions below images (for digital gardens)")
			.addToggle((toggle) => {
				this.visualizeCaptionsToggle = toggle;
				toggle.setValue(this.config.visualizeCaptions || false);
				toggle.onChange((value) => {
					this.config.visualizeCaptions = value;
				});
			});

		// HTML Captions (Flattened Markdown only)
		new Setting(this.flattenedMdContainer)
			.setClass("manuscript-setting-compact")
			.setName("HTML Figures & Captions")
			.setDesc("Use HTML <figure> tags to retain size/alignment")
			.addToggle((toggle) => {
				this.captionStyleToggle = toggle;
				toggle.setValue(this.config.captionStyle === "html");
				toggle.onChange((value) => {
					this.config.captionStyle = value ? "html" : "plain";
				});
			});

		this.updateFormatOptions(currentFormat);

		// ─────────────────────────────────────────────────────────────────────
		// Typography Section (PDF only)
		// ─────────────────────────────────────────────────────────────────────
		this.typographySection = contentEl.createDiv();
		this.createSectionHeader(this.typographySection, "Typography");

		const typeGrid = this.typographySection.createDiv({ cls: "manuscript-settings-grid" });

		// Font
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Font")
			.setDesc("Document typeface")
			.addDropdown((dropdown) => {
				this.fontDropdown = dropdown;
				dropdown.addOption("", "Profile Default");
				Object.entries(FONT_PRESETS).forEach(([key, name]) => {
					dropdown.addOption(key, name);
				});
				dropdown.setValue(this.config.font || "");
				dropdown.onChange((value) => {
					this.config.font = value;
				});
			});

		// Font size
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Font Size")
			.setDesc("Base font size (Note: >12pt requires compatible profiles like Notes or Thesis)")
			.addDropdown((dropdown) => {
				this.fontSizeDropdown = dropdown;
				FONT_SIZES.forEach((size) => {
					dropdown.addOption(size, size);
				});
				dropdown.setValue(this.config.fontSize);
				dropdown.onChange((value) => {
					this.config.fontSize = value;
				});
			});

		// Line spacing
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Line Spacing")
			.setDesc("Override line spacing")
			.addDropdown((dropdown) => {
				this.lineSpacingDropdown = dropdown;
				Object.entries(LINE_SPACING_PRESETS).forEach(([key, name]) => {
					dropdown.addOption(key, name);
				});
				dropdown.setValue(this.config.lineSpacing);
				dropdown.onChange((value) => {
					this.config.lineSpacing = value;
				});
			});

		// Paragraph style
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Paragraph Style")
			.setDesc("Indented, Gap, or Both")
			.addDropdown((dropdown) => {
				this.paragraphStyleDropdown = dropdown;
				Object.entries(PARAGRAPH_STYLE_PRESETS).forEach(([key, name]) => {
					dropdown.addOption(key, name);
				});
				dropdown.setValue(this.config.paragraphStyle);
				dropdown.onChange((value) => {
					this.config.paragraphStyle = value;
				});
			});

		// Paper size
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Paper Size")
			.setDesc("Override paper size")
			.addDropdown((dropdown) => {
				this.paperSizeDropdown = dropdown;
				Object.entries(PAPER_SIZE_PRESETS).forEach(([key, name]) => {
					dropdown.addOption(key, name);
				});
				dropdown.setValue(this.config.paperSize);
				dropdown.onChange((value) => {
					this.config.paperSize = value;
				});
			});

		// Margins
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Margins")
			.setDesc("Override document margins")
			.addDropdown((dropdown) => {
				this.marginsDropdown = dropdown;
				Object.entries(MARGIN_PRESETS).forEach(([key, preset]) => {
					dropdown.addOption(key, preset.name);
				});
				dropdown.setValue(this.config.margins);
				dropdown.onChange((value) => {
					this.config.margins = value;
					if (value && MARGIN_PRESETS[value] && value !== "custom") {
						const preset = MARGIN_PRESETS[value];
						this.config.marginTop = preset.top;
						this.config.marginBottom = preset.bottom;
						this.config.marginLeft = preset.left;
						this.config.marginRight = preset.right;
						this.marginTopInput?.setValue(preset.top);
						this.marginBottomInput?.setValue(preset.bottom);
						this.marginLeftInput?.setValue(preset.left);
						this.marginRightInput?.setValue(preset.right);
					}
				});
			});

		const setCustomMargins = () => {
			this.config.margins = "custom";
			this.marginsDropdown?.setValue("custom");
		};

		// Custom Margins
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Custom Margins")
			.setDesc("Top, Bottom, Left, Right (e.g. 2cm, 1in)")
			.addText((text) => {
				this.marginTopInput = text;
				text.setPlaceholder("Top").setValue(this.config.marginTop).onChange(v => { this.config.marginTop = v; setCustomMargins(); });
				text.inputEl.style.width = "65px";
			})
			.addText((text) => {
				this.marginBottomInput = text;
				text.setPlaceholder("Bottom").setValue(this.config.marginBottom).onChange(v => { this.config.marginBottom = v; setCustomMargins(); });
				text.inputEl.style.width = "65px";
			})
			.addText((text) => {
				this.marginLeftInput = text;
				text.setPlaceholder("Left").setValue(this.config.marginLeft).onChange(v => { this.config.marginLeft = v; setCustomMargins(); });
				text.inputEl.style.width = "65px";
			})
			.addText((text) => {
				this.marginRightInput = text;
				text.setPlaceholder("Right").setValue(this.config.marginRight).onChange(v => { this.config.marginRight = v; setCustomMargins(); });
				text.inputEl.style.width = "65px";
			});

		// Line numbers
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Line Numbers")
			.setDesc("Three-state: Default / On / Off")
			.addDropdown((dropdown) => {
				this.lineNumbersDropdown = dropdown;
				dropdown.addOption("default", "Profile Default");
				dropdown.addOption("on", "On");
				dropdown.addOption("off", "Off");
				const currentValue = this.config.lineNumbers === null ? "default" : (this.config.lineNumbers ? "on" : "off");
				dropdown.setValue(currentValue);
				dropdown.onChange((value) => {
					if (value === "default") {
						this.config.lineNumbers = null;
					} else {
						this.config.lineNumbers = value === "on";
					}
				});
			});

		// Page numbers
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Page Numbers")
			.setDesc("Three-state: Default / On / Off")
			.addDropdown((dropdown) => {
				this.pageNumbersDropdown = dropdown;
				dropdown.addOption("default", "Profile Default");
				dropdown.addOption("on", "On");
				dropdown.addOption("off", "Off");
				const currentValue = this.config.pageNumbers === null ? "default" : (this.config.pageNumbers ? "on" : "off");
				dropdown.setValue(currentValue);
				dropdown.onChange((value) => {
					if (value === "default") {
						this.config.pageNumbers = null;
					} else {
						this.config.pageNumbers = value === "on";
					}
				});
			});

		// Numbered headings
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Numbered Headings")
			.setDesc("Three-state: Default / On / Off")
			.addDropdown((dropdown) => {
				this.numberedHeadingsDropdown = dropdown;
				dropdown.addOption("default", "Profile Default");
				dropdown.addOption("on", "Numbered");
				dropdown.addOption("off", "Unnumbered");
				const currentValue = this.config.numberedHeadings === null ? "default" : (this.config.numberedHeadings ? "on" : "off");
				dropdown.setValue(currentValue);
				dropdown.onChange((value) => {
					if (value === "default") {
						this.config.numberedHeadings = null;
					} else {
						this.config.numberedHeadings = value === "on";
					}
				});
			});

		// Language
		new Setting(typeGrid)
			.setClass("manuscript-setting-compact")
			.setName("Document Language")
			.setDesc("Hyphenation and localization")
			.addDropdown((dropdown) => {
				this.languageDropdown = dropdown;
				Object.entries(LANGUAGE_PRESETS).forEach(([key, name]) => {
					dropdown.addOption(key, name);
				});
				dropdown.setValue(this.config.language);
				dropdown.onChange((value) => {
					this.config.language = value;
				});
			});

		// ─────────────────────────────────────────────────────────────────────
		// Citations Section
		// ─────────────────────────────────────────────────────────────────────
		this.citationsSection = contentEl.createDiv();
		this.createSectionHeader(this.citationsSection, "Citations");

		// Citation style (dynamically loaded from resources/citation_styles/)
		const citationStyles = this.plugin.getCitationStyles();
		new Setting(this.citationsSection)
			.setName("Citation Style")
			.setDesc("Bibliography format")
			.addDropdown((dropdown) => {
				this.citationDropdown = dropdown;
				Object.entries(citationStyles).forEach(([key, name]) => {
					dropdown.addOption(key, name);
				});
				dropdown.setValue(this.config.citationStyle);
				dropdown.onChange((value) => {
					this.config.citationStyle = value;
				});
			});

		// ─────────────────────────────────────────────────────────────────────
		// Supporting Information Section
		// ─────────────────────────────────────────────────────────────────────
		this.createSectionHeader(contentEl, "Supporting Information");

		const siGrid = contentEl.createDiv({ cls: "manuscript-settings-grid" });

		// Whether the main text's bibliography also lists the SI's citations.
		// Which file the SI is comes from the document set above, and
		// S-prefixed numbering follows from it, so neither is asked for here.
		new Setting(siGrid)
			.setClass("manuscript-setting-compact")
			.setName("Include SI References")
			.setDesc("List the SI's citations in the main bibliography")
			.addToggle((toggle) => {
				this.siRefsToggle = toggle;
				toggle.setValue(this.config.includeSiRefs);
				toggle.onChange((value) => {
					this.config.includeSiRefs = value;
				});
			});

		// ─────────────────────────────────────────────────────────────────────
		// Action Buttons
		// ─────────────────────────────────────────────────────────────────────
		const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });

		new ButtonComponent(buttonContainer)
			.setButtonText("Restore Defaults")
			.onClick(() => {
				this.restoreDefaults();
			});

		new ButtonComponent(buttonContainer)
			.setButtonText("Cancel")
			.onClick(() => {
				this.close();
			});

		new ButtonComponent(buttonContainer)
			.setButtonText("Build")
			.setCta()
			.onClick(() => {
				if (this.config.scope === "file") {
					if (!this.config.sourceFile) {
						new Notice("Please select a source file");
						return;
					}
				} else {
					if (!this.documentSet.maintext) {
						new Notice("Please select the main text");
						return;
					}
					if (!this.documentSet.si && this.config.scope !== "main") {
						new Notice("Please select the supplementary information, or build the main text only");
						return;
					}
					// The declaration is what later builds derive from
					this.plugin.saveDocumentSet(this.documentSet);
				}
				this.close();
				this.plugin.executeBuild(this.config);
			});

		// Initialize file dropdowns
		this.updateFileSelectors();
	}

	private restoreDefaults() {
		const mdFiles = this.allFiles;
		const settings = this.plugin.settings;
		
		this.showAllFiles = false;

		// Reset config to plugin defaults
		this.config.profile = settings.defaultProfile;
		this.config.font = settings.defaultFont;
		this.config.fontSize = settings.defaultFontSize;
		this.config.citationStyle = settings.defaultCitationStyle;
		this.config.lineSpacing = "";
		this.config.paragraphStyle = "";
		this.config.lineNumbers = null;
		this.config.pageNumbers = null;
		this.config.numberedHeadings = null;
		this.config.language = "";
		this.config.usePng = false;
		this.config.includeSiRefs = false;
		this.config.texMode = "";
		this.config.figureFormat = "png";
		this.config.figureBackground = "white";
		this.config.paperSize = "";
		this.config.margins = "";
		this.config.marginTop = "";
		this.config.marginBottom = "";
		this.config.marginLeft = "";
		this.config.marginRight = "";
		this.config.visualizeCaptions = settings.defaultVisualizeCaptions;
		this.config.captionStyle = settings.defaultCaptionStyle;
		this.config.digitalGarden = false;

		// Reset the document set to what the filenames suggest. It is only
		// written back to .manuscript.json when a build is started.
		const maintext = mdFiles.find((f) => f.includes("maintext")) || mdFiles[0] || null;
		this.documentSet = {
			maintext,
			si: mdFiles.find((f) => f.includes("supp")) || null,
			frontmatter: mdFiles.find((f) => f.includes("frontmatter")) || null,
			siFrontmatter: null,
		};
		this.config.scope = this.documentSet.si ? "both" : "main";
		this.scopeDropdown?.setValue(this.config.scope);
		this.updateScopeVisibility();

		// Single-file builds fall back to the main text
		this.config.sourceFile = maintext || "";
		this.config.frontmatterFile = this.documentSet.frontmatter;

		// Update UI components
		let currentFormat = this.config.profile.startsWith("docx") ? "docx" : "pdf";
		if (currentFormat === "pdf" && this.config.texMode) {
			currentFormat = "latex";
		}
		const profileFormat = currentFormat === "latex" ? "pdf" : currentFormat;
		
		this.formatDropdown?.setValue(currentFormat);
		this.populateProfiles(this.profileDropdown, profileFormat);
		this.profileDropdown?.setValue(this.config.profile);
		this.fontDropdown?.setValue(this.config.font);
		this.fontSizeDropdown?.setValue(this.config.fontSize);
		this.lineSpacingDropdown?.setValue(this.config.lineSpacing);
		this.paragraphStyleDropdown?.setValue(this.config.paragraphStyle);
		this.lineNumbersDropdown?.setValue("default");
		this.pageNumbersDropdown?.setValue("default");
		this.numberedHeadingsDropdown?.setValue("default");
		this.languageDropdown?.setValue(this.config.language);
		this.paperSizeDropdown?.setValue(this.config.paperSize);
		this.marginsDropdown?.setValue(this.config.margins);
		this.marginTopInput?.setValue(this.config.marginTop);
		this.marginBottomInput?.setValue(this.config.marginBottom);
		this.marginLeftInput?.setValue(this.config.marginLeft);
		this.marginRightInput?.setValue(this.config.marginRight);
		this.citationDropdown?.setValue(this.config.citationStyle);
		this.pngToggle?.setValue(this.config.usePng);
		this.siRefsToggle?.setValue(this.config.includeSiRefs);
		this.figureFormatDropdown?.setValue(this.config.figureFormat);
		this.figureBackgroundDropdown?.setValue(this.config.figureBackground);
		this.visualizeCaptionsToggle?.setValue(this.config.visualizeCaptions);
		this.captionStyleToggle?.setValue(this.config.captionStyle === "html");
		this.digitalGardenToggle?.setValue(this.config.digitalGarden);

		// Update visibility
		this.updateFormatOptions(currentFormat);
		if (this.figureBackgroundContainer) {
			this.figureBackgroundContainer.style.display = "block";
		}
		
		this.updateFileSelectors();

		new Notice("Settings restored to defaults");
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}

	private createSectionHeader(container: HTMLElement, title: string) {
		container.createEl("h3", { text: title, cls: "setting-section-header" });
	}

	private populateProfiles(dropdown: DropdownComponent, format: string) {
		// Clear existing options
		dropdown.selectEl.empty();

		// Group profiles by category
		const profiles = this.plugin.getProfiles();
		const categories = new Map<string, ProfileInfo[]>();
		profiles.filter((p) => p.format === format).forEach((profile) => {
			if (!categories.has(profile.category)) {
				categories.set(profile.category, []);
			}
			categories.get(profile.category)?.push(profile);
		});

		// Add options with category groups
		categories.forEach((profiles, category) => {
			const optgroup = dropdown.selectEl.createEl("optgroup", { attr: { label: category } });
			profiles.forEach((profile) => {
				optgroup.createEl("option", {
					value: profile.id,
					text: profile.name,
				});
			});
		});
	}

	private updateProfilesForFormat(format: string) {
		this.populateProfiles(this.profileDropdown, format);

		// Set default profile for format
		const defaultProfile = format === "docx" ? "docx-manuscript" : "pdf-default";
		this.profileDropdown.setValue(defaultProfile);
		this.config.profile = defaultProfile;
	}

	private updateFormatOptions(format: string) {
		// Show/hide PNG option for DOCX
		this.pngContainer.style.display = format === "docx" ? "block" : "none";
		// Show/hide LaTeX mode for LaTeX
		if (this.latexModeContainer) {
			this.latexModeContainer.style.display = format === "latex" ? "block" : "none";
		}
		// Show/hide Flattened Markdown options
		if (this.flattenedMdContainer) {
			this.flattenedMdContainer.style.display = format === "md" ? "block" : "none";
		}
		// Show/hide profile dropdown (hide for flattened markdown since it has only one profile)
		if (this.profileDropdown) {
			const profileContainer = this.profileDropdown.selectEl.closest(".setting-item");
			if (profileContainer) {
				(profileContainer as HTMLElement).style.display = format === "md" ? "none" : "block";
			}
		}

		// Show/hide Typography section (PDF/LaTeX only)
		if (this.typographySection) {
			this.typographySection.style.display = (format === "pdf" || format === "latex") ? "block" : "none";
		}

		// Citations section is valid for all formats (including Markdown via citeproc)
		if (this.citationsSection) {
			this.citationsSection.style.display = "block";
		}
	}
}

// ============================================================================
// Build Output Modal
// ============================================================================

class BuildOutputModal extends Modal {
	private outputEl: HTMLElement;
	private statusEl: HTMLElement;
	private fileName: string;

	constructor(app: App, fileName: string) {
		super(app);
		this.fileName = fileName;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("manuscript-build-output-modal");

		// Header
		const header = contentEl.createDiv({ cls: "output-header" });
		header.createEl("h2", { text: "Building Manuscript" });
		this.statusEl = header.createEl("span", { cls: "build-status building", text: "Building..." });

		// File info
		contentEl.createEl("p", { text: `Source: ${this.fileName}`, cls: "output-file-info" });

		// Output container
		this.outputEl = contentEl.createEl("pre", { cls: "build-output" });

		// Close button
		const buttonContainer = contentEl.createDiv({ cls: "modal-button-container" });

		new ButtonComponent(buttonContainer)
			.setButtonText("Copy Log")
			.onClick(() => {
				navigator.clipboard.writeText(this.outputEl.innerText);
				new Notice("Log copied to clipboard");
			});

		new ButtonComponent(buttonContainer)
			.setButtonText("Close")
			.onClick(() => {
				this.close();
			});
	}

	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}

	appendOutput(text: string, isError = false) {
		const span = this.outputEl.createEl("span", {
			text,
			cls: isError ? "output-error" : "output-text",
		});
		this.outputEl.scrollTop = this.outputEl.scrollHeight;
	}

	setSuccess() {
		this.statusEl.setText("✓ Complete");
		this.statusEl.removeClass("building");
		this.statusEl.addClass("success");
	}

	setError() {
		this.statusEl.setText("✗ Failed");
		this.statusEl.removeClass("building");
		this.statusEl.addClass("error");
	}
}

// ============================================================================
// Settings Tab
// ============================================================================

class ManuscriptBuildSettingTab extends PluginSettingTab {
	plugin: ManuscriptBuildPlugin;

	constructor(app: App, plugin: ManuscriptBuildPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl("h2", { text: "Manuscript Build Settings" });

		// ─────────────────────────────────────────────────────────────────────
		// System Settings
		// ─────────────────────────────────────────────────────────────────────
		containerEl.createEl("h3", { text: "System", cls: "setting-section-header" });

		new Setting(containerEl)
			.setName("Python Path")
			.setDesc("Path to Python executable (python3, python, or full path)")
			.addText((text) =>
				text
					.setPlaceholder("python3")
					.setValue(this.plugin.settings.pythonPath)
					.onChange(async (value) => {
						this.plugin.settings.pythonPath = value || "python3";
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Build Script Path")
			.setDesc("Path to build.py (leave empty to use internal script)")
			.addText((text) =>
				text
					.setPlaceholder("Internal Default")
					.setValue(this.plugin.settings.buildScriptPath)
					.onChange(async (value) => {
						this.plugin.settings.buildScriptPath = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Bibliography File")
			.setDesc("Path to references.json file relative to vault root")
			.addText((text) =>
				text
					.setPlaceholder("references.json")
					.setValue(this.plugin.settings.bibliographyPath)
					.onChange(async (value) => {
						this.plugin.settings.bibliographyPath = value || "references.json";
						await this.plugin.saveSettings();
					})
			);

		// ─────────────────────────────────────────────────────────────────────
		// Default Settings
		// ─────────────────────────────────────────────────────────────────────
		containerEl.createEl("h3", { text: "Defaults", cls: "setting-section-header" });

		new Setting(containerEl)
			.setName("Default Profile")
			.setDesc("Default output profile for new builds")
			.addDropdown((dropdown) => {
				this.plugin.getProfiles().forEach((profile) => {
					dropdown.addOption(profile.id, `${profile.name} (${profile.format.toUpperCase()})`);
				});
				dropdown.setValue(this.plugin.settings.defaultProfile);
				dropdown.onChange(async (value) => {
					this.plugin.settings.defaultProfile = value;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Default Font")
			.setDesc("Default typeface for PDF builds")
			.addDropdown((dropdown) => {
				dropdown.addOption("", "Profile Default");
				Object.entries(FONT_PRESETS).forEach(([key, name]) => {
					dropdown.addOption(key, name);
				});
				dropdown.setValue(this.plugin.settings.defaultFont || "");
				dropdown.onChange(async (value) => {
					this.plugin.settings.defaultFont = value;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Default Font Size")
			.setDesc("Default font size for PDF builds (Note: >12pt requires compatible profiles like Notes or Thesis)")
			.addDropdown((dropdown) => {
				FONT_SIZES.forEach((size) => {
					dropdown.addOption(size, size);
				});
				dropdown.setValue(this.plugin.settings.defaultFontSize);
				dropdown.onChange(async (value) => {
					this.plugin.settings.defaultFontSize = value;
					await this.plugin.saveSettings();
				});
			});

		// Citation styles (dynamically loaded from resources/citation_styles/)
		const citationStyles = this.plugin.getCitationStyles();
		new Setting(containerEl)
			.setName("Default Citation Style")
			.setDesc("Default bibliography format")
			.addDropdown((dropdown) => {
				Object.entries(citationStyles).forEach(([key, name]) => {
					dropdown.addOption(key, name);
				});
				dropdown.setValue(this.plugin.settings.defaultCitationStyle);
				dropdown.onChange(async (value) => {
					this.plugin.settings.defaultCitationStyle = value;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName("Default Visualize Captions")
			.setDesc("Default setting for 'Visualize Captions' in Flattened Markdown builds")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.defaultVisualizeCaptions)
					.onChange(async (value) => {
						this.plugin.settings.defaultVisualizeCaptions = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Default Caption Style")
			.setDesc("Default setting for 'HTML Figures & Captions' in Flattened Markdown builds")
			.addDropdown((dropdown) => {
				dropdown.addOption("plain", "Plain Markdown");
				dropdown.addOption("html", "HTML <figure>");
				dropdown.setValue(this.plugin.settings.defaultCaptionStyle);
				dropdown.onChange(async (value) => {
					this.plugin.settings.defaultCaptionStyle = value;
					await this.plugin.saveSettings();
				});
			});

		// ─────────────────────────────────────────────────────────────────────
		// Citation Style Management
		// ─────────────────────────────────────────────────────────────────────
		containerEl.createEl("h3", { text: "Add Citation Styles", cls: "setting-section-header" });

		const styleInfoEl = containerEl.createDiv({ cls: "setting-item-description citation-style-info" });
		styleInfoEl.innerHTML = `
			<p>To add a new citation style:</p>
			<ol>
				<li>Find your style at <strong>zotero.org/styles</strong></li>
				<li>Download the <code>.csl</code> file</li>
				<li>Place it in the <code>resources/citation_styles</code> folder inside the plugin directory.</li>
				<li>Reopen this dialog to see the new style</li>
			</ol>
		`;

		new Setting(containerEl)
			.setName("Browse Zotero Styles")
			.setDesc("Open the Zotero Style Repository to find citation styles")
			.addButton((button) =>
				button.setButtonText("Open Zotero Styles").onClick(() => {
					window.open("https://www.zotero.org/styles", "_blank");
				})
			);

		new Setting(containerEl)
			.setName("Open Styles Folder")
			.setDesc("Open the folder where citation style files are stored")
			.addButton((button) =>
				button.setButtonText("Open Folder").onClick(() => {
					this.plugin.openCitationStylesFolder();
				})
			);

		// ─────────────────────────────────────────────────────────────────────
		// Behavior Settings
		// ─────────────────────────────────────────────────────────────────────
		containerEl.createEl("h3", { text: "Behavior", cls: "setting-section-header" });

		new Setting(containerEl)
			.setName("Allow Unresolved References")
			.setDesc(
				"Build even when a @Fig:/@Tbl: reference matches no figure or table. " +
				"Off (recommended): the build stops and names the reference, instead of " +
				"writing '\u00bflabel?' into the finished document."
			)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.allowUnresolvedRefs).onChange(async (value) => {
					this.plugin.settings.allowUnresolvedRefs = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl)
			.setName("Show Notifications")
			.setDesc("Display build status notifications")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.showNotifications).onChange(async (value) => {
					this.plugin.settings.showNotifications = value;
					await this.plugin.saveSettings();
				})
			);

		new Setting(containerEl)
			.setName("Auto-open Export Folder")
			.setDesc("Open the export folder after successful builds")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.autoOpenExport).onChange(async (value) => {
					this.plugin.settings.autoOpenExport = value;
					await this.plugin.saveSettings();
				})
			);

		// ─────────────────────────────────────────────────────────────────────
		// Actions
		// ─────────────────────────────────────────────────────────────────────
		containerEl.createEl("h3", { text: "Actions", cls: "setting-section-header" });

		new Setting(containerEl)
			.setName("Open Export Folder")
			.setDesc("Open the folder containing built documents")
			.addButton((button) =>
				button.setButtonText("Open").onClick(() => {
					this.plugin.openExportFolder();
				})
			);

		new Setting(containerEl)
			.setName("Install CSS Snippets")
			.setDesc("Copy figure/table callout styles to Obsidian snippets")
			.addButton((button) =>
				button.setButtonText("Install").onClick(() => {
					this.plugin.installCssSnippets();
				})
			);

		new Setting(containerEl)
			.setName("Install Fonts")
			.setDesc("Copy installation command to clipboard")
			.addButton((button) =>
				button.setButtonText("Copy Command").onClick(() => {
					this.plugin.installFonts();
				})
			);

		new Setting(containerEl)
			.setName("Test Python")
			.setDesc("Verify Python is accessible")
			.addButton((button) =>
				button.setButtonText("Test").onClick(() => {
					this.testPython();
				})
			);

		new Setting(containerEl)
			.setName("Copy Build Command")
			.setDesc("Copy the command to run build.py manually")
			.addButton((button) =>
				button.setButtonText("Copy Command").onClick(() => {
					this.plugin.getBuildCommand();
				})
			);
	}

	private testPython() {
		const { spawn } = require("child_process");
		const process = spawn(this.plugin.settings.pythonPath, ["--version"]);

		let output = "";
		process.stdout?.on("data", (data: Buffer) => {
			output += data.toString();
		});
		process.stderr?.on("data", (data: Buffer) => {
			output += data.toString();
		});

		process.on("close", (code: number) => {
			if (code === 0) {
				new Notice(`✓ Python found: ${output.trim()}`);
			} else {
				new Notice(`✗ Python not found at: ${this.plugin.settings.pythonPath}`);
			}
		});

		process.on("error", () => {
			new Notice(`✗ Python not found at: ${this.plugin.settings.pythonPath}`);
		});
	}
}
