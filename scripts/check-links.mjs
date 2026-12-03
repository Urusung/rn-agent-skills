#!/usr/bin/env node
/**
 * Validates relative Markdown links, GitHub-style heading anchors, and
 * SKILL.md YAML frontmatter across the repository. Zero external dependencies.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set([".git", "node_modules"]);

function walkMarkdown(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdown(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      out.push(full);
    }
  }
  return out;
}

export function slugifyHeading(raw) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

function stripFencedCode(markdown) {
  const lines = markdown.split(/\r?\n/);
  const result = [];
  let inFence = false;
  let fenceChar = "";
  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      result.push("");
      continue;
    }
    result.push(inFence ? "" : line);
  }
  return result.join("\n");
}

export function extractAnchors(markdown) {
  const cleaned = stripFencedCode(markdown);
  const anchors = new Set();
  const counts = new Map();
  for (const line of cleaned.split(/\r?\n/)) {
    const match = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (!match) continue;
    const base = slugifyHeading(match[1]);
    if (!base) continue;
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    anchors.add(seen === 0 ? base : `${base}-${seen}`);
  }
  return anchors;
}

function extractRelativeLinks(markdown) {
  const cleaned = stripFencedCode(markdown);
  const links = [];
  const lines = cleaned.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    // Strip inline code spans so example links inside backticks are ignored.
    const line = lines[i].replace(/`[^`]*`/g, "");
    for (const match of line.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1];
      if (/^(?:https?:|mailto:|tel:)/i.test(target)) continue;
      links.push({ target, line: i + 1 });
    }
  }
  return links;
}

function checkSkillFrontmatter(rootDir, errors) {
  const skillsDir = path.join(rootDir, "skills");
  if (!fs.existsSync(skillsDir)) return;
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const skillMd = path.join(skillsDir, entry.name, "SKILL.md");
    if (!fs.existsSync(skillMd)) {
      errors.push(`skills/${entry.name}: missing SKILL.md`);
      continue;
    }
    const content = fs.readFileSync(skillMd, "utf8");
    const fm = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fm) {
      errors.push(`skills/${entry.name}/SKILL.md: missing YAML frontmatter`);
      continue;
    }
    const nameMatch = fm[1].match(/^name:\s*(.+)$/m);
    const descMatch = fm[1].match(/^description:\s*(.+)$/m);
    const declaredName = nameMatch?.[1]?.trim().replace(/^["']|["']$/g, "");
    if (!declaredName) {
      errors.push(`skills/${entry.name}/SKILL.md: missing frontmatter name`);
    } else if (declaredName !== entry.name) {
      errors.push(
        `skills/${entry.name}/SKILL.md: frontmatter name "${declaredName}" does not match directory "${entry.name}"`,
      );
    }
    if (!descMatch?.[1]?.trim()) {
      errors.push(`skills/${entry.name}/SKILL.md: missing frontmatter description`);
    }
  }
}

export function checkRepositoryLinks(rootDir) {
  const mdFiles = walkMarkdown(rootDir).sort();
  const anchorCache = new Map();
  const getAnchors = (filePath) => {
    if (!anchorCache.has(filePath)) {
      anchorCache.set(filePath, extractAnchors(fs.readFileSync(filePath, "utf8")));
    }
    return anchorCache.get(filePath);
  };

  const errors = [];
  checkSkillFrontmatter(rootDir, errors);

  for (const file of mdFiles) {
    const relFile = path.relative(rootDir, file).split(path.sep).join("/");
    const content = fs.readFileSync(file, "utf8");
    for (const { target, line } of extractRelativeLinks(content)) {
      const [rawPath, rawAnchor] = target.split("#");
      const resolved = rawPath ? path.resolve(path.dirname(file), decodeURIComponent(rawPath)) : file;
      if (!fs.existsSync(resolved)) {
        errors.push(`${relFile}:${line} -> missing target "${target}"`);
        continue;
      }
      if (rawAnchor) {
        if (fs.statSync(resolved).isDirectory()) {
          errors.push(`${relFile}:${line} -> anchor on directory "${target}"`);
          continue;
        }
        const decodedAnchor = decodeURIComponent(rawAnchor).toLowerCase();
        // Allow explicit GitHub line anchors (#L10 or #L10-L20) on non-markdown files,
        // otherwise require a matching heading slug.
        if (!/^l\d+(?:-l\d+)?$/.test(decodedAnchor)) {
          const anchors = getAnchors(resolved);
          if (!anchors.has(decodedAnchor)) {
            errors.push(`${relFile}:${line} -> missing anchor "#${rawAnchor}" in "${target}"`);
          }
        }
      }
    }
  }

  return { fileCount: mdFiles.length, errors };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const rootDir = path.resolve(process.argv[2] ?? process.cwd());
  const { fileCount, errors } = checkRepositoryLinks(rootDir);
  if (errors.length > 0) {
    console.error(`Link & frontmatter check failed (${errors.length} error(s) across ${fileCount} Markdown files):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log(`Link & frontmatter check passed (${fileCount} Markdown files, 0 errors).`);
}
