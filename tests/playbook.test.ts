import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAYBOOK, REVIEW_DIMENSIONS } from "../shared/playbook.ts";
import { positioningBlock, voiceBlock } from "../shared/prompt-blocks.ts";

test("playbook stays generic: no personal facts in the public repo", () => {
  for (const word of ["Target", "Roundel", "Brian", "$8B", "Adobe", "Salesforce"]) {
    assert.ok(!PLAYBOOK.includes(word), `playbook mentions ${word}`);
  }
});

test("reviews score five dimensions", () => {
  assert.equal(REVIEW_DIMENSIONS.length, 5);
});

test("prompt blocks are empty without content", () => {
  assert.equal(positioningBlock("  "), "");
  assert.equal(positioningBlock(null), "");
  assert.equal(voiceBlock(null), "");
  assert.match(positioningBlock("Lane: X"), /^<his_positioning>\nLane: X\n<\/his_positioning>$/);
  assert.match(voiceBlock({ guide: "g", samples: null }), /<voice_guide>\ng\n<\/voice_guide>/);
});
