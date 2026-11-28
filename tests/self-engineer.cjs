const assert = require('node:assert/strict');
const { applySelfEdit, engineerSelf } = require('../dist-electron/self-engineer.js');

(async () => {
  assert.equal(applySelfEdit('one two three', { oldText: 'two', newText: 'four' }), 'one four three');
  assert.throws(() => applySelfEdit('a a', { oldText: 'a', newText: 'b' }), /exactly once/);
  assert.throws(() => applySelfEdit('abc', { oldText: 'z', newText: 'b' }), /exactly once/);
  assert.throws(() => applySelfEdit('abc', { oldText: 'a', newText: 'a' }), /unchanged/);
  assert.throws(() => applySelfEdit('abc', { oldText: 'a', newText: '\0' }), /Invalid/);
  assert.throws(() => applySelfEdit('abc', { oldText: 'a', newText: 'b', extra: 1 }), /Invalid/);
  assert.throws(() => applySelfEdit('abc', { oldText: 'a', newText: 'x'.repeat(131073) }), /oversized|Invalid/);
  await assert.rejects(engineerSelf(process.cwd(), 'brief', '../package.json', process.cwd()), /target/);
  await assert.rejects(engineerSelf(process.cwd(), '', 'src/main.tsx', process.cwd()), /brief/);
  console.log('Self-engineer validation passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
