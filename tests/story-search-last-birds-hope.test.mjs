import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const load = p => JSON.parse(readFileSync(new URL('../public/data/' + p, import.meta.url)));
const m = load('story-v6/manifest.json');
const event = m.categories.find(c => c.slug === 'event');
test('Last Bird’s Hope is additive: no upstream placeholders or original row IDs repurposed', () => {
  const raw = readFileSync(new URL('../public/data/story-v6/event.json', import.meta.url));
  assert.equal(createHash('sha256').update(raw).digest('hex'), '98fb9a4b9bc0fb98aeb354dd79a4e0e28672e657d22057c822f1450cc21a84d7');
  assert.equal(JSON.parse(raw).rows.length, event.count);
  const extra = event.searchAdditions;
  assert.equal(extra.sourceSha256, '952553bf0f1649c3885a7759b2117eff141a7b47b0c5fa2db88af786633a2197');
  assert.deepEqual(extra.entries.map(e=>[e.sourceEntry,e.row[1],e.scenario]), [
    [11,['黒江'],'521510-0'],[12,['黒江','環いろは'],null],[13,['黒江'],'521510-1_OWfjt']
  ]);
  assert.equal(new Set(extra.entries.map(r=>r.id)).size,3);
  assert.ok(extra.entries.every(r=>r.row[3]===''));
  assert.equal(load('story-router-v1.json').routes.find(r=>r.sourceKey.endsWith(':event:9')).precision,'story-parent');
});
