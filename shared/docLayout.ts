/**
 * Turns a resume or cover letter saved as text (Markdown from Tailor, or plain text pasted from a
 * .docx) into layout blocks, so the same structure can be written to .docx and .pdf.
 */

export type Run = { text: string; bold?: boolean };

export type Block =
  | { t: "name"; text: string }
  | { t: "tagline"; text: string }
  | { t: "contact"; text: string }
  | { t: "section"; text: string }
  | { t: "employer"; title: string; right: string }
  | { t: "role"; title: string; right: string }
  | { t: "scope"; text: string }
  | { t: "bullet"; runs: Run[] }
  | { t: "para"; runs: Run[] };

export type Header = { name: string; tagline?: string; contact?: string };

const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)[a-z]*\\.?";
/** "Oct 2024 to present", "2008 to 2018", "Apr 2020 – Sept 2022" at the end of a line. */
const DATES = new RegExp(`\\s*(?:[|·]\\s*)?((?:${MONTH}\\s+)?\\d{4}\\s*(?:to|–|-)\\s*(?:(?:${MONTH}\\s+)?\\d{4}|present|now|today))\\s*$`, "i");

/** Splits **bold** spans into runs. */
export function parseRuns(text: string): Run[] {
  const runs: Run[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) runs.push({ text: text.slice(last, m.index) });
    runs.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs
    .map((r) => ({ ...r, text: r.text.replace(/\*(.+?)\*/g, "$1").replace(/`/g, "") }))
    .filter((r) => r.text);
}

/** "Data & Platforms: SQL, …" → bold label. Only for short labels, so ordinary sentences stay plain. */
function labelRuns(text: string): Run[] {
  const runs = parseRuns(text);
  if (runs.length !== 1 || runs[0].bold) return runs;
  const m = text.match(/^([A-Z][A-Za-z &/]{1,30}):\s+(.+)$/);
  return m ? [{ text: `${m[1]}: `, bold: true }, { text: m[2] }] : runs;
}

function splitRight(line: string): { title: string; right: string } | null {
  const piped = line.split(/\s+\|\s+/);
  if (piped.length > 1) return { title: piped.slice(0, -1).join(" | ").trim(), right: piped[piped.length - 1].trim() };
  const m = line.match(DATES);
  if (!m || m.index === undefined || m.index === 0) return null;
  return { title: line.slice(0, m.index).replace(/[\s|·,]+$/, ""), right: m[1] };
}

const isPlainSection = (l: string) => l.length <= 32 && /^[A-Z][A-Z &/]+$/.test(l) && /[A-Z]{2}/.test(l);
const isBullet = (l: string) => /^\s*([-*•▪]|\d+\.)\s+/.test(l);
const stripBullet = (l: string) => l.replace(/^\s*([-*•▪]|\d+\.)\s+/, "");
const looksLikeContact = (l: string) => /@|linkedin\.com|\(\d{3}\)|\d{3}[-.\s]\d{3}[-.\s]\d{4}/i.test(l);

/** Parses a resume. Blank lines and Markdown rules are ignored; structure comes from headings, bullets and date ranges. */
export function parseResume(text: string): Block[] {
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() && !/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l));
  const blocks: Block[] = [];
  let i = 0;

  // Header: name, then any lines before the first section.
  if (lines.length) {
    blocks.push({ t: "name", text: lines[0].replace(/^#+\s*/, "").replace(/\*\*/g, "").trim() });
    i = 1;
    while (i < lines.length && !/^#{1,3}\s/.test(lines[i]) && !isPlainSection(lines[i].trim())) {
      const l = lines[i].replace(/\*\*/g, "").trim();
      blocks.push(looksLikeContact(l) || blocks.some((b) => b.t === "tagline") ? { t: "contact", text: l } : { t: "tagline", text: l });
      i++;
    }
  }

  let section = "";
  let afterRole = false;
  for (; i < lines.length; i++) {
    const raw = lines[i];
    const l = raw.trim();
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if ((h && h[1].length <= 2) || (!h && isPlainSection(l))) {
      section = (h ? h[2] : l).replace(/\*\*/g, "").trim();
      blocks.push({ t: "section", text: section });
      afterRole = false;
      continue;
    }
    const roleLine = h ? h[2].replace(/\*\*/g, "").trim() : !isBullet(raw) && l.length <= 140 ? l : null;
    const split = roleLine ? (h ? splitRight(roleLine) ?? { title: roleLine, right: "" } : splitRight(roleLine)) : null;
    if (split) {
      // A header line straight after another header is the employer line above the role.
      const prev = blocks[blocks.length - 1];
      if (prev?.t === "role") blocks[blocks.length - 1] = employer(prev.title, prev.right);
      blocks.push({ t: "role", ...split });
      afterRole = true;
      continue;
    }
    if (isBullet(raw)) {
      blocks.push({ t: "bullet", runs: parseRuns(stripBullet(raw)) });
      afterRole = false;
      continue;
    }
    if (afterRole) {
      blocks.push({ t: "scope", text: l.replace(/\*+/g, "") });
      afterRole = false;
      continue;
    }
    blocks.push({ t: "para", runs: /skill/i.test(section) || /^[A-Z][A-Za-z &/]{1,30}:\s/.test(l) ? labelRuns(l) : parseRuns(l) });
  }
  return blocks;
}

/** "TARGET CORPORATION Minneapolis, MN" (pasted plain text) → name in caps, place moves right with the dates. */
function employer(title: string, right: string): Block {
  const m = title.match(/^((?:[A-Z][A-Z&.'-]*\s+)*[A-Z][A-Z&.'-]+)\s+(\S.*)$/);
  if (m && /[a-z]/.test(m[2])) return { t: "employer", title: m[1], right: [m[2].replace(/[\s,·]+$/, ""), right].filter(Boolean).join("  ·  ") };
  return { t: "employer", title, right };
}

/** A letter is paragraphs; the header (name, contact) comes from the resume when the letter has none. */
export function parseLetter(text: string, header: Header | null): Block[] {
  let body = text.replace(/\r/g, "").trim();
  const blocks: Block[] = [];
  const own = body.match(/^#\s+(.+)\n/);
  if (own) {
    blocks.push({ t: "name", text: own[1].trim() });
    body = body.slice(own[0].length);
  } else if (header) {
    blocks.push({ t: "name", text: header.name });
  }
  if (!own && header?.contact) blocks.push({ t: "contact", text: header.contact });
  for (const p of body.split(/\n\s*\n/)) {
    const t = p.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    if (t) blocks.push({ t: "para", runs: parseRuns(t) });
  }
  return blocks;
}

/** Name and contact line from a resume, for letters and file names. */
export function headerOf(resumeText: string | null | undefined): Header | null {
  if (!resumeText) return null;
  const b = parseResume(resumeText);
  const name = b.find((x) => x.t === "name");
  if (!name || name.t !== "name") return null;
  const tagline = b.find((x) => x.t === "tagline");
  const contact = b.find((x) => x.t === "contact");
  return {
    name: name.text,
    tagline: tagline?.t === "tagline" ? tagline.text : undefined,
    contact: contact?.t === "contact" ? contact.text : undefined,
  };
}

/** "Brian Monarch" from "BRIAN MONARCH". */
export function titleCase(name: string): string {
  return name === name.toUpperCase() ? name.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : name;
}
