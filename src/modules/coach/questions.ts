import type { ArchetypeKey } from "@shared/coach-constants";

export type QuestionCategory = "opening" | "behavioral" | "leadership" | "strategy" | "case" | "data" | "executive";
export type LibraryQuestion = { text: string; category: QuestionCategory; archetypes: ArchetypeKey[] };

/**
 * Starter library for Director+ product and data loops. Most loops test the same 6-8 themes, so each
 * question is tagged with the story archetypes that can answer it; the coach suggests stories from those tags.
 */
export const QUESTION_LIBRARY: LibraryQuestion[] = [
  { category: "opening", archetypes: [], text: "Tell me about yourself and why you're looking for a Director role now." },
  { category: "opening", archetypes: [], text: "Why this company, and why this role?" },
  { category: "opening", archetypes: ["data_pivot", "alignment"], text: "What's the most impactful thing you've done in the last few years, and why did it matter to the business?" },

  { category: "behavioral", archetypes: ["alignment", "pushback"], text: "Describe a time you disagreed with a senior leader on direction. What did they want, and what happened?" },
  { category: "behavioral", archetypes: ["alignment"], text: "Tell me about a time two teams or executives had competing goals and you had to get them to one decision." },
  { category: "behavioral", archetypes: ["failure"], text: "Tell me about a bet that failed or a goal you missed. What did you change afterwards?" },
  { category: "behavioral", archetypes: ["failure"], text: "Tell me about the hardest feedback you've received. What did you do with it?" },
  { category: "behavioral", archetypes: ["pushback", "prioritization"], text: "Give me an example of when you pushed back on scope or a deadline from leadership. How did you make the call?" },
  { category: "behavioral", archetypes: ["ambiguity"], text: "Tell me about a time you took an ambiguous problem with no owner and turned it into a plan people funded." },
  { category: "behavioral", archetypes: ["alignment", "data_pivot"], text: "Tell me about a time you had to influence teams you had no authority over." },

  { category: "leadership", archetypes: ["teams"], text: "How do you build and grow a team of product managers? Give me a specific person you developed." },
  { category: "leadership", archetypes: ["teams"], text: "Tell me about a time you inherited or merged teams. What did you do in the first 90 days?" },
  { category: "leadership", archetypes: ["teams", "failure"], text: "Describe a hard performance conversation or a time you managed someone out." },
  { category: "leadership", archetypes: ["teams"], text: "How would you design an org across product, analytics, data science and engineering? Where do the ownership lines go?" },
  { category: "leadership", archetypes: ["prioritization"], text: "Tell me about a good idea you said no to. What did that protect?" },

  { category: "strategy", archetypes: ["prioritization", "data_pivot"], text: "How do you prioritize competing data and AI initiatives against revenue or margin?" },
  { category: "strategy", archetypes: ["ambiguity", "modernization"], text: "Tell me about a time you made the case for an investment. How did you get it approved?" },
  { category: "strategy", archetypes: ["modernization"], text: "How would you defend cloud or data infrastructure spend to a CFO?" },
  { category: "strategy", archetypes: ["modernization", "data_pivot"], text: "How do you build self-serve leverage instead of a ticket queue for data?" },
  { category: "strategy", archetypes: ["modernization"], text: "Tell me about a platform modernization you led. How did you prove it was worth it?" },

  { category: "case", archetypes: [], text: "You've just joined as Director of Product for our measurement platform. What do you do in your first 90 days?" },
  { category: "case", archetypes: [], text: "Our advertisers don't trust our attribution numbers. How would you fix that, and how would you know it worked?" },
  { category: "case", archetypes: [], text: "Walk me through whether to build, buy or partner for a measurement capability." },
  { category: "case", archetypes: [], text: "Where would you apply generative AI in a retail media or analytics business first, and how would you measure the value?" },
  { category: "case", archetypes: [], text: "Design a self-serve reporting experience for advertisers. Who is it for and what does success look like?" },

  { category: "data", archetypes: ["data_pivot"], text: "Tell me about a time the data told a different story than the business expected. What did you do?" },
  { category: "data", archetypes: ["data_pivot"], text: "How do you prove an advertising campaign actually caused incremental sales?" },
  { category: "data", archetypes: ["data_pivot", "alignment"], text: "How do you decide which metric a product team should own?" },
  { category: "data", archetypes: [], text: "Explain a complex attribution or measurement concept to me as if I were a CMO." },

  { category: "executive", archetypes: [], text: "Looking two to three years out, what should our data and measurement strategy bet on?" },
  { category: "executive", archetypes: ["alignment", "pushback"], text: "How do you earn the trust of a skeptical executive peer in your first six months?" },
  { category: "executive", archetypes: ["prioritization"], text: "If you could only fix one thing about how a company uses data to make decisions, what would it be?" },
];

export const CATEGORY_LABEL: Record<QuestionCategory, string> = {
  opening: "Openers",
  behavioral: "Behavioral & conflict",
  leadership: "Leadership & org",
  strategy: "Strategy & investment",
  case: "Strategy case",
  data: "Data & measurement",
  executive: "Executive final round",
};
