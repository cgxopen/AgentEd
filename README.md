<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png">
    <img src="docs/images/banner-light.png" alt="AgentEd — Your visual Markdown editor for AI instructions and knowledge files">
  </picture>
</p>

**A visual Markdown editor for AI instructions and knowledge files, with YAML frontmatter, links between files, and live token estimates.**

Create and refine AI instructions, knowledge files, project context, and notes with visual editing. Open and save ordinary `.md` files in your own folders — no vault to set up, no account required. It works fully offline, and [a guide](docs/INSTALL-RESTRICTED-NETWORKS.md) covers installing it in closed or offline networks.

<div align="center">

**Free · Open source · Local files · Works offline · No account · No telemetry · Installer under 5 MB**

</div>

<div align="center">

[![Ko-fi](https://img.shields.io/badge/Support_on-Ko--fi-F16061?logo=ko-fi&logoColor=white)](https://ko-fi.com/agentedapp) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE) [![Tauri](https://img.shields.io/badge/Tauri-2.0-FFC131?logo=tauri)](https://tauri.app/)

</div>

<div align="center">

[Website](https://agentedapp.com/) · [Download](https://github.com/cgxopen/AgentEd/releases/latest) · [Installation help](https://agentedapp.com/installation-help.html) · [Feedback](https://github.com/cgxopen/AgentEd/issues)

</div>

<div align="center">

**New in 1.1** — links between documents · a files panel for the whole folder · print and PDF export · rename · files left as they were · [release notes](https://github.com/cgxopen/AgentEd/releases/tag/v1.1.0)

</div>

<p align="center">
  <img src="docs/images/demo-1-1.gif" width="700" alt="AgentEd editing CLAUDE.md: a phrase made bold from the floating toolbar and a list item typed while the token estimate updates; then the Files panel opened, the document saved, and Show links pressed, which lists seven files under Links to and reports one broken link in 35 files, named when its row is opened; then a link in the text followed to SKILL.md, with its diagram and its YAML metadata opened; then the appearance menu, and the same window in a dark palette.">
</p>

[**See AgentEd in action · about a minute**](https://agentedapp.com/#demo)

[Download](#download-and-get-started) · [Features](#features) · [Installation](#installation) · [Keyboard shortcuts](#keyboard-shortcuts) · [Known limitations](#known-limitations) · [Build from source](#building-from-source) · [Contributing](#contributing)

## Why AgentEd?

Markdown is a plain-text format for headings, lists, links, and more. You may have encountered it while working with AI assistants. AgentEd lets you edit these files visually, without memorising the formatting syntax.

- **Edit AI instructions as documents.** Write and revise `CLAUDE.md`, `AGENTS.md`, and skills with visual formatting, YAML frontmatter editing, and a live token estimate; start a new one from the Agent Instructions template.
- **Work across linked files.** Follow a link to open another Markdown file, see which files link to the one you are reading, and check a whole folder for links that point nowhere (desktop).
- **Keep local Markdown files.** Open and save ordinary `.md` files in folders you choose, without setting up a vault.
- **Choose what to do with external changes.** If another program changes a file while it is open, AgentEd checks when you save and asks whether to reload, overwrite, or save elsewhere.
- **Work offline.** No account, no telemetry, and no built-in cloud service. Every feature works offline, and AgentEd makes no network calls of its own. On Windows, the underlying web runtime makes some connections independently; [SECURITY.md](SECURITY.md) explains when.
- **Read and write without the syntax.** Open any Markdown file to read it as a formatted document; format with visual controls or Markdown shortcuts and see the result as you write.

AgentEd helps you prepare documents for use with AI tools. **It does not include an AI chat or run agents.**

## Download and get started

**AgentEd 1.1.2** is available for Windows x64 and macOS on Apple Silicon, with an experimental package and an experimental AppImage for Linux x86-64.

[**Download the latest release**](https://github.com/cgxopen/AgentEd/releases/latest) for installers, release notes, and SHA-256 checksums. Earlier versions are on the [releases page](https://github.com/cgxopen/AgentEd/releases).

| Platform | Download for 1.1.2 | Status |
|---|---|---|
| Windows x64 | `AgentEd_1.1.2_x64-setup.exe` | Release |
| macOS, Apple Silicon | `AgentEd_1.1.2_aarch64.dmg` | Release |
| Linux x86-64 | `AgentEd_1.1.2_amd64.deb` | Experimental |
| Linux x86-64, without installing | `AgentEd_1.1.2_amd64.AppImage` | Experimental |

**The Windows installer is not digitally signed, and the macOS app is not notarized by Apple. Security warnings may appear during installation or first launch.**

**First launch**

- **macOS**: macOS shows **“AgentEd” Not Opened**. Click **Done**, open **System Settings → Privacy & Security**, and click **Open Anyway** — available for about an hour after the blocked attempt. Do not choose **Move to Trash**.
- **Windows**: if SmartScreen shows **Windows protected your PC** and you have verified the source, select **More info → Run anyway**.
- **Windows 11 with Smart App Control on**: Smart App Control blocks unsigned apps it does not recognize, AgentEd included. See [Windows installation](#windows-installation) before you download.

Full steps: [Installation](#installation), or the illustrated [installation guide](https://agentedapp.com/installation-help.html).

Windows is the primary development and testing platform. The macOS build is for Apple Silicon Macs; Intel-based Macs are not supported. The Linux package has been tested on Ubuntu 24.04 with GNOME and Wayland.

**Each installer is under 5 MB**. The Linux AppImage is not an installer and is about 82 MB, since it carries its own libraries. These figures refer to the download, not the total installed footprint or any required runtime.

1. Download the file for your platform.
2. Install AgentEd, or on Linux start the AppImage, using the instructions below.
3. Open an existing Markdown file or create a new document.
4. Save it to a folder on your computer.

AgentEd is free and open source. If it makes your work easier, [support its development on Ko-fi](https://ko-fi.com/agentedapp) — see [Support AgentEd](#support-agented) below.

## Features

- **Visual formatting:** headings, lists, checklists, links, and tables, with a floating toolbar and Markdown input shortcuts. Add or remove table rows and columns from the menu.
- **Portable Markdown and explicit saving:** work with ordinary `.md` files and choose when to save. If a file changes on disk, choose whether to reload, overwrite, or save elsewhere. Documented format exceptions are listed in [REQUIREMENTS.md](REQUIREMENTS.md).
- **Images:** paste, drop, or insert images into a local `assets/` folder beside your document; add image descriptions for accessibility.
- **Code blocks:** select a language, copy a block with its Copy button, or use a plain-text block with soft wrapping.
- **Footnotes:** insert a reference and its note together, then hover over the reference to read it.
- **YAML frontmatter and templates:** edit document metadata in the **Metadata** panel; start with a blank document, a file of agent instructions with a name and a description, or a document with metadata.
- **Live estimates and counts:** see a token estimate alongside word and character counts. Token counting runs offline using `gpt-tokenizer` with `cl100k_base`; other models, chat formatting, and attachments can produce different totals.
- **Find and replace:** match case, whole words, or regular expressions.
- **Links between documents:** `Ctrl`+click (`Cmd` on macOS) a relative link to open a Markdown file in AgentEd, or in a window of its own with `Shift` held too; a **Links** badge lists the links of the document that point to a file that is not there.
- **Files panel:** browse the Markdown files around the document and its `assets/` folder in a side panel you can widen, which stays open once you open it; check the links of the whole folder for broken ones, and see which files the open document links to and which link to it (desktop).
- **Rename, print, and export to PDF:** rename a document in its folder from the File menu, print it, or save it as a PDF.
- **Appearance:** light, dark, automatic mode, and curated palettes.
- **Multiple windows:** work with one document in each independent window; AgentEd opens at the size you left it.
- **Spell check:** optional and off by default.

## For AI instructions, knowledge files, and everyday notes

### Edit AI instructions as documents

Open `CLAUDE.md`, `AGENTS.md`, and project notes as formatted documents. Select text to format headings, lists, and inline code with the floating toolbar. Save the result as ordinary Markdown.

<p align="center">
  <img src="docs/images/claude-md.png" alt="AgentEd showing CLAUDE.md, with a heading selected and the floating toolbar’s heading menu open.">
</p>

### Keep checklists and images together

Tick tasks in `AGENTS.md` and add a diagram for the people who read the file alongside the agent. Pasted images are written to the adjacent `assets/` folder when you save.

<p align="center">
  <img src="docs/images/agents-checklist-files.png" alt="AgentEd showing AGENTS.md with checked and unchecked tasks and a workflow diagram; the Files panel lists the folders and Markdown files around it and assets/diagram.png, and reports no broken links in 10 files.">
</p>

When sharing a document that uses local images, include its referenced `assets/` folder so the images remain available.

### Move between linked files

Open a knowledge file and follow its links to the files around it. The Files panel lists the files the open document links to, and checks the folder it shows for links that point to a file that is not there (desktop).

<p align="center">
  <img src="docs/images/linked-files.png" alt="AgentEd showing progressive-disclosure.md, a knowledge file, with links in the text and a table; the Files panel lists the Markdown files of the folder, reports no broken links in 11 files, and lists nine files under Links to.">
</p>

## Installation

Download from the official release linked above and check the filename and version. Each release provides SHA-256 checksums for verifying that your download matches the published file. A matching checksum does not by itself establish that software is safe.

Installing in a closed network, with no internet or behind a strict firewall, is described in [Installing in restricted and offline networks](docs/INSTALL-RESTRICTED-NETWORKS.md): what to bring in, in what order, what the installer writes and what stays after.

The steps below apply to warnings about an unrecognised or unverified application. If your security software identifies a specific threat, stop and report the exact message and release version.

### Windows installation

<details>
<summary><strong>Show Windows installation steps</strong></summary>

Run `AgentEd_1.1.2_x64-setup.exe`.

The installer is not digitally signed. If Microsoft Defender SmartScreen displays **Windows protected your PC**, and you have verified the source and choose to continue, select **More info → Run anyway**, if that option is available.

**Unknown publisher** may also appear in a separate Windows permission prompt, including User Account Control (UAC). This is not the SmartScreen dialog and does not have the same buttons. It means Windows cannot verify the publisher’s identity.

**Smart App Control.** Smart App Control is a Windows 11 protection that blocks apps that are not digitally signed, unless Microsoft already recognizes them as safe. AgentEd is not signed yet, so while Smart App Control is on, it blocks both the installer and AgentEd itself, and Windows does not offer **Run anyway**. To see whether it is on, open **Windows Security → App & browser control → Smart App Control settings**. Smart App Control has no exception for a single app: AgentEd runs only while it is **Off**. Turning it off removes this protection for the whole computer, and on some computers it cannot be switched back on without resetting Windows. It is your decision; Microsoft explains what the setting does in its [Smart App Control FAQ](https://support.microsoft.com/windows/smart-app-control-faq-285ea03d-fa88-4d56-882e-6698afdb7003). Measured on Windows 11 26H2 on 17 December 2026: with it on, the installer and the installed application were both blocked; with it off, both ran; on that computer it could be turned on again.

Managed computers or other Windows security settings may prevent installation. Do not disable antivirus protection or SmartScreen to proceed.

See the illustrated [installation guide](https://agentedapp.com/installation-help.html).

</details>

### macOS installation

<details>
<summary><strong>Show macOS installation steps</strong></summary>

The macOS build is for Apple Silicon Macs (M1 and later). It is not notarized by Apple, so macOS blocks it the first time it opens. These steps were checked with AgentEd 1.0.0 on macOS 26.6 and 27, and with AgentEd 1.0.1 on 2026-11-06, AgentEd 1.0.2 on 2026-11-14 and AgentEd 1.1.0 on 2026-11-29, each on macOS 27 on an Apple M2, and with AgentEd 1.1.1 on 2026-12-06 on macOS 27.2.1 on an Apple M2 Pro, and with AgentEd 1.1.2 on 2026-12-23 on macOS 27.2.1 on an Apple M2 Pro.

1. Open `AgentEd_1.1.2_aarch64.dmg` and drag **AgentEd** into **Applications**. Launch it from Applications, not from the disk image.
2. macOS displays **“AgentEd” Not Opened** because it cannot verify the app. Click **Done**.
3. Open **System Settings → Privacy & Security**, then scroll to **Security**. Find the message saying AgentEd was blocked and click **Open Anyway**.
4. In the dialog that follows, click **Open Anyway**. Do not choose **Move to Trash** (**Move to Bin** in British English), the highlighted button, which removes the application.
5. Enter your password. After approval, this copy of AgentEd opens without repeating these steps.

macOS asks again after replacing or reinstalling AgentEd, every time, with the same steps.

The **Open Anyway** option is available for about an hour after the blocked attempt.

These instructions apply to the unverified-app warning, not to a warning that identifies malware or says the app will damage your computer.

On macOS, a document opened from Finder opens in a window of its own. **File → New Window** (`Cmd+Shift+N`) opens an empty window.

See the illustrated [installation guide](https://agentedapp.com/installation-help.html).

</details>

### Linux installation

<details>
<summary><strong>Show Linux installation and removal steps</strong></summary>

Linux builds are **experimental**. They have been tested on Ubuntu 24.04 with GNOME and Wayland in a VirtualBox virtual machine, and on no other distribution.

The `.deb` package is for x86-64 systems. It requires **glibc 2.34 or later** and **WebKitGTK 4.1**. APT checks the declared dependencies and installs missing packages when they are available from your configured repositories.

Download the package, check its SHA-256 checksum, then run this command from the folder containing it:

```sh
sudo apt install ./AgentEd_1.1.2_amd64.deb
```

AgentEd then appears among your applications. On the tested stock Ubuntu setup, it also becomes the application used to open Markdown files. You can choose another application using **Open With** in Files.

Each file you open gets a window of its own. If AgentEd cannot open a file type, such as `.txt`, it explains why.

To remove AgentEd:

```sh
sudo apt remove agent-ed
```

Your documents are not touched. AgentEd’s settings remain in:

- `~/.local/share/com.agentedapp.editor`
- `~/.config/com.agentedapp.editor`

You can remove those folders separately if you also want to delete the application’s saved settings.

**AppImage.** The `.AppImage` file runs without being installed. It is for x86-64 systems with **glibc 2.35 or later**, carries its own WebKitGTK, and is about 82 MB. Download it, check its SHA-256 checksum, make it executable, and start it; on Ubuntu 24.04 nothing else has to be installed:

```sh
chmod +x AgentEd_*_amd64.AppImage
./AgentEd_*_amd64.AppImage
```

To open a file from the terminal, add its name to the command: `./AgentEd_*_amd64.AppImage notes.md`. The AppImage does not add AgentEd to your applications menu and does not open Markdown files from Files; the `.deb` package does both. To remove it, delete the file.

</details>

## Keyboard shortcuts

| Windows | macOS | Action |
|---------|-------|--------|
| `Ctrl+B` / `Ctrl+I` / `Ctrl+U` | `Cmd+B` / `Cmd+I` / `Cmd+U` | Bold / Italic / Underline |
| `Ctrl+K` | `Cmd+K` | Insert link, or edit/remove the link at the caret |
| `Ctrl` + click | `Cmd` + click | Open a web link in the browser, a linked markdown file in AgentEd, or a linked file of another kind in the application of the system |
| `Ctrl+Shift` + click | `Cmd+Shift` + click | Open a linked markdown file in a window of its own |
| `Ctrl+E` | `Cmd+E` | Inline code |
| `Ctrl+Shift+K` | `Cmd+Shift+K` | Code block |
| `Ctrl+Alt+1` … `Ctrl+Alt+6` | `Cmd+Option+1` … `Cmd+Option+6` | Heading level 1–6 |
| `Ctrl+Alt+0` | `Cmd+Option+0` | Body text |
| `Ctrl+Shift+F` | `Cmd+Shift+F` | Show the formatting toolbar at the caret |
| `Ctrl+Shift+S` | `Cmd+Shift+S` | Strikethrough |
| `Ctrl+Shift+B` | `Cmd+Shift+B` | Blockquote |
| `Ctrl+Shift+8` | `Cmd+Shift+8` | Bullet list |
| `Ctrl+Shift+7` | `Cmd+Shift+7` | Numbered list |
| `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` | `Cmd+Z` / `Cmd+Y` or `Cmd+Shift+Z` | Undo / Redo |
| `Ctrl+A` | `Cmd+A` | Select all |
| `Ctrl+S` | `Cmd+S` | Save; Save As is in the File menu |
| `Ctrl+O` | `Cmd+O` | Open |
| `Ctrl+P` | `Cmd+P` | Print; Export to PDF is in the File menu |
| `Ctrl+C` / `Ctrl+X` | `Cmd+C` / `Cmd+X` | Copy / Cut |
| `Ctrl+Shift+C` | `Cmd+Shift+C` | Copy as Markdown: the selection, or the whole document with nothing selected |
| `Ctrl+V` / `Ctrl+Shift+V` | `Cmd+V` / `Cmd+Shift+V` | Paste, interpreting Markdown / Paste as plain text |
| `Ctrl+F` / `Ctrl+H` | `Cmd+F` / `Cmd+Option+F` | Find / Replace |
| `Ctrl+Enter` in the Replace field | `Cmd+Enter` in the Replace field | Replace All |
| `Ctrl+Alt+F` | `Cmd+Option+R` | Insert footnote |
| `Ctrl+Shift+E` | `Cmd+Shift+E` | Open/close the Files panel |
| `F3` | `Fn+F3` | Find next |
| `Shift+F3` | `Fn+Shift+F3` | Find previous |
| `Shift+Enter` or `Ctrl+Enter` | `Shift+Enter` or `Cmd+Enter` | Line break inside a paragraph |
| `Tab` / `Shift+Tab` | `Tab` / `Shift+Tab` | Indent/dedent in lists; move between table cells |

On macOS, `Cmd+H` hides AgentEd rather than opening Replace.

The same list opens inside AgentEd from **Help → Keyboard Shortcuts**, in a window of its own, written for the keys of your platform.

## Known limitations

Known limitations in this release:

- **Line breaks inside a paragraph:** use `Shift+Enter`. There is no toolbar button or menu entry for this action.
- **Opening `---` delimiters:** when a file starts with `---` and contains another such line later, AgentEd interprets the content between them as metadata. Some files created by hand or other tools may therefore display incorrectly, including when the closing delimiter is inside a code block. See [REQUIREMENTS.md](REQUIREMENTS.md) for the documented cases.
- **Windows right-click paste:** **Paste as plain text** in the context menu behaves like an ordinary paste. Use `Ctrl+Shift+V` for a literal plain-text paste.
- **Spell check:** one language at a time. On Windows, it uses the first preferred language for which a dictionary is available, or falls back to the Windows display language. Changes to the preferred language list take effect after all AgentEd windows have been closed and the application restarted.
- **Linux coverage:** testing was limited to Ubuntu 24.04 with GNOME on Wayland in a virtual machine with 3D acceleration off. Other distributions, desktop environments, X11, and configurations with 3D acceleration have not been tested. No `.rpm` package is published.
- **Inserting metadata:** **Insert → Metadata** is not part of undo. Deleting every field in the panel removes the metadata block.
- **`Ctrl+Alt` shortcuts on some keyboard layouts:** on Windows, with a layout where `AltGr` types accents, such as Romanian, some `Ctrl+Alt` shortcuts do not reach the editor: `Ctrl+Alt+2` and `Ctrl+Alt+0` type an accent instead. Other `Ctrl+Alt` shortcuts may behave the same on such layouts. The toolbar reaches the same commands when text is selected, or at the caret with `Ctrl+Shift+F` or Edit, Formatting toolbar: the heading list for the heading levels and body text, and the Code block and Footnote buttons, which are also in the Insert menu.

Further format behaviour and exceptions are documented in [REQUIREMENTS.md](REQUIREMENTS.md).

## Project status

AgentEd is in active development. Version 1.1 added links between documents, a files panel that shows the Markdown files around a document, printing and PDF export, and renaming, on top of visual editing of local Markdown files.

Windows and macOS releases are available, with Windows as the primary development and testing platform. Linux builds remain experimental.

What 1.1 brought is listed in [#674](https://github.com/cgxopen/AgentEd/issues/674). What comes next will be listed in an issue of its own once it is decided.

The product definition and documented exceptions live in [REQUIREMENTS.md](REQUIREMENTS.md).

## Building from source

**Node.js 24 is recommended and is used in CI.** See the `engines` field in [package.json](package.json) for the accepted version range.

You also need the Rust toolchain, available through [rustup](https://rustup.rs/), and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
git clone https://github.com/cgxopen/AgentEd.git
cd AgentEd
npm install
npm run tauri dev
```

The Tauri CLI is included in the project’s development dependencies.

For a production build:

```sh
npm run tauri build
```

Before opening a pull request, run the [verification checklist](CONTRIBUTING.md#verification-checklist-before-a-pull-request): the linters, type check, tests, and web build.

## Contributing

Contributions are welcome — please read [CONTRIBUTING.md](CONTRIBUTING.md) first. For larger changes, open an issue to discuss the direction before starting work.

Everything in this repository — code, documentation, commits, pull requests, and issues — is in English.

## Support AgentEd

AgentEd is free and open source. If it makes your work easier, you can support its development on [Ko-fi](https://ko-fi.com/agentedapp).

Support goes to the author, who publishes AgentEd in his own name, and **helps fund ongoing development and maintenance**, including:

- fixing bugs and improving the editing experience;
- developing new features while keeping the editor simple;
- testing and maintaining releases across supported platforms, and the signing of installers where a platform offers it;
- writing clearer documentation and practical examples;
- covering hosting, infrastructure, and development tools.

Contributions are optional. How money given to the project is handled is described in [CONTRIBUTING.md](CONTRIBUTING.md#money-given-to-the-project).

The AgentEd application does not collect or process payment information. Contributions are processed through Ko-fi and its payment providers under their applicable policies. See [Ko-fi’s privacy policy](https://more.ko-fi.com/privacy).

## License

MIT — see [LICENSE](LICENSE).

The MIT license covers the code, not the AgentEd name or logo: a fork is welcome, under a name of its own.

## Author and contact

Built by [Cătălin Vasile](https://github.com/catge) using Claude Code.

For bugs and feature requests, [open an issue](https://github.com/cgxopen/AgentEd/issues). For security vulnerabilities, follow [SECURITY.md](SECURITY.md) rather than opening a public issue.

For other enquiries, email [contact@agentedapp.com](mailto:contact@agentedapp.com).

## History

AgentEd began on 29 March 2026. This repository opened a new phase in August 2026.
