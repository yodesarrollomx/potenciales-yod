'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Ola I-K [H-01]: PPPFinancialClaims.gs, PPPStages.gs, PPPIntake.gs, PPPVolumes.gs y PPPVolumesProgram.gs parsean en VM', () => {
  for (const file of [
    'server/PPPVolumes.gs',
    'server/PPPVolumesProgram.gs',
    'server/PPPFinancialClaims.gs',
    'server/PPPStages.gs',
    'server/PPPIntake.gs',
  ]) {
    const src = read(file);
    new vm.Script(src, {filename: file});
    assert.ok(src.length > 100, file + ' debe tener contenido');
  }
});

test('Ola K [H-10]: los 3 puentes emiten contract_version="ppp-bridge-v1" en sus sobres postMessage', () => {
  for (const file of ['ppp-version-bridge.js', 'ppp-agent-bridge.js', 'ppp-board-auth.js']) {
    const src = read(file);
    assert.match(src, /contract_version\s*:\s*'ppp-bridge-v1'/, file + ' debe emitir contract_version ppp-bridge-v1');
  }
  const vb = require('../ppp-version-bridge.js');
  const sent = [];
  const win = {
    parent: {postMessage: (msg, target) => sent.push({msg, target})},
    location: {href: 'https://yodesarrollomx.github.io/potenciales-yod/mixto.html?agent=1', origin: 'https://yodesarrollomx.github.io'},
    document: {referrer: 'https://yodesarrollomx.github.io/yod-portal/despacho3d/index.html', addEventListener() {}, removeEventListener() {}},
    addEventListener() {},
    removeEventListener() {},
  };
  win.parent.postMessage = (msg, target) => sent.push({msg, target});
  const listeners = new Map();
  win.addEventListener = (k, fn) => listeners.set(k, fn);
  win.removeEventListener = k => listeners.delete(k);
  const bridge = vb.create({
    modelType: 'vertical',
    win,
    read: () => ({caseId: 'case-1', active: 'esc-1', scenarios: [{id: 'esc-1', nombre: 'Base', inputs: {inTerreno: 100}}, {id: 'esc-2', nombre: 'Sim', inputs: {inTerreno: 120}}], busy: false, error: false, pending: false}),
  });
  bridge.remember({
    caseId: 'case-1',
    revision: 'rev-1',
    active: 'esc-1',
    scenarios: [{id: 'esc-1', nombre: 'Base', inputs: {inTerreno: 100}}, {id: 'esc-2', nombre: 'Sim', inputs: {inTerreno: 120}}],
  });
  listeners.get('message')({
    source: win.parent,
    origin: 'https://yodesarrollomx.github.io',
    data: {type: 'yod:ppp:hello', version: 1, case_id: 'case-1', nonce: 'n-1'},
  });
  assert.ok(sent.length >= 1, 'hello debe publicar yod:ppp:state');
  assert.equal(sent[0].msg.contract_version, 'ppp-bridge-v1');
  assert.equal(bridge.selectScenario('esc-2'), true, 'selectScenario debe aceptar escenario válido');
  assert.equal(sent.at(-1).msg.board.scenario_id, 'esc-2');
  assert.equal(sent.at(-1).msg.contract_version, 'ppp-bridge-v1');
  assert.equal(bridge.selectScenario('no-existe'), false);
  bridge.dispose();
});

test('Ola J+K [H-04 + H-06 + H-08]: mixto.html, ppp-patrimonial-native.js, portero.js y los 5 motores', () => {
  const mixto = read('mixto.html');
  assert.match(mixto, /scenarioLineage/);
  assert.match(mixto, /selectScenario/);
  assert.match(mixto, /refreshOnFocus/);
  assert.match(mixto, /visibilitychange/);
  assert.match(mixto, /lastFocusReloadAt/);
  assert.ok(mixto.indexOf('refreshOnFocus') < mixto.indexOf("if(modoLocal){$('gate')"), 'refreshOnFocus debe quedar antes de if(modoLocal)');

  const patNative = read('ppp-patrimonial-native.js');
  assert.match(patNative, /onFocusRefresh/);
  assert.match(patNative, /removeEventListener\('visibilitychange',onVisibilityRefresh\)/);
  assert.match(patNative, /removeEventListener\('focus',onFocusRefresh\)/);

  assert.match(read('portero.js'), /modo:\s*'red'/);
  for (const motor of ['macrolotes.html', 'unifamiliar.html', 'residencial.html', 'patrimonial.html', 'mixto.html']) {
    const html = read(motor);
    assert.match(html, /  function apiPost\(body/, motor + ' conserva ancla apiPost');
    assert.match(html, /AbortController/, motor + ' tiene AbortController en apiPost');
    assert.match(html, /45000/, motor + ' acota apiPost a 45s');
  }
  const patHtml = read('patrimonial.html');
  assert.match(patHtml, /function reabrirGate\(motivo\)/);
  assert.doesNotMatch(patHtml.slice(patHtml.indexOf('function reabrirGate(motivo)'), patHtml.indexOf('function reabrirGate(motivo)') + 500), /localStorage\.removeItem/);
});
