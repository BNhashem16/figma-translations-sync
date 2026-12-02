/**
 * Mazaady Translations Sync — plugin sandbox.
 *
 * Reads the "Strings" variable collection (one mode per language) and hands a deterministic
 * export to the UI, which opens a pull request on GitHub or downloads the file. The GitHub token
 * is kept in figma.clientStorage on this computer only; it is never written into the document.
 */

const COLLECTION_NAME = 'Strings';
const FORMAT_VERSION = 1;
const DEFAULT_REPOSITORY = 'MazaadyPortal/mazaady-translations';
const DEFAULT_PROJECT = 'mazaady';
const STORAGE_TOKEN = 'githubToken';
const STORAGE_REPOSITORY = 'githubRepository';
/** The project is remembered per Figma file, because each product has its own file. */
const STORAGE_PROJECT_PREFIX = 'project:';
const MAX_ALIAS_DEPTH = 10;

figma.showUI(__html__, { width: 420, height: 620, themeColors: true });

function compareNames(a, b) {
  if (a.name < b.name) {
    return -1;
  }
  return a.name > b.name ? 1 : 0;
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

async function buildExport() {
  const collections = await figma.variables.getLocalVariableCollectionsAsync();
  const collection = collections.find(function (candidate) {
    return candidate.name === COLLECTION_NAME;
  });
  if (!collection) {
    throw new Error(
      'This file has no local variable collection named "' +
        COLLECTION_NAME +
        '". Open the Mazaady App design file and run the plugin again.',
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
    variables.push({ id: variable.id, name: variable.name, values: values });
  }
  variables.sort(compareNames);

  return {
    data: {
      $comment:
        'Exported from Figma by the Mazaady Translations Sync plugin. Do not edit by hand: change the text in Figma and sync again.',
      formatVersion: FORMAT_VERSION,
      source: { fileName: figma.root.name, collection: COLLECTION_NAME },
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
  const project = await figma.clientStorage.getAsync(STORAGE_PROJECT_PREFIX + figma.root.name);
  figma.ui.postMessage({
    type: 'settings',
    token: typeof token === 'string' ? token : '',
    repository: typeof repository === 'string' && repository ? repository : DEFAULT_REPOSITORY,
    project: typeof project === 'string' && project ? project : DEFAULT_PROJECT,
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
      await figma.clientStorage.setAsync(
        STORAGE_REPOSITORY,
        String(message.repository || DEFAULT_REPOSITORY),
      );
      await figma.clientStorage.setAsync(
        STORAGE_PROJECT_PREFIX + figma.root.name,
        String(message.project || DEFAULT_PROJECT),
      );
      figma.ui.postMessage({ type: 'settings-saved' });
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
