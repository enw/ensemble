// The projects module in plain Node: what each change does, and that undoing it puts things back.
import assert from 'node:assert/strict';
import { apply, newProject, nextQueued, pmTurns, restore, snapshot } from '../src/projects.ts';
import { activity, overview, projectDetail } from '../src/activity.ts';
import { suggestions, withSuggestion } from '../src/suggestions.ts';

const fresh = restore(null);
assert.deepEqual(fresh.projects.map((project) => project.title), ['Live PM', 'Bookmark sorting', 'Notes search']);
assert.equal(fresh.openId, 'live');
// A project that talks to the PM needs a folder before anything is said; a sample does not.
assert.equal(apply(fresh, { kind: 'say', id: 'live', text: 'Hello' }).state, fresh);
assert.equal(apply(fresh, { kind: 'say', id: 'notes', text: 'Hello' }).state.projects[2].messages.length, 2);
const start = { ...fresh, projects: fresh.projects.map((found) => found.id === 'live' ? { ...found, folder: { name: 'app', path: '/tmp/app', targets: ['src/index.js'] } } : found) };
const after = (state, ...changes) => changes.reduce((current, change) => apply(current, change).state, state);
const project = (state, id) => state.projects.find((candidate) => candidate.id === id);
/** Applying a change, then its inverse, then that inverse's inverse, lands where each step says it should. */
function roundTrip(state, change) {
  const done = apply(state, change);
  assert.ok(done.inverse, `${change.kind} can be undone`);
  const undone = apply(done.state, done.inverse);
  const redone = apply(undone.state, undone.inverse);
  return { done: done.state, undone: undone.state, redone: redone.state };
}
const withoutEpoch = (state) => ({ ...state, projects: state.projects.map(({ epoch, ...rest }) => rest) });

// Adding opens the new project; undoing removes it and reopens the one before.
const added = newProject();
let trip = roundTrip(start, { kind: 'add', project: added });
assert.equal(trip.done.openId, added.id);
assert.deepEqual(withoutEpoch(trip.undone), { projects: start.projects, openId: 'live' });
assert.equal(trip.redone.projects.length, 4);
// Redo brings back the project as it had become, not the empty one that was first added.
const typed = after(trip.done, { kind: 'draft', id: added.id, draft: 'kept' });
const removed = apply(typed, { kind: 'delete', id: added.id });
assert.equal(project(apply(removed.state, removed.inverse).state, added.id).draft, 'kept');

// Renaming trims, refuses an empty or unchanged name, and undoes to the old name.
trip = roundTrip(start, { kind: 'rename', id: 'notes', title: '  Notes   finder ' });
assert.equal(project(trip.done, 'notes').title, 'Notes finder');
assert.equal(project(trip.undone, 'notes').title, 'Notes search');
for (const title of ['   ', 'Notes search']) assert.equal(apply(start, { kind: 'rename', id: 'notes', title }).inverse, undefined);

// Deleting opens a neighbour and can be undone in place; the last project and a busy one stay.
trip = roundTrip(after(start, { kind: 'open', id: 'bookmarks' }), { kind: 'delete', id: 'bookmarks' });
assert.deepEqual([trip.done.projects.map((p) => p.id), trip.done.openId], [['live', 'notes'], 'notes']);
assert.deepEqual([trip.undone.projects.map((p) => p.id), trip.undone.openId], [['live', 'bookmarks', 'notes'], 'bookmarks']);
assert.deepEqual(trip.redone.projects.map((p) => p.id), ['live', 'notes']);
const one = after(start, { kind: 'delete', id: 'bookmarks' }, { kind: 'delete', id: 'notes' });
assert.equal(apply(one, { kind: 'delete', id: 'live' }).state, one);
const busy = after(start, { kind: 'say', id: 'live', text: 'Hello' }, { kind: 'asking', id: 'live' });
assert.equal(apply(busy, { kind: 'delete', id: 'live' }).state, busy);

// A sample project replies by script with its built-in brief; a PM project waits for the PM.
const sample = after(start, { kind: 'say', id: 'bookmarks', text: 'Sort them' });
assert.deepEqual(project(sample, 'bookmarks').messages.map((m) => [m.role, m.briefId]), [['you', undefined], ['pm', 'bookmark-brief']]);
assert.deepEqual(project(busy, 'live').messages.map((m) => m.role), ['you']);
assert.equal(project(busy, 'live').busy, true);

