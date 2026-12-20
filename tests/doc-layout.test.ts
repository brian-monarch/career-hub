import { test } from "node:test";
import assert from "node:assert/strict";
import { headerOf, parseLetter, parseResume } from "../shared/docLayout.ts";

const md = `# Brian Monarch
Product Leader | Data
Minneapolis, MN · b@example.com · linkedin.com/in/x

## Summary
Plain summary.

## Experience
### Target Corporation | Minneapolis, MN · 2008 to present
### Principal Product Manager | Oct 2024 to present
Recruited to do things.
- **Acting Director (Aug to Dec 2026).** Led 9 people.
- Built the WBR.

## Skills
Data & Platforms: SQL, BigQuery`;

test("parses a Markdown resume from Tailor", () => {
  const b = parseResume(md);
  assert.deepEqual(b.map((x) => x.t), ["name", "tagline", "contact", "section", "para", "section", "employer", "role", "scope", "bullet", "bullet", "section", "para"]);
  assert.deepEqual(b[7], { t: "role", title: "Principal Product Manager", right: "Oct 2024 to present" });
  assert.deepEqual(b[9], { t: "bullet", runs: [{ text: "Acting Director (Aug to Dec 2026).", bold: true }, { text: " Led 9 people." }] });
  assert.deepEqual(b[12], { t: "para", runs: [{ text: "Data & Platforms: ", bold: true }, { text: "SQL, BigQuery" }] });
});

test("parses plain text pasted from a .docx", () => {
  const txt = `BRIAN MONARCH\n\nTagline\n\nCity · b@example.com\n\nSUMMARY\n\nText.\n\nEXPERIENCE\n\nTARGET CORPORATION Minneapolis, MN · 2008 to present\n\nPrincipal Product Manager, Roundel Oct 2024 to present\n\nScope line.\n\n-   A bullet.`;
  const b = parseResume(txt);
  assert.deepEqual(b.map((x) => x.t), ["name", "tagline", "contact", "section", "para", "section", "employer", "role", "scope", "bullet"]);
  assert.deepEqual(b[6], { t: "employer", title: "TARGET CORPORATION", right: "Minneapolis, MN  ·  2008 to present" });
  assert.equal(headerOf(txt)?.name, "BRIAN MONARCH");
});

test("a letter takes its header from the resume", () => {
  const b = parseLetter("Dear team,\n\nOne.\nstill one.\n\nBrian", headerOf(md));
  assert.deepEqual(b.map((x) => x.t), ["name", "contact", "para", "para", "para"]);
  assert.deepEqual(b[3], { t: "para", runs: [{ text: "One. still one." }] });
});
