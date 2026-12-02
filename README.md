# Figma Translations Sync

A private Figma plugin that sends the text in a Figma **variable collection** to GitHub as a pull
request, so developers get translations from Git instead of from Figma.

It reads the **Strings** collection of the open file, with one mode per language (for example
`en`, `ar`, `fr`, `tr`), writes it as `projects/<project>/figma/strings.json`, and opens a pull
request in the target repository (default: `MazaadyPortal/mazaady-translations`). That repository
holds the translations of several projects, one folder each in `projects/`, and converts the file
into Web, iOS and Android translation files.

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

1. Open the Figma file that holds the **Strings** collection (for Mazaady: **Mazaady App**).
2. Run **Plugins → Development → Mazaady Translations Sync**.
3. The first time, paste a GitHub token (see below). Change **GitHub repository** if you sync to
   a repository other than the default.
4. Set **Project** to the project's folder name in `projects/` (default: `mazaady`). The plugin
   remembers the project for each Figma file, so set it once per file. It refuses a project that
   has no folder in the repository; a developer adds new projects there first.
5. Click **Open pull request**. The plugin lists added, changed and removed strings and links to
   the new pull request. If nothing changed, it says so and opens nothing.

**Download JSON** saves the same `strings.json` without GitHub. Commit it as
`projects/<project>/figma/strings.json` in the target repository yourself.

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
- It creates a `figma-sync/<project>/<timestamp>` branch, one commit that changes
  `projects/<project>/figma/strings.json`, and a pull request. It never pushes to the default
  branch.
- It only reads the document. It doesn't change any layer or variable.

## Export format (`projects/<project>/figma/strings.json`, format version 1)

```json
{
  "$comment": "Exported from Figma by the Mazaady Translations Sync plugin. ...",
  "formatVersion": 1,
  "source": { "fileName": "Mazaady App", "collection": "Strings" },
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
| `code.js`       | Runs inside Figma: reads the variables, stores settings                    |
| `ui.html`       | Plugin window: token, repository, project, GitHub API calls, JSON download |

The collection name (`Strings`), the default repository and the default project are constants at
the top of `code.js`.
