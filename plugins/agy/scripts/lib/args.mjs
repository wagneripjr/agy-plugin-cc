const VALUELESS = new Set(['--background', '--wait', '--fresh', '--json']);
const VALUED = new Set(['--resume', '--model', '--effort', '--max-wait-ms']);
const ONCE = new Set(['--wait', '--json', '--max-wait-ms']);

export function parseDelegation(argv) {
  const options = {};
  let i = 0;
  while (i < argv.length) {
    const token = argv[i];
    if (token === '--') {
      i += 1;
      break;
    }
    if (ONCE.has(token) && options[token.slice(2)] !== undefined) return null;
    if (VALUELESS.has(token)) {
      options[token.slice(2)] = true;
      i += 1;
      continue;
    }
    if (VALUED.has(token)) {
      if (i + 1 >= argv.length) return null;
      const value = token === '--max-wait-ms' ? parseBound(argv[i + 1]) : argv[i + 1];
      if (value === null) return null;
      options[token.slice(2)] = value;
      i += 2;
      continue;
    }
    break;
  }
  return { options, text: argv.slice(i).join(' ') };
}

export const DEFAULT_BOUND_MS = 540000;
const LARGEST_BOUND_MS = 2147483647;

export function parseBound(text) {
  if (!/^[1-9][0-9]*$/.test(text ?? '')) return null;
  const value = Number(text);
  return value <= LARGEST_BOUND_MS ? value : null;
}

const STATUS_FLAGS = new Set(['--wait', '--timeout-ms', '--json']);

export function parseStatus(flags) {
  const options = {};
  for (let i = 0; i < flags.length; i += 1) {
    const flag = flags[i];
    if (!STATUS_FLAGS.has(flag) || options[flag] !== undefined) return null;
    if (flag === '--timeout-ms') {
      i += 1;
      options[flag] = parseBound(flags[i]);
      if (options[flag] === null) return null;
    } else {
      options[flag] = true;
    }
  }
  if (options['--timeout-ms'] !== undefined && !options['--wait']) return null;
  return { wait: options['--wait'] === true, json: options['--json'] === true, timeoutMs: options['--timeout-ms'] ?? DEFAULT_BOUND_MS };
}
