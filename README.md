# Career Hub

A private web app for running a Director of Product search end to end: a job finder that scans target companies' job boards and scores each role against your preferences, a pipeline board, and an AI mock-interview coach. Next: resume and cover-letter tailoring.

**Stack:** React 19, Vite, TypeScript, Tailwind CSS v4, Supabase (Postgres, Auth, row-level security), Vercel (hosting and serverless functions), Claude API.

## Layout

```
src/
  platform/        shared by every module: auth, Supabase client and queries, design system
  modules/
    apply/         tailored resumes and cover letters per role
    library/       every base resume version and the resumes / letters used for each role, with the files sent
    search/        discover (scan + add from a link + fit score), pipeline Kanban, watchlist, preferences
    coach/         mock interview, rubric feedback, progress
    notifications/ bell, history and phone push
    stories/       story bank in the executive arc, archetype coverage, story builder
  modules/registry.tsx   one entry per module; drives nav and routes
shared/            schemas shared by the browser and the API (coach rubric, fit score, job-board detection)
server/            server-only helpers: session check, job-board adapters (Greenhouse, Lever, Ashby, Workday)
api/coach.ts       scores an interview answer with Claude
api/story.ts       levels a raw story and drafts it in the executive arc
api/job-feed.ts    the automated job feed (daily Vercel Cron + "Run now"): clean up, scan, triage, score, release the best 5
api/company-suggest.ts  weekly: finds companies similar to the watchlist with a scannable job board
api/jobs-score.ts  extracts a posting's details and scores fit 1-10 against your search preferences
api/job-link.ts    reads a posting from its link (job-board APIs, then the page itself), or finds it by role and company
api/tailor.ts      tailors the base resume or writes a cover letter for a pipeline role (facts from the base resume only)
api/inbound-email.ts  receives forwarded job alert emails (via workers/email-ingest.js on Cloudflare) and adds the jobs to Discover
api/daily-digest.ts   builds the daily summary email the Gmail sync script sends (shared/digest.ts)
api/email-status.ts   receives job-search mail from the Gmail sync script (shared/gmailSyncScript.ts) and updates the Pipeline
api/notifications.ts  turns phone push on or off, and the daily check for follow-ups due (server/notify.ts, shared/notices.ts) and the Life HQ feed (server/lifeHq.ts)
supabase/migrations/   SQL schema (all v1 tables, RLS on every table)
```

Each job to be done is its own module sharing one login, one database and one design system, so a module can later be split into its own app (or a home hub can reuse `src/platform`).

## How the coach works

Every prompt follows `shared/interview-playbook.ts`: what a Director+ loop tests, the executive story arc (headline and stakes, trade-offs, decision and org leverage, quantified outcome, reflection), answer rules, the strategy-case rubric, final-round rules and 8 story archetypes. It is generic; your own story map, habits and limits go in the private Coaching notes card (Story bank) and are sent with your positioning and voice guide.

1. Pick a loop type (recruiter screen, hiring manager, behavioral and conflict, product and data strategy case, cross-functional peer, executive final round) and a question. Library questions are tagged with the archetypes they test, and the coach suggests the stories in your bank tagged for them.
2. Answer by voice (browser speech-to-text, Chrome/Edge/Safari) or by typing. The timer flags anything past 3:00; word count, pace, filler words and the we/I ratio update live.
3. `api/coach.ts` returns typed JSON: a verdict (No hire to Strong hire), the level the answer reads at, five 1-10 scores (leveling, structure and conciseness, commercial and data rigor, ownership, executive presence), the 1-2 edits that move it up a verdict, every "we" that should be "I", reflection questions, a spoken rewrite and one follow-up probe.
4. "Answer the follow-up" turns the probe into the next question, with earlier answers as context.
5. Every take and its feedback are saved; Progress shows the rubric trend and which stories are interview-ready (three answers at 8+).

## How the story bank works

Stories are kept in the executive arc and tagged with the archetypes they can answer; the Coverage card shows gaps and archetypes without a backup story. "Build from notes" (or "Improve with the coach" on a saved story) sends a brain dump to `api/story.ts`, which says what level it reads at and where it undersells scope, asks up to 3 questions, then drafts the arc, a 2-minute script and the 3 likely follow-ups with defenses. Review the draft and save it.

