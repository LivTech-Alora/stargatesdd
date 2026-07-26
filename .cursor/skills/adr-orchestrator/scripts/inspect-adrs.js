#!/usr/bin/env node

"use strict";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../..");
const liveRoot = path.join(repoRoot, "docs", "adr");
const archiveRoot = path.join(repoRoot, "docs", "Archive", "adr");
const indexPath = path.join(liveRoot, "README.md");
const includeArchive = process.argv.includes("--include-archive");
const canonicalAdrName = /^(\d{4})-(.+)\.md$/i;

function toPosix(filePath) {
  return path.relative(repoRoot, filePath).split(path.sep).join("/");
}

function readText(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function listFiles(folder, status) {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).flatMap((name) => {
    const match = name.match(canonicalAdrName);
    if (!match) return [];
    const filePath = path.join(folder, name);
    if (!fs.statSync(filePath).isFile()) return [];
    return [{ id: match[1], titleFromName: match[2], status, filePath }];
  });
}

function parseIndex(markdown) {
  const entries = [];
  const linkPattern = /\[([0-9]{4})\]\(([^)]+)\)/gi;
  let match;
  while ((match = linkPattern.exec(markdown)) !== null) {
    const target = match[2].split("#")[0].split("?")[0];
    entries.push({
      id: match[1],
      target,
      resolvedPath: path.resolve(path.dirname(indexPath), target),
    });
  }
  return entries;
}

function titleFrom(markdown, fallback) {
  const heading = markdown.match(/^#\s+(?:ADR[- ]?[0-9]{4}\s*(?:—|-|:)\s*)?(.+)$/im);
  return heading ? heading[1].trim() : fallback.replace(/-/g, " ");
}

function checkboxCounts(markdown) {
  return {
    done: (markdown.match(/^\s*[-*]\s+\[[xX]\]\s+/gm) || []).length,
    inProgress: (markdown.match(/^\s*[-*]\s+\[~\]\s+/gm) || []).length,
    todo: (markdown.match(/^\s*[-*]\s+\[ \]\s+/gm) || []).length,
  };
}

function duplicateValues(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts.entries()].filter(([, count]) => count > 1).map(([value]) => value);
}

function main() {
  if (!fs.existsSync(indexPath)) throw new Error(`ADR index not found: ${toPosix(indexPath)}`);

  const indexEntries = parseIndex(readText(indexPath));
  const files = [
    ...listFiles(liveRoot, "pending"),
    ...(includeArchive ? listFiles(archiveRoot, "implemented") : []),
  ];
  const adrs = files
    .map((file) => {
      const markdown = readText(file.filePath);
      return {
        id: file.id,
        title: titleFrom(markdown, file.titleFromName),
        status: file.status,
        path: toPosix(file.filePath),
        phases: checkboxCounts(markdown),
        hasNextSessionPrompt: /^##\s+Next-session prompt\s*$/im.test(markdown),
      };
    })
    .sort((left, right) => left.id.localeCompare(right.id));

  const liveFiles = files.filter((file) => file.status === "pending");
  const indexedLivePaths = new Set(
    indexEntries
      .map((entry) => path.normalize(entry.resolvedPath).toLowerCase())
      .filter((entryPath) => entryPath.startsWith(path.normalize(liveRoot).toLowerCase())),
  );
  const issues = {
    duplicateIds: duplicateValues(files.map((file) => file.id)).sort(),
    indexWithoutFiles: indexEntries
      .filter((entry) => !fs.existsSync(entry.resolvedPath))
      .map((entry) => ({ id: entry.id, target: entry.target })),
    filesNotInIndex: liveFiles
      .filter((file) => !indexedLivePaths.has(path.normalize(file.filePath).toLowerCase()))
      .map((file) => ({ id: file.id, path: toPosix(file.filePath) })),
  };

  process.stdout.write(`${JSON.stringify({ adrs, issues, archiveIncluded: includeArchive })}\n`);
}

try {
  main();
} catch (error) {
  process.stdout.write(`${JSON.stringify({ error: error.message })}\n`);
  process.exitCode = 1;
}
