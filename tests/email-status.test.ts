// Run with: npm test. The rules that decide whether a job email moves a Pipeline role.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, type Confidence, type EmailKind, type PipelineStage } from "../shared/emailStatus.ts";

const d = (kind: EmailKind, current: PipelineStage | null, confidence: Confidence = "high", autoApply = true) =>
  decide({ kind, current, confidence, autoApply });

test("clear forward moves apply on their own", () => {
  assert.deepEqual(d("application_received", "identified"), { state: "applied", to_stage: "applied" });
  assert.deepEqual(d("rejection", "interviewing"), { state: "applied", to_stage: "rejected" });
  assert.deepEqual(d("offer", "interviewing"), { state: "applied", to_stage: "offer" });
  assert.deepEqual(d("recruiter_outreach", "identified"), { state: "applied", to_stage: "networking" });
});

test("unsure matches, auto-move off, and new roles wait as suggestions", () => {
  assert.deepEqual(d("interview_invite", "applied", "medium"), { state: "suggested", to_stage: "interviewing" });
  assert.deepEqual(d("interview_invite", "applied", "high", false), { state: "suggested", to_stage: "interviewing" });
  assert.deepEqual(d("application_received", null), { state: "suggested", to_stage: "applied" });
  assert.deepEqual(d("interview_invite", "rejected"), { state: "suggested", to_stage: "interviewing" });
});

test("same-stage, backwards and no-op mail is only noted", () => {
  assert.deepEqual(d("application_received", "applied"), { state: "noted", to_stage: null });
  assert.deepEqual(d("application_received", "interviewing"), { state: "noted", to_stage: null });
  assert.deepEqual(d("rejection", "rejected"), { state: "noted", to_stage: null });
  assert.deepEqual(d("rejection", null), { state: "noted", to_stage: null });
  assert.deepEqual(d("withdrawn_or_closed", "rejected"), { state: "noted", to_stage: null });
  assert.deepEqual(d("other", "applied"), { state: "noted", to_stage: null });
});
