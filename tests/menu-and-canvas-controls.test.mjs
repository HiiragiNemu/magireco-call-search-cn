import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const dir=new URL('../public/',import.meta.url), read=p=>fs.readFileSync(new URL(p,dir),'utf8');
const css=read('myfile/theme-mode-v1.css'), home=read('index.html');
test('hamburger page marker stays on a matching theme surface, not the inverse controls group',()=>{
  assert.match(home,/<li class="thismenu" aria-current="page">称呼搜索<\/li>/);
  const selected=css.split('/* Selected/lit controls')[1].split('/* Settings title bar')[0];
  assert.doesNotMatch(selected,/\.thismenu/);
  const rule=css.match(/html:root\[data-call-theme\] body \.header \.menu \.thismenu\s*\{([^}]+)/)[1];
  assert.match(rule,/color:var\(--call-text\)!important/);
  assert.match(rule,/background:var\(--call-surface-raised\)!important/);
});
test('setting and both graph exports share one size without replacing download behavior',()=>{
  for(const tag of ['input','a','button'])assert.match(home,new RegExp('<'+tag+' [^>]*class="call-canvas-action"'));
  assert.match(home,/<a[^>]+id="canvasImgLink"[^>]+download=/);
  const rule=css.match(/\.call-canvas-action\s*\{([^}]+)/)[1];
  assert.match(rule,/max\(44px, 2.5em\)/);
  assert.doesNotMatch(rule,/display:[^;]*!important/);
  assert.match(css,/\.call-fx-toggle-row-v7\s*\{[^}]*padding:5px 12px/);
});
test('every shared page loads the refreshed stylesheet and its release checksum is correct',()=>{
  const release=JSON.parse(read('call-r24-release.json')).sha256;
  const entries=fs.readdirSync(dir).filter(n=>n.endsWith('.html'));
  for(const p of entries)assert.ok(read(p).includes('theme-mode-v1.css?v=20260927-r19-day-glass&amp;rail=r23&amp;ui=20261124-menu-controls'),p);
  for(const p of [...entries,'myfile/theme-mode-v1.css']) assert.equal(createHash('sha256').update(fs.readFileSync(new URL(p,dir))).digest('hex'),release[p],p);
});
