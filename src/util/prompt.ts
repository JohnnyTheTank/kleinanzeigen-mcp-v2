import { createInterface } from 'node:readline/promises';

export class PromptCancelled extends Error {
  override name = 'PromptCancelled';
}

/** Asks for one line in the terminal. With `hidden`, the input is not echoed (for passwords). */
export async function ask(question: string, { hidden = false } = {}): Promise<string> {
  if (!hidden) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return (await rl.question(question)).trim();
    } finally {
      rl.close();
    }
  }
  const stdin = process.stdin;
  process.stdout.write(question);
  return new Promise<string>((resolve, reject) => {
    let value = '';
    const finish = (err?: Error) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
      if (err) reject(err);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return finish();
        // Ctrl+C and Ctrl+D: raw mode swallows the signal, so stop here.
        if (ch === '\u0003' || ch === '\u0004') return finish(new PromptCancelled());
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.on('data', onData);
    stdin.resume();
  });
}
