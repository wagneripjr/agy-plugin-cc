import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SEMVER_BODY = '(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)';
const SEMVER_EXACT = new RegExp(`^${SEMVER_BODY}$`);
const AGY_SEMVER = new RegExp(
  `(?<![0-9A-Za-z_-])(?:\`agy\`\\s+\`?(${SEMVER_BODY})\`?|\`agy\\s+(${SEMVER_BODY})\`|agy\\s+\`?(${SEMVER_BODY})\`?)(?![0-9A-Za-z_-]|\\.\\d)`,
  'g',
);
const ADJACENT_SEMVER = new RegExp(
  `^\\s*(?:,|\\/|\\band\\b|\\bor\\b)\\s*\`?(${SEMVER_BODY})\`?(?![0-9A-Za-z_-]|\\.\\d)`,
  'i',
);
const EARLIER_SEMVER_CLAUSE = new RegExp(
  `(?:^|[\\s(\`])(?:${SEMVER_BODY})\`?\\s*(?:,|\\b(?:to|and|but)\\b)`,
  'gi',
);
const ANCHOR_CUE = /\b(?:anchors?|anchored|frozen|re-?measur(?:e|ed|ing|ements?)|measur(?:e|ed|ing|ements?)|probes?|probed|re-?verif(?:y|ied)|verif(?:y|ied))\b/i;
const CURRENT_CLAUSE_RESET = /(?:,\s*|\b(?:and|but)\s+)(?=(?:now|currently|today|re-?measur\w*|re-?run\w*|re-?verif\w*|re-?check\w*)\b)/gi;
const HISTORICAL_ADVERB = /\b(?:originally|previously|formerly|historically|initially)\b/i;
const HISTORICAL_TRANSITION = /\b(?:moved|upgraded|updated|bumped|changed|migrated|re-?measured|remeasured|advanced|shifted|drifted|up)\s+from\s+(?:the\s+)?(?:(?:prior|earlier|older|former)\s+)?$/i;
const HISTORICAL_LOCAL = /\b(?:(?:since|prior(?:\s+to)?|earlier|older|former|replac(?:e|ed|ing)|supersed(?:e|ed|ing))\s+(?:(?:the|version|anchor|engine|prior|earlier|older|former)\s+)*|was\s+)$/i;
const TRAILING_HISTORICAL = /^\s*\(\s*(?:originally|previously|formerly|historical(?:ly)?)\s*\)/i;

export const ANCHOR_DOCUMENTS = Object.freeze({
  'FR-001': Object.freeze({
    id: 'FR-001',
    path: 'docs/requirements/FR-001-agy-delegation-target.md',
    sections: Object.freeze([
      Object.freeze({ heading: 'Source', prefix: false }),
      Object.freeze({ heading: 'Frozen interfaces', prefix: false }),
    ]),
  }),
  'ADR-001': Object.freeze({
    id: 'ADR-001',
    path: 'docs/adr/ADR-001-one-agy-process-per-turn.md',
    sections: Object.freeze([
      Object.freeze({ heading: 'Context', prefix: false }),
    ]),
  }),
  'CLAUDE.md': Object.freeze({
    id: 'CLAUDE.md',
    path: 'CLAUDE.md',
    sections: Object.freeze([
      Object.freeze({ heading: 'Architecture constraints', prefix: true }),
    ]),
  }),
});

export function isSemver(value) {
  return typeof value === 'string' && SEMVER_EXACT.test(value);
}

function stripFrontmatter(text) {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
}

function matchesHeading(title, target, prefix) {
  if (!prefix) return title === target;
  if (title === target) return true;
  return title.startsWith(target) && /^[\s:(—–-]/.test(title.slice(target.length));
}

function extractSection(markdown, target, { prefix = false } = {}) {
  const lines = stripFrontmatter(markdown).split(/\r?\n/);
  const matches = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/^(?:`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const heading = /^##\s+(.+?)\s*$/.exec(trimmed);
    if (!heading) continue;
    if (matchesHeading(heading[1], target, prefix)) matches.push(i);
  }
  if (matches.length === 0) return { ok: false, reason: `missing section ## ${target}` };
  if (matches.length > 1) return { ok: false, reason: `ambiguous: multiple ## ${target} sections` };
  const start = matches[0] + 1;
  let end = lines.length;
  inFence = false;
  for (let i = start; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/^(?:`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^#{1,2}\s+/.test(trimmed)) {
      end = i;
      break;
    }
  }
  return { ok: true, content: lines.slice(start, end).join('\n') };
}

function proseParagraphs(sectionText) {
  const paragraphs = [];
  let current = [];
  let inFence = false;
  let inList = false;
  const flush = () => {
    if (current.length > 0) {
      paragraphs.push(current.join(' ').replace(/\s+/g, ' ').trim());
      current = [];
    }
  };
  for (const raw of sectionText.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (/^(?:`{3,}|~{3,})/.test(trimmed)) {
      flush();
      inFence = !inFence;
      inList = false;
      continue;
    }
    if (inFence) continue;
    if (trimmed === '' || /^#{1,6}\s+/.test(trimmed)) {
      flush();
      inList = false;
      continue;
    }
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(raw)) {
      flush();
      inList = true;
      continue;
    }
    if (inList && /^\s+/.test(raw)) continue;
    inList = false;
    current.push(trimmed);
  }
  flush();
  return paragraphs;
}

