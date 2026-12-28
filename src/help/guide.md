# User Guide

AgentEd is an editor for markdown files. You write and format text the way you would in a word processor, and AgentEd saves it as an ordinary markdown file that any other tool can open.

This guide is itself a markdown document. You can scroll it, try things in it, and change it. Nothing you do here touches a file until you choose to save.

For the full list of keyboard shortcuts, open **Help → Keyboard Shortcuts**.

## What a markdown file is

A markdown file is plain text with a few simple marks for formatting. A line that starts with `#` is a heading, a line that starts with `-` is a list item, and a word between two `**` is bold. The file ends in `.md`.

You never have to type those marks in AgentEd. You see the formatted text, and AgentEd writes the marks for you when you save. If you already know markdown, you can still type them, and AgentEd turns them into formatting as you type.

Markdown files have become a common language for AI workflows — powering agent system prompts, context rules, task specs, handoffs, and LLM knowledge bases or wikis — alongside traditional project documentation, notes, and READMEs. Because these workflows rely on human oversight, many of these files need to be reviewed, verified, edited, or written from scratch by people.

## Your first document

1. AgentEd opens with an empty document. Start typing.
2. To save it, press **Ctrl+S**. The first time, AgentEd asks where to put the file and what to call it.
3. To open a file you already have, press **Ctrl+O**, or open the menu at the top left and choose **File → Open**. Files you opened recently are under **File → Open Recent**.
4. To start again with an empty document, choose **File → New**. **File → New from Template** offers a blank document, a file of agent instructions that starts with a `name` and `description` block, or a document that starts with a metadata block.
5. To give a saved document another name, choose **File → Rename**. The file stays in its folder, and any unsaved changes stay unsaved. Type a name without an extension to keep the one it has; only `.md`, `.markdown` and `.mkd` are accepted, and a name another file already has is refused. Links to the file in other documents keep the old name; to find them, check the links of the folder in the files panel. On Windows, a name that system cannot take is refused too: one with < > : " | ? \* or a control character in it, or one of the reserved names, such as CON or NUL.

AgentEd never saves on its own. If you try to close a document with unsaved changes, it asks whether to save them, discard them, or go back.

## Metadata (Frontmatter)

Some Markdown files start with a structured block of fields at the top, commonly known as frontmatter. While traditionally used for blog posts, documentation, and digital gardens (titles, authors, tags), frontmatter is now critical in AI workflows — configuring agents, skill declarations, RAG indexing triggers, routing rules, status flags (`draft`, `verified`), and document scopes.

AgentEd shows this block in a dedicated Metadata panel above the document, where you can inspect and edit it apart from the body. You edit the block as raw YAML text. Under it, **Read as** shows each key, the kind of value and the value as a YAML reader takes them, so you can see that `version: 1.10` is read as the number 1.1. If the block cannot be read, a note beside Metadata (YAML) names the line to look at. AgentEd never changes the block for you and never stops you from saving it. It does not check that your project has the fields it needs, and some programs read a block a little differently.

To add a metadata block to a document, choose **Insert → Metadata**, then **Agent instructions** for `name` and `description` alone, the two fields that agent instruction files and skills require, or **Document** for the usual fields (title, description, author, date and tags). For a skill, `name` must be the name of the folder the file is in, and the file must be named `SKILL.md`; AgentEd checks neither.

## Counts and badges in the header

The header at the top of the window shows counts for the document: an estimated token count to help gauge LLM context budget, and its words and characters. They change as you type. Point at the token count for details. The token count is of the file as it would be saved, metadata and Markdown marks included, and is counted again when you pause typing; on a large file, when you save. The word and character counts cover the text alone.

Badges appear beside them when they apply: **Images** when the document uses images, and **Links** when a link of the document to another file points to a file that is not there. Click **Images** for a summary of the images the document uses. Click **Links** for the list of those links; click a link in the list to go to it in the document. Under **Could not be checked**, the list also shows the links AgentEd could not answer for, and why, such as a link to a heading. Links to web pages are never checked. AgentEd checks the links when the document opens and when you save it, so a file moved or renamed since then is not shown until the next save. In a narrow window, some of these move into the list behind the three dots.

