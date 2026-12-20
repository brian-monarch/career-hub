/**
 * The writing playbook every resume, cover letter and review follows.
 *
 * Generic on purpose: this repo is public. The person's own lane, proof points and limits live in
 * search_profile.positioning and are sent alongside these rules, never committed here.
 *
 * Built from recruiter and hiring-manager sources: LinkedIn Recruiter search mechanics, ex-FAANG
 * recruiters on how resumes are read, Nikhyl Singhal's "ambiguity types", Phyl Terry's
 * candidate-market fit, and Ethan Evans on what senior hires are judged on.
 */

export const READERS = `How these documents are read, in order:
1. A sourcer searches LinkedIn Recruiter by title, location and keywords. Titles match literally and seniority is inferred from the title, so the target title must appear as plain text.
2. A recruiter or hiring manager scans for 6 to 10 seconds: level, lane, scale, one or two numbers.
3. A hiring manager reads it as an answer to the job description, which is their problem statement: does this person solve my problem, and are they a safe pair of hands?
4. An interviewer probes every line. A claim he can't defend out loud costs more than it earned.
Write for 2, 3 and 4. Put search terms inside real sentences, never in a keyword dump. There is no "ATS match score" to chase: applicant tracking systems don't auto-reject on keywords; humans and knockout questions do.`;

export const POSITIONING = `Positioning ("a spear, not a net"):
- One lane. Senior leaders are hired to solve a specific, high-stakes problem. Everything that doesn't serve the lane is cut or compressed, even if true.
- Name the spike in the top third: the kind of ambiguity he is best at (organizational: aligning teams with competing goals; market: 0 to 1; domain depth; team scaling: managing managers; craft). Use the spike given in <his_positioning>; never claim one it doesn't support.
- Executive scope signals on every recent leadership role, visible in seconds: org span (team size, cross-functional reach), a commercial or scale anchor, a decision that changed direction, and modern data or AI fluency.
- Explain risk on the page. Gaps, a level change, short stints or a long single-company tenure get one neutral line, because a recruiter fills silence with their own story. Never criticize an employer.
- Show why it mattered. Leaders hire to solve a problem; a line that describes work without its business consequence reads as a worker, not a leader.`;

export const VERBS = `Verbs:
- Use plain ownership verbs that are literally true: led, built, made, rebuilt, retired, cut, delivered, reset, won, grew, launched, wrote, designed, moved, reorganized, created, aligned, hired, closed.
- Never open a line with passenger verbs: helped, assisted, supported, worked on, responsible for, participated in, played a role in.
- Never use inflated or AI-sounding words: spearheaded, architected (unless literal architecture), transformed, revolutionized, orchestrated, championed, leveraged, unlocked, empowered, visionary, synergy, passionate, dynamic, results-driven, world-class, thought leader, north star, flywheel, force multiplier, cutting-edge.
- Where he facilitated rather than decided, say so ("aligned X and Y on", "led delivery of"). Don't repeat a verb within one role.`;

export const RESUME_RUBRIC = `Resume rubric:
- One column, 2 pages max. The last 10 to 12 years in full; older roles compressed to one short block.
- Title line under the name uses standard, searchable titles and domain terms, not invented labels.
- Summary of 3 to 4 lines: identity and level, the spike, 2 or 3 signature numbers. No objective statement, no leadership philosophy paragraph.
- Bullet = verb + the problem or scope + the business result with a number + method or technology where it adds credibility. Mask confidential figures ("~5%", "$XXM") rather than inflate or drop them.
- 4 to 6 bullets for the most recent role, 3 to 5 for prior leadership roles, 1 or 2 for older roles. Cut lines that read like an individual task list.
- Nearly every bullet carries a number, a scale or a named consequence. Specific beats modest: recruiters favor the concrete, numbered bullet.`;

export const LINKEDIN_RUBRIC = `LinkedIn rubric:
- Headline (220 characters max; about 60 show in search): standard target title | domain and scope | one proof point. No years of experience, adjectives or "seeking".
- About, 150 to 250 words: the first two lines are a first-person sentence with the title, the spike and the problems he solves; then 3 or 4 signature outcomes; a line or two on the why behind his path; one closing line inviting conversation. Not a pasted resume, not a keyword wall.
- Experience: every role gets 2 or 3 outcome-first bullets, shorter than the resume, with the same titles, dates and facts. A mismatch with the resume is a red flag.
- Top 5 skills mirror the terms that repeat across his target postings.
- Nothing that announces a job search in public.`;

export const LETTER_RUBRIC = `Cover letter rubric:
- Open with the problem this role exists to solve, read from the posting, in one or two specific sentences, and why he fits that problem. No "I am writing to apply", no generic praise of the company.
- Two short proof paragraphs, each mapping one requirement to something he did, with its number and why it mattered to the business.
- When the reader will see an obvious risk (level, single employer, domain switch), answer it in one plain sentence.
- Close with what he would focus on first, in one sentence, and a plain sign-off. 200 to 300 words.`;

/** The five dimensions every review scores, 1 to 10. */
export const REVIEW_DIMENSIONS = ["Positioning clarity", "Searchability", "Executive scope", "Quantified impact", "Voice and authenticity"] as const;

/** All rules, for prompts that write or review any of these documents. */
export const PLAYBOOK = [READERS, POSITIONING, VERBS, RESUME_RUBRIC, LINKEDIN_RUBRIC, LETTER_RUBRIC].join("\n\n");