function splitSentences(paragraph) {
  return paragraph
    .split(/(?<=[.!?])(?<!\be\.g\.|\bi\.e\.|\bvs\.)\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function dropClosedPrefix(segment) {
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < segment.length; i += 1) {
    if (segment[i] === '(') depth += 1;
    else if (segment[i] === ')') {
      if (depth === 0) cut = i + 1;
      else depth -= 1;
    }
  }
  return segment.slice(cut);
}

function stripBalancedParens(text) {
  let out = text;
  while (/\([^()]*\)/.test(out)) out = out.replace(/\([^()]*\)/g, ' ');
  return out;
}

function localPrefix(segment) {
  let out = stripBalancedParens(dropClosedPrefix(segment));
  const semi = out.lastIndexOf(';');
  if (semi !== -1) out = out.slice(semi + 1);
  let lastClauseEnd = -1;
  for (const match of out.matchAll(EARLIER_SEMVER_CLAUSE)) {
    lastClauseEnd = match.index + match[0].length;
  }
  if (lastClauseEnd !== -1) out = out.slice(lastClauseEnd);
  let lastReset = -1;
  for (const match of out.matchAll(CURRENT_CLAUSE_RESET)) {
    lastReset = match.index + match[0].length;
  }
  if (lastReset !== -1) out = out.slice(lastReset);
  return out;
}

function isHistorical(prefix, following) {
  if (HISTORICAL_ADVERB.test(prefix)) return true;
  if (HISTORICAL_TRANSITION.test(prefix)) return true;
  if (HISTORICAL_LOCAL.test(prefix)) return true;
  if (/\bfrom\s+$/i.test(prefix) && /^\s+to\b/i.test(following)) return true;
  if (TRAILING_HISTORICAL.test(following)) return true;
  return false;
}

function extractCurrentAnchors(sentence) {
  if (!ANCHOR_CUE.test(sentence)) return [];
  const anchors = [];
  let cursor = 0;
  for (const match of sentence.matchAll(AGY_SEMVER)) {
    const version = match[1] ?? match[2] ?? match[3];
    const segment = sentence.slice(cursor, match.index);
    const end = match.index + match[0].length;
    const following = sentence.slice(end);
    cursor = end;
    const prefix = localPrefix(segment);
    if (isHistorical(prefix, following)) continue;
    anchors.push(version);
    let tail = following;
    while (true) {
      const extra = ADJACENT_SEMVER.exec(tail);
      if (!extra) break;
      anchors.push(extra[1]);
      tail = tail.slice(extra[0].length);
    }
  }
  return anchors;
}

function parseSectionAnchor(markdown, { heading, prefix }) {
  const section = extractSection(markdown, heading, { prefix });
  if (!section.ok) return { heading, ok: false, summary: section.reason };
  const found = [];
  for (const paragraph of proseParagraphs(section.content)) {
    for (const sentence of splitSentences(paragraph)) {
      found.push(...extractCurrentAnchors(sentence));
    }
  }
  const unique = [...new Set(found)];
  if (unique.length === 0) return { heading, ok: false, summary: `no current agy anchor in ## ${heading}` };
  if (unique.length > 1) return { heading, ok: false, summary: `conflicting current agy anchors in ## ${heading} (${unique.join(', ')})` };
  return { heading, ok: true, version: unique[0] };
}

export function parseDocumentAnchor(markdown, spec) {
  const sections = spec.sections.map((section) => parseSectionAnchor(markdown, section));
  if (sections.some((result) => !result.ok)) {
    const summary = sections.length === 1
      ? sections[0].summary
      : sections.map((result) => `## ${result.heading}: ${result.ok ? result.version : result.summary}`).join('; ');
    return { id: spec.id, path: spec.path, ok: false, summary, sections };
  }
  const versions = [...new Set(sections.map((result) => result.version))];
  if (versions.length > 1) {
    const detail = sections.map((result) => `## ${result.heading}: ${result.version}`).join(', ');
    return { id: spec.id, path: spec.path, ok: false, summary: `conflicting (${detail})`, sections };
  }
  return { id: spec.id, path: spec.path, ok: true, version: versions[0], sections };
}

export function readDocumentAnchor(repoRoot, id) {
  const spec = ANCHOR_DOCUMENTS[id];
  if (!spec) throw new Error(`unknown anchor document ${id}`);
  const fullPath = join(repoRoot, spec.path);
  if (!existsSync(fullPath)) return { id: spec.id, path: spec.path, ok: false, summary: 'file missing' };
  return parseDocumentAnchor(readFileSync(fullPath, 'utf8'), spec);
}

export function readEngineAnchors(repoRoot, ids = ['FR-001', 'ADR-001', 'CLAUDE.md']) {
  return ids.map((id) => readDocumentAnchor(repoRoot, id));
}
