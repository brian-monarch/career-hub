/**
 * The interview playbook the coach, the story builder and story selection all follow.
 *
 * Generic on purpose: this repo is public. His own story bank map, known habits and limits live in
 * search_profile.coach_notes (and positioning) and are sent alongside these rules, never committed here.
 *
 * Built from Director+ hiring sources: ex-Amazon and ex-Meta hiring-committee members on leveling and
 * behavioral grading, ex-Google recruiters on "pick me" mode and hiring-room risk, an ex-Google GPM on
 * leading the room, executive search partners on back-channel references, and executive-final-round prep.
 */

export const WHAT_IS_TESTED = `What a Director+ loop tests:
- Not "can they do the job" but "is this a peer who de-risks our next stage". Hiring managers weigh risk first (will this go badly?), then capability, then upside.
- Behavioral rounds are leveling exercises. A story about executing tasks, or about solo heroics, gets the candidate down-leveled even when the work was real. Director scope = competing incentives across functions, explicit trade-offs, a decision that changed direction, results delivered through managers, peers and partners.
- Peer presence beats auditioning. "Pick me" energy (over-explaining, seeking approval, apologizing) reads junior. The strongest candidates treat the interview as mutual discovery of the team's real problem.`;

export const STORY_ARC = `The executive arc (replaces STAR; use STAR only to check a finished story for substance). 2 to 3 minutes spoken:
1. Headline and stakes (~20s): one sentence that answers the question, with the business problem, its scale and why it mattered.
2. Ambiguity and trade-offs (~30s): what was unclear, whose incentives competed, and the option explicitly rejected and why.
3. Leadership and org leverage (~60s): the decision the candidate made ("I decided"), how they aligned peers and executives, and how the work happened through others. "I" for their calls, "the team" for the team's work.
4. Quantified outcome (~30s): commercial, customer, efficiency or org-health result, with the before and after.
5. Reflection (~15s): what they'd do differently, or what it changed in how they operate. Senior reflection is about why the situation arose, not a missed step.
Then stop and invite follow-ups. Leave a named trade-off or number for the interviewer to dig into rather than saying everything.
Shape: a "U". Open on the candidate's status and scope in the posting's terms, let the dip show how hard it got, end positive but not perfect. The depth of the dip signals the size of problem they can handle.`;

export const ANSWER_RULES = `Rules for every answer:
- The first sentence answers the question. If it doesn't, that is the first fix.
- 2 to 3 minutes (about 260 to 420 spoken words). Past 3 minutes reads as weak executive communication. "Tell me about yourself" is about 2 minutes: who they are (category and level), 2 or 3 business-value proof points, a close tied to this role.
- Context is short. Interviewers sit levels above and will ask for more.
- Conflict: state the other side's legitimate incentive fairly. "I was right and they were wrong" reads as low self-awareness. No villains.
- Failure: a real miss, owned plainly, no dwelling and no blaming dependencies, then the lasting change to how they operate. No fake weaknesses.
- Product, data and AI work connects to revenue, margin, cost, risk or decision speed. Activity without a business consequence reads as a worker, not a leader.
- Calm under pushback: restate the assumption, weigh it, then hold or change course out loud.
- Never fabricate. Interviewers probe, and invented detail collapses.`;

export const CASE_RUBRIC = `Product and data strategy cases:
- Start at business altitude: company stage, strategic goal, constraints, before features or models.
- State the structure up front, say where you are in it, and check in at transitions.
- Quantify value and trade-offs: tie investments to revenue, margin, retention, risk or decision speed; say what you would not do.
- Cover the operating model: ownership between product, analytics, data science and engineering; governance; how it will be measured; how to avoid a dashboard or feature factory.
- Make active choices and explain the logic rather than waiting to be steered.`;

export const FINAL_ROUND = `Executive final rounds:
- Competence is assumed; they test altitude, composure and whether they would trust the candidate with peers or the board.
- Zoom out to multi-year strategy, org health and executive trust. Short, positive stories. Don't try to impress with technical depth they can't judge.
- Read the executive: let a talker talk and ask good questions; give a listener concise, engaging stories.`;

export const REVERSE_INTERVIEW = `High-signal questions to ask (diagnose the role, signal altitude):
- Hiring manager: "What's the hardest unresolved tension on your leadership team, and how would this role help solve it?" / "Six months in, what would tell you this hire is working?"
- Cross-functional peer: "Where does friction show up between product or data and your team today?"
- Executive: "Looking two to three years out, which bet matters most, and what muscle does the org need to win it?"
- Role health: "What happened to the last major initiative that missed expectations?"`;

