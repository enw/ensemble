import { askLocalModel, type LocalModel } from './local-model';

export type Turn = { role: 'user' | 'assistant'; content: string };
export type Reply = { kind: 'question'; text: string } | {
  kind: 'brief'; text: string; title: string; changes: string; staysSame: string; checks: string;
};

const MAX_INPUT = 4000;
const MAX_TURNS = 19;
const schema = {
  type: 'object', additionalProperties: false,
  properties: {
    kind: { type: 'string', enum: ['question', 'brief'] },
    text: { type: 'string' }, title: { type: 'string' },
    changes: { type: 'string' }, staysSame: { type: 'string' }, checks: { type: 'string' },
  },
  required: ['kind', 'text', 'title', 'changes', 'staysSame', 'checks'],
};

export function validateTurns(value: unknown): Turn[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_TURNS) throw new Error('Invalid conversation history.');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).sort().join(',') !== 'content,role' ||
        item.role !== (index % 2 === 0 ? 'user' : 'assistant') || typeof item.content !== 'string' ||
        !item.content.trim() || item.content.length > MAX_INPUT) throw new Error('Invalid conversation history.');
    return { role: item.role, content: item.content };
  }).map((turn) => turn as Turn);
}

export function validateReply(value: unknown): Reply {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid model response.');
  const obj = value as Record<string, unknown>;
  const keys = ['kind', 'text', 'title', 'changes', 'staysSame', 'checks'];
  if (Object.keys(obj).length !== keys.length || keys.some((key) => !(key in obj)) ||
      (obj.kind !== 'question' && obj.kind !== 'brief') ||
      keys.slice(1).some((key) => typeof obj[key] !== 'string' || (obj[key] as string).length > 2000) ||
      !(obj.text as string).trim()) throw new Error('Invalid model response.');
  if (obj.kind === 'question') return { kind: 'question', text: obj.text as string };
  if (['title', 'changes', 'staysSame', 'checks'].some((key) => !(obj[key] as string).trim())) throw new Error('Incomplete model brief.');
  return { kind: 'brief', text: obj.text as string, title: obj.title as string, changes: obj.changes as string, staysSame: obj.staysSame as string, checks: obj.checks as string };
}

const system = 'You are a PM clarifying a software change. Use only the conversation; you have not inspected code or a repository. Never assume system details, invent facts, or add requirements. If the desired behavior is unknown or vague, return kind question: ask one plain, user-facing sentence about the desired outcome, without inventing an implementation. Only return kind brief when the concrete change is known. Aim for the smallest scope the user requested; distinguish requirements from assumptions. In a brief, text must be one sentence pointing to the draft, without repeating its scope. Put changes, what stays the same, and specific checks in their fields; phrase checks as observable outcomes. Ask about other choices only if the answer would materially change what gets built. Return the requested JSON; for questions leave brief fields empty. Be concise.';

export async function askPM(turns: Turn[], model: LocalModel = askLocalModel): Promise<Reply> {
  return validateReply(await model({ system, messages: turns, schema, options: { num_predict: 1000, temperature: 0.2 }, maxResponse: 64 * 1024 }));
}
