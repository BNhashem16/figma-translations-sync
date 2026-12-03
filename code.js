/**
 * Figma Translations Sync — plugin sandbox. Works in any Figma design file.
 *
 * Reads the strings variable collection of the file (one mode per language) and splits it by the
 * sections of one page: each top-level section gets the strings bound to the text layers inside
 * it. The UI turns that into one JSON file per section and opens a pull request on GitHub or
 * downloads a ZIP. The GitHub token is kept in figma.clientStorage on this computer only; it is
 * never written into the document.
 */

/** Preferred collection name. Without it, the local collection with the most text variables. */
const DEFAULT_COLLECTION = 'Strings';
/** Page preselected the first time the plugin runs on a file, if the file has one. */
const DEFAULT_PAGE = 'production';
const FORMAT_VERSION = 1;
const STORAGE_TOKEN = 'githubToken';
/** Last repository used in any file: the starting value in a file that has none saved yet. */
const STORAGE_REPOSITORY = 'githubRepository';
/**
 * The repository, the project and the page are remembered per Figma file, because each product
 * has its own file and may sync to its own repository.
 */
const STORAGE_REPOSITORY_PREFIX = 'repository:';
const STORAGE_PROJECT_PREFIX = 'project:';
const STORAGE_PAGE_PREFIX = 'page:';
const MAX_ALIAS_DEPTH = 10;

figma.showUI(__html__, { width: 420, height: 660, themeColors: true });

/** Project folder name from the file name: "Mazaady App" becomes "mazaady-app". */
function projectFromFileName(name) {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return /^[a-z]/.test(slug) ? slug : 'project' + (slug ? '-' + slug : '');
}

function text(value) {
  return typeof value === 'string' ? value : '';
}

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

/** The page to preselect: the one saved for this file, else "production", else the current one. */
function pickPage(savedId) {
  const pages = figma.root.children;
  const saved = pages.find(function (page) {
    return page.id === savedId;
  });
  if (saved) {
    return saved.id;
  }
  const preferred = pages.find(function (page) {
    return page.name.trim().toLowerCase() === DEFAULT_PAGE;
  });
  return preferred ? preferred.id : figma.currentPage.id;
}

/**
 * Splits the page by its top-level sections. Each section lists the ids of the collection's
 * variables bound to text layers inside it, including layers inside instances.
 */
async function readSections(page, variableIds) {
  await page.loadAsync();
  const sections = [];
  for (const node of page.children) {
    if (node.type !== 'SECTION') {
      continue;
    }
    const ids = new Set();
    for (const text of node.findAllWithCriteria({ types: ['TEXT'] })) {
      const bound = text.boundVariables && text.boundVariables.characters;
      if (bound && variableIds.has(bound.id)) {
        ids.add(bound.id);
      }
    }
    sections.push({ id: node.id, name: node.name, variableIds: Array.from(ids) });
  }
  return sections;
}

async function buildExport(pageId) {
  const collection = await findCollection();
  if (!collection) {
    throw new Error(
      'This file has no local variable collection with text variables. Open the design file ' +
        'that holds the strings and run the plugin again.',
    );
  }
  const page = pageId ? await figma.getNodeByIdAsync(pageId) : null;
  if (!page || page.type !== 'PAGE') {
    throw new Error('Pick a page first.');
  }

  const variables = [];
  const skipped = [];
  const nameById = new Map();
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
    nameById.set(variable.id, variable.name);
  }
  variables.sort(compareNames);

  const sections = await readSections(page, new Set(nameById.keys()));
  if (sections.length === 0) {
    throw new Error(
      'The page "' +
        page.name +
        '" has no sections. Group its screens into sections, or pick another page.',
    );
  }

  return {
    data: {
      $comment:
        'Exported from Figma by the Figma Translations Sync plugin. Do not edit by hand: change the text in Figma and sync again.',
      formatVersion: FORMAT_VERSION,
      source: { fileName: figma.root.name, collection: collection.name, page: page.name },
      modes: collection.modes.map(function (mode) {
        return mode.name;
      }),
      variables: variables,
    },
    sections: sections.map(function (section) {
      return {
        id: section.id,
        name: section.name,
        names: section.variableIds
          .map(function (id) {
            return nameById.get(id);
          })
          .sort(),
      };
    }),
    skipped: skipped,
  };
}

async function sendSettings() {
  const token = await figma.clientStorage.getAsync(STORAGE_TOKEN);
  const fileRepository = await figma.clientStorage.getAsync(
    STORAGE_REPOSITORY_PREFIX + figma.root.name,
  );
  const lastRepository = await figma.clientStorage.getAsync(STORAGE_REPOSITORY);
  const project = await figma.clientStorage.getAsync(STORAGE_PROJECT_PREFIX + figma.root.name);
  const savedPage = await figma.clientStorage.getAsync(STORAGE_PAGE_PREFIX + figma.root.name);
  figma.ui.postMessage({
    type: 'settings',
    token: text(token),
    repository: text(fileRepository) || text(lastRepository),
    project: text(project) || projectFromFileName(figma.root.name),
    fileName: figma.root.name,
    pages: figma.root.children.map(function (page) {
      return { id: page.id, name: page.name };
    }),
    page: pickPage(savedPage),
  });
}

figma.ui.onmessage = async function (message) {
  try {
    if (message.type === 'export') {
      const pageId = String(message.page || '');
      const result = await buildExport(pageId);
      await figma.clientStorage.setAsync(STORAGE_PAGE_PREFIX + figma.root.name, pageId);
      figma.ui.postMessage({
        type: 'export-result',
        purpose: message.purpose,
        data: result.data,
        sections: result.sections,
        skipped: result.skipped,
      });
    } else if (message.type === 'save-settings') {
      await figma.clientStorage.setAsync(STORAGE_TOKEN, String(message.token || ''));
      const repository = String(message.repository || '');
      await figma.clientStorage.setAsync(STORAGE_REPOSITORY, repository);
      await figma.clientStorage.setAsync(STORAGE_REPOSITORY_PREFIX + figma.root.name, repository);
      await figma.clientStorage.setAsync(
        STORAGE_PROJECT_PREFIX + figma.root.name,
        String(message.project || ''),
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
