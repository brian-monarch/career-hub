import { test } from "node:test";
import assert from "node:assert/strict";
import { addRule, RULES_HEADING } from "../shared/voice.ts";

test("addRule creates the rules section", () => {
  assert.equal(addRule("# Guide\nPlain.", "No slogans"), `# Guide\nPlain.\n\n${RULES_HEADING}\n- No slogans`);
  assert.equal(addRule(null, "No slogans"), `${RULES_HEADING}\n- No slogans`);
});

test("addRule appends inside the section, before the next heading", () => {
  const g = `# Guide\n\n${RULES_HEADING}\n- One\n\n## Later\ntext`;
  assert.equal(addRule(g, "Two"), `# Guide\n\n${RULES_HEADING}\n- One\n- Two\n\n## Later\ntext`);
});

test("addRule skips duplicates and strips bullets", () => {
  const g = `${RULES_HEADING}\n- One`;
  assert.equal(addRule(g, "- One"), g);
});
