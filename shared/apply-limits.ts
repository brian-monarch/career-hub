/**
 * Character limits shared by the UI (input maxLength and counters) and the API.
 * Context fields (profile, posting text, fit notes) are trimmed to fit rather than
 * rejected, so a long saved profile or job description never blocks tailoring.
 */
export const LIMITS = {
  profileAbout: 8000,
  instructions: 2000,
  baseResume: 40000,
  company: 200,
  title: 500,
  description: 60000,
  fitNotes: 8000,
  voiceGuide: 12000,
  voiceSamples: 30000,
  positioning: 12000,
  reviewText: 40000,
  feedback: 4000,
  coachNotes: 12000,
  storyNotes: 20000,
} as const;