// Messages sent while the PM is busy queue, then become one message; an errored project is skipped.
const queued = after(busy, { kind: 'say', id: 'live', text: 'One', queue: true }, { kind: 'say', id: 'live', text: 'Dropped', queue: true }, { kind: 'say', id: 'live', text: 'Two', queue: true }, { kind: 'unqueue', id: 'live', index: 1 });
assert.deepEqual(project(queued, 'live').queued, ['One', 'Two']);
assert.equal(project(queued, 'live').messages.length, 1);
const reply = { kind: 'brief', text: 'Draft ready', title: 'Sorting', changes: 'Add sorting', staysSame: 'Keep search', checks: 'Test it' };
const replied = after(queued, { kind: 'replied', id: 'live', reply });
assert.equal(nextQueued(replied).id, 'live');
assert.equal(nextQueued(after(queued, { kind: 'failed', id: 'live' })), undefined);
const flushed = after(replied, { kind: 'flush', id: 'live' });
assert.deepEqual(project(flushed, 'live').messages.map((m) => m.text), ['Hello', 'Draft ready', 'One\n\nTwo']);
assert.equal(project(flushed, 'live').queued, undefined);
// The PM is sent alternating turns, with an earlier brief's content beside the reply that produced it.
assert.deepEqual(pmTurns(project(flushed, 'live')).map((turn) => turn.role), ['user', 'assistant', 'user']);
assert.match(pmTurns(project(flushed, 'live'))[1].content, /^Draft ready\nChanges: Add sorting\nStays same: Keep search\nChecks: Test it$/);
const long = after(start, ...Array.from({ length: 30 }, (_, i) => ({ kind: 'say', id: 'notes', text: `m${i}`.padEnd(5000, 'x') })));
assert.equal(pmTurns(project(long, 'notes')).length, 19);
assert.equal(pmTurns(project(long, 'notes')).find((turn) => turn.role === 'user').content.length, 4000);
// What is queued is saved as a sent message, so nothing typed is lost.
assert.deepEqual(snapshot(queued).projects[0].messages.map((m) => m.text), ['Hello', 'One\n\nTwo']);

// A PM brief can be deleted and put back where it was, still open; a sample brief cannot be deleted.
const briefId = project(replied, 'live').briefs[0].id;
trip = roundTrip(after(replied, { kind: 'openBrief', id: 'live', briefId }), { kind: 'deleteBrief', id: 'live', briefId });
assert.deepEqual([project(trip.done, 'live').briefs.length, project(trip.done, 'live').openBriefId], [0, null]);
assert.deepEqual([project(trip.undone, 'live').briefs[0].id, project(trip.undone, 'live').openBriefId], [briefId, briefId]);
assert.equal(apply(start, { kind: 'deleteBrief', id: 'bookmarks', briefId: 'bookmark-brief' }).inverse, undefined);
// Opening a brief opens its project and leaves a document tab.
const opened = after(start, { kind: 'showDocument', id: 'notes', document: 'glossary' }, { kind: 'openBrief', id: 'notes', briefId: 'notes-brief' });
assert.deepEqual([opened.openId, project(opened, 'notes').openBriefId, project(opened, 'notes').openDocument], ['notes', 'notes-brief', undefined]);

// A folder change, and a fresh start, each make earlier Engineer results stale and can be undone.
const folder = { name: 'app', path: '/tmp/app', targets: ['src/index.js'] };
trip = roundTrip(fresh, { kind: 'setFolder', id: 'live', folder });
assert.deepEqual([project(trip.done, 'live').folder, project(trip.done, 'live').epoch], [folder, 1]);
assert.deepEqual([project(trip.undone, 'live').folder, project(trip.undone, 'live').epoch], [undefined, 2]);
const full = after(replied, { kind: 'setFolder', id: 'live', folder }, { kind: 'draft', id: 'live', draft: 'typing' });
trip = roundTrip(full, { kind: 'startFresh', id: 'live' });
assert.deepEqual([project(trip.done, 'live').messages, project(trip.done, 'live').briefs, project(trip.done, 'live').draft, project(trip.done, 'live').folder], [[], [], '', folder]);
assert.deepEqual(withoutEpoch(trip.undone), withoutEpoch(full));
assert.equal(apply(busy, { kind: 'startFresh', id: 'live' }).state, busy);

