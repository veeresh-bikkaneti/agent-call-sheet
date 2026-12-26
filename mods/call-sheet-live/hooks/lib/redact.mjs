// Masks common credential shapes. A safety net for text we store, not a guarantee.
const SHAPES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\beyJ[\w-]{8,}\.[\w-]+\.[\w-]*/g,
  /\b(?:sk|pk|rk)[-_][\w-]{8,}/g,
  /\b(?:gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|npm_|hf_|AIza)[\w-]{8,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{12,}/g,
];
const NAMED = /\b([\w-]*(?:password|passwd|secret|token|api[-_]?key|access[-_]?key)["']?\s*[:=]\s*)(?:"[^"]*"?|'[^']*'?|[^\s,;]+)/gi;
const BEARER = /\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi;
const URL_AUTH = /(\/\/[^\s/:@]+:)[^\s/@]+@/g;

export const redact = (s) =>
  SHAPES.reduce((t, re) => t.replace(re, "[redacted]"), s)
    .replace(BEARER, "$1 [redacted]")
    .replace(URL_AUTH, "$1[redacted]@")
    .replace(NAMED, "$1[redacted]");