## How the library works

`/library` keeps every base resume version and every tailored resume and cover letter, grouped by role. Each entry can hold text (what tailoring reads) and the files actually sent (.docx, .pdf); the formats of one document share a `group_id`. Files live in the private Storage bucket `documents` under `<user id>/`, and Storage policies let each account read and write only its own folder, so nothing is public and nothing is in this repo. One base resume is marked current (`is_current`); tailoring starts from it. Mark a tailored version as sent to remember what went out. Deleting a pipeline role keeps its documents (company and role are stored on each document).

`/apply` writes from your voice and revises from feedback. **Your voice** (Apply page) holds a short guide to how you write and samples of your own writing (`search_profile.voice_guide`, `voice_samples`); both go with every tailoring request, so drafts sound like you, and each draft lists the lines where it pushed past how you usually write. On any version, **Give feedback** says what's wrong; the revision is saved as the next version (`documents.parent_id`, `feedback`) and the earlier one is kept. When feedback is a general preference ("no slogans"), the revision offers it as a rule; **Save to my voice** adds it to the guide for every future draft. Versions made outside the app can be pasted in as text to get feedback. Voice text lives only in your database, never in this repo.

## How the job feed works

Once a day (Vercel Cron, `vercel.json`, about 5 AM Central) and whenever you press **Run now** on Discover, `api/job-feed.ts`:

1. Deletes roles older than 21 days (by posting date, else the date found) that you did not add to the pipeline.
2. Finds roles from three kinds of source:
   - every watchlist company with a Greenhouse, Lever, Ashby or Workday board, including **suggested** companies;
   - every other watchlist company (its careers site isn't a board we can read, e.g. Taleo, BrassRing, Avature or a custom site), and any company whose board has refused us for more than a day (Workday's bot check), searched by name on JSearch, two a run in rotation (`JSEARCH_COMPANY_QUERIES_PER_RUN`), keeping only postings whose employer is that company;
   - job-site APIs when their keys are set: **JSearch** (Google for Jobs, which carries LinkedIn, Indeed, Glassdoor and company sites) and **Adzuna**, searched with your target titles, metro and remote preference;
   - LinkedIn's own emails, picked up hourly by the Gmail script (see below), or forwarded through `api/inbound-email.ts`.
3. Holds back only roles you have never seen. `job_seen` remembers every role by its source id and by company + normalized title, so reposts, the same role from two sources, dismissed roles, deleted roles and pipeline roles never come back. When a duplicate brings a fuller description (for example a LinkedIn alert later found through JSearch), the existing copy is filled in.
4. Pre-screens held roles cheaply (Claude Haiku), then fully scores the 12 most promising (Claude Opus) against your Preferences and recent dismiss reasons.
5. Releases your best few into the review queue: up to **New roles per day** (default 5) at or above **Lowest fit to show** (default 6), both in Preferences. Everything else waits under **Held back** and can win a later day's slots until it is 21 days old.

`api/company-suggest.ts` runs weekly (and from **Find similar companies** on Watchlist): Claude proposes companies like your watchlist on culture, reputation, location and role/domain fit; only those whose job board answers are added, marked Suggested. Removed companies are never suggested again. The Watchlist page groups companies by industry and tags them Twin Cities, Remote or Office elsewhere (`shared/watchlist.ts`, stored in `companies.segment` and `companies.location_policy`). New companies are sorted when added, with a daily catch-up (`server/organize.ts`); change either with **Edit** on a company. LinkedIn itself is never scraped.

Each run is logged in `feed_runs` and summarized above the Discover table.

## How Gmail status sync works

Preferences > **Gmail status sync** makes a Google Apps Script with your own private sync key. You paste it into script.google.com in the Google account you job hunt from and run `setup` once; it then runs hourly inside your account. Career Hub never gets access to your mailbox: it only sees what the script sends.

