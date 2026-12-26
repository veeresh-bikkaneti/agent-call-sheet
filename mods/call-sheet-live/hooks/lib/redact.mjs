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
// Any name that might hold a credential. isCredential() then decides from its words.
const NAMED = /\b([\w-]*(?:pass|pwd|secret|token|credential|(?:api|access|private|account)[-_]?key)[\w-]*)(["']?\s*[:=]\s*)("[^"]*"?|'[^']*'?|[^\s,;]+)/gi;
const COUNTING = /^(max|min|num|count|total|limit|used|input|output|budget)$/;

function isCredential(name, value) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    .map((w) => w.replace(/\d+$/, ""));
  // "PASS: 7" is a test result; "DB_PASS" is a password.
  const named = words.some((w, i) => /(password|passwd|pwd|secret|token|credential)s?$/.test(w) || (i > 0 && w === "pass"))
    || /(api|access|private|account|secret)key/.test(words.join(""));
  // "max_tokens: 4096" is a measure, not a secret.
  const measure = /^["']?\d+["']?$/.test(value) && words.some((w) => w === "tokens" || COUNTING.test(w));
  return named && !measure;
}

// A name that is left alone may still have a credential inside its value (a=1&token=x).
const maskNamed = (text) =>
  text.replace(NAMED, (_, name, sep, value) => name + sep + (isCredential(name, value) ? "[redacted]" : maskNamed(value)));
const BEARER = /\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi;
const AUTH_HEADER = /\b(Authorization["']?\s*:\s*["']?token)\s+[\w.~+/=-]{8,}/gi;
const FLAG = /(--(?:password|passwd|token|secret|api-key)[= ]\s*)(?:"[^"]*"?|'[^']*'?|[^\s,;]+)/gi;
// Only after curl: other commands use -u a:b for things that are not passwords.
const CURL = /\bcurl\b(?:\\\r?\n|[^\n])*/g;
const USER_PASS = /(\s(?:-[a-zA-Z]*u|--user)(?:\s|=|\\\r?\n)*["']?[^\s"':]+:)(?:"[^"]*"?|'[^']*'?|[^\s"']+)/g;
const URL_AUTH = /(\/\/[^\s/:@]*:)[^\s/@]+@/g;

export const redact = (s) =>
  maskNamed(SHAPES.reduce((t, re) => t.replace(re, "[redacted]"), s)
    .replace(BEARER, "$1 [redacted]")
    .replace(AUTH_HEADER, "$1 [redacted]")
    .replace(FLAG, "$1[redacted]")
    .replace(CURL, (cmd) => cmd.replace(USER_PASS, "$1[redacted]"))
    .replace(URL_AUTH, "$1[redacted]@"));