## Formatting text

Select some text and a small toolbar appears above it. Its buttons make the text bold, italic, underlined, struck through, or inline code, turn it into a link, or change the block into a heading, a list, a quote or a code block. With nothing selected, press **Ctrl+Shift+F** or choose **Edit → Formatting toolbar** to show it at the caret; it goes away when you press a key, move the caret or click elsewhere.

The same can be done from the keyboard, for example **Ctrl+B** for bold and **Ctrl+I** for italic.

You can also type the marks of markdown at the start of a line:

- `#` and a space makes a heading. `##` makes a smaller one, down to `######`.
- `-` and a space starts a bulleted list. `1.` and a space starts a numbered list.
- `>` and a space starts a quote.
- Three backticks and a space, or Enter, start a code block.

Press **Tab** in a list to move an item in, and **Shift+Tab** to move it back out.

To break a line without starting a new paragraph, press **Shift+Enter**.

When you copy text from AgentEd, it reaches other programs as markdown too: pasted where only plain text is accepted, a heading, a list or a bold word keeps its marks.

Some programs take the formatted text instead and show it wrong, or show its HTML tags. For those, press **Ctrl+Shift+C** or choose **Edit → Copy as Markdown**: it copies the markdown alone. With text selected it copies the selection; with nothing selected it copies the whole document, its metadata included. **Edit → Copy** does what **Ctrl+C** does.

## The Insert menu

The menu at the top left has an **Insert** section for things that are not plain text:

- **Table**: a table with the number of rows and columns you choose. Press **Tab** to move to the next cell. The **Table** section of the menu adds and removes rows and columns.
- **Image**: an image from your computer. See Images below.
- **Link**: a link to a web page or another file. **Ctrl+K** does the same. To follow a link, hold **Ctrl** and click it: a link to a web page opens in your browser, and a link to another markdown file, such as `docs/setup.md`, opens that file in AgentEd, after asking about unsaved changes. Hold **Ctrl** and **Shift** and click to open the markdown file in a window of its own instead, leaving the document you are in as it is; in the web version it opens in the same tab. A link to a picture, a PDF or another file of a kind AgentEd hands to your system (txt, png, jpg, jpeg, gif, webp, pdf, json, yaml, yml) opens in the application your system uses for it, once AgentEd has found the file. A link to a heading, a folder or a file of any other kind is not followed; AgentEd says why.
- **Code Block**: a block for code. Choose its language from the label at its corner, and copy its content with its **Copy** button.
- **Checklist**: a list of items with boxes you can tick.
- **Footnote**: a numbered reference in the text, with its note at the end of the document. Point at the reference to read the note.
- **Horizontal Rule**: a line across the page, to separate parts of a document.
- **Metadata**: a block of fields at the top of the document. See Metadata above.
- **Emoji**: a palette of emoji to insert.

## Links to other files

A link to another file is written from the folder of the document it is in: `other.md` is a file beside the document, `notes/other.md` a file in the folder `notes` beside it, and `../other.md` a file in the folder one level up, since two dots mean the folder above. A link that starts with `/` is neither followed nor checked, since AgentEd does not know the folder it starts from; write it from the folder of the document instead.

A web address needs `https://` in front. Written without it, such as `www.example.com`, it is read as a file beside the document and leads nowhere; AgentEd says so under the link, and how to write it.

## Images

Paste an image, drag it onto the document, or choose **Insert → Image**.

Although Markdown files prepared strictly for text LLMs rarely require images, visual assets are indispensable for standard software documentation, project overviews, and architecture graphs. Organizing them cleanly in an `assets` subfolder ensures standard repo hygiene: documents stay self-contained for human readers, while keeping image binaries isolated from text prompts.

AgentEd saves referenced images into a local `assets` folder beside your file. The first time, if there is no `assets` folder yet, it asks before creating one, and the folder and its images are written when you save the document. Remember to include this folder when sharing or versioning the document.

