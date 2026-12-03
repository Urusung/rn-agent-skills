#!/usr/bin/env node
/**
 * Repository sanitization guard for public release.
 *
 * Detects accidental leaks of personal home paths, credentials/tokens,
 * non-example email addresses, and optional extra forbidden terms supplied via:
 *   - EXTRA_FORBIDDEN_TERMS="term1,term2"
 *   - .sanitization-terms.local.txt (gitignored, one term per line)
 *
 * Zero external dependencies.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set([".git", "node_modules"]);
const SKIP_FILES = new Set([".sanitization-terms.local.txt"]);
const TEXT_EXTENSIONS = new Set([
  ".md",
  ".mjs",
  ".cjs",
  ".js",
  ".ts",
  ".tsx",
  ".json",
  ".yaml",
  ".yml",
  ".sh",
  ".txt",
]);

const ALLOWED_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "example.invalid",
  "users.noreply.github.com",
]);

const BUILTIN_RULES = [
  {
    id: "personal-home-path",
    pattern: /(?:\/Users\/[A-Za-z0-9._-]+|\/home\/[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+)/g,
    message: "Personal home directory path detected",
  },
  {
    id: "secret-token",
    pattern: /\b(?:ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:proj-)?[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/g,
    message: "Potential API token or credential detected",
  },
  {
    id: "private-key-header",
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
    message: "Private key header detected",
  },
];

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

function walkTextFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTextFiles(full, out);
    } else if (entry.isFile() && !SKIP_FILES.has(entry.name)) {
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext) || entry.name === "LICENSE" || entry.name === ".gitignore") {
        out.push(full);
      }
    }
  }
  return out;
}

export function loadExtraTerms(rootDir, envValue = process.env.EXTRA_FORBIDDEN_TERMS) {
  const terms = [];
  if (envValue) {
    for (const raw of envValue.split(",")) {
      const trimmed = raw.trim();
      if (trimmed) terms.push(trimmed);
    }
  }
  const localFile = path.join(rootDir, ".sanitization-terms.local.txt");
  if (fs.existsSync(localFile)) {
    const content = fs.readFileSync(localFile, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith("#")) terms.push(trimmed);
    }
  }
  return [...new Set(terms)];
}

export function scanContent(text, relPath, extraTerms = []) {
  const findings = [];
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNumber = i + 1;

    for (const rule of BUILTIN_RULES) {
      rule.pattern.lastIndex = 0;
      let match;
      while ((match = rule.pattern.exec(line)) !== null) {
        findings.push({
          file: relPath,
          line: lineNumber,
          rule: rule.id,
          match: match[0],
          message: rule.message,
        });
      }
    }

    EMAIL_PATTERN.lastIndex = 0;
    let emailMatch;
    while ((emailMatch = EMAIL_PATTERN.exec(line)) !== null) {
      const domain = emailMatch[1].toLowerCase();
      if (!ALLOWED_EMAIL_DOMAINS.has(domain)) {
        findings.push({
          file: relPath,
          line: lineNumber,
          rule: "non-example-email",
          match: emailMatch[0],
          message: `Non-example email domain "${domain}"`,
        });
      }
    }

    const lowerLine = line.toLowerCase();
    for (const term of extraTerms) {
      if (lowerLine.includes(term.toLowerCase())) {
        findings.push({
          file: relPath,
          line: lineNumber,
          rule: "extra-forbidden-term",
          match: term,
          message: `Forbidden term "${term}" matched`,
        });
      }
    }
  }

  return findings;
}

export function checkSanitization(rootDir, options = {}) {
  const extraTerms = options.extraTerms ?? loadExtraTerms(rootDir);
  const files = walkTextFiles(rootDir).sort();
  const findings = [];

  for (const file of files) {
    const relPath = path.relative(rootDir, file).split(path.sep).join("/");
    // Skip this script's own unit test file when scanning built-in fixture regexes if requested,
    // though tests construct synthetic strings cleanly so they do not trigger false positives.
    const content = fs.readFileSync(file, "utf8");
    findings.push(...scanContent(content, relPath, extraTerms));
  }

  return { fileCount: files.length, extraTermCount: extraTerms.length, findings };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const rootDir = path.resolve(process.argv[2] ?? process.cwd());
  const { fileCount, extraTermCount, findings } = checkSanitization(rootDir);
  if (findings.length > 0) {
    console.error(`Sanitization check failed (${findings.length} finding(s) across ${fileCount} files):`);
    for (const f of findings) {
      console.error(`  - ${f.file}:${f.line} [${f.rule}] ${f.message}: ${f.match}`);
    }
    process.exit(1);
  }
  console.log(
    `Sanitization check passed (${fileCount} files scanned, ${extraTermCount} extra term(s), 0 findings).`,
  );
}
