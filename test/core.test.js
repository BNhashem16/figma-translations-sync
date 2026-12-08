'use strict';

/**
 * Tests the pure functions of ui.html (the <script id="core"> block) with Node's test runner.
 * Run: npm test
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'ui.html'), 'utf8');
const source = /<script id="core">([\s\S]*?)<\/script>/.exec(html)[1];
// Same realm as the tests, so deepStrictEqual compares arrays and objects normally.
const Core = vm.runInThisContext('(function () {' + source + '\nreturn Core;\n})()');

function figma(variables, modes) {
  return {
    source: { fileName: 'App', collection: 'Strings' },
    modes: modes || ['en', 'ar'],
    variables: variables.map(function (variable) {
      return Object.assign({ codeSyntax: {} }, variable);
    }),
  };
}

function platform(files, extra) {
  return Object.assign(
    {
      id: 'test',
      label: 'Test',
      repository: 'owner/app',
      branch: 'dev',
      referenceLanguage: 'en',
      nameIsKey: false,
      codeSyntax: '',
      files: files,
    },
    extra || {},
  );
}

function fileOf(result, language) {
  const file = result.files.find(function (item) {
    return item.language === language;
  });
  return file ? file.after : null;
}

// ------------------------------------------------------------------ iOS .strings

const IOS_EN = [
  '/*',
  ' "commented" = "Not a string";',
  ' */',
  '',
  '// Auth',
  '"login" = "Log in";',
  '"welcome" = "Welcome \\"friend\\"\\nagain";',
  '"count" = "%@ items";',
  '',
].join('\n');
const IOS_AR = ['"login" = "دخول";', '"welcome" = "أهلا";', '"count" = "%@ عنصر";', ''].join('\n');
const IOS = platform({ en: 'en.lproj/Localizable.strings', ar: 'ar.lproj/Localizable.strings' }, {
  nameIsKey: true,
});

test('strings: updates only the changed value and keeps comments and order', function () {
  const result = Core.plan(
    IOS,
    figma([{ name: 'login', values: { en: 'Log in', ar: 'تسجيل الدخول' } }]),
    { en: IOS_EN, ar: IOS_AR },
    {},
  );
  assert.equal(fileOf(result, 'en'), null, 'en is unchanged');
  assert.equal(fileOf(result, 'ar'), IOS_AR.replace('"دخول"', '"تسجيل الدخول"'));
  assert.equal(result.report.updated.length, 1);
});

test('strings: escapes quotes and line breaks, ignores block comments', function () {
  const result = Core.plan(
    IOS,
    figma([{ name: 'welcome', values: { en: 'Hi "you"\nback', ar: '' } }]),
    { en: IOS_EN, ar: IOS_AR },
    {},
  );
  assert.match(fileOf(result, 'en'), /^"welcome" = "Hi \\"you\\"\\nback";$/m);
  assert.match(fileOf(result, 'en'), /^ "commented" = "Not a string";$/m);
  const unmatched = Core.plan(
    IOS,
    figma([{ name: 'commented', values: { en: 'Changed', ar: '' } }]),
    { en: IOS_EN, ar: IOS_AR },
    {},
  );
  assert.equal(unmatched.files.length, 0);
  assert.equal(unmatched.report.unmatched.length, 1);
});

test('strings: never overwrites a value with placeholders', function () {
  const result = Core.plan(
    IOS,
    figma([{ name: 'count', values: { en: '5 items', ar: '5 عنصر' } }]),
    { en: IOS_EN, ar: IOS_AR },
    {},
  );
  assert.equal(result.files.length, 0);
  assert.deepEqual(
    result.report.skipped.map(function (item) {
      return item.reason;
    }),
    ['has placeholders', 'has placeholders'],
  );
});

test('strings: a key from code syntax that the app lacks is appended', function () {
  const result = Core.plan(
    IOS,
    figma([{ name: 'pending/new', values: { en: 'New', ar: 'جديد' }, codeSyntax: { iOS: 'new_key' } }]),
    { en: IOS_EN, ar: IOS_AR },
    {},
  );
  assert.match(fileOf(result, 'en'), /\n\/\/ Added from Figma\n"new_key" = "New";\n$/);
  assert.match(fileOf(result, 'ar'), /"new_key" = "جديد";\n$/);
});

// ------------------------------------------------------------------ Android strings.xml

const AND_EN = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<resources>',
  '    <string name="app_name" translatable="false">App</string>',
  '    <string name="login">Log in</string>',
  '    <string name="invite">Use a friend\\\'s code</string>',
  '    <string name="bold"><b>Bold</b></string>',
  '    <!-- <string name="old">Log in</string> -->',
  '    <string name="views">%1$s views</string>',
  '    <string-array name="sizes"><item>Log in</item></string-array>',
  '</resources>',
  '',
].join('\n');
const AND_AR = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<resources>',
  '    <string name="login">دخول</string>',
  '</resources>',
  '',
].join('\n');
const ANDROID = platform({ en: 'values/strings.xml', ar: 'values-ar/strings.xml' });