Select an image to resize it by dragging a corner, or choose **Image description** on the toolbar or **Edit → Image description** to manage alternative text.

## Finding and replacing

Press **Ctrl+F** to find text in the document, and **Ctrl+H** to find and replace it. **F3** goes to the next match and **Shift+F3** to the previous one. The search panel can match case, match whole words only, or use a regular expression.

## The files panel

Open and close the files panel with the button in the header, or with **Ctrl+Shift+E**. It lists the markdown files beside the document and in the folders under it, up to ten levels down, showing only the folders that hold one, and every `assets` folder with the files in it. If the document uses images, its `assets` folder is open in the list; a document alone in its folder shows **No related files or folders**. Click a file to open it: the list stays. Files that your system leaves in a folder, such as `.DS_Store` or `Thumbs.db`, files whose names start with a dot, and folders such as `node_modules`, `target` and `AppData` or whose names start with a dot, are not listed. In a very large folder the panel stops after 2000 folders or 2 seconds, whichever comes first, and says so under the list.

The panel opens by itself for a document that uses images from an `assets` folder beside it. Once you open it with its button, it stays open for every saved document you open, and is open again the next time you start AgentEd, until you close it with its button.

Drag the edge of the panel on the side of the document to make it wider, or move the edge with the arrow keys once it has the focus; double click it to bring the panel back to its least width. AgentEd remembers the width. In a small window the panel cannot be made wider.

**Check links in this folder**, under the name of the folder, reads every markdown file in the list and shows the links that point to a file that is not there, file by file, with **Stop** while it runs and **Check again** and **Clear** after. Click a link in the report to open its file at that link. The links AgentEd could not answer for stand apart under **Could not be checked**, with their count on a line of their own; when no file holds a link to another file, the report says **No links to check**. It repairs nothing and changes no file, web addresses are never looked at, and a file larger than 512 KB is not checked. The report goes when the panel is closed or shows another folder.

**Show links**, beside it, shows under the list of files, for the open document, **Links to**, the files it links to, and **Linked from**, the files of the folder that link to it; click one to open it. **Linked from** is what the last check of the folder found, and **Show links** runs that check when none has run.

In the web version, the panel shows the `assets` folder of the document alone, once you have given AgentEd access to the folder, and opens only by itself. Folders whose names start with a dot are hidden there; a line at the bottom of the panel says how many, and **Show** lists them until you choose **Hide**. The check of the links of a folder, and **Show links**, are in the desktop application only.

## Appearance

Click the theme icon (half-filled circle) on the right of the header to open **Appearance**. Choose a light or dark mode, or Auto to follow your system, and a colour palette.

## Spell check

Spell check is off at first. Turn it on with **Edit → Spell check**.

## More than one document

A document you open from your file manager gets a window of its own, with its own history of changes. **File → Open** opens a document in the window you are in, after asking about any unsaved changes.

AgentEd opens at the size you left its window, and maximized if it was; where the window stands is left to your system.

## When a file changes outside AgentEd

If another program changes a file while you have it open, AgentEd notices when you save and asks what to do: reload the file from disk, overwrite it with your version, or save your version somewhere else. **Cancel** writes nothing and leaves your changes in the editor, still unsaved. It never overwrites a changed file without asking.

## Printing and exporting to PDF

**File, Export to PDF** saves the document as a PDF file. Choose where to save it, and AgentEd writes the file; no print window opens. The page size follows your system, A4 or Letter.

**File, Print** (**Ctrl+P**) opens the print window of your system, to print on paper or to save a PDF from there.

Both print the document alone, in dark text on white, with its metadata shown. Pages may break in other places than you see on screen.

On Windows, the print window adds the date, the title and the address of the page at the top and bottom of each page. To leave them out, untick **Headers and footers** under **More settings** in that window. Export to PDF never adds them.

## How AgentEd writes your file

AgentEd writes ordinary markdown. When you save, it may write some parts of a file in its own standard form, even where you changed nothing, such as the indentation of a list. What it writes is standard CommonMark and GitHub Flavored Markdown.
