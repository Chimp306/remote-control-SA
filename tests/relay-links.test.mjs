import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {mapRequestPath} from '../scripts/site-paths.mjs';

// Exercise the same short-path redirect that GitHub Pages serves.
const html = readFileSync(new URL('../404.html', import.meta.url), 'utf8');
const redirect = new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
function destination(pathname) {
  let target;
  redirect.runInNewContext({location:{pathname, replace: url => { target=url; }}});
  return target;
}

test('Relay links accept mixed case and a trailing slash', () => {
  for (const path of ['/rkjrp','/RkjRP','/RKJRP/'])
    assert.equal(destination(path), '/relay/#KJRP');
  assert.deepEqual(mapRequestPath('/relay/'), {file:'/relay/index.html'});
  assert.deepEqual(mapRequestPath('/relay'), {redirect:'/relay/'});
});

test('original four-letter invites, including R codes, still open the original controller', () => {
  assert.equal(destination('/KjRp/'), '/remote/#KJRP');
  assert.equal(destination('/rxyz'), '/remote/#RXYZ');
});

test('app names and unrelated routes are not invites', () => {
  for (const path of ['/solo','/SOLO/','/RELAY','/relay/','/remote','/rjk3d','/rkjrp/xyz','/abcdef'])
    assert.equal(destination(path), undefined);
});
