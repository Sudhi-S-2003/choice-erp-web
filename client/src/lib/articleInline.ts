// The inline marks a guide's text may carry (choice-doc plans/0.1.0/SUPPORT-SERVICE-CONTRACT.md section 2): **bold**,
// `code` and [words](target). Pure: text in, tokens out; components/ArticleBody.tsx draws the tokens as elements, so nothing
// here is ever HTML. A link goes somewhere only when its target is a path inside this app (drawn with the router) or an
// https address (a new tab, rel="noopener noreferrer"); any other target (javascript:, http:, mailto:, //host, a backslash)
// shows its words as plain text. A mark left open (a lone ** or `) is text as typed.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string; external: boolean };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** A path inside this app: starts with one slash, no backslash, space or control character. */
export function isAppPath(target: string): boolean {
  return target.startsWith('/') && !target.startsWith('//') && !target.includes('\\') && !/\s/.test(target) && !CONTROL.test(target) && target.length <= 500;
}

/** An https address with a host, and nothing that would read as another scheme or a user name trick. */
export function isHttpsUrl(target: string): boolean {
  if (!target.toLowerCase().startsWith('https://') || /\s/.test(target) || CONTROL.test(target) || target.includes('\\') || target.length > 2000) return false;
  try {
    const u = new URL(target);
    return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Where a link may go: 'app', 'web', or null (its words show as text). */
export const linkKind = (target: string): 'app' | 'web' | null => (isAppPath(target) ? 'app' : isHttpsUrl(target) ? 'web' : null);

const LINK = /^\[([^\]\n]+)\]\(([^)\s]*)\)/;

function push(out: Inline[], token: Inline) {
  const last = out[out.length - 1];
  if (token.kind === 'text' && last?.kind === 'text') last.text += token.text;
  else if (token.kind !== 'text' || token.text) out.push(token);
}

function parse(src: string, inBold: boolean): Inline[] {
  const out: Inline[] = [];
  let i = 0;
  let plain = '';
  const flush = () => {
    if (plain) push(out, { kind: 'text', text: plain });
    plain = '';
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '`') {
      const end = src.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        push(out, { kind: 'code', text: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    } else if (c === '*' && src[i + 1] === '*' && !inBold) {
      const end = src.indexOf('**', i + 2);
      if (end > i + 2) {
        flush();
        push(out, { kind: 'bold', children: parse(src.slice(i + 2, end), true) });
        i = end + 2;
        continue;
      }
    } else if (c === '[') {
      const m = LINK.exec(src.slice(i));
      if (m) {
        flush();
        const [whole, words, target] = m;
        const kind = linkKind(target);
        if (kind) push(out, { kind: 'link', text: words, href: target, external: kind === 'web' });
        else push(out, { kind: 'text', text: words });
        i += whole.length;
        continue;
      }
    }
    plain += c;
    i += 1;
  }
  flush();
  return out;
}

/** The tokens of one line of a guide's text. */
export const parseInline = (src: string): Inline[] => parse(src ?? '', false);

/** The plain words of a text, marks taken out ("Run **this**" → "Run this"): for anchors, labels and counts. */
export function inlineText(src: string): string {
  const walk = (t: Inline[]): string => t.map((x) => (x.kind === 'bold' ? walk(x.children) : x.text)).join('');
  return walk(parseInline(src));
}

/** Link targets in a text that go nowhere (shown as text): the editor names them so they can be fixed before saving. */
export function badLinkTargets(src: string): string[] {
  const out: string[] = [];
  const re = /\[([^\]\n]+)\]\(([^)\s]*)\)/g;
  for (let m = re.exec(src ?? ''); m; m = re.exec(src)) if (!linkKind(m[2])) out.push(m[2] || '(empty)');
  return out;
}
