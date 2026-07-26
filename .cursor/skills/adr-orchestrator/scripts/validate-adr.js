#!/usr/bin/env node

"use strict";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../..");
const adrRoot = path.join(repoRoot, "docs", "adr");
const input = process.argv[2];

function toPosix(filePath) {
  return path.relative(repoRoot, filePath).split(path.sep).join("/");
}

function fail(message, details = {}) {
  process.stdout.write(`${JSON.stringify({ valid: false, error: message, ...details })}\n`);
  process.exitCode = 1;
}

function isLiveAdr(filePath) {
  const relative = path.relative(adrRoot, path.resolve(filePath));
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative) && !relative.includes(path.sep);
}

function resolveInput(value) {
  if (!value) return { error: "Usage: validate-adr.js <ADR-path-or-ID>" };

  const directPath = path.resolve(repoRoot, value);
  if (fs.existsSync(directPath) && fs.statSync(directPath).isFile()) {
    return isLiveAdr(directPath)
      ? { filePath: directPath }
      : { error: "ADR path must be a Markdown file directly under docs/adr" };
  }

  if (!/^\d{4}$/.test(value)) return { error: `ADR path or ID not found: ${value}` };
  const matches = fs
    .readdirSync(adrRoot)
    .filter((name) => new RegExp(`^${value}-.+\\.md$`, "i").test(name))
    .map((name) => path.join(adrRoot, name));
  if (matches.length === 0) return { error: `ADR ID not found: ${value}` };
  if (matches.length > 1) return { error: `ADR ID is ambiguous: ${value}`, matches: matches.map(toPosix) };
  return { filePath: matches[0] };
}

function headings(markdown) {
  return [...markdown.matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].map((match) => match[1].trim());
}

function hasHeading(allHeadings, pattern) {
  return allHeadings.some((heading) => pattern.test(heading));
}

function sectionBody(markdown, headingPattern) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => /^#{1,6}\s+/.test(line) && headingPattern.test(line.replace(/^#{1,6}\s+/, "")));
  if (start < 0) return "";
  const level = lines[start].match(/^#+/)[0].length;
  const body = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const nextHeading = lines[index].match(/^(#+)\s+/);
    if (nextHeading && nextHeading[1].length <= level) break;
    body.push(lines[index]);
  }
  return body.join("\n").trim();
}

function main() {
  const resolved = resolveInput(input);
  if (resolved.error) {
    fail(resolved.error, resolved.matches ? { matches: resolved.matches } : {});
    return;
  }

  const markdown = fs.readFileSync(resolved.filePath, "utf8");
  const allHeadings = headings(markdown);
  const required = {
    objective: /^Objective$/i,
    context: /^Context$/i,
    decision: /^Decision$/i,
    nonGoals: /^Non-goals$/i,
    phases: /^Phases$/i,
    exitCriteria: /^Exit criteria$/i,
    pending: /^Pending decisions and gaps$/i,
    nextSessionPrompt: /^Next-session prompt$/i,
  };
  const missingSections = Object.entries(required)
    .filter(([, pattern]) => !hasHeading(allHeadings, pattern))
    .map(([name]) => name);
  const phaseBody = sectionBody(markdown, /^Phases$/i);
  const phaseLines = phaseBody.split(/\r?\n/);
  const validCheckboxPattern = /^\s*[-*]\s+\[(?:[xX~]| )\]\s+\S.*$/;
  const checkboxLikePattern = /^\s*[-*]\s*(?:\[[^\]]*\]|\[\s*)/;
  const validCheckboxes = phaseLines.filter((line) => validCheckboxPattern.test(line));
  const malformedCheckboxes = phaseLines
    .filter((line) => checkboxLikePattern.test(line) && !validCheckboxPattern.test(line))
    .map((line) => line.trim());
  const statusPending = /^\*\*Status:\*\*\s+Pending\s*$/im.test(markdown);
  const result = {
    valid: missingSections.length === 0 && validCheckboxes.length > 0 && malformedCheckboxes.length === 0 && statusPending,
    id: path.basename(resolved.filePath).match(/^(\d{4})-/)?.[1] ?? null,
    path: toPosix(resolved.filePath),
    missingSections,
    emptyPhases: validCheckboxes.length === 0,
    malformedCheckboxes,
    statusPending,
    phaseCheckboxes: validCheckboxes.length,
  };
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (!result.valid) process.exitCode = 1;
}

main();
