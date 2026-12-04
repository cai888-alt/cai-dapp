import test from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../frontend/locales/messages.js';
import { feedback } from '../frontend/locales/feedback.js';
import { rules } from '../frontend/locales/rules.js';
import { accelerated } from '../frontend/locales/fast.js';
test('all five-language messages retain every dynamic value and the 財 token name', () => {
  const catalog=[...messages,...feedback,...rules,...accelerated];
  for(const row of catalog) {
    assert.equal(row.length,5,`Five languages: ${row[0]}`);
    const slots=value=>[...value.matchAll(/\{\d+\}/g)].map(match=>match[0]).sort();
    for(const value of row.slice(1)) assert.deepEqual(slots(value),slots(row[0]),`Dynamic values: ${row[0]}`);
    assert(!/[\u4e00-\u9fff]/.test(row[2].replaceAll('財','')),`English translation: ${row[0]}`);
  }
});