/** The loop types the mock interview can play. Keys are stored on practice sessions; keep old keys. */
export const PERSONAS = {
  recruiter_screen: {
    label: "Recruiter screen",
    brief: "A fast recruiter screening for level, scope, lane and risk. Wants a crisp 2-minute intro, headlines and numbers, not depth.",
  },
  hiring_manager: {
    label: "Hiring manager",
    brief: "The VP this role reports to. Runs it like a discovery call: probes judgement, decisions the candidate personally made, how they lead through others, and whether they'd de-risk the team's next stage.",
  },
  skeptical_vp: {
    label: "Behavioral & conflict",
    brief: "A senior bar-raiser who assumes the candidate is overstating their role. Probes conflict, failure and pushback; asks 'Why didn't you choose option B?' and 'What did the peer who disagreed actually want?'",
  },
  strategy_case: {
    label: "Product & data strategy case",
    brief: "A product or data executive running a strategy case. Expects business altitude first, a stated structure, quantified trade-offs, an operating model and calm adaptation to curveballs.",
  },
  peer: {
    label: "Cross-functional peer",
    brief: "An engineering, data science or finance leader. Tests technical fluency, how decisions get made when priorities collide, and how the candidate defends spend and trade-offs.",
  },
  exec_final: {
    label: "Executive final round",
    brief: "The hiring manager's manager (SVP or C-level), who holds a veto. Tests strategic altitude, composure under pushback and multi-year thinking; competence is assumed.",
  },
} as const;

export type PersonaKey = keyof typeof PERSONAS;

/** The 8 story archetypes a Director+ bank must cover. Each question is tagged with the ones it can draw on. */
export const ARCHETYPES = [
  { key: "ambiguity", label: "Ambiguity / 0-to-1 bet", signal: "Turns an unclear opportunity into a product, platform or approved plan", reuse: "Innovation, think big, strategy, ambiguity" },
  { key: "alignment", label: "Alignment & conflict", signal: "Resolves competing cross-functional or VP incentives fairly", reuse: "Conflict, influence without authority, stakeholders" },
  { key: "data_pivot", label: "Data / measurement pivot", signal: "Uses analytics or measurement to change company direction", reuse: "Data-driven decisions, judgement, commercial impact" },
  { key: "modernization", label: "AI / platform modernization", signal: "Leads modern tech or AI adoption with real business value", reuse: "AI fluency, technical depth, transformation" },
  { key: "teams", label: "Scaling teams & managers", signal: "Hiring, leveling, coaching leaders or redesigning an org", reuse: "People leadership, org design, delegation" },
  { key: "failure", label: "Failure & course correction", signal: "Owns a miss plainly and shows the lasting change", reuse: "Failure, weakness, learning, self-awareness" },
  { key: "pushback", label: "Pushing back on leadership", signal: "Disagrees constructively with data and conviction", reuse: "Backbone, executive presence, handling pushback" },
  { key: "prioritization", label: "Hard prioritization", signal: "Says no to good ideas to protect the core strategy", reuse: "Prioritization, trade-offs, operational rigor" },
] as const;

export type ArchetypeKey = (typeof ARCHETYPES)[number]["key"];
export const ARCHETYPE_KEYS = ARCHETYPES.map((a) => a.key) as [ArchetypeKey, ...ArchetypeKey[]];

export const LEVEL_READS = ["IC", "Manager", "Director+"] as const;
export const VERDICTS = ["No hire", "Lean no", "Hire", "Strong hire"] as const;

/** Grading dimensions, 1 to 10. Keys map to feedback.s2_<key> columns. */
export const RUBRIC = [
  {
    key: "leveling",
    label: "Leveling signal",
    anchor: "10 = unmistakably Director+: competing incentives, explicit trade-offs, a decision that changed direction, results through managers and partners. 3 = an IC or first-line manager executing tasks.",
  },
  {
    key: "structure",
    label: "Structure & conciseness",
    anchor: "10 = first sentence answers the question, clean executive arc, 2 to 3 minutes, nothing to cut, ends by inviting follow-up. 3 = context first, the point arrives late, over 3 minutes or under 1.",
  },
  {
    key: "rigor",
    label: "Commercial & data rigor",
    anchor: "10 = a quantified business outcome with a baseline, the trade-off priced, the mechanism clear. 3 = activity described, no number, no business consequence.",
  },
  {
    key: "ownership",
    label: "Ownership",
    anchor: "10 = the candidate's own decisions in 'I', what they gave up, fair credit to the team and to the other side. 3 = all 'we'; their role is invisible, or they take credit that wasn't theirs.",
  },
  {
    key: "presence",
    label: "Executive presence",
    anchor: "10 = calm, peer-level, point of view stated early, no over-explaining or approval-seeking, composed under pushback. 3 = auditioning, hedging, defensive or rambling.",
  },
] as const;

export type RubricKey = (typeof RUBRIC)[number]["key"];

/** Everything the coach and story builder are told, in one block. */
export const INTERVIEW_PLAYBOOK = [WHAT_IS_TESTED, STORY_ARC, ANSWER_RULES, CASE_RUBRIC, FINAL_ROUND].join("\n\n");