// Saving and restoring keeps projects, order, names and the theme; sample briefs come from the app, not the file.
const saved = JSON.parse(JSON.stringify(snapshot({ ...after(full, { kind: 'rename', id: 'notes', title: 'Finder' }, { kind: 'delete', id: 'bookmarks' }), theme: 'dark' })));
assert.equal(saved.version, 3);
assert.equal(JSON.stringify(saved).includes('Search notes'), false);
const back = restore(saved);
assert.deepEqual([back.projects.map((p) => p.title), back.theme, back.openId], [['Live PM', 'Finder'], 'dark', 'live']);
assert.deepEqual([project(back, 'live').folder, project(back, 'live').briefs[0].title, project(back, 'notes').briefs[0].title], [folder, 'Sorting', 'Search notes']);
// Files written before version 3 still open: other key names, a "live" flag on briefs, and in version 1 no project list.
const v2 = { version: 2, activeId: 'notes', theme: 'light', conversations: [{ id: 'live', title: 'Mine', messages: [{ id: 0, role: 'you', text: 'Hi' }], draft: '', selectedBriefId: 'live-1', project: folder, briefs: [{ id: 'live-1', title: 'Old', outcome: '', scope: 's', check: 'c', staysSame: 'k', live: true }] }, { id: 'notes', title: 'Notes search', messages: [], draft: 'd', selectedBriefId: null, briefs: [] }] };
const old = restore(v2);
assert.deepEqual([old.projects.map((p) => p.title), old.openId, old.theme], [['Mine', 'Notes search'], 'notes', 'light']);
assert.deepEqual([project(old, 'live').folder, project(old, 'live').openBriefId, project(old, 'live').briefs[0].sample, project(old, 'live').error !== undefined], [folder, 'live-1', undefined, true]);
assert.deepEqual(restore({ version: 1, activeId: 'notes', conversations: [] }).projects.map((p) => p.id), ['live', 'bookmarks', 'notes']);
for (const broken of [null, 7, { version: 9 }, { version: 3, projects: 'x' }, { version: 3, projects: [{ id: 'a' }] }]) assert.deepEqual(restore(broken).projects.map((p) => p.id), ['live', 'bookmarks', 'notes']);
// Activity: what is working and what is waiting, and what an outside agent is told.
const run = { projectId: 'live', briefId, result: { commit: 'abc', diff: '+x', build: { status: 'passed' }, test: { status: 'passed' }, applyToken: 't' } };
assert.deepEqual(activity(start, []), { working: [], waiting: [] });
assert.deepEqual(activity(queued, [{ ...run, busy: true, result: undefined }]).working.map((item) => item.text), ['PM is replying', 'Engineer is building a candidate']);
assert.deepEqual(activity(queued, []).waiting.map((item) => item.text), ['2 queued messages, to steer the PM after this reply']);
assert.deepEqual(activity(after(queued, { kind: 'failed', id: 'live' }), []).waiting.map((item) => [item.text, item.needsYou]), [['PM could not reply; retry', true]]);
assert.deepEqual(activity(replied, [run]).waiting.map((item) => [item.text, item.detail, item.needsYou]), [['2 queued messages, waiting for the PM', 'Live PM', undefined], ['Checked change is ready to apply', 'Sorting · Live PM', true]]);
assert.deepEqual(activity(replied, [{ ...run, applied: true }, { ...run, projectId: 'gone' }]).waiting.length, 1);
assert.equal(overview(start, []).working, false);
assert.equal(overview(queued, []).working, true);
assert.equal(overview(after(queued, { kind: 'failed', id: 'live' }), []).working, false);
assert.equal(overview(start, [{ ...run, busy: true }]).working, true);
const detail = projectDetail(after(full, { kind: 'draft', id: 'live', draft: 'typing' }), [run], 'live');
assert.deepEqual([detail.folder.path, detail.draft, detail.conversation.map((m) => m.from), detail.briefs[0].changes, detail.engineer[0].diff, detail.engineer[0].readyToApply], ['/tmp/app', 'typing', ['you', 'pm'], 'Add sorting', '+x', true]);
assert.equal(overview(full, [run]).projects[0].engineer[0].diff, undefined);
assert.equal(projectDetail(start, [], 'bookmarks').briefs[0].kind, 'sample');
assert.equal(projectDetail(start, [], 'nope'), undefined);

