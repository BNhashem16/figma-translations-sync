'use strict';

/**
 * Runs the plugin window script (ui.html) against a fake GitHub API: finding the platforms of a
 * Figma file, reading the app files, and opening the pull request.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'ui.html'), 'utf8');
const scripts = Array.from(html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)).map(function (m) {
  return m[1];
});

const CONFIG = {
  platforms: {
    ios: {
      label: 'iOS',
      figmaFile: 'Shop App',
      repository: 'acme/shop_ios',
      branch: 'dev',
      nameIsKey: true,
      files: { en: 'App/en.lproj/Localizable.strings', ar: 'App/ar.lproj/Localizable.strings' },
    },
    web: {
      label: 'Web',
      figmaFile: 'Shop web',
      repository: 'acme/shop_web',
      branch: 'dev',
      files: { en: 'messages/en.json', ar: 'messages/ar.json' },
    },
  },
};

function fakeGitHub(files) {
  const calls = [];
  const state = { trees: [], commits: [], refs: [], pulls: [] };
  async function fetch(url, options) {
    const method = options.method;
    const route = decodeURIComponent(url.replace('https://api.github.com', ''));
    calls.push(method + ' ' + route);
    function reply(status, body) {
      return {
        ok: status < 300,
        status: status,
        statusText: String(status),
        json: async function () {
          return body;
        },
        text: async function () {
          return typeof body === 'string' ? body : JSON.stringify(body);
        },
      };
    }
    const body = options.body ? JSON.parse(options.body) : null;
    if (method === 'GET' && route === '/repos/acme/translations') {
      return reply(200, { default_branch: 'main' });
    }
    if (method === 'GET' && route === '/repos/acme/translations/contents/projects?ref=main') {
      return reply(200, [{ type: 'dir', name: 'other' }, { type: 'dir', name: 'shop' }]);
    }
    const contents = /^\/repos\/(acme\/[\w.-]+)\/contents\/(.+)\?ref=(.+)$/.exec(route);
    if (method === 'GET' && contents) {
      const key = contents[1] + ':' + contents[3] + ':' + contents[2];
      return key in files ? reply(200, files[key]) : reply(404, { message: 'Not Found' });
    }
    if (route === '/repos/acme/translations/git/ref/heads/main') {
      return reply(200, { object: { sha: 'main-sha' } });
    }
    if (method === 'GET' && route.startsWith('/repos/acme/translations/git/commits/')) {
      return reply(200, { tree: { sha: 'tree-of-' + route.split('/').pop() } });
    }
    if (route === '/repos/acme/translations/git/trees') {
      state.trees.push(body);
      return reply(201, { sha: 'tree-' + state.trees.length });
    }
    if (route === '/repos/acme/translations/git/commits') {
      state.commits.push(body);
      return reply(201, { sha: 'commit-' + state.commits.length });
    }
    if (route === '/repos/acme/translations/git/refs') {
      state.refs.push(body);
      return reply(201, {});
    }
    if (route === '/repos/acme/translations/pulls') {
      state.pulls.push(body);
      return reply(201, { html_url: 'https://github.com/acme/translations/pull/7', number: 7 });
    }
    return reply(500, { message: 'unexpected ' + method + ' ' + route });
  }
  return { fetch: fetch, calls: calls, state: state };
}

/** Loads ui.html into a sandbox with a minimal DOM. Returns the sandbox and the log lines. */
function loadWindow(github) {
  const lines = [];
  const elements = {};
  function element() {
    return {
      value: '',
      textContent: '',
      className: '',
      disabled: false,
      scrollTop: 0,
      scrollHeight: 0,
      children: [],
      appendChild: function (child) {
        if (this === elements.log) {
          lines.push(child.textContent || (child.children[0] && child.children[0].textContent));
        } else {
          this.children.push(child);
        }
      },
      click: function () {},
      remove: function () {},
    };
  }
  for (const id of ['repository', 'token', 'sync', 'download', 'forget', 'log']) {
    elements[id] = element();
  }
  const sandbox = {
    document: {
      getElementById: function (id) {
        return elements[id];
      },
      createElement: element,
      body: element(),
    },
    parent: { postMessage: function () {} },
    fetch: github.fetch,
    TextEncoder: TextEncoder,
    Blob: Blob,
    URL: {
      createObjectURL: function () {
        return 'blob:x';
      },
    },
  };
  vm.createContext(sandbox);
  for (const script of scripts) {
    vm.runInContext(script, sandbox);
  }
  elements.repository.value = 'acme/translations';
  elements.token.value = 'token';
  return { sandbox: sandbox, lines: lines };
}

