'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'app.js'),
  'utf8'
);

function extractHelper(name) {
  const start = appSource.indexOf('  function ' + name + '(');
  assert.notEqual(start, -1, 'helper ' + name + ' must exist');
  const end = appSource.indexOf('\n  }', start);
  assert.notEqual(end, -1, 'helper ' + name + ' must have a top-level closing brace');
  return appSource.slice(start, end + 4);
}

const helpers = vm.createContext({ URL });
vm.runInContext([
  extractHelper('esc'),
  extractHelper('jsString'),
  extractHelper('safeHttpUrl'),
  'globalThis.noorTestHelpers = { jsString: jsString, safeHttpUrl: safeHttpUrl };'
].join('\n'), helpers);

test('dynamic event arguments remain inert strings after HTML attribute decoding', () => {
  const payload = "') ;NoorApp.archiveEverything();//</button>\n\"quoted\"\\path\u2028";
  const encoded = helpers.noorTestHelpers.jsString(payload);

  assert.ok(encoded.startsWith('&quot;'));
  assert.ok(encoded.endsWith('&quot;'));
  assert.doesNotMatch(encoded, /</);
  assert.doesNotMatch(encoded, />/);

  const decodedAttribute = encoded
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

  let received = null;
  const handler = new Function('NoorApp', 'NoorApp.capture(' + decodedAttribute + ');');
  handler({ capture(value) { received = value; } });
  assert.equal(received, payload);
});

test('unsafe URL schemes are rejected while ordinary HTTP(S) links are retained', () => {
  const safe = helpers.noorTestHelpers.safeHttpUrl;
  assert.equal(safe('javascript:alert(1)'), '');
  assert.equal(safe('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(safe('file:///C:/private/noor.db'), '');
  assert.equal(safe('vbscript:msgbox(1)'), '');
  assert.equal(safe('https://example.com/path'), 'https://example.com/path');
  assert.equal(safe('http://example.com/?a=1&b=2'), 'http://example.com/?a=1&amp;b=2');
});

test('dynamic event attributes and external links use the safe encoders', () => {
  assert.doesNotMatch(appSource, /onclick="[^"]*\$\{[A-Za-z_$][\w$]*\.id\}/);
  assert.doesNotMatch(appSource, /href="\$\{esc\((?:p|l)\.link\)\}"/);
  assert.match(appSource, /onclick="NoorApp\.openProjectTasks\(\$\{jsString\(p\.id\)\}\)"/);
  assert.match(appSource, /href="\$\{safeHttpUrl\(l\.link\)\}"/);
});
test('timer resource URLs are not decoded a second time', () => {
  assert.ok(appSource.includes("NoorApp.openTimerResource(' + jsString(source.link)"));
  const end = appSource.indexOf('\n  function timerPrimary(', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const resourceHandler = appSource.slice(start, end);
  assert.doesNotMatch(resourceHandler, /decodeURIComponent/);
  assert.match(appSource, /NoorApp\\.openTimerResource\\(' \\+ jsString\\(source\\.link\\)/);
});
