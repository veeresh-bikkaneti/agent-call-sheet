// Masks common credential shapes. A safety net for text we store, not a guarantee.
const SHAPES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\beyJ[\w-]{8,}\.[\w-]+\.[\w-]*/g,
  /\b(?:sk|pk|rk)[-_][\w-]{8,}/g,
  /\b(?:gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|npm_|hf_|AIza)[\w-]{8,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{12,}/g,
  /\bya29\.[\w-]{8,}|\bSG\.[\w-]{8,}\.[\w-]+|\bwhsec_\w{8,}/g,
  /https:\/\/hooks\.slack\.com\/services\/[\w/-]+/g,
];
// Broad on purpose: hiding a word too many is the safer mistake.
const CREDENTIAL = /password|passwd|passphrase|passcode|passkey|secret|token|credential|(?:api|access|account|private)[-_]?key|[-_](?:pass|pwd)(?![a-z])/i;
// Names that only look like credentials.
const PLAIN = /^(?:(?:max|min|total|input|output|num)[-_])?tokens$|(?:^|[-_])token[-_](?:count|limit|type)$|^tokenizer$|^secretary$/i;
// The lookbehind makes a name start only once, so a long run of them stays linear.
const NAME = /(?<![\w-])([\w-]+)["']?\s*[:=]\s*/g;
const VALUE = /"[^"]*"?|'[^']*'?|[^\s,;]+/y;

function maskNamed(text) {
  let out = "";
  let done = 0;
  for (const m of text.matchAll(NAME)) {
    const start = m.index + m[0].length;
    if (start < done || !CREDENTIAL.test(m[1]) || PLAIN.test(m[1])) continue;
    VALUE.lastIndex = start;
    const value = VALUE.exec(text)?.[0];
    // "token: password: x" - the value is another name; its own turn masks x.
    if (!value || /^[\w-]+[:=]$/.test(value)) continue;
    out += `${text.slice(done, start)}[redacted]`;
    done = start + value.length;
  }
  return out + text.slice(done);
}
const BEARER = /\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi;
const AUTH_HEADER = /\b(Authorization["']?\s*:\s*["']?token)\s+[\w.~+/=-]{8,}/gi;
const FLAG = /(--(?:password|passwd|token|secret|api-key)[= ]\s*)(?:"[^"]*"?|'[^']*'?|[^\s,;]+)/gi;
// Only after curl: other commands use -u a:b for things that are not passwords.
// One command: a pipe or ; ends it, unless it is inside quotes.
const CURL = /\bcurl\b(?:\\\r?\n|"[^"\n]*"|'[^'\n]*'|[^\n|;&"'])*/g;
const USER_PASS = /(\s(?:-[a-zA-Z]*u|--user)(?:\s|=|\\\r?\n)*["']?[^\s"':]+:)(?:"[^"]*"?|'[^']*'?|[^\s"']+)/g;
const URL_AUTH = /(\/\/[^\s/:@]*:)[^\s/@]+@/g;

export const redact = (s) =>
  maskNamed(SHAPES.reduce((t, re) => t.replace(re, "[redacted]"), s)
    .replace(BEARER, "$1 [redacted]")
    .replace(AUTH_HEADER, "$1 [redacted]")
    .replace(FLAG, "$1[redacted]")
    .replace(CURL, (cmd) => cmd.replace(USER_PASS, "$1[redacted]"))
    .replace(URL_AUTH, "$1[redacted]@"));
