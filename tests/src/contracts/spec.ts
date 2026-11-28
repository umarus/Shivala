import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Reads the tables of docs/SPEC.md, so that the contract tests follow the specification itself
 * and not a copy of it: a message or a call added to SPEC §5 / §6 appears here by itself.
 */

const docPath = (name: string): string => fileURLToPath(new URL(`../../../docs/${name}`, import.meta.url));

export function readDoc(name: string): string {
  return readFileSync(docPath(name), 'utf8');
}

/** Text of a `## N. …` section of a document, title line excluded. */
export function sectionOf(doc: string, number: number): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`## ${String(number)}. `));
  if (start < 0) {
    throw new Error(`section ${String(number)} not found`);
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** Cells of every data row of the first Markdown table found in `text`. */
export function tableRows(text: string): readonly (readonly string[])[] {
  const rows = text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .slice(1, line.lastIndexOf('|'))
        .split('|')
        .map((cell) => cell.trim()),
    );
  // Drop the header and the `---` separator.
  return rows.filter((cells, index) => index > 0 && !cells.every((cell) => /^-+$/.test(cell)));
}

const backticked = (cell: string): readonly string[] => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');

export interface SpecMessage {
  readonly type: string;
  readonly direction: 'CLIENT_TO_SERVER' | 'SERVER_TO_CLIENT';
  /** Field names written in back-quotes in the "Contenu principal" column. */
  readonly fields: readonly string[];
  readonly when: string;
}

/** The messages of the SPEC §5 table. A row such as `feed.bet` / `feed.cashout` gives two. */
export function specMessages(): readonly SpecMessage[] {
  const rows = tableRows(sectionOf(readDoc('SPEC.md'), 5));
  return rows.flatMap((cells) => {
    const [sense = '', names = '', content = '', when = ''] = cells;
    const direction = sense.startsWith('Client') ? ('CLIENT_TO_SERVER' as const) : ('SERVER_TO_CLIENT' as const);
    return backticked(names).map((type) => ({ type, direction, fields: backticked(content), when }));
  });
}

export interface SpecWalletCall {
  readonly method: string;
  readonly path: string;
  /** Field names written in back-quotes in the "Champs" column, request then response. */
  readonly fields: readonly string[];
}

/** The calls of the SPEC §6 table. */
export function specWalletCalls(): readonly SpecWalletCall[] {
  const rows = tableRows(sectionOf(readDoc('SPEC.md'), 6));
  return rows.map((cells) => {
    const [call = '', , fields = ''] = cells;
    const [method = '', path = ''] = (backticked(call)[0] ?? '').split(' ');
    return { method, path, fields: backticked(fields) };
  });
}

/** Every fenced block of a document whose info string is `language`. */
export function codeBlocks(doc: string, language: string): readonly string[] {
  const blocks: string[] = [];
  const pattern = new RegExp('```' + language + '\\n([\\s\\S]*?)```', 'g');
  for (const match of doc.matchAll(pattern)) {
    blocks.push(match[1] ?? '');
  }
  return blocks;
}
