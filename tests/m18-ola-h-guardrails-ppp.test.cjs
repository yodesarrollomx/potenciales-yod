'use strict';
// Ola H · Candados estructurales anti-recurrencia en CI (PPP: H2).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const WORKFLOW_PATH = path.join(ROOT, '.github/workflows/verificar-ppp.yml');
const EXPECTED_PORTAL_REF = '985cb97539b9d156de0c712bec86edd6dc88e625';

test('H2 (PPP) · verificar-ppp.yml ejecuta todas las suites tests/m18-*.test.cjs y valida sintaxis de ppp-board-auth.js', () => {
  const wf = fs.readFileSync(WORKFLOW_PATH, 'utf8');
  assert.match(wf, /node --check ppp-board-auth\.js\b/, 'verificar-ppp.yml debe revisar sintaxis de ppp-board-auth.js');

  const m18Suites = fs.readdirSync(path.join(ROOT, 'tests'))
    .filter(name => /^m18-.*\.test\.cjs$/.test(name))
    .sort();
  assert.ok(m18Suites.length >= 4, `Se esperan >=4 suites m18-*.test.cjs, encontradas ${m18Suites.length}`);

  for (const suite of m18Suites) {
    assert.ok(
      wf.includes('tests/' + suite),
      `verificar-ppp.yml debe ejecutar tests/${suite} (ninguna suite M18 puede quedar silenciosa en CI)`
    );
  }

  const syntaxCheck = cp.spawnSync(process.execPath, ['--check', path.join(ROOT, 'ppp-board-auth.js')], { encoding: 'utf8' });
  assert.equal(syntaxCheck.status, 0, syntaxCheck.stderr);
});

test('H2 (PPP) · Comprobar archivos publicados incluye ppp-board-auth.js', () => {
  const wf = fs.readFileSync(WORKFLOW_PATH, 'utf8');
  const m = wf.match(/const paths=\[([^\]]+)\]/);
  assert.ok(m, 'verificar-ppp.yml debe declarar el arreglo const paths=[...] en Comprobar archivos publicados');
  assert.match(m[1], /'ppp-board-auth\.js'/, 'ppp-board-auth.js debe verificarse en Comprobar archivos publicados');
  assert.ok(fs.existsSync(path.join(ROOT, 'ppp-board-auth.js')), 'ppp-board-auth.js debe existir en el repositorio');
});

test('H2 (PPP) · Checkout de yodesarrollomx/yod-portal (.yod-atlas-ui) fijado al SHA vigente ' + EXPECTED_PORTAL_REF, () => {
  const wf = fs.readFileSync(WORKFLOW_PATH, 'utf8');
  assert.match(
    wf,
    new RegExp(`repository:\\s*yodesarrollomx/yod-portal\\s*\\n\\s*ref:\\s*${EXPECTED_PORTAL_REF}\\b`),
    'yod-portal checkout ref debe apuntar a ' + EXPECTED_PORTAL_REF
  );
  assert.doesNotMatch(wf, /447fc85daff3c9be0f52a89b85b1a85f26545952/, 'No debe quedar el SHA obsoleto 447fc85...');
});