1. The script searches Gmail for job-search mail (applicant-tracking senders such as Greenhouse, Lever, Workday, SmartRecruiters, and subjects like "your application" or "interview"; job alerts and newsletters are excluded) and posts new messages to `api/email-status.ts`, authenticated by the sync key. Only the key's SHA-256 hash is stored, in `search_profile`. The key works only for accounts in `ALLOWED_EMAILS`. If Claude or the database is unavailable, the call answers 503 and the script sends the same mail again the next hour; messages already read are skipped.
2. Claude reads each email once (`email_updates` remembers every Gmail message id) and decides its kind (application received, interview invite, assessment, rejection, offer, recruiter outreach, role closed) and which Pipeline role it is about.
3. The rules in `shared/emailStatus.ts` decide what happens:
   - **Moved, with Undo**: a clear email about a role in the pipeline that moves it forward (or to Rejected), when "Move roles on their own" is on.
   - **Suggested**: unsure matches, roles not in the pipeline yet ("Add as Applied?"), anything that would reopen an ended role, or every change when auto-move is off.
   - **Noted**: job mail that changes nothing (e.g. an application confirmation for a role already at Interviewing). Mail that is not about the search keeps only its id.
4. The Pipeline page shows suggestions and the last two weeks of moves at the top, and each role's drawer lists its emails. Dragging a card or picking a stage by hand always works, and a manual move made after the email arrived is never overwritten.

Career Hub stores the sender, subject and a one-line summary, never the email body.

### LinkedIn job emails

LinkedIn is never read directly, so saved jobs and alerts arrive through the emails LinkedIn sends. The script's `syncLinkedInJobs` runs hourly and posts job alerts and "apply to your saved jobs" reminders to `api/email-status.ts`, with tracking and sign-in codes removed from the links. `shared/linkedinEmail.ts` reads the jobs out of the text (no Claude call).

- **Alert roles** with a product leadership title are held back, screened and scored by the next feed run like any other source.
- **Saved roles** go straight to the review queue, on top of the daily limit, whatever their title. One already held back moves up. A saved job only arrives when LinkedIn sends a reminder that lists it.
- The emails don't include descriptions. Each feed run looks for up to 9 of these roles on the company's own job board or by web search, then scores the ones it found. Roles not tried yet go first; one that wasn't found is retried when there is room, until it is two days old. The rest stay unscored: add them from the link or paste the text.

Scripts made before this existed: paste `LINKEDIN_SCRIPT` (`shared/linkedinEmail.ts`) at the end and run `setupLinkedInJobs` once.

### Daily summary email

