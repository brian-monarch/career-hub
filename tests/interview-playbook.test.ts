import { test } from "node:test";
import assert from "node:assert/strict";
import { ARCHETYPES, INTERVIEW_PLAYBOOK, PERSONAS, REVERSE_INTERVIEW, RUBRIC } from "../shared/interview-playbook.ts";
import { storyText } from "../shared/prompt-blocks.ts";

test("interview playbook stays generic: no personal facts in the public repo", () => {
  const all = [INTERVIEW_PLAYBOOK, REVERSE_INTERVIEW, JSON.stringify(PERSONAS), JSON.stringify(ARCHETYPES), JSON.stringify(RUBRIC)].join("\n");
  for (const word of ["Target", "Roundel", "Brian", "$8B", "Adobe", "Salesforce", "Farscape"]) {
    assert.ok(!all.includes(word), `interview playbook mentions ${word}`);
  }
});

test("8 archetypes, 5 dimensions, old persona keys kept", () => {
  assert.equal(ARCHETYPES.length, 8);
  assert.equal(RUBRIC.length, 5);
  for (const k of ["recruiter_screen", "hiring_manager", "skeptical_vp", "peer"]) assert.ok(k in PERSONAS, k);
});

test("story text skips empty fields", () => {
  const t = storyText({ title: "X", headline: "H", situation: "  ", metrics: "3 of 8", archetypes: ["alignment"] });
  assert.equal(t, "Headline: H\nMetrics: 3 of 8\nArchetypes: alignment\n");
});

