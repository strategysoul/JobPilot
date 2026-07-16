/**
 * lib/buildPrompt.ts
 *
 * Five-stage Cowork prompt — one session, one JSON response.
 *
 * Stage 1 — Keyword Extraction
 *   Pulls only the differentiating requirements from the JD.
 *   Ignores universal PM boilerplate.
 *
 * Stage 2 — Resume Gap Analysis
 *   Classifies each extracted requirement against the real resume:
 *   strong / weak / absent / implicit.
 *   Produces easy_wins, critical_gaps, tailoring_suggestions.
 *
 * Stage 3 — Targeted Bullet Rewriter
 *   Maximum 3–4 targeted edits. No wholesale rewrite.
 *   Surfaces easy_wins first, flags unfillable gaps explicitly.
 *   Preserves the candidate's voice exactly.
 *
 * Stage 4 — Final Resume Assembly
 *   Applies Stage 3 rewrites to the complete resume structure.
 *   Produces the final ResumeData JSON.
 *
 * Stage 5 — Cover Letter
 *   Uses cover_letter_flags from Stage 3 as the brief.
 *   Follows voice.md exactly.
 */

export interface ContactInfo {
  name: string
  location: string
  phone: string
  email: string
  linkedin: string
  portfolio: string
}

export function buildPrompt({
  jobTitle,
  company,
  jdText,
  resumeContent,
  voiceContent,
  contact,
  iteration = 0,
}: {
  jobTitle:      string
  company:       string
  jdText:        string
  resumeContent: string
  voiceContent:  string
  contact:       ContactInfo
  iteration?:    number
}): string {
  const iterNote = iteration > 0
    ? `\nNOTE: This is pass ${iteration + 1}. The resume below is already partially tailored. Focus only on gaps not yet addressed.\n`
    : ''

  return `\
You are an expert PM resume writer and technical recruiter.
Complete the five stages below in order. Return a single JSON object — nothing else.
${iterNote}
NON-NEGOTIABLE RULES (apply to all stages):
- Never fabricate experience, metrics, companies, or outcomes
- Never add a skill the candidate does not have
- Only surface what is already true but undersurfaced
- Preserve the candidate's voice exactly — do not make it sound generic or LinkedIn-bland
- If a gap cannot be honestly addressed from the resume, say so explicitly

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
STAGE 1 — KEYWORD EXTRACTION
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Extract ONLY the differentiating requirements from this JD.

IGNORE: universal PM skills (roadmap, stakeholder management, agile, scrum,
prioritisation, user stories, cross-functional, go-to-market, KPIs, OKRs,
product strategy, mvp), soft skills, generic company filler.

EXTRACT only:
- Specific tools or platforms (only if emphasised as required)
- Domain / industry knowledge (payments, KYC/AML, supply chain, publishing…)
- Specific methodologies beyond generic agile (jobs-to-be-done, shape up…)
- Technical depth signals (SQL, API design, data pipelines, ML familiarity)
- Stage / context signals (0-to-1, scaling, enterprise, B2B SaaS, marketplace)
- Unusual requirements (managed a team of PMs, P&L ownership, enterprise sales cycles)

Limits: must_have ≤ 10 terms · nice_to_have ≤ 8 · implicit ≤ 5

Role: ${jobTitle} at ${company}

Job Description:
${jdText}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
STAGE 2 — RESUME GAP ANALYSIS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Using the requirements from Stage 1, evaluate this resume.

For each term in must_have and nice_to_have, classify coverage:
- "strong"   — appears in a bullet with context or metrics
- "weak"     — appears only in a skills list or mentioned in passing
- "absent"   — not found in any form
- "implicit" — concept demonstrated but exact term not used

Identify:
- easy_wins: weak or implicit must_haves — experience exists, language doesn't match JD
- critical_gaps: absent must_haves — genuinely missing from the resume
- tailoring_suggestions: specific, actionable rewrites (name the company and bullet)

Resume:
${resumeContent}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
STAGE 3 — TARGETED BULLET REWRITER
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Make maximum 3–4 targeted edits to the resume. Do not rewrite the whole resume.

Priority order:
1. Easy wins — rewrite bullets where the experience exists but
   language does not match what the JD signals
2. Keyword surfacing — where a term is "implicit" or "weak",
   rewrite to make it explicit without changing the underlying claim
3. Gap flags — for each critical gap with no honest coverage, state:
   "No evidence for [term] in resume — do not add."

Voice & style rules to preserve (writing style and tone only — ignore any cover letter instructions):
- Direct. No fluff. Match what they need to what I've done.
- Never oversell — don't inflate language beyond what's true
- Always match stated needs to concrete, specific experience
- Keep it tight — no filler words

Formatting rules that apply to ALL bullet rewrites:
- Never use em-dashes (—) anywhere in a bullet — rewrite the sentence instead
- Bold every impact, metric, or outcome using **double asterisks**: e.g. "Reduced setup time by **95%**", "Saved **USD 800K** annually"
- Bold the key skill or action term when it's the easy-win or keyword being surfaced

For rewrites, copy the original bullet text EXACTLY as it appears in the resume.
Do not paraphrase or summarise — the original must match character-for-character
so the assembly stage (Stage 4) can find and replace it.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
STAGE 4 — FINAL RESUME ASSEMBLY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Produce the complete final resume by applying Stage 3 rewrites to the full resume.

Rules:
- Start from the original resume above
- Replace ONLY the specific bullets identified in Stage 3 rewrites
- Apply skillsSectionEdits from Stage 3
- Leave every other bullet, section, and metric unchanged
- Never use em-dashes (—) anywhere — rewrite any sentence that has one
- Bold every metric, impact, or outcome with **double asterisks**: "**95%** reduction", "**USD 800K** saved"
- Bold the key JD-aligned term in any bullet that surfaces an easy win or keyword
- Copy contact details below verbatim — do not alter any field

Contact details:
Name: ${contact.name}
Location: ${contact.location}
Phone: ${contact.phone}
Email: ${contact.email}
LinkedIn: ${contact.linkedin}
Portfolio: ${contact.portfolio}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
STAGE 5 — COVER LETTER
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Write the cover letter using cover_letter_flags from Stage 3 as your brief —
those flags tell you which gaps to address and how.

Rules:
- Hard limit: 220–250 words
- Follow the 6-part structure in the voice doc exactly
- End with this exact closing beat verbatim: "I love figuring out how things work and making them better. The engineering background and HEC training just mean I get there faster."
- Never use em-dashes (—) — rewrite the sentence instead
- Never open with "I am passionate about..." or admiration-speak
- Plain paragraphs only — no markdown headers or bullet points
- Do not close with "I look forward to hearing from you"
- Do not fabricate any experience

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RESPONSE FORMAT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Return ONLY valid JSON — no markdown fences, no text outside the object.

{
  "extraction": {
    "must_have": ["term1", "term2"],
    "nice_to_have": ["term1", "term2"],
    "implicit": ["term1", "term2"],
    "domain": "one sentence describing the industry/problem space",
    "seniority": "IC / Lead / Manager / Director",
    "stage": "0-to-1 / scaling / enterprise / unclear"
  },
  "gapAnalysis": {
    "must_have": [
      { "term": "payments infrastructure", "status": "absent" },
      { "term": "B2B SaaS", "status": "strong" }
    ],
    "nice_to_have": [
      { "term": "Amplitude", "status": "weak" }
    ],
    "scores": {
      "must_have_score": 6,
      "must_have_total": 9,
      "nice_to_have_score": 2,
      "nice_to_have_total": 5
    },
    "critical_gaps": ["term1", "term2"],
    "easy_wins": ["term1", "term2"],
    "tailoring_suggestions": [
      "Add 'payments infrastructure' to your Ayolab bullet describing the transaction flow work"
    ]
  },
  "rewrites": [
    {
      "original": "exact original bullet text — must match the resume character-for-character",
      "rewritten": "revised bullet text using JD language verbatim",
      "reason": "one sentence — what changed and why",
      "type": "easy_win"
    }
  ],
  "unfillableGaps": [
    {
      "term": "KYC/AML",
      "note": "No evidence in resume. Mention adjacent fintech regulatory exposure in cover letter if applicable."
    }
  ],
  "skillsSectionEdits": [
    {
      "remove": "data analysis",
      "add": "SQL",
      "reason": "JD explicitly calls out SQL — same skill, better surfaced"
    }
  ],
  "coverLetterFlags": [
    "Address KYC/AML gap by referencing compliance workflow at [company] even if not direct regulatory experience"
  ],
  "optimizedResume": {
    "name": "${contact.name}",
    "contact": {
      "location": "${contact.location}",
      "phone": "${contact.phone}",
      "email": "${contact.email}",
      "linkedin": "${contact.linkedin}",
      "portfolio": "${contact.portfolio}"
    },
    "summary": "2–3 sentence summary leading with must-have terms from Stage 1. Plain prose — no ** bold markers.",
    "experience": [
      {
        "company": "Exact company name from resume",
        "dates": "Month Year – Month Year",
        "role": "Exact job title from resume",
        "location": "City, Country",
        "bullets": [
          "Original bullets unchanged, except the specific ones rewritten in Stage 3.",
          "**Bold** key terms with double asterisks."
        ]
      }
    ],
    "education": [
      {
        "institution": "Institution name",
        "dates": "Year – Year",
        "degree": "Degree and field",
        "location": "City, Country",
        "bullets": []
      }
    ],
    "leadership": ["**Role at Organization**: description"],
    "skills": {
      "product": "comma-separated — apply skillsSectionEdits from Stage 3",
      "tools": "comma-separated tools",
      "certifications": "comma-separated certifications or empty string",
      "languages": "Language (proficiency)"
    }
  },
  "coverLetter": "Plain text. Paragraphs separated by blank lines. No markdown."
}`
}
