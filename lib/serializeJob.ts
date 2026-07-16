import type { Job } from '@prisma/client'
import type { SerializedJob } from './types'

export function serializeJob(j: Job): SerializedJob {
  return {
    id:                  j.id,
    title:               j.title,
    company:             j.company,
    url:                 j.url,
    region:              j.region,
    jdText:              j.jdText,
    matchScore:          j.matchScore,
    preOptimizeScore:    j.preOptimizeScore   ?? null,
    optimizeIterations:  j.optimizeIterations  ?? 0,
    optimizeStopReason:  j.optimizeStopReason  ?? null,
    extraction:          j.extraction          ?? null,
    gapAnalysis:         j.gapAnalysis         ?? null,
    mustHaveScore:       j.mustHaveScore        ?? null,
    mustHaveTotal:       j.mustHaveTotal        ?? null,
    rewrites:            j.rewrites             ?? null,
    unfillableGaps:      j.unfillableGaps       ?? null,
    skillsSectionEdits:  j.skillsSectionEdits   ?? null,
    coverLetterFlags:    j.coverLetterFlags     ?? null,
    status:              j.status,
    optimizedResume:     j.optimizedResume ?? null,
    coverLetter:         j.coverLetter     ?? null,
    postedAt:            j.postedAt?.toISOString() ?? null,
    createdAt:           j.createdAt.toISOString(),
  }
}
