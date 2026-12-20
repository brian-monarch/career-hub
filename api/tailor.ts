import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { CoverLetterSchema, TailorRequestSchema, TailoredResumeSchema, type TailorRequest, type TailorResponse } from "../shared/apply.js";
import { badRequest, claudeErrorResponse, json, requireUser } from "../server/http.js";
import { PLAYBOOK } from "../shared/playbook.js";
import { positioningBlock, voiceBlock } from "../shared/prompt-blocks.js";

export const config = { maxDuration: 300 };

const MODEL = "claude-opus-5-5";

const SHARED_RULES = `You write application materials for a senior product leader applying to Director-level product roles.

Order of authority when rules pull different ways: (1) the facts in his base resume and notes, (2) the limits in <his_positioning>, (3) his voice, (4) the playbook below.

Non-negotiable:
- Use only facts in his base resume, notes and <his_positioning>. Never invent employers, titles, dates, numbers, tools or outcomes. Rewording, reordering, and choosing emphasis are fine; adding claims is not.
- Respect every "never write" limit in <his_positioning> (confidential figures, internal names, wording he has ruled out).
- Where he facilitated rather than decided, say so accurately ("led delivery of", "aligned X and Y on"), never "owned the decision".
- First person in letters, implied first person in resume bullets.

Voice: he must sound like himself on a good day, not like someone else.
- When <his_voice> is given, follow its guide closely and match the rhythm, vocabulary and plainness of <his_writing>. Those are his real words. His voice guide wins over the playbook and over your own sense of good style.
- Improve within his voice: lead with the outcome, say "I" for his own calls, add the number where the resume has one, cut filler. Do not add flourish he wouldn't use.
- No rhetorical framing or slogans ("My work comes down to one idea", "one principle", "one thing", "Here's the thing", "That's the point"), no punchline contrasts ("I'd rather X than Y", "not A, but B" for effect), no colon reveals, no em-dashes.
- Every line must pass this test: could he say it out loud in an interview without it sounding rehearsed?
- List in voice_stretch any line where you pushed past how he normally writes, so he can decide.

<playbook>
${PLAYBOOK}
</playbook>`;

const RESUME_TASK = `Tailor the base resume to this posting. Treat the base resume as his master list: select and reframe from it, never change what he did.
- Read the posting as the hiring manager's problem statement. Work out the 2 or 3 problems the role exists to solve before writing.
- Title line under his name: his target title from <his_positioning> (or the posting's title family when it is honest), then the domain terms this posting uses that he has real experience in.
- Rewrite the summary (3 to 4 lines) per the playbook: identity and level, his spike as it applies to this role, and the 2 or 3 signature numbers most relevant to it.
- In each role, reorder bullets so the most relevant come first; tighten wording to mirror the posting's language where it is truthful. You may drop weak, irrelevant bullets from older roles.
- Respect the bullet caps in the playbook. Prefer cutting a weak bullet to keeping a long role.
- Where the posting will see a risk that <his_positioning> says how to answer, answer it in one line in the right place.
- Keep every role, title and date exactly. Keep it to two pages of content.
- Return the whole resume in clean Markdown (# name, contact line, ## sections, ### role headers, - bullets).`;

const LETTER_TASK = `Write a cover letter for this posting, following the cover letter rubric in the playbook.
- First work out the problem this role exists to solve from the posting. Open with it and why he fits it, in one or two specific sentences.
- Two short proof paragraphs, each tying one requirement to something specific he did, with the number where the resume has one and why it mattered.
- If the reader will see an obvious risk, answer it in one plain sentence.
- Close with one sentence on what he would focus on first and a plain sign-off.
- 200-300 words. No "I am writing to apply". No restating the whole resume.
- Also write referral_note: 3 bullets a contact could forward to the hiring manager, each a reason he fits this role with a number, under 90 words in all, no greeting.`;

const REVISE_TASK = `This is a revision. <previous_version> is the last draft and <his_feedback> says what is wrong with it. Where these steps conflict with the first-draft steps above, these win.
- Make every change his feedback asks for. Where it names a problem without a fix, fix it in his voice.
- If the feedback points at a pattern (a phrase, a tone, a habit), fix every instance of it, not only the one he quoted.
- Keep the rest of the previous version unless the feedback implies it should change. Don't churn lines he didn't object to.
- The same rules apply: only facts from the base resume and notes, and every role, title and date exactly as in the base resume.
- In feedback_applied, say what you changed for each point. If his feedback is a general preference about how he writes, put it in voice_rule as one short rule.`;

function buildPrompt(r: TailorRequest): string {
  return [
    voiceBlock(r.voice),
    positioningBlock(r.positioning),
    `<base_resume>\n${r.baseResume}\n</base_resume>`,
    r.headline ? `<about_him>\n${r.headline}\n</about_him>` : "",
    `<posting company="${r.posting.company}" title="${r.posting.title}">\n${r.posting.description ?? "(no description saved; work from the title)"}\n</posting>`,
    r.posting.fitNotes ? `<fit_assessment>\n${r.posting.fitNotes}\n</fit_assessment>` : "",
    r.instructions ? `<his_instructions>\n${r.instructions}\n</his_instructions>` : "",
    r.revise ? `<previous_version>\n${r.revise.previous}\n</previous_version>\n\n<his_feedback>\n${r.revise.feedback}\n</his_feedback>` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export async function POST(request: Request): Promise<Response> {
  const user = await requireUser(request, { needsClaude: true });
  if (user instanceof Response) return user;

  const parsed = TailorRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);
  const req = parsed.data;

  const client = new Anthropic();
  const common = {
    model: MODEL,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default" as const,
    max_tokens: 32000,
    messages: [{ role: "user" as const, content: buildPrompt(req) }],
  };

  try {
    let body: TailorResponse;
    if (req.kind === "resume") {
      const stream = client.beta.messages.stream({
        ...common,
        system: system(RESUME_TASK, req),
        output_config: { effort: "medium", format: betaZodOutputFormat(TailoredResumeSchema) },
      });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === "refusal") return json(502, { error: "Claude declined this request." });
      const result = TailoredResumeSchema.safeParse(JSON.parse(textOf(msg.content)));
      if (!result.success) return json(502, { error: "The tailored resume came back incomplete. Try again." });
      body = { kind: "resume", result: result.data, model: msg.model };
    } else {
      const stream = client.beta.messages.stream({
        ...common,
        system: system(LETTER_TASK, req),
        output_config: { effort: "medium", format: betaZodOutputFormat(CoverLetterSchema) },
      });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === "refusal") return json(502, { error: "Claude declined this request." });
      const result = CoverLetterSchema.safeParse(JSON.parse(textOf(msg.content)));
      if (!result.success) return json(502, { error: "The cover letter came back incomplete. Try again." });
      body = { kind: "cover_letter", result: result.data, model: msg.model };
    }
    return json(200, body);
  } catch (err) {
    if (err instanceof SyntaxError) return json(502, { error: "The response was cut off. Try again." });
    return claudeErrorResponse(err);
  }
}

function system(task: string, r: TailorRequest): string {
  return [SHARED_RULES, task, r.revise ? REVISE_TASK : ""].filter(Boolean).join("\n\n");
}

function textOf(content: Anthropic.Beta.BetaContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}
