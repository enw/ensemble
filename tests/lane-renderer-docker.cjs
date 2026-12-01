const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { plan, run } = require('../dist-electron/engineer/run.js');

// The renderer lane end to end against real Docker, with a fake model. It reads committed HEAD of this
// checkout, so commit first, and prepare the image with: npm run prepare:renderer
(async () => {
  const root = path.resolve(__dirname, '..');
  const committed = execFileSync('/usr/bin/git', ['-C', root, 'show', 'HEAD:src/style.css'], { encoding: 'utf8' });
  // A complete, unique rule, so the comment added after it cannot land inside another comment or a rule.
  const line = committed.split('\n').find((candidate) => /^\S.*\}$/.test(candidate) && committed.split(candidate).length === 2);
  const planned = await plan(root, 'src/style.css', root);
  const result = await run(planned, 'Add a harmless comment.', { model: async () => ({ oldText: line, newText: `${line}\n/* renderer lane test */` }) });
  assert.match(result.diff, /\+\/\* renderer lane test \*\//);
  assert.equal(result.build.status, 'passed', result.build.output);
  assert.equal(result.test.status, 'passed', result.test.output);
  assert.match(result.test.output, /Renderer smoke passed/);
  assert.equal(execFileSync('/usr/bin/git', ['-C', root, 'show', 'HEAD:src/style.css'], { encoding: 'utf8' }), committed);
  console.log('Renderer lane and Docker checks passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
