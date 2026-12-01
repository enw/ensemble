import { randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { readState, writeState } from './saved-state';

/**
 * Outside control: a Model Context Protocol server that lets another agent on this machine read Ensemble's projects and
 * run its commands. It is off until the user turns it on, listens on loopback only, and refuses any request without the
 * token. It holds no project data itself: every tool call is a question put to the window through `ask`.
 */

/** Put a question to the window: read something, or run a command. Rejects when there is no window or it does not answer. */
export type Ask = (kind: string, payload?: unknown) => Promise<unknown>;
export type Status = { enabled: boolean; url?: string; token?: string; error?: string };

export const DEFAULT_PORT = 47821;
const MAX_BODY = 64 * 1024;
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const noInput = { type: 'object', properties: {}, additionalProperties: false };

const tools = [
  { name: 'ensemble_overview', inputSchema: noInput,
    description: 'Start here. Lists every project with its briefs, its folder, queued messages, and whether the PM or the Engineer is working on it, plus which project is open in the window.' },
  { name: 'ensemble_project',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string', description: 'A project id from ensemble_overview.' } }, required: ['projectId'], additionalProperties: false },
    description: 'Read one project in full: its conversation with the PM, queued messages, every brief, and any Engineer result with its diff.' },
  { name: 'ensemble_commands', inputSchema: noInput,
    description: 'List what can be done in the window right now. Each command has an id, a title, whether it is disabled, and a description of the input it takes, if any. Commands act on the open project unless their id names another; run project.open:<id> first to switch.' },
  { name: 'ensemble_run',
    inputSchema: { type: 'object', properties: { commandId: { type: 'string', description: 'An id from ensemble_commands.' }, input: { type: 'string', description: 'The value for a command that takes input, such as a message or a name.' } }, required: ['commandId'], additionalProperties: false },
    description: 'Run one command, exactly as if the person at the computer had clicked it; they see it happen. Deleting and starting fresh are not confirmed, but edit.undo takes them back. An Engineer run and Apply still show a consent dialog to the person, so expect to wait. The PM takes a while to reply: call ensemble_wait, then read the project.' },
  { name: 'ensemble_wait',
    inputSchema: { type: 'object', properties: { timeoutSeconds: { type: 'integer', minimum: 1, maximum: 120, description: 'How long to wait at most. Default 60.' } }, additionalProperties: false },
    description: 'Wait until the PM and the Engineer are both idle and nothing is queued, or until the timeout. Returns the overview either way; check "working" to see which.' },
  { name: 'ensemble_report',
    inputSchema: { type: 'object', properties: {
      status: { type: 'string', enum: ['working', 'waiting', 'done'] },
      note: { type: 'string', maxLength: 300, description: 'One line on what you are doing or waiting for.' },
      plan: { type: 'array', maxItems: 12, items: { type: 'string', maxLength: 200 }, description: 'Your steps, in order. Send again to replace it.' },
      step: { type: 'integer', minimum: 0, description: 'Index of the step you are on.' },
    }, required: ['status'], additionalProperties: false },
    description: 'Tell the person at the computer what you are doing. Your plan, current step and note appear in Ensemble\'s Activity panel. Call it when you start, when you move to another step, when you are waiting on them, and when you finish.' },
];
const instructions = 'Ensemble is a desktop app where a person shapes software changes with a local PM model and an experimental Engineer. You operate the same window they are looking at. Begin with ensemble_overview and ensemble_report, list commands before running one, and report when you are done.';

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every((key) => keys.includes(key));
const text = (value: unknown, max: number) => typeof value === 'string' && value.length > 0 && value.length <= max;

/** Check a tool call's arguments exactly, then put the matching question to the window. */
async function callTool(name: unknown, args: unknown, ask: Ask): Promise<unknown> {
  const input = args === undefined ? {} : args;
  if (!isRecord(input)) throw new Error('Arguments must be an object.');
  switch (name) {
    case 'ensemble_overview': case 'ensemble_commands':
      if (!onlyKeys(input, [])) throw new Error('This tool takes no arguments.');
      return ask(name === 'ensemble_overview' ? 'overview' : 'commands');
    case 'ensemble_project':
      if (!onlyKeys(input, ['projectId']) || !text(input.projectId, 100)) throw new Error('projectId is required.');
      return ask('project', input.projectId);
    case 'ensemble_run':
      if (!onlyKeys(input, ['commandId', 'input']) || !text(input.commandId, 300) || (input.input !== undefined && !text(input.input, 4000))) throw new Error('commandId is required; input, if given, is text of at most 4000 characters.');
      return ask('run', { commandId: input.commandId, input: input.input });
    case 'ensemble_wait': {
      const seconds = input.timeoutSeconds ?? 60;
      if (!onlyKeys(input, ['timeoutSeconds']) || !Number.isInteger(seconds) || (seconds as number) < 1 || (seconds as number) > 120) throw new Error('timeoutSeconds is a whole number from 1 to 120.');
      const deadline = Date.now() + (seconds as number) * 1000;
      for (;;) {
        const overview = await ask('overview');
        if (!isRecord(overview) || !overview.working || Date.now() >= deadline) return overview;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    case 'ensemble_report': {
      const { status, note, plan, step } = input;
      if (!onlyKeys(input, ['status', 'note', 'plan', 'step']) || !['working', 'waiting', 'done'].includes(status as string) || (note !== undefined && !text(note, 300)) ||
          (plan !== undefined && (!Array.isArray(plan) || plan.length > 12 || !plan.every((item) => text(item, 200)))) ||
          (step !== undefined && (!Number.isInteger(step) || (step as number) < 0 || (step as number) > 11))) throw new Error('status is working, waiting or done; note, plan and step are optional.');
      return ask('report', { status, note, plan, step });
    }
    default: throw new Error('No such tool.');
  }
}

/** Answer one JSON-RPC message. Returns nothing for a notification. */
export async function answer(message: unknown, ask: Ask): Promise<object | undefined> {
  if (!isRecord(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request.' } };
  const { id, method, params } = message;
  if (id === undefined) return undefined;
  const result = (value: object) => ({ jsonrpc: '2.0', id, result: value });
  switch (method) {
    case 'initialize': {
      const wanted = isRecord(params) ? params.protocolVersion : undefined;
      return result({ protocolVersion: PROTOCOLS.includes(wanted as string) ? wanted : PROTOCOLS[0], capabilities: { tools: {} }, serverInfo: { name: 'ensemble', version: '0.1.0' }, instructions });
    }
    case 'ping': return result({});
    case 'tools/list': return result({ tools });
    case 'tools/call':
      try {
        const value = await callTool(isRecord(params) ? params.name : undefined, isRecord(params) ? params.arguments : undefined, ask);
        return result({ content: [{ type: 'text', text: JSON.stringify(value ?? null, null, 2) }] });
      } catch (error) {
        return result({ isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : 'The request failed.' }] });
      }
    default: return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found.' } };
  }
}

/** The HTTP side: loopback callers only, the token on every request, one JSON-RPC message per POST. */
export function requestHandler(token: string, ask: Ask): http.RequestListener {
  const expected = Buffer.from(`Bearer ${token}`);
  return (request, response) => {
    const reply = (status: number, body?: object) => { response.writeHead(status, body ? { 'Content-Type': 'application/json' } : {}); response.end(body ? JSON.stringify(body) : undefined); };
    const local = (value: string | undefined) => value !== undefined && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(value);
    // A browser page must not reach this, even from this machine: it sends an Origin, and a rebinding attack sends a foreign Host.
    if (!local(request.headers.host) || request.headers.origin !== undefined) return reply(403);
    const given = Buffer.from(request.headers.authorization ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return reply(401);
    if (new URL(request.url ?? '/', 'http://127.0.0.1').pathname !== '/mcp') return reply(404);
    if (request.method !== 'POST') { response.setHeader('Allow', 'POST'); return reply(405); }
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => { size += chunk.length; if (size > MAX_BODY) { reply(413); request.destroy(); } else chunks.push(chunk); });
    request.on('end', () => {
      if (size > MAX_BODY) return;
      let message: unknown;
      try { message = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } }); }
      void answer(message, ask).then((body) => body ? reply(200, body) : reply(202), () => reply(500));
    });
  };
}