// There are always three suggested next steps, and they follow the conversation: starting, clarifying, then acting on the brief.
const labels = (found) => suggestions(found).map((suggestion) => suggestion.label);
const live = (state) => project(state, 'live');
// A project Ensemble has just started offers seeds: whole first requests. A folder of existing code offers ways to begin a sentence.
assert.deepEqual(labels(live(start)), ['Make a hello world', 'Make a small website', 'Add something new']);
assert.equal(suggestions(live(start))[0].draft, 'Make this a hello-world program: npm start prints Hello, world!');
const existing = after(start, { kind: 'setFolder', id: 'live', folder: { name: 'app', path: '/tmp/app', targets: ['src/index.js', 'src/cart.js'] } });
assert.deepEqual(suggestions(live(existing)).map((suggestion) => suggestion.draft), ['I want to add ', 'There is a bug: ', 'I want to change how ']);
assert.deepEqual(labels(project(start, 'bookmarks')), ['Add something new', 'Report a bug', 'Change how something works']);
const asked = after(start, { kind: 'say', id: 'live', text: 'Sort things' });
assert.deepEqual(labels(live(asked)), ['Give an example', 'Say what must not change', 'Ask for the brief']);
assert.deepEqual(labels(live(after(asked, { kind: 'replied', id: 'live', reply: { kind: 'question', text: 'Which things?' } }))), labels(live(asked)));
const briefed = after(asked, { kind: 'replied', id: 'live', reply: { kind: 'brief', text: 'Drafted.', title: 'Sort', changes: 'Add sorting', staysSame: 'Search', checks: 'Both orders' } });
assert.deepEqual(suggestions(live(briefed)), [{ label: 'Open the brief', command: 'brief.open:brief-1' }, { label: 'Tighten the checks', draft: 'Make the checks more specific: ' }, { label: 'Narrow the scope', draft: 'Narrow the scope: leave out ' }]);
// Without a folder the first suggestion is to choose one, whatever else has happened.
assert.deepEqual(labels(live(fresh)), ['Choose a folder', 'Make a hello world', 'Make a small website']);
assert.deepEqual(labels(live(after(briefed, { kind: 'setFolder', id: 'live', folder: undefined }))), ['Choose a folder', 'Add something new', 'Change how something works']);
const settled = after(briefed, { kind: 'openBrief', id: 'live', briefId: 'brief-1' });
// With the brief open, the first suggestion is the next step for it: implement, then apply what passed, then move on.
const stepFor = (engineerRun, state = settled) => suggestions(live(state), engineerRun)[0];
assert.deepEqual(suggestions(live(settled)), [{ label: 'Implement the brief', command: 'engineer.implement' }, { label: 'Tighten the checks', draft: 'Make the checks more specific: ' }, { label: 'Narrow the scope', draft: 'Narrow the scope: leave out ' }]);
const ran = { projectId: 'live', briefId: 'brief-1', result: { commit: 'abc', diff: '+x', build: { status: 'passed' }, test: { status: 'passed' }, applyToken: 'token' } };
assert.deepEqual(stepFor(ran), { label: 'Apply the tested change', command: 'engineer.apply' });
assert.deepEqual(stepFor({ ...ran, result: { ...ran.result, applyToken: undefined } }), { label: 'Try the Engineer again', command: 'engineer.implement' });
assert.deepEqual(stepFor({ projectId: 'live', briefId: 'brief-1', error: 'No Docker' }), { label: 'Try the Engineer again', command: 'engineer.implement' });
for (const engineerRun of [{ ...ran, busy: true }, { ...ran, applied: true }]) assert.equal(stepFor(engineerRun).label, 'Describe another change');
// A folder the Engineer cannot work in has nothing to implement.
assert.equal(stepFor(undefined, after(settled, { kind: 'setFolder', id: 'live', folder: { name: 'app', path: '/tmp/app', targets: [] } }, { kind: 'openBrief', id: 'live', briefId: 'brief-1' })).label, 'Describe another change');
assert.deepEqual(suggestions(live(after(asked, { kind: 'failed', id: 'live' }))).map((suggestion) => suggestion.command), ['message.retry', 'project.fresh', 'folder.choose']);
// After a PM reply the three suggestions are the PM's own, each a whole message to send; they are saved with the reply.
const pmWrote = ['Sort by title', 'Sort by date', 'Keep it as it is'];
const suggested = after(asked, { kind: 'replied', id: 'live', reply: { kind: 'question', text: 'Which order?', suggestions: pmWrote } });
assert.deepEqual(suggestions(live(suggested)), pmWrote.map((text) => ({ label: text, draft: text })));
// With a brief, the next step comes first and the PM's first two follow.
const briefedByPM = after(asked, { kind: 'replied', id: 'live', reply: { kind: 'brief', text: 'Drafted.', title: 'Sort', changes: 'Add sorting', staysSame: 'Search', checks: 'Both orders', suggestions: pmWrote } });
assert.deepEqual(labels(live(briefedByPM)), ['Open the brief', 'Sort by title', 'Sort by date']);
assert.deepEqual(live(restore(JSON.parse(JSON.stringify(snapshot(suggested))))).messages[1].suggestions, pmWrote);
// Once you answer, the PM's suggestions for the earlier reply no longer apply.
assert.deepEqual(labels(live(after(suggested, { kind: 'say', id: 'live', text: 'By title' }))), labels(live(asked)));
// Saved suggestions that are not three bounded strings are not trusted: the project is left out.
const tampered = snapshot(suggested);
tampered.projects[0].messages[1].suggestions = ['only one'];
assert.equal(restore(tampered).projects.some((found) => found.id === 'live'), false);
// A sample has no folder and is never pointed at one.
assert.deepEqual(labels(project(after(start, { kind: 'say', id: 'notes', text: 'hello' }), 'notes')), ['Open the brief', 'Tighten the checks', 'Narrow the scope']);
// Taking a suggestion keeps what was already typed.
assert.deepEqual([withSuggestion('  ', 'For example, '), withSuggestion('Half a thought \n', 'For example, ')], ['For example, ', 'Half a thought\nFor example, ']);
console.log('Projects module tests passed');
