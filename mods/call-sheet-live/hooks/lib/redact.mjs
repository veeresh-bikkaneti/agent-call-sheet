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
const NAMED = /\b([\w-]*(?:password|passwd|secret|token|api[-_]?key|access[-_]?key|account[-_]?key|private[-_]?key|credential|_pass|_pwd)[\w-]*["']?\s*[:=]\s*)(?:"[^"]*"?|'[^']*'?|[^\s,;]+)/gi;
const BEARER = /\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi;
const AUTH_HEADER = /\b(Authorization:\s*token)\s+[\w.~+/=-]{8,}/gi;
const FLAG = /(--(?:password|passwd|token|secret|api-key)[= ]\s*)(?:"[^"]*"?|'[^']*'?|[^\s,;]+)/gi;
const USER_PASS = /(\s-u\s+[\w.@-]+:)(?!\d+\b)[^\s"']+/g;
const URL_AUTH = /(\/\/[^\s/:@]*:)[^\s/@]+@/g;

export const redact = (s) =>
  SHAPES.reduce((t, re) => t.replace(re, "[redacted]"), s)
    .replace(BEARER, "$1 [redacted]")
    .replace(AUTH_HEADER, "$1 [redacted]")
    .replace(FLAG, "$1[redacted]")
    .replace(USER_PASS, "$1[redacted]")
    .replace(URL_AUTH, "$1[redacted]@")
    .replace(NAMED, "$1[redacted]");
