/**
 * lib/buildMatchPrompt.ts
 *
 * Two-stage Cowork prompt for the Match Method.
 *
 * Stage 1 — Ideal Profile:
 *   Given the JD, create what the perfect candidate's resume would look like.
 *   No constraints on experience — this is the ceiling we're aiming for.
 *   Score against the JD should be 60-75%+.
 *
 * Stage 2 — Real Candidate Mapping:
 *   Take the ideal profile as a structural target and the real resume as
 *   the ONLY source of facts. Produce a tailored resume that gets as close
 *   to the ideal's keyword density as honestly possible.
 *
 * The response is one JSON object:
 * {
 *   idealProfile:  string   (markdown text of ideal candidate)
 *   matchedResume: ResumeData object  (real resume shaped toward the ideal)
 *   coverLetter:   string   (plain text, candidate's voice)
 * }
 */

export interface MatchContactInfo {
  name: string
  location: string
  phone: string
  email: string
  linkedin: string
  portfolio: string
}

export function buildMatchPrompt({
  jobTitle,
  company,
  jdText,
  resumeContent,
  voiceContent,
  contact,
}: {
  jobTitle:      string
  company:       string
  jdText:        string
  resumeContent: string
  voiceContent:  string
  contact:       MatchContactInfo
}): string {
  return `\
You are an ATS optimization expert and career coach.

Your task has two stages. Complete both and return a single JSON object at the end.

═══════════════════════════════════════════════════════
STAGE 1 — IDEAL CANDIDATE PROFILE
═══════════════════════════════════════════════════════

Read the job description below. Create a fictional "ideal candidate" resume for this role.

Rules for the ideal profile:
- Include as many keywords, phrases, and skills from the JD as possible — verbatim
- The ideal candidate has 5–8 years of relevant experience, a degree, and a realistic career history
- Do NOT copy from the real resume — this is a fictional benchmark, not the candidate's resume
- Write it as a markdown document (not JSON), formatted like a real resume
- Aim for 65–75% keyword coverage of the JD

Role: ${jobTitle} at ${company}

Job Description:
${jdText}

═══════════════════════════════════════════════════════
STAGE 2 — MAP REAL CANDIDATE ONTO IDEAL
═══════════════════════════════════════════════════════

Now use the ideal profile from Stage 1 as your structural target and keyword guide.

Use ONLY the real resume below as your source of facts. HARD RULES:
- Never fabricate, invent, add, or inflate any experience, metric, company, project, or fact not in the real resume
- If a keyword from the ideal profile has genuine overlap with the candidate's real experience, use that exact keyword verbatim
- If there is no honest overlap, leave it out — do not stretch or imply
- Preserve all sections: summary, all experience roles, all education, leadership, skills
- Use **double asterisks** inside bullet strings to mark bold text

Real Resume (only source of truth for Stage 2):
${resumeContent}

─────────────────────────────────────────────────────
Contact Details (copy verbatim into the JSON):
Name: ${contact.name}
Location: ${contact.location}
Phone: ${contact.phone}
Email: ${contact.email}
LinkedIn: ${contact.linkedin}
Portfolio: ${contact.portfolio}

─────────────────────────────────────────────────────
Voice & Style Rules (for the cover letter only):
${voiceContent}

Cover letter rules:
- Hard limit: 220–250 words
- Follow the 6-part structure in the voice doc
- End with this exact closing beat verbatim: "I love figuring out how things work and making them better. The engineering background and HEC training just mean I get there faster."
- Never use em-dashes (—) — rewrite the sentence
- Never open with "I am passionate about..." or admiration-speak
- Plain paragraphs only — no markdown headers or bullet points
- Do not close with "I look forward to hearing from you"

═══════════════════════════════════════════════════════
RESPONSE FORMAT
═══════════════════════════════════════════════════════

Return ONLY valid JSON — no markdown fences, no commentary outside the object.

{
  "idealProfile": "Full markdown text of the ideal candidate resume from Stage 1",
  "matchedResume": {
    "name": "${contact.name}",
    "contact": {
      "location": "${contact.location}",
      "phone": "${contact.phone}",
      "email": "${contact.email}",
      "linkedin": "${contact.linkedin}",
      "portfolio": "${contact.portfolio}"
    },
    "summary": "2–3 sentence summary tailored to this role using JD keywords. Plain prose — no ** bold markers.",
    "experience": [
      {
        "company": "Exact company name from real resume",
        "dates": "Month Year – Month Year",
        "role": "Exact job title from real resume",
        "location": "City, Country",
        "bullets": [
          "Bullet using JD keywords verbatim where honest. **Bold** key terms.",
          "Never fabricate — only real facts from the source resume."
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
    "leadership": [
      "**Role at Organization**: description"
    ],
    "skills": {
      "product": "comma-separated product skills, include JD keywords verbatim where applicable",
      "tools": "comma-separated tools",
      "certifications": "comma-separated certifications or empty string",
      "languages": "Language (proficiency)"
    }
  },
  "coverLetter": "Plain text. Paragraphs separated by blank lines. No markdown."
}`
}