type Settings = { enabled: boolean; token: string; port: number };

/** Owns the switch: remembers whether outside control is on, and starts and stops the server to match. */
export function outsideControl(file: string, ask: Ask) {
  let server: http.Server | undefined;
  let settings: Settings | undefined;
  let error: string | undefined;

  async function load(): Promise<Settings> {
    if (settings) return settings;
    const saved = await readState(file);
    const valid = isRecord(saved) && typeof saved.enabled === 'boolean' && typeof saved.token === 'string' && /^[a-f0-9]{64}$/.test(saved.token) &&
      Number.isInteger(saved.port) && (saved.port as number) > 1023 && (saved.port as number) < 65536;
    settings = valid ? { enabled: saved.enabled as boolean, token: saved.token as string, port: saved.port as number } : { enabled: false, token: randomBytes(32).toString('hex'), port: DEFAULT_PORT };
    return settings;
  }
  const listen = (port: number, token: string) => new Promise<http.Server>((resolve, reject) => {
    const created = http.createServer(requestHandler(token, ask));
    created.once('error', reject);
    created.listen(port, '127.0.0.1', () => { created.off('error', reject); resolve(created); });
  });
  async function start() {
    const { port, token } = await load();
    if (server) return;
    // The usual port keeps the address stable for whoever connects; if it is taken, any free one will do for this session.
    server = await listen(port, token).catch(() => listen(0, token));
    error = undefined;
  }
  const stop = () => new Promise<void>((resolve) => { const closing = server; server = undefined; if (!closing) return resolve(); closing.closeAllConnections(); closing.close(() => resolve()); });

  return {
    async status(): Promise<Status> {
      const { enabled, token } = await load();
      const address = server?.address();
      return enabled && address && typeof address === 'object' ? { enabled, url: `http://127.0.0.1:${address.port}/mcp`, token } : { enabled, error };
    },
    /** Turn it on or off and remember the choice. Turning it off gives up the token, so an old connection cannot come back. */
    async set(enabled: boolean): Promise<void> {
      const current = await load();
      settings = { ...current, enabled, token: enabled ? current.token : randomBytes(32).toString('hex') };
      await writeState(file, settings);
      if (enabled) await start().catch((reason) => { error = reason instanceof Error ? reason.message : 'Could not start.'; });
      else await stop();
    },
    /** At launch: back on if the user left it on. */
    async resume(): Promise<void> {
      if ((await load()).enabled) await start().catch((reason) => { error = reason instanceof Error ? reason.message : 'Could not start.'; });
    },
    stop,
  };
}
