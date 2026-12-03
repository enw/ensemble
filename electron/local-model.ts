import http from 'node:http';

export type Message = { role: 'user' | 'assistant'; content: string };
export type ModelRequest = {
  system: string;
  messages: Message[];
  /** JSON schema the reply must follow. */
  schema: object;
  options: object;
  /** Largest accepted response body, in bytes. */
  maxResponse: number;
};
/** What looks like a credential. Text that matches is never sent to the model. */
export const secret = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[a-zA-Z0-9_-]{20,}|gh[pousr]_[a-zA-Z0-9]{20,}|AKIA[A-Z0-9]{16})\b|\b(?:api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"]/i;

/** Ask the local model one question and get its reply as parsed JSON. Callers validate the reply's shape. */
export type LocalModel = (request: ModelRequest) => Promise<unknown>;

/** The fixed loopback Ollama endpoint. Nothing about it is configurable. */
export const askLocalModel: LocalModel = ({ system, messages, schema, options, maxResponse }) => {
  const body = JSON.stringify({
    model: 'qwen3.5:4b', stream: false, think: false, format: schema, options,
    messages: [{ role: 'system', content: system }, ...messages],
  });
  return new Promise((resolve, reject) => {
    const request = http.request({ hostname: '127.0.0.1', port: 11434, path: '/api/chat', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, agent: false }, (response) => {
      if (response.statusCode !== 200) { response.resume(); reject(new Error(`Local model returned HTTP ${response.statusCode}.`)); return; }
      let size = 0;
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxResponse) { request.destroy(new Error('Model response too large.')); return; }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('Local model response interrupted.')));
      response.on('end', () => {
        try {
          const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (typeof result?.message?.content !== 'string') throw new Error('Invalid model response.');
          resolve(JSON.parse(result.message.content));
        } catch { reject(new Error('Invalid model response.')); }
      });
    });
    const timer = setTimeout(() => request.destroy(new Error('Local model timed out.')), 120000);
    request.on('close', () => clearTimeout(timer));
    request.on('error', reject);
    request.end(body);
  });
};

/** A model that answers from a function and records every request, for tests. */
export function inMemoryModel(reply: (request: ModelRequest) => unknown): LocalModel & { requests: ModelRequest[] } {
  const requests: ModelRequest[] = [];
  return Object.assign(async (request: ModelRequest) => { requests.push(request); return reply(request); }, { requests });
}
