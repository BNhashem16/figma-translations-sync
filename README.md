# Figma Translations Sync

A private Figma plugin that works in any Figma design file. It sends the text in a Figma **variable collection** to GitHub as a pull
request, so developers get translations from Git instead of from Figma.

It reads the strings collection of the open file, with one mode per language (for example
`en`, `ar`, `fr`, `tr`), and splits it by the **sections** of one page: each section gets its own
file with only the strings its screens use. It writes the files to `projects/<project>/figma/`
and opens a pull request in the GitHub repository you enter. One repository can hold the
translations of several projects, one folder each in `projects/` (Mazaady uses
`MazaadyPortal/mazaady-translations`, which also converts the files into Web, iOS and Android
translation files).

## Install (once per computer)

You need the Figma **desktop** app.

1. Get the plugin files. Either clone this repository:

   ```bash
   git clone https://github.com/BNhashem16/figma-translations-sync.git
   ```

   or click **Code → Download ZIP** on GitHub and unzip it into a folder you keep.

2. In Figma desktop, choose **Plugins → Development → Import plugin from manifest…** and pick
   `manifest.json` in that folder.

Keep `manifest.json`, `code.js` and `ui.html` in the same folder. Importing `manifest.json` on its
own fails with `ENOENT ... code.js`.

**Update:** run `git pull` in the folder, or download the ZIP again and unzip it over the same
folder. Figma reads the files on every run, so you don't need to import again.

## Use

1. Open any Figma file that holds the strings as text variables, one mode per language (for
   example **Mazaady App** or **Mazaady web**).
2. Run **Plugins → Development → Figma Translations Sync**.
3. Check **Page**. It starts on the page named `production`, then remembers your choice per file.
   Each top-level section of that page becomes one file.
4. The first time, paste a GitHub token (see below) and enter the **GitHub repository**
   (`owner/name`). The plugin remembers the repository for each Figma file; a new file starts
   with the last repository you used.
5. Check **Project**, the folder name in `projects/`. It starts as the file name in lower case
   (`Food App` becomes `food-app`) and is remembered for each Figma file. If the folder doesn't
   exist yet, the pull request creates it and says so; add any setup the repository needs for a
   new project before merging.
6. Click **Open pull request**. The plugin lists added, changed and removed strings and section
   files, and links to the new pull request. If nothing changed, it says so and opens nothing.

**Download JSON** saves the same files as `figma-translations.zip`, without GitHub. Unzip it into
`projects/<project>/figma/` in the target repository yourself.

The plugin finds the collection by itself: the local collection named `Strings`, else the one
with the most text variables (for example `Web Strings`).

## GitHub token

Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new):

- **Resource owner:** the organisation that owns the target repository (Mazaady: `MazaadyPortal`).
- **Repository access:** Only select repositories → the target repository.
- **Permissions:** Contents: Read and write. Pull requests: Read and write.
- **Expiration:** set one.

The token is stored with `figma.clientStorage` on that computer only, never in the Figma file.
**Forget** removes it.

## What the plugin can do

- Network access is limited to `https://api.github.com` (see `manifest.json`).
- It creates a `figma-sync/<project>/<timestamp>` branch, one commit that changes only the files
  in `projects/<project>/figma/`, and a pull request. Unchanged files are not uploaded. Section
  files whose section was removed or renamed are deleted. It never pushes to the default
  branch.
- It only reads the document. It doesn't change any layer or variable.

## Files written

```text
projects/<project>/figma/
  strings.json                    every string of the collection
  sections/
    01-onboarding-auth.json       strings used in the section "01 · Onboarding & Auth"
    02-home-search.json
    …
    _unsorted.json                strings no section uses
```

- A section's file name is its name in lower case, with every run of other characters replaced
  by `-`. A name with no Latin letters or digits uses the section id (`section-123-456.json`).
  Two sections with the same name get `-2`, `-3`.
- A string used in several sections is in each of their files.
- A string counts as used when a text layer in the section, or in an instance there, is bound to
  its variable.
- Renaming a section renames its file.

## Export format (format version 1)

`strings.json` and every section file have this shape. Section files add `section` and
`sectionId` to `source`.

```json
{
  "$comment": "Exported from Figma by the Figma Translations Sync plugin. ...",
  "formatVersion": 1,
  "source": { "fileName": "Mazaady App", "collection": "Strings", "page": "production" },
  "modes": ["en", "ar", "fr", "tr"],
  "variables": [
    {
      "id": "VariableID:1:2",
      "name": "apple_login",
      "values": {
        "en": "Login By Apple",
        "ar": "الدخول بحساب أبل",
        "fr": "…",
        "tr": "…"
      }
    }
  ]
}
```

- Variables are sorted by name, so the file only changes when the text changes.
- Aliases are resolved to their text. Non-text variables (for example booleans) are skipped and
  listed in the pull request.

## Files

| File            | Role                                                                       |
| --------------- | -------------------------------------------------------------------------- |
| `manifest.json` | Plugin definition: name, entry files, network access                       |
| `code.js`       | Runs inside Figma: reads the variables and the sections, stores settings   |
| `ui.html`       | Plugin window: builds the files, GitHub API calls, ZIP download            |

The preferred collection name (`Strings`) and the default page (`production`) are constants at the
top of `code.js`.