The same script has a daily trigger (`sendDailyEmail`, around noon in the script's time zone). It calls `api/daily-digest.ts` with the sync key and sends the result to you from your own Gmail, labeled **Career Hub**, with a steady subject (`Career Hub daily · <date> · N new roles, N actions`) so a filter or assistant can pick it up. It lists roles released to Discover in the last day, active Pipeline counts by stage, and what needs action: offers, interviews in the next 7 days, follow-ups due, Gmail suggestions waiting, and roles with no move in 10+ days. The text lives in `shared/digest.ts`. Scripts made before this existed: paste the new script and run `setupDailyEmail` once.

## How notifications work

The bell opens `/notifications`: the last 90 days of what happened. The number on it is what you haven't read. **Turn on push** there sends the same notices to that phone or computer (on iPhone, add Career Hub to the Home Screen first and open it from there). Four things notify, each once:

- **New roles**: the job feed released roles to Discover.
- **Company email**: the Gmail sync read a message about an application, or a recruiter's note.
- **Status change**: an email moved a Pipeline role. Moves you make yourself don't notify you.
- **To do**: a follow-up you set on a role is due, or a role has had no change in 10 days.

Pushes are grouped by topic and held from 9 PM to 7 AM Central. They go out right after each hourly Gmail check and the job feed; a daily Vercel Cron after 7 AM covers days when the script is off. The keys that sign pushes are made on first use and kept in a server-only table, so there is nothing to configure beyond the migration.

## How the Life HQ feed works

Optional, and off until `LIFE_HQ_URL` and `LIFE_HQ_KEY` are both set. Life HQ is a separate private site that shows one person's tasks and goals in one place. Once a day, in the same run as the notification check after 7 AM, `server/lifeHq.ts` posts two things to its `/api/ingest`:

- **Follow-ups**: every open one with a date: the next step, the role, the due date and a link back. One you finish here closes there the next day.
- **Applications a day**, for the last 62 days. A role counts once, on the day it first moved to Applied, and stops counting if it goes back to an earlier stage or is deleted.

Nothing else is sent: no notes, resumes, emails or salaries. Interviews aren't counted, because Career Hub doesn't record their dates.

A follow-up can be marked done in Life HQ. Life HQ then calls `/api/notifications?ring=life-hq`, and the server asks Life HQ, with its own key, which follow-ups to close, closes them and reports back. The call itself carries nothing, so nobody else can close one with it. The daily run catches any that were missed. Life HQ can't change anything else here.

Vercel's Hobby plan allows 12 functions per deployment and `api/` now has 12: add the next endpoint to an existing file, or upgrade.

## Setup

### 1. Database
Supabase dashboard > SQL Editor > New query: paste each file in `supabase/migrations/` in name order and Run.

### 2. Auth
Supabase > Authentication > URL Configuration:
- Site URL: the production Vercel URL
- Redirect URLs: add `https://*-monarch-ai2.vercel.app/**` (preview deploys) and `http://localhost:5173/**`

Sign-ups can stay open (friends can look around), because the AI features and server jobs only run for the addresses in `ALLOWED_EMAILS`, and row-level security keeps every account's data to itself. To lock the app to yourself, turn off Authentication > Sign In / Providers > "Allow new users to sign up" after your first sign-in.

### 3. Vercel environment variables
Vercel > career-hub > Settings > Environment Variables (all environments):

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://qhmohtyjvgasmabfggdp.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Supabase > Project Settings > API Keys > `anon` / publishable key |
| `ANTHROPIC_API_KEY` | Anthropic Console > API Keys (set a monthly spend limit) |
| `ALLOWED_EMAILS` | **required**: your email. Only these accounts can use the AI features and run the feed; with it empty, they're refused. The first one owns scheduled runs and email intake |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase > Project Settings > API Keys > `service_role` / secret key (server only; used by the job feed and email ingest) |
| `CRON_SECRET` | any long random string; Vercel sends it on scheduled runs so nobody else can trigger the feed |
| `JSEARCH_API_KEY` | optional: RapidAPI key subscribed to JSearch (free Basic plan) |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | optional: from developer.adzuna.com |
| `JSEARCH_QUERIES_PER_RUN`, `JSEARCH_COMPANY_QUERIES_PER_RUN` | optional: title searches (default 3) and company-name searches (default 2) per run. 5 a day is about 150 of the free tier's 200 a month |
| `INGEST_SECRET` | shared secret the Cloudflare email worker sends (see `workers/email-ingest.js`) |
| `LIFE_HQ_URL`, `LIFE_HQ_KEY` | optional, Production only: the address of your Life HQ site (https) and the Career Hub key made in its Settings |
| `INGEST_ALLOWED_SENDERS` | optional: extra senders for email intake, as addresses or `@domain`, comma-separated. LinkedIn, Google and `ALLOWED_EMAILS` are always allowed; mail from anyone else is logged and ignored |

Redeploy after adding them.

### Local development
```
cp .env.example .env.local   # fill in values
npm install
npx vercel dev               # runs the app and /api together
```
`npm run dev` runs the front end alone (the coach needs `/api`).

## Security
- Row-level security on every table: each account sees only its own rows.
- Secrets (Claude key, Supabase service key, cron and ingest secrets) live only in Vercel env vars; the browser gets only the publishable Supabase key.
- `vercel.json` sends a strict Content-Security-Policy (own origin plus Supabase only), blocks framing, and limits the microphone to this site.
- `api/job-link.ts` opens only public web addresses (private networks, odd ports and unsafe redirects are refused) and never requests LinkedIn, Indeed or Glassdoor pages.
- Job links from outside sources are kept only if they are http(s); Workday hosts must be `*.myworkdayjobs.com`.
- Database helper functions are callable by the server only (`20261219020000_lock_down_functions.sql`).

## Build your own
Fork this repo, create your own Supabase project and Vercel project, and follow Setup with your own keys and your email in `ALLOWED_EMAILS`. Nothing personal is in the code: your preferences, watchlist, resume and stories go in through the app.

## Privacy
No real career material lives in this repo. Stories, transcripts and feedback live only in the Supabase database, readable only with your session (row-level security on every table).
