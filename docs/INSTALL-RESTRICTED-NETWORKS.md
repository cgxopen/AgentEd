# Installing AgentEd in restricted and offline networks

For teams that review software before it enters a closed network: what AgentEd needs, what reaches the network, what is written to the machine, and what stays after. This page describes **AgentEd 1.1.0** (`v1.1.0`, commit `16b8fbf`).

## The short answer

- **Installs with no network.** Windows 11 needs nothing brought in. Windows 10 needs the Microsoft WebView2 Runtime first (part 1).
- **No administrator rights.** A per-user install; a standard user saw no UAC prompt at install or at uninstall.
- **AgentEd opens no network connection.** No telemetry, no update check, no account.
- **The Microsoft WebView2 Runtime under it does**: two Microsoft names on port 443, a `wpad` lookup, and a DNS lookup of a link when the pointer enters it (part 3). AgentEd has no setting for any of them. With both names blocked, AgentEd still opens.
- **The installer is not digitally signed.** Checksums are published with each release (part 2).
- **A silent uninstall leaves the settings and a few traces** (part 4).

## What was measured

| | Windows 11 | Windows 10 |
| --- | --- | --- |
| System | Enterprise Evaluation, 26H2, build 26300.9457 | Enterprise LTSC, 10.0.19044 |
| Account | **standard user** | local administrator |
| WebView2 Runtime | **version 152.0.4191.66, in the system** | version 156.0.4314.58, brought in |
| AgentEd | 1.1.0, the release installer | 1.0.0 for install, uninstall and firewall cases; 1.1.0, the CI build of the same commit, for the network |
| Records | [#802](https://github.com/cgxopen/AgentEd/issues/802), [#803](https://github.com/cgxopen/AgentEd/issues/803) | [#693](https://github.com/cgxopen/AgentEd/issues/693), [#801](https://github.com/cgxopen/AgentEd/issues/801) |

Both were VirtualBox virtual machines installed with no network. On this page **(W11)** and **(W10)** say where a statement was measured, **(both)** on both. **READING** marks what was read in source or documentation and not measured. What was not tested is listed at the end.

## 1. The WebView2 Runtime

AgentEd needs the Microsoft Edge WebView2 Runtime and does not bundle it.

- **Windows 11: present.** A fresh install that never had a network has it, per machine, under `C:\Program Files (x86)\Microsoft\EdgeWebView` (W11).
- **Windows 10: may be missing**; it was missing on the machine measured (W10, 1.0.0). Check, and install it before AgentEd.

**Check.** The AgentEd installer reads the value `pv` of these keys (READING, from the installer template); a version means the runtime is present:

```
HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}
HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}
```

```powershell
(Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -ErrorAction SilentlyContinue).pv
```

**Install offline.** The Evergreen Standalone Installer, x64, signed by Microsoft, from <https://developer.microsoft.com/microsoft-edge/webview2/>. `MicrosoftEdgeWebView2RuntimeInstallerX64.exe /silent /install`, run as administrator with no network, exited 0 and installed per machine (W10).

**Without the runtime and without network, the AgentEd installer stops**: exit code 2, nothing installed (W10, 1.0.0). Behind a firewall that drops the download it may wait instead; not measured.

**Minimum version: not measured.** Measured versions are 152.0.4191.66 and 156.0.4314.58. READING, from the Microsoft documentation: Export to PDF uses an interface introduced in WebView2 SDK 1.0.1020.30, so a runtime of build 1020 or later.

## 2. Installing on Windows

| | |
| --- | --- |
| Scope | current user, `%LOCALAPPDATA%\AgentEd` (both); READING: no per-machine option |
| Rights | none beyond the user: installer and application ran as a standard user at medium integrity, no UAC prompt (W11) |
| Interactive | exit 0 with no network; AgentEd opened offline (both) |
| Silent | `AgentEd_1.1.0_x64-setup.exe /S`: exit 0 in about 3 s with no network; creates the desktop shortcut, does not start AgentEd (W11) |
| Other switches | `/NS` no shortcuts, `/D=<folder>` install folder (READING) |

**Verify the download.** Each asset has a `.sha256` file, and `SHA256SUMS.txt` lists all three:

| asset | bytes | SHA-256 |
| --- | --- | --- |
| `AgentEd_1.1.0_x64-setup.exe` | 2811254 | `771941030b46bcb6aa8657fd8591fcffa051e7f19752eaa5e9457c0b4dcb5699` |
| `AgentEd_1.1.0_amd64.deb` | 3595846 | `e4e083cd54593d055264f07bf7d705dce65acb1a87154a9fccaafd998c3f0b83` |
| `AgentEd_1.1.0_aarch64.dmg` | 3629988 | `b1bfa5870ffb889fd6c4112358a1fd91ebd31ba33eaf1e699e7321fc1123f1cc` |

```powershell
Get-FileHash AgentEd_1.1.0_x64-setup.exe -Algorithm SHA256
```

The checksums are not signed with a published key, and the Windows installer carries no Authenticode signature: a match shows the file is the one published, nothing more.

**What the installer writes** (both, as a difference of the machine before and after):

| where | what |
| --- | --- |
| `%LOCALAPPDATA%\AgentEd\` | `agented.exe`, `THIRD-PARTY-NOTICES.txt`, `uninstall.exe` |
| `%APPDATA%\Microsoft\Windows\Start Menu\Programs\AgentEd.lnk` | Start menu shortcut |
| `%USERPROFILE%\Desktop\AgentEd.lnk` | desktop shortcut |
| `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\AgentEd` | the uninstall entry |
| `HKCU\Software\agentedapp\AgentEd` | the install folder |
| `HKCU\Software\Classes\.md`, `HKCU\Software\Classes\md` | the `.md` association for that user |

Nothing under `Program Files`. Nothing of AgentEd in the `HKLM` keys read, the uninstall lists among them; the rest of `HKLM` was not read.

## 3. What reaches the network

### AgentEd: nothing

`agented.exe` opened **no connection**, to the network or to the machine itself, and asked no name. Measured with the Windows Filtering Platform audit, by process (both):

- a launch left untouched;
- File, Export to PDF;
- Check links in this folder and Show links, on a folder holding web addresses;
- a link opened in a window of its own;
- a launch with the two Microsoft names blocked (W11; connections only).

The link checks read files only: no web address in the checked folder was looked up by any process, nor the link inside an exported PDF (both).

Not measured: a link to a file of another kind is handed to the application the system assigns, and what that application reaches is its own.

### The WebView2 Runtime, on Windows

The runtime runs as `msedgewebview2.exe`, started by AgentEd. Its behaviour is its own. Measured on a network with a private DNS resolver (both):

| what | when | how |
| --- | --- | --- |
| **`edge.microsoft.com`** | about a minute after launch; in some launches again later | TCP 443 |
| **`config.edge.skype.com`** | within two seconds of launch, in some launches only | TCP 443; UDP 443 once in some |
| **`wpad`**, proxy auto-discovery | at launch, about ten seconds in, about a minute in; also when About was open or a window was being shut (W10), and once when the pointer entered a link (W11) | the Windows DNS client, 10 to 14 times a launch; not seen on port 53 |
| **the host of a link** in the open document | when the pointer enters it, before any click | its own DNS query; connects at mousedown ([REQUIREMENTS.md](../REQUIREMENTS.md), Q3) |

For firewall rules:

- **Rule by process and port, or by the two names; not by address.** The addresses changed from launch to launch (W10).
- **Launches differ.** Every launch reached `edge.microsoft.com`, one made five minutes after another included; `config.edge.skype.com` was reached in some launches and not in others (W11). A launch a few minutes after another attempted nothing (W10, 1.0.0). A quiet launch does not show that a rule works.
- **Blocking both names does not stop AgentEd.** With both sent to an address that never answers, AgentEd opened and worked; the runtime tried the blocked address twice, about a minute in (W11). No visible delay at launch (W10, 1.0.0). A real dropping firewall was not tested.
- **DNS.** The runtime sends its own queries to the system resolver, apart from `wpad`; the Windows DNS cache does not describe what it resolves. It reads the hosts file. With a public resolver it also opened HTTPS to that DNS provider (W10); READING: DNS over HTTPS. With a private resolver it did not.
- **No adapter, no attempt** (W10, 1.0.0).
- **A second window adds no network process.** A link opened in a window of its own starts a second `agented.exe`, whose runtime joins the one running (both).
- **Loopback.** The runtime connects to port 80 of `127.0.0.1` and `::1` at launch (both), and when a window opens, when About is open or a window is being shut (W10). READING: the page of AgentEd itself, addressed under a `.localhost` name. Nothing leaves the machine.
- **On Windows 11 the system uses the same runtime.** `msedgewebview2.exe` of `SearchHost.exe` and Microsoft Edge reach `edge.microsoft.com` whether AgentEd runs or not. The processes of AgentEd carry `--webview-exe-name=agented.exe` in their command line.

Not known: what the traffic to the two names carries.

### Linux and macOS

- **Linux, WebKitGTK 2.52.6, Ubuntu 24.04.5: nothing.** A launch, the pointer on a link and a mousedown made no lookup and no connection (Q3, #550).
- **macOS 27.0.1, WKWebView: nothing** at launch or over a link. The web view is a client of the system Safe Browsing service, which updates from Apple on its own schedule; it checked no address in the measured runs (Q3, #653).

Both were measured on an earlier build, not again on 1.1.0.

## 4. What is written, and what stays

**Documents are written only where the user saves them.** Two commands write outside a save, on request: Export to PDF writes one file at the chosen path, and Rename renames the open document in its folder ([SECURITY.md](../SECURITY.md)).

**Settings** live in the local storage of the web runtime:

| platform | where | basis |
| --- | --- | --- |
| Windows | `%LOCALAPPDATA%\com.agentedapp.editor\EBWebView\` | measured |
| Linux | `~/.local/share/com.agentedapp.editor`, `~/.config/com.agentedapp.editor` | the README |
| macOS | `~/Library/WebKit/com.agentedapp.editor/`, `~/Library/Caches/com.agentedapp.editor/`, `~/Library/Application Support/com.agentedapp.editor/window-background` | READING |

### Uninstalling on Windows

From **Installed apps** (Windows 11) or **Apps & features** (Windows 10), or `%LOCALAPPDATA%\AgentEd\uninstall.exe`, silent with `/S`. Exit code 0 and no UAC prompt as a standard user (W11). The install folder, the shortcuts, the uninstall entry and the `md` file type are removed (both).

What stays depends on the box **Delete the application data**, which a silent uninstall never ticks:

| left behind | silent `/S` (both) | box ticked (W11) |
| --- | --- | --- |
| `%LOCALAPPDATA%\com.agentedapp.editor\`, the settings | stays | removed |
| `HKCU\Software\agentedapp\AgentEd` | stays | removed |
| `HKCU\Software\Classes\.md`, empty | stays | stays |
| `%LOCALAPPDATA%\Temp\~nsu1.tmp\Un.exe` | stays | stays |
| `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.md`, naming `agented.exe`: a record Windows Explorer keeps, not written by the installer | absent in that run | stays |

To remove them, as the same user:

```powershell
Remove-Item "$env:LOCALAPPDATA\com.agentedapp.editor" -Recurse -Force
Remove-Item "HKCU:\Software\agentedapp" -Recurse -Force
Remove-Item "$env:LOCALAPPDATA\Temp\~nsu*.tmp" -Recurse -Force
# Only if nothing else uses .md
Remove-Item "HKCU:\Software\Classes\.md" -Recurse -Force
```

The WebView2 Runtime is a separate product and stays.

### Uninstalling on Linux and macOS

`sudo apt remove agent-ed` leaves the two settings folders. On macOS there is no uninstaller: deleting the app leaves the folders above (not measured).

## 5. Linux and macOS: what to bring in

**Linux.** From the 1.1.0 package, with `dpkg-deb -I`:

```
Depends: libc6 (>= 2.34), libwebkit2gtk-4.1-0, libgtk-3-0
```

The package runs no install scripts. It installs `/usr/bin/agented`, `/usr/lib/AgentEd/THIRD-PARTY-NOTICES.txt`, `/usr/share/applications/AgentEd.desktop` and three icons under `/usr/share/icons/hicolor`. Installed on Ubuntu 24.04.5 LTS, a VirtualBox virtual machine, with `sudo apt install ./AgentEd_1.1.0_amd64.deb`, after `sudo apt remove agent-ed` of 1.0.2: About read `Version 1.1.0`, `Build 16b8fbf`.

**macOS.** Nothing: the web view is part of the system. The build is for Apple Silicon and is not notarized; the [README](../README.md#macos-installation) has the first-launch steps. Opened on macOS 27 on an Apple M2: About read `Version 1.1.0`, `Build 16b8fbf`.

## 6. Application control and review

**Processes.** `agented.exe`, and the `msedgewebview2.exe` processes it starts. A second `agented.exe` is started by the first in two cases only:

| case | argument | measured |
| --- | --- | --- |
| a Help window | `--agented-help=guide` or `--agented-help=shortcuts` | W11 |
| a link opened in a window of its own | the path of the document | both |

READING: AgentEd starts no other program itself. A file of another kind is handed to the application the system assigns it: `Ctrl`+click on a link to one, a click in the files panel, and Third-party notices in About.

READING: on macOS both are windows of the running process. READING: a policy that allows the AgentEd executable allows these. **Policies that block programs in user profiles may block AgentEd**, which installs under `%LOCALAPPDATA%`; not tested.

| for review | where |
| --- | --- |
| Third-party notices | `THIRD-PARTY-NOTICES.txt` beside the application, and Help, About AgentEd |
| Security policy | [SECURITY.md](../SECURITY.md) |
| Content Security Policy | `app.security.csp` in [src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json) |
| What the page may ask of the system | [src-tauri/capabilities/](../src-tauri/capabilities/) |
| Network and supportability requirements | [REQUIREMENTS.md](../REQUIREMENTS.md), Q3 and Q5 |
| The commit of a build | Help, About AgentEd: `Version 1.1.0`, `Build 16b8fbf` (both) |

## Not tested

- Windows 11 Home and Pro; physical hardware.
- A network behind a proxy; a real firewall that drops; group policies for WebView2.
- AppLocker and Windows Defender Application Control.
- A runtime older than version 152.0.4191.66.
- A launch with no WebView2 Runtime on the machine.
- The install of the WebView2 Runtime as a standard user.
- Windows 10 with 1.1.0, beyond what it reaches on the network.
- What Linux and macOS reach on the network with 1.1.0.

## Changes since 1.0.2

Read from `git diff v1.0.2 v1.1.0`:

- Bundled JavaScript: dompurify 3.4.17 to 3.4.18, gpt-tokenizer 4.1.0 to 4.1.2. No library added.
- Native dependencies, patch and minor updates in `Cargo.lock`: anyhow, cookie, form_urlencoded, regex with regex-automata and regex-syntax, tokio 1.50.0 to 1.54.1, url. No crate added: `webview2-com`, `webkit2gtk` and `gtk` are now named in `Cargo.toml` at the versions Tauri already shipped.
- New native code under `src-tauri/src`: `markdown_tree.rs` (the file tree of the files panel), `print_export.rs` (Export to PDF and Print), `rename_document.rs` (Rename), `document_window.rs` (a document in a window of its own).
- New permissions for the page, in both capability files: `core:window:allow-set-size`, `core:window:allow-maximize`, `core:window:allow-center`, `core:webview:allow-print`.
- `src-tauri/tauri.conf.json`: the version alone, so the installer is built from the same configuration.

Earlier versions: 1.0.2 changed one bundled dependency and no native code; 1.0.1 added the Help windows ([#701](https://github.com/cgxopen/AgentEd/issues/701)).
