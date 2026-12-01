import React from "react";

/**
 * Renders a message's Markdown as React elements: headings, paragraphs, lists, quotes, rules, fenced code and tables,
 * with inline code, bold, italic and links. Text never becomes HTML, so untrusted model output cannot inject markup.
 * Links are shown but not followable, because the window refuses navigation.
 */
export function Markdown({ text }: { text: string }) {
  return <div className="markdown">{blocks(text.replace(/\r\n?/g, "\n").split("\n"))}</div>;
}

const fence = /^\s*```/;
const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const rule = /^\s*([-*_])(\s*\1){2,}\s*$/;
const quote = /^\s*>\s?/;
const bullet = /^\s*[-*+]\s+/;
const numbered = /^\s*\d+[.)]\s+/;
const divider = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
const startsTable = (lines: string[], index: number) =>
  lines[index].includes("|") && index + 1 < lines.length && lines[index + 1].includes("-") && divider.test(lines[index + 1]) &&
  cells(lines[index]).length === cells(lines[index + 1]).length;
const startsBlock = (lines: string[], index: number) =>
  [fence, heading, rule, quote, bullet, numbered].some((pattern) => pattern.test(lines[index])) || startsTable(lines, index);

function blocks(lines: string[]): React.ReactNode[] {
  const result: React.ReactNode[] = [];
  let index = 0;
  const take = (pattern: RegExp) => {
    const taken: string[] = [];
    while (index < lines.length && pattern.test(lines[index])) taken.push(lines[index++].replace(pattern, ""));
    return taken;
  };
  while (index < lines.length) {
    const line = lines[index];
    const key = result.length;
    if (!line.trim()) { index++; continue; }
    if (fence.test(line)) {
      const code: string[] = [];
      index++;
      while (index < lines.length && !fence.test(lines[index])) code.push(lines[index++]);
      index++;
      result.push(<pre key={key}><code>{code.join("\n")}</code></pre>);
    } else if (heading.test(line)) {
      const [, marks, content] = line.match(heading)!;
      index++;
      result.push(React.createElement(`h${Math.min(marks.length + 2, 6)}`, { key }, inline(content)));
    } else if (rule.test(line)) {
      index++;
      result.push(<hr key={key} />);
    } else if (startsTable(lines, index)) {
      const head = cells(line);
      const align = cells(lines[index + 1]).map((cell) => cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : undefined);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && lines[index].trim() && lines[index].includes("|")) rows.push(cells(lines[index++]));
      result.push(
        <div className="markdown-table" key={key}>
          <table>
            <thead><tr>{head.map((cell, column) => <th key={column} style={{ textAlign: align[column] }}>{inline(cell)}</th>)}</tr></thead>
            <tbody>{rows.map((row, r) => <tr key={r}>{head.map((_, column) => <td key={column} style={{ textAlign: align[column] }}>{inline(row[column] ?? "")}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
    } else if (quote.test(line)) {
      result.push(<blockquote key={key}>{blocks(take(quote))}</blockquote>);
    } else if (bullet.test(line) || numbered.test(line)) {
      const pattern = bullet.test(line) ? bullet : numbered;
      const items = take(pattern).map((item, i) => <li key={i}>{inline(item)}</li>);
      result.push(pattern === bullet ? <ul key={key}>{items}</ul> : <ol key={key}>{items}</ol>);
    } else {
      const paragraph = [lines[index++]];
      while (index < lines.length && lines[index].trim() && !startsBlock(lines, index)) paragraph.push(lines[index++]);
      result.push(<p key={key}>{inline(paragraph.join("\n"))}</p>);
    }
  }
  return result;
}

const token = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|\*[^*\s](?:[^*\n]*[^*\s])?\*|\[[^\]\n]+\]\([^)\s]+\))/;

function inline(text: string): React.ReactNode[] {
  return text.split(token).map((part, key) => {
    if (!token.test(part) || part.match(token)![0] !== part) return part;
    if (part.startsWith("`")) return <code key={key}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={key}>{inline(part.slice(2, -2))}</strong>;
    if (part.startsWith("*")) return <em key={key}>{inline(part.slice(1, -1))}</em>;
    const [, label, address] = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!;
    return <span className="markdown-link" key={key} title={address}>{label}</span>;
  });
}
