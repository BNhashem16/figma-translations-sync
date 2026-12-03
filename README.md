# Figma Translations Sync

A private Figma plugin that turns the text variables of a Figma file into the translation files
of each app, in that app's own format, and opens one pull request per platform with them **ready to copy**:

| Platform | File it writes                                   | Example (Mazaady)                                  |
| -------- | ------------------------------------------------ | -------------------------------------------------- |
| iOS      | `Localizable.strings`, one per `<lang>.lproj`    | `Mazady/Localization/ar.lproj/Localizable.strings` |
| Android  | `strings.xml`, one per `values-<lang>`           | `app/src/main/res/values-ar/strings.xml`           |
| Web      | nested JSON, one per language (next-intl, i18n…) | `src/assets/messages/ar.json`                      |

Each Figma file feeds the platforms it designs. For Mazaady, **Mazaady App** feeds iOS and Android,
and **Mazaady web** feeds Web.

## How it works

1. The plugin reads the strings collection of the open file (the one named `Strings`, else the
   one with the most text variables), with one mode per language: `en`, `ar`, `fr`, `tr`.
2. It finds which platforms use this Figma file in the translations repository:
   `projects/<project>/platforms.json` (see [Configuration](#configuration)).
3. For each platform it reads the app's translation files from `projects/<project>/ready/<platform>/`
   in the translations repository. The token needs no access to the app repositories. (Optional:
   set `repository` and `branch` on a platform to read the files from the app repository instead.)
4. It connects each Figma string to the app's keys (see [Keys](#keys)), and writes the Figma text
   into those keys. Everything else in the file stays byte for byte: order, comments, other keys,
   formatting.
5. It opens one pull request per platform in the translations repository (Mazaady App: one for
   iOS and one for Android), each with:
   - `projects/<project>/ready/<platform>/<path in the app>`: the changed app files. Copy them
     over the same path in the app repository.
   - `projects/<project>/reports/<platform>.md`: every value changed, every key skipped, and every
     Figma string that has no key yet.
   - `projects/<project>/keys/<platform>.json`: the key matches, kept for the next sync.

**Files changed** in each pull request shows only the real changes. A platform with no changes gets
no pull request.

**Download ZIP** builds the same files without opening a pull request.

### What it never does

- It never changes a value that has placeholders (`%@`, `%1$s`, `%d`, `{name}`, ICU plurals).
  Figma holds sample text there ("120 views"), so these keys are listed as skipped.
- It never changes Android strings that are `translatable="false"`, have markup (`<b>`), or point
  to another resource. Plurals, string arrays and `.stringsdict` are not touched.
- A difference only in capitals, spaces or quote style (`'` and `’`) is not a change, so design
  typos like "my Gifts" don't overwrite "My Gifts".
- It never touches the app repositories, and never writes to the Figma file.

## Keys

Developers need the app's key, and most Figma strings don't carry one. The plugin finds the keys
of a Figma string in this order; the first that applies wins:

1. **Code syntax** of the variable in Figma (Dev Mode): `iOS`, `ANDROID` or `WEB`. Several keys
   can be separated with commas.
2. **The variable name**, when the platform has `"nameIsKey": true` and the app has that key. For
   Mazaady this is iOS: the App variables are named after the iOS keys (`apple_login`).
3. **`keys/<platform>.json`** in the translations repository.
4. **The English text**: the app keys whose English value is the same text (ignoring capitals and
   spaces). The plugin saves these matches in `keys/<platform>.json`, so they still work after
   the English text changes in Figma.

A key that a stronger rule already took is left out of weaker matches.

Figma strings with no key are listed in the report under **Strings without a key** (for Mazaady:
the `pending/…` strings and most `web/0001…` strings). To connect one, add a line to
`keys/<platform>.json` in the translations repository, or set its code syntax in Figma:

```json
{
  "keys": {
    "web/0003": ["register.inviteCode"]
  }
}
```

If the app doesn't have that key yet, the next sync adds it at the end of each language file,
under an `Added from Figma` comment.

## Configuration

`projects/<project>/platforms.json` in the translations repository:

```json
{
  "platforms": {
    "ios": {
      "label": "iOS",
      "figmaFile": "Mazaady App",
      "referenceLanguage": "en",
      "nameIsKey": true,
      "files": {
        "en": "Mazady/Localization/en.lproj/Localizable.strings",
        "ar": "Mazady/Localization/ar.lproj/Localizable.strings"
      }
    }
  }
}
```

| Field               | Meaning                                                                       |
| ------------------- | ----------------------------------------------------------------------------- |
| `figmaFile`         | Name of the Figma file that feeds this platform (capitals and spaces ignored) |
| `repository`        | Optional. App repository to read the files from, instead of `ready/`          |
| `branch`            | Branch of `repository`. Needed only with `repository`                         |
| `files`             | Language (Figma mode name) → path in the app repository                       |
| `referenceLanguage` | Language used to match by text. Default `en`                                  |
| `nameIsKey`         | `true` when the Figma variable names are this platform's keys                 |
| `codeSyntax`        | Code syntax platform to read keys from. Default: from the file type           |

The file type sets the format: `.strings` (iOS), `.xml` (Android), `.json` (Web). Languages in
`files` that the Figma collection has no mode for are left unchanged.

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

1. Open the Figma file (for example **Mazaady App** or **Mazaady web**).
2. Run **Plugins → Development → Figma Translations Sync**.
3. The first time, enter the **Translations repository** (`MazaadyPortal/mazaady-translations`)
   and a GitHub token (see below). Both are remembered on this computer.
4. Click **Open pull request**. The window shows, for each platform, how many values change and
   how many strings have no key, then links to the pull request. If nothing changed, it says so
   and opens nothing.

For developers: open the pull request, copy the files in `ready/<platform>/` over the same paths
in the app repository (the pull request lists them, with a `cp -R` command), then merge the pull
request so the key matches are kept.

## GitHub token

Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new):

- **Resource owner:** the organisation that owns the repositories (Mazaady: `MazaadyPortal`).
- **Repository access:** Only select repositories → the translations repository (Mazaady:
  `mazaady-translations`). Add app repositories only for platforms that set `repository`.
- **Permissions:** Contents: Read and write. Pull requests: Read and write.
- **Expiration:** set one.

The token is stored with `figma.clientStorage` on that computer only, never in the Figma file.
**Forget** removes it. Network access is limited to `https://api.github.com` (see
`manifest.json`).

## Files

| File                | Role                                                                    |
| ------------------- | ----------------------------------------------------------------------- |
| `manifest.json`     | Plugin definition: name, entry files, network access                    |
| `code.js`           | Runs inside Figma: reads the variables, stores settings                 |
| `ui.html`           | Plugin window. `<script id="core">`: file formats, key matching, report |
| `test/core.test.js` | Tests of the formats and the matching rules                             |
| `test/flow.test.js` | Tests of the pull request flow against a fake GitHub                    |

Run the tests with Node 18 or later:

```bash
npm test
```