test('xml: matches by English text and escapes Android special characters', function () {
  const result = Core.plan(
    ANDROID,
    figma([{ name: 'whatever', values: { en: 'log in', ar: 'ادخل & "تابع" \'الآن\'\nهنا' } }]),
    { en: AND_EN, ar: AND_AR },
    {},
  );
  assert.equal(fileOf(result, 'en'), null, 'a difference in case only is not a change');
  assert.equal(
    fileOf(result, 'ar'),
    AND_AR.replace('دخول', 'ادخل &amp; \\"تابع\\" \\\'الآن\\\'\\nهنا'),
  );
  assert.deepEqual(result.keys, { whatever: ['login'] }, 'the text match is saved');
});

test('xml: ignores commented strings, string arrays and markup', function () {
  const parsed = Core.formats.xml.parse(AND_EN);
  assert.deepEqual(Array.from(parsed.entries.keys()), ['app_name', 'login', 'invite', 'bold', 'views']);
  assert.equal(parsed.entries.get('invite').value, "Use a friend's code");
  assert.equal(parsed.entries.get('bold').reason, 'has markup');
  assert.equal(parsed.entries.get('app_name').reason, 'not translatable');
});

test('xml: a name match is not used when nameIsKey is off', function () {
  const result = Core.plan(
    ANDROID,
    figma([{ name: 'login', values: { en: 'Sign in now', ar: 'سجل' } }]),
    { en: AND_EN, ar: AND_AR },
    {},
  );
  assert.equal(result.files.length, 0);
  assert.equal(result.report.unmatched.length, 1);
});

test('xml: saved keys win over text matching and survive English edits', function () {
  const result = Core.plan(
    ANDROID,
    figma([{ name: 'auth/login', values: { en: 'Sign in', ar: 'سجل الدخول' } }]),
    { en: AND_EN, ar: AND_AR },
    { 'auth/login': ['login'] },
  );
  assert.match(fileOf(result, 'en'), /<string name="login">Sign in<\/string>/);
  assert.match(fileOf(result, 'ar'), /<string name="login">سجل الدخول<\/string>/);
});

test('xml: adds a missing key before </resources> with the file indent', function () {
  const result = Core.plan(
    ANDROID,
    figma([{ name: 'x', values: { en: 'Hi', ar: 'مرحبا' }, codeSyntax: { ANDROID: 'greeting' } }]),
    { en: AND_EN, ar: AND_AR },
    {},
  );
  assert.match(
    fileOf(result, 'ar'),
    /    <!-- Added from Figma -->\n    <string name="greeting">مرحبا<\/string>\n<\/resources>\n$/,
  );
});

// ------------------------------------------------------------------ Web JSON

const WEB_EN =
  JSON.stringify({ common: { copy: 'Copy', hello: 'Hi {name}' }, home: { title: 'Home' } }, null, 2) +
  '\n';
const WEB_AR = JSON.stringify({ common: { copy: 'نسخ' } }, null, 2) + '\n';
const WEB = platform({ en: 'messages/en.json', ar: 'messages/ar.json' });

test('json: updates nested keys, adds missing ones and keeps the layout', function () {
  const result = Core.plan(
    WEB,
    figma([
      { name: 'web/0001', values: { en: 'Copy', ar: 'انسخ' } },
      { name: 'web/0002', values: { en: 'Home', ar: 'الرئيسية' } },
    ]),
    { en: WEB_EN, ar: WEB_AR },
    {},
  );
  assert.equal(fileOf(result, 'en'), null);
  assert.equal(
    fileOf(result, 'ar'),
    JSON.stringify({ common: { copy: 'انسخ' }, home: { title: 'الرئيسية' } }, null, 2) + '\n',
  );
});

test('json: values with placeholders are skipped', function () {
  const result = Core.plan(
    WEB,
    figma([{ name: 'web/0003', values: { en: 'Hi Ahmed', ar: 'مرحبا' } }]),
    { en: WEB_EN, ar: WEB_AR },
    { 'web/0003': ['common.hello'] },
  );
  assert.equal(fileOf(result, 'en'), null);
  assert.equal(result.report.skipped[0].reason, 'has placeholders');
});

test('json: reports a key that would replace text with a group', function () {
  const result = Core.plan(
    WEB,
    figma([{ name: 'n', values: { en: 'X', ar: 'س' }, codeSyntax: { WEB: 'common.copy.more' } }]),
    { en: WEB_EN, ar: WEB_AR },
    {},
  );
  assert.equal(result.report.invalid.length, 2);
  assert.match(result.report.invalid[0].reason, /"common.copy" is text/);
});