function figmaExport(fileName, variables) {
  return {
    formatVersion: 2,
    source: { fileName: fileName, collection: 'Strings' },
    modes: ['en', 'ar'],
    variables: variables.map(function (variable) {
      return Object.assign({ codeSyntax: {} }, variable);
    }),
  };
}

const APP_FILES = {
  'acme/translations:main:projects/shop/platforms.json': JSON.stringify(CONFIG),
  'acme/shop_ios:dev:App/en.lproj/Localizable.strings': '"login" = "Log in";\n',
  'acme/shop_ios:dev:App/ar.lproj/Localizable.strings': '"login" = "دخول";\n',
  'acme/shop_web:dev:messages/en.json': '{\n  "auth": {\n    "login": "Log in"\n  }\n}\n',
  'acme/shop_web:dev:messages/ar.json': '{\n  "auth": {\n    "login": "دخول"\n  }\n}\n',
};

test('flow: opens one pull request with ready files, keys and a report', async function () {
  const github = fakeGitHub(APP_FILES);
  const window = loadWindow(github);
  await window.sandbox.openPullRequest(
    figmaExport('shop-app', [{ name: 'login', values: { en: 'Log in', ar: 'تسجيل الدخول' } }]),
    [],
  );
  const state = github.state;
  assert.equal(state.commits.length, 2, 'a baseline commit, then the Figma commit');
  assert.deepEqual(
    state.trees[0].tree.map(function (entry) {
      return [entry.path, entry.content];
    }),
    [['projects/shop/ready/ios/App/ar.lproj/Localizable.strings', '"login" = "دخول";\n']],
  );
  const after = Object.fromEntries(
    state.trees[1].tree.map(function (entry) {
      return [entry.path, entry.content];
    }),
  );
  assert.equal(
    after['projects/shop/ready/ios/App/ar.lproj/Localizable.strings'],
    '"login" = "تسجيل الدخول";\n',
  );
  assert.ok('projects/shop/keys/ios.json' in after);
  assert.match(after['projects/shop/reports/ios.md'], /# iOS translations from Figma/);
  assert.equal(state.commits[1].parents[0], 'commit-1');
  assert.match(state.refs[0].ref, /^refs\/heads\/figma-sync\/shop\/ios-\d{8}-\d{6}$/);
  const pull = state.pulls[0];
  assert.equal(pull.base, 'main');
  assert.match(pull.title, /^iOS translations from Figma "shop-app" \(/);
  assert.match(pull.body, /\| iOS \| `acme\/shop_ios` \(`dev`\) \| 1 \| 1 \| 0 \| 0 \| 0 \|/);
  assert.match(
    pull.body,
    /What changed in the app files:\*\* https:\/\/github.com\/acme\/translations\/commit\/commit-2/,
  );
  assert.match(pull.body, /cp -R <path-to-this-repository>\/projects\/shop\/ready\/ios\/\. \./);
  assert.ok(
    !github.calls.some(function (call) {
      return call.includes('shop_web');
    }),
    'the web app is not read for the app file',
  );
});

test('flow: says so and opens nothing when the apps already have the text', async function () {
  const github = fakeGitHub(
    Object.assign({}, APP_FILES, {
      'acme/translations:main:projects/shop/keys/web.json':
        JSON.stringify(
          {
            $comment:
              'Figma string name -> Web keys. The Figma Translations Sync plugin adds matches it finds by English text. Edit a line to fix a match, or add one to give a Figma string a key.',
            keys: { 'web/0001': ['auth.login'] },
          },
          null,
          2,
        ) + '\n',
    }),
  );
  const window = loadWindow(github);
  await window.sandbox.openPullRequest(
    figmaExport('Shop web', [{ name: 'web/0001', values: { en: 'Log in', ar: 'دخول' } }]),
    [],
  );
  assert.equal(github.state.pulls.length, 0);
  assert.match(window.lines.join('\n'), /No changes/);
});

test('flow: explains a missing app file and an unknown Figma file', async function () {
  const missing = Object.assign({}, APP_FILES);
  delete missing['acme/shop_web:dev:messages/ar.json'];
  const window = loadWindow(fakeGitHub(missing));
  await assert.rejects(
    window.sandbox.openPullRequest(figmaExport('Shop web', []), []),
    /Cannot read messages\/ar\.json from acme\/shop_web on dev\. .*Contents: read-only/,
  );
  await assert.rejects(
    window.sandbox.openPullRequest(figmaExport('Other file', []), []),
    /No platform in acme\/translations uses the Figma file "Other file"\. .*shop: iOS ← "Shop App"/,
  );
});

test('flow: an empty or broken platforms.json in another project does not block this one', async function () {
  for (const broken of ['\n', '{ "platforms": ', '[]', '{ "platforms": { "ios": { "figmaFile": "X" } } }']) {
    const files = Object.assign({}, APP_FILES, {
      'acme/translations:main:projects/other/platforms.json': broken,
    });
    const github = fakeGitHub(files);
    const window = loadWindow(github);
    await window.sandbox.openPullRequest(
      figmaExport('shop-app', [{ name: 'login', values: { en: 'Log in', ar: 'تسجيل الدخول' } }]),
      [],
    );
    assert.equal(github.state.pulls.length, 1, 'shop still syncs when other is ' + JSON.stringify(broken));
  }
});

test('flow: names the broken platforms.json when no project uses the Figma file', async function () {
  const files = Object.assign({}, APP_FILES, {
    'acme/translations:main:projects/other/platforms.json': '{ "platforms": ',
  });
  const window = loadWindow(fakeGitHub(files));
  await assert.rejects(
    window.sandbox.openPullRequest(figmaExport('Other file', []), []),
    /No platform in acme\/translations uses the Figma file "Other file"\..*Fix these files too: projects\/other\/platforms\.json is not valid JSON\./,
  );
});

test('flow: without "repository", reads and writes the app files kept in ready/', async function () {
  const config = {
    platforms: {
      android: {
        label: 'Android',
        figmaFile: 'Shop App',
        files: { en: 'res/values/strings.xml', ar: 'res/values-ar/strings.xml' },
      },
    },
  };
  const github = fakeGitHub({
    'acme/translations:main:projects/shop/platforms.json': JSON.stringify(config),
    'acme/translations:main:projects/shop/ready/android/res/values/strings.xml':
      '<resources>\n    <string name="login">Log in</string>\n    <string name="other">Other</string>\n</resources>\n',
    'acme/translations:main:projects/shop/keys/android.json': JSON.stringify({ keys: { login: ['login'] } }),
  });
  const window = loadWindow(github);
  await window.sandbox.openPullRequest(
    figmaExport('Shop App', [{ name: 'login', values: { en: 'Sign in', ar: 'دخول' } }]),
    [],
  );
  assert.ok(
    !github.calls.some(function (call) {
      return !call.includes('/repos/acme/translations');
    }),
    'only the translations repository is used',
  );
  assert.equal(github.state.commits.length, 1, 'no baseline commit');
  const after = Object.fromEntries(
    github.state.trees[0].tree.map(function (entry) {
      return [entry.path, entry.content];
    }),
  );
  assert.equal(
    after['projects/shop/ready/android/res/values/strings.xml'],
    '<resources>\n    <string name="login">Sign in</string>\n    <string name="other">Other</string>\n</resources>\n',
  );
  assert.match(after['projects/shop/ready/android/res/values-ar/strings.xml'], /<string name="login">دخول<\/string>/);
  assert.match(github.state.pulls[0].body, /\| Android \| kept here \|/);
  assert.match(window.lines.join('\n'), /starting empty: projects\/shop\/ready\/android\/res\/values-ar\/strings.xml/);
});

test('flow: opens one pull request per platform', async function () {
  const config = {
    platforms: {
      ios: { label: 'iOS', figmaFile: 'Shop App', nameIsKey: true, files: { en: 'en.lproj/Localizable.strings' } },
      android: { label: 'Android', figmaFile: 'Shop App', files: { en: 'values/strings.xml' } },
    },
  };
  const github = fakeGitHub({
    'acme/translations:main:projects/shop/platforms.json': JSON.stringify(config),
    'acme/translations:main:projects/shop/ready/ios/en.lproj/Localizable.strings': '"login" = "Log in";\n',
    'acme/translations:main:projects/shop/ready/android/values/strings.xml':
      '<resources>\n    <string name="login">Log in</string>\n</resources>\n',
  });
  const window = loadWindow(github);
  await window.sandbox.openPullRequest(
    figmaExport('Shop App', [{ name: 'login', values: { en: 'Sign in', ar: 'دخول' } }]),
    [],
  );
  const pulls = github.state.pulls;
  assert.deepEqual(
    pulls.map(function (pull) {
      return pull.head.replace(/-\d{8}-\d{6}$/, '');
    }),
    ['figma-sync/shop/ios', 'figma-sync/shop/android'],
  );
  assert.match(pulls[0].title, /^iOS translations/);
  assert.match(pulls[1].title, /^Android translations/);
  assert.doesNotMatch(pulls[0].body, /Android/);
  const paths = github.state.trees.map(function (tree) {
    return tree.tree.map(function (entry) {
      return entry.path;
    });
  });
  assert.ok(paths[0].every(function (path) { return !path.includes('android'); }));
  assert.ok(paths[1].every(function (path) { return !path.includes('/ios'); }));
});
