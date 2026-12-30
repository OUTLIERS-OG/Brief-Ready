import { z } from 'zod';

export const requirementSchema = z.object({
  requirement: z.string().min(1),
  evidence: z.string().nullable(),
  rationale: z.string().optional().default(''),
  /** Stable topic key (e.g. "deadline", "payment"). Lets replies and questions find the right item. */
  slot: z.string().optional().default('')
});
export const questionSchema = z.object({
  question: z.string().min(1),
  whyItMatters: z.string().optional().default(''),
  options: z.array(z.string()).default([]),
  relatedRequirement: z.string().optional().default('')
});
export const readingSchema = z.object({
  title: z.string(),
  description: z.string(),
  includes: z.array(z.string()),
  stillToDecide: z.array(z.string())
});
export const briefSchema = z.object({
  originalRequest: z.string(),
  confirmed: z.array(requirementSchema),
  unclear: z.array(requirementSchema),
  missing: z.array(requirementSchema),
  exclusions: z.array(requirementSchema).default([]),
  conflicts: z.array(z.object({ issue: z.string(), evidence: z.array(z.string()).default([]) })).default([]),
  questions: z.array(questionSchema),
  deliverables: z.array(z.string()),
  completionCriteria: z.array(z.string()).default([]),
  interpretationOptions: z.array(readingSchema).default([])
});
export type BriefResponse = z.infer<typeof briefSchema>;
export type Requirement = z.infer<typeof requirementSchema>;
export type AnalysisResult = { data: BriefResponse; mode: 'gemini' | 'fallback'; notice?: string };