// ------------------------------------------------------------------ Matching rules

test('plan: reports text matching several keys, conflicts and missing languages', function () {
  const en = JSON.stringify({ a: 'Same', b: 'Same' }, null, 2) + '\n';
  const result = Core.plan(
    platform({ en: 'en.json', ar: 'ar.json', fr: 'fr.json' }),
    figma([
      { name: 'one', values: { en: 'Same', ar: 'أ' } },
      { name: 'two', values: { en: 'same', ar: 'ب' } },
    ]),
    { en: en, ar: '{}\n', fr: '{}\n' },
    {},
  );
  assert.deepEqual(result.report.several[0].keys, ['a', 'b']);
  assert.ok(result.report.conflicts.length >= 2, 'a and b in ar get different text');
  assert.deepEqual(result.report.missingLanguages, ['fr']);
  assert.match(fileOf(result, 'ar'), /"a": "أ"/);
});

test('plan: case, whitespace and quote style alone are not changes', function () {
  const en = '"k" = "Don\'t  stop";\n"c" = "log in";\n';
  const result = Core.plan(
    platform({ en: 'en.strings' }, { nameIsKey: true }),
    figma(
      [
        { name: 'k', values: { en: 'Don\u2019t stop ' } },
        { name: 'c', values: { en: 'Log In' } },
      ],
      ['en'],
    ),
    { en: en },
    {},
  );
  assert.equal(result.files.length, 0);
});

test('plan: a stronger match takes the key without a conflict', function () {
  const en = '"login" = "Log in";\n';
  const ar = '"login" = "دخول";\n';
  const result = Core.plan(
    platform({ en: 'en.strings', ar: 'ar.strings' }, { nameIsKey: true }),
    figma([
      { name: 'a_duplicate', values: { en: 'Log in', ar: 'ادخل' } },
      { name: 'login', values: { en: 'Log in', ar: 'تسجيل الدخول' } },
    ]),
    { en: en, ar: ar },
    {},
  );
  assert.equal(fileOf(result, 'ar'), '"login" = "تسجيل الدخول";\n');
  assert.equal(result.report.conflicts.length, 0);
  assert.deepEqual(result.keys, {}, 'the weaker text match is not saved');
});

test('json: existing keys with spaces are accepted', function () {
  const en = JSON.stringify({ wallet: { 'Top Up': 'Top Up' } }, null, 2) + '\n';
  const ar = JSON.stringify({ wallet: { 'Top Up': 'شحن' } }, null, 2) + '\n';
  const result = Core.plan(
    WEB,
    figma([{ name: 'web/0941', values: { en: 'Top up', ar: 'اشحن' } }]),
    { en: en, ar: ar },
    {},
  );
  assert.equal(result.report.invalid.length, 0);
  assert.match(fileOf(result, 'ar'), /"Top Up": "اشحن"/);
});

test('report: lists strings without a key as a Markdown table', function () {
  const result = Core.plan(
    WEB,
    figma([{ name: 'web/0009', values: { en: 'Only | here', ar: '' } }]),
    { en: WEB_EN, ar: WEB_AR },
    {},
  );
  const markdown = Core.reportMarkdown(WEB, figma([]), result, 'keys/test.json');
  assert.match(markdown, /\| web\/0009 \| Only \\\| here \|/);
});

test('modes: upper-case codes and language names are read as language codes', function () {
  const data = Core.normalizeModes(
    figma(
      [{ name: 'login', values: { AR: 'دخول', ' EN ': 'Log in', French: 'Connexion', 'Türkçe': 'Giriş' } }],
      ['AR', ' EN ', 'French', 'Türkçe'],
    ),
  );
  assert.deepEqual(Array.from(data.modes), ['ar', 'en', 'fr', 'tr']);
  assert.deepEqual(Object.assign({}, data.variables[0].values), {
    ar: 'دخول',
    en: 'Log in',
    fr: 'Connexion',
    tr: 'Giriş',
  });
  assert.deepEqual(Core.normalizeModes(data), data, 'running it twice changes nothing');
  assert.throws(function () {
    Core.normalizeModes(figma([], ['EN', 'en']));
  }, /Figma modes "EN" and "en" are the same language/);
});

test('plan: a collection with EN/AR modes uses the en reference language', function () {
  const result = Core.plan(
    platform({ en: 'en.lproj/Localizable.strings', ar: 'ar.lproj/Localizable.strings' }, { nameIsKey: true }),
    figma([{ name: 'login', values: { EN: 'Sign in', AR: 'تسجيل الدخول' } }], ['AR', 'EN']),
    { en: '"login" = "Log in";\n', ar: '"login" = "دخول";\n' },
    {},
  );
  assert.match(fileOf(result, 'ar'), /"login" = "تسجيل الدخول";/);
});
