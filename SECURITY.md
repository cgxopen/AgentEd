# Security Policy

AgentEd is a local desktop application that makes no network calls of its own: no telemetry, no update check, no accounts, no cloud storage, and every feature works with the machine offline. The embedded web runtime the platform gives it is a separate matter, and what it does has been measured rather than assumed. On Windows it contacts Microsoft when it starts, though not necessarily at every launch, and it speculatively looks up the hostname of a link in the open document when the pointer enters it; neither is traffic AgentEd asks for, and neither can be turned off from here. On Linux and on macOS it reached nothing at launch, with the pointer on a link or with the button held on it, on Linux both with the WebKitGTK of the system and with the one the AppImage carries; on macOS the web view relies on the Safe Browsing service of the system, which updates its list from Apple on its own schedule. Q3 in REQUIREMENTS.md carries the figures, the builds and the instruments. The main attack surface is parsing and rendering untrusted markdown files and writing to the local filesystem.

The desktop build may read and write any path the account running it can reach: its file-system scope is `**`, on purpose. What stands in front of the webview is DOMPurify on the HTML the editor is given, the Content Security Policy of the desktop build with no `unsafe-inline`, an inert container for the HTML that is parsed before the sanitizer, and no remote content; narrowing the scope would protect only the folders AgentEd is never asked to open, since every document, its `assets/` folder and every recent file has to stay reachable.

A link in a document can hand a file to the application the system gives its kind (#731): Ctrl+click on a relative link to a file of one of ten kinds - txt, png, jpg, jpeg, gif, webp, pdf, json, yaml, yml - opens it there, as a click in the files panel does. What bounds it: the ten kinds are fixed in the shell open scope and hold nothing executable, no svg and no html; the file must be on the disk first; the path is built by one resolver from the folder of the document, which from a document on a local disk never yields a path on another machine. On Linux the hand-over runs xdg-open, a shell script given the path as one argument, as the files panel does. A link can reach any file of those kinds that the account can read, not only one beside the document: that is the widening, accepted by the owner.

Three commands of 1.1 touch files outside a save. File, Rename (#752) gives the open document another name in its own folder, by one native command that adds no permission. A name typed with no extension keeps the one the file has, or gets `.md` when the file has none. The command refuses a name that is empty, `.` or `..` or holds a separator, a typed extension other than `.md`, `.markdown` and `.mkd`, and a name another file already has. That last check is made just before the rename, so a file that appears under the new name in that instant would still be replaced. On Windows it also refuses a name that system cannot take (#851): one with < > : " | ? * or a control character in it, or one of the reserved names, such as CON or NUL. File, Export to PDF (#725) writes one file, at the path chosen in a save dialog. Check links in this folder (#766) reads the markdown files the files panel shows in that folder and below it, up to 2000 files, 512 KB a file and 5000 links checked in a file, and reads no further file once it has found 20000 links; it writes nothing and looks at no web address.

## Supported versions

Only the latest release receives security fixes.

## Reporting a vulnerability

Please do **not** open a public issue for security problems.

- Preferred: GitHub **private vulnerability reporting** — *Security* tab → *Report a vulnerability*.
- Alternative: email `contact@agentedapp.com` with subject `[AgentEd security]`.

You can expect an initial response within 7 days.

## What counts as a vulnerability here

Examples we want to hear about: any code execution triggered by opening or rendering a markdown file (HTML/script injection through the editor surface); path traversal via links, images or `assets/` handling; any write to disk that happens without an explicit user save decision; corruption of a file on the open→save round-trip; a link that hands the system a file outside the ten kinds, or a path on another machine from a document on a local disk; a rename that moves a file out of its folder, or replaces another file other than in the instant described above.
