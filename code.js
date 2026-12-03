/**
 * Figma Translations Sync — plugin sandbox.
 *
 * Reads the strings variable collection of the open file (one mode per language) and hands it to
 * the UI. The UI reads the app repositories on GitHub and builds ready-to-copy translation files
 * for each platform (iOS Localizable.strings, Android strings.xml, Web JSON), then opens a pull
 * request or downloads a ZIP.
 *
 * The plugin only reads the document. The GitHub token is kept in figma.clientStorage on this
 * computer only; it is never written into the document.
 */

/** Preferred collection name. Without it, the local collection with the most text variables. */
const DEFAULT_COLLECTION = 'Strings';
const FORMAT_VERSION = 2;
const STORAGE_TOKEN = 'githubToken';
const STORAGE_REPOSITORY = 'githubRepository';
const MAX_ALIAS_DEPTH = 10;

figma.showUI(__html__, { width: 440, height: 600, themeColors: true });

function compareNames(a, b) {
  if (a.name < b.name) {
    return -1;
  }
  return a.name > b.name ? 1 : 0;
}

function asText(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * Returns the string value of a variable in a mode, following aliases. An alias into another
 * collection uses the mode with the same name there, or that collection's default mode.
 */
async function resolveString(variable, modeId, modeName, depth) {
  const value = variable.valuesByMode[modeId];
  if (typeof value === 'string') {
    return value;
  }
  if (value && value.type === 'VARIABLE_ALIAS' && depth < MAX_ALIAS_DEPTH) {
    const target = await figma.variables.getVariableByIdAsync(value.id);
    if (!target) {
      return '';
    }
    const collection = await figma.variables.getVariableCollectionByIdAsync(
      target.variableCollectionId,
    );
    if (!collection) {
      return '';
    }
    const sameName = collection.modes.find(function (mode) {
      return mode.name === modeName;
    });
    const targetModeId = sameName ? sameName.modeId : collection.defaultModeId;
    return resolveString(target, targetModeId, modeName, depth + 1);
  }
  return '';
}

/**
 * The strings collection: the local one named "Strings", else the local collection with the most
 * text variables (for example "Web Strings").
 */
async function findCollection() {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const named = collections.find(function (collection) {
    return collection.name === DEFAULT_COLLECTION;
  });
  if (named) {
    return named;
  }
  let best = null;
  let bestCount = 0;
  for (const collection of collections) {
    let count = 0;
    for (const id of collection.variableIds) {
      const variable = await figma.variables.getVariableByIdAsync(id);
      if (variable && variable.resolvedType === 'STRING') {
        count += 1;
      }
    }
    if (count > bestCount) {
      best = collection;
      bestCount = count;
    }
  }
  return best;
}

async function buildExport() {
  const collection = await findCollection();
  if (!collection) {
    throw new Error(
      'This file has no local variable collection with text variables. Open the design file ' +
        'that holds the strings and run the plugin again.',
    );
  }

  const variables = [];
  const skipped = [];
  for (const id of collection.variableIds) {
    const variable = await figma.variables.getVariableByIdAsync(id);
    if (!variable) {
      continue;
    }
    if (variable.resolvedType !== 'STRING') {
      skipped.push(variable.name);
      continue;
    }
    const values = {};
    for (const mode of collection.modes) {
      values[mode.name] = await resolveString(variable, mode.modeId, mode.name, 0);
    }
    // Code syntax (Dev Mode) can hold the key of each platform: WEB, ANDROID, iOS.
    const codeSyntax = {};
    for (const platform of ['WEB', 'ANDROID', 'iOS']) {
      const key = asText(variable.codeSyntax && variable.codeSyntax[platform]).trim();
      if (key) {
        codeSyntax[platform] = key;
      }
    }
    variables.push({ id: variable.id, name: variable.name, values: values, codeSyntax: codeSyntax });
  }
  variables.sort(compareNames);

  return {
    data: {
      formatVersion: FORMAT_VERSION,
      source: { fileName: figma.root.name, collection: collection.name },
      modes: collection.modes.map(function (mode) {
        return mode.name;
      }),
      variables: variables,
    },
    skipped: skipped,
  };
}

async function sendSettings() {
  const token = await figma.clientStorage.getAsync(STORAGE_TOKEN);
  const repository = await figma.clientStorage.getAsync(STORAGE_REPOSITORY);
  figma.ui.postMessage({
    type: 'settings',
    token: asText(token),
    repository: asText(repository),
    fileName: figma.root.name,
  });
}

figma.ui.onmessage = async function (message) {
  try {
    if (message.type === 'export') {
      const result = await buildExport();
      figma.ui.postMessage({
        type: 'export-result',
        purpose: message.purpose,
        data: result.data,
        skipped: result.skipped,
      });
    } else if (message.type === 'save-settings') {
      await figma.clientStorage.setAsync(STORAGE_TOKEN, String(message.token || ''));
      await figma.clientStorage.setAsync(STORAGE_REPOSITORY, String(message.repository || ''));
    } else if (message.type === 'forget-token') {
      await figma.clientStorage.deleteAsync(STORAGE_TOKEN);
      await sendSettings();
    } else if (message.type === 'notify') {
      figma.notify(String(message.text), { error: message.error === true });
    } else if (message.type === 'close') {
      figma.closePlugin();
    }
  } catch (error) {
    figma.ui.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};

sendSettings();
