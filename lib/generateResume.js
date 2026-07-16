/**
 * lib/generateResume.js
 *
 * Client-side DOCX generation for the tailored resume.
 * Converts a structured ResumeData JSON object into a precisely formatted A4 .docx file.
 *
 * Page:     A4 (11906 × 16838 twips), margins top 0.35" / bottom+left+right 0.30"
 * Font:     Cambria 9.5pt body, 16pt name, 9pt contact line
 * Heading:  Small caps, bottom border rule, 7pt before / 4pt after
 * Layout:   Right-aligned tab stop at content width (11042 twips) for two-column rows
 * Bullets:  0.13" left indent, 5pt before first / 1.5pt between subsequent
 * Skills:   Bold label + plain value, 0.5pt between rows
 *
 * Usage:  downloadResumeDocx(resumeData, companyName)
 */

function sanitizeCompany(name) {
  return name.replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a   = document.createElement('a')
  a.href     = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * @param {import('./types').ResumeData} resumeData
 * @param {string} companyName
 */
export async function downloadResumeDocx(resumeData, companyName) {
  const {
    Document, Paragraph, TextRun, Packer,
    AlignmentType, BorderStyle, TabStopType, ExternalHyperlink,
  } = await import('docx')

  const FONT       = 'Cambria'
  const NAME_PT    = 32   // 16pt  (half-points throughout)
  const CONTACT_PT = 18   // 9pt
  const BODY_PT    = 19   // 9.5pt
  const CONTENT_W  = 11042 // twips: A4 width 11906 − left 432 − right 432

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** Split "text with **bold** markers" into an array of TextRun instances. */
  function parseBold(text) {
    const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
    if (!parts.length) return [new TextRun({ text, size: BODY_PT, font: { name: FONT } })]
    return parts.map((part) => {
      if (part.startsWith('**') && part.endsWith('**'))
        return new TextRun({ text: part.slice(2, -2), bold: true, size: BODY_PT, font: { name: FONT } })
      return new TextRun({ text: part, size: BODY_PT, font: { name: FONT } })
    })
  }

  /** Section heading: small caps, bottom border, 7pt before / 4pt after. */
  function heading(title) {
    return new Paragraph({
      children: [new TextRun({ text: title, smallCaps: true, size: BODY_PT, font: { name: FONT } })],
      border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' } },
      spacing: { before: 140, after: 80 },
    })
  }

  /** Bullet paragraph with optional first-bullet extra spacing. */
  function bullet(text, isFirst = false) {
    return new Paragraph({
      indent: { left: 187 },
      spacing: { before: isFirst ? 100 : 30, after: 0 },
      children: [
        new TextRun({ text: '•  ', size: BODY_PT, font: { name: FONT } }),
        ...parseBold(text),
      ],
    })
  }

  /**
   * Two-column row: leftRuns flush-left, rightText right-aligned via tab stop.
   * rightOpts merges into the right TextRun (e.g. { italics: true }).
   */
  function twoCol(leftRuns, rightText, rightOpts = {}) {
    return new Paragraph({
      tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_W }],
      children: [
        ...leftRuns,
        new TextRun({ text: '\t' + (rightText ?? ''), size: BODY_PT, font: { name: FONT }, ...rightOpts }),
      ],
      spacing: { before: 0, after: 0 },
    })
  }

  /** Middle dot separator for the contact line. */
  function dot() {
    return new TextRun({ text: ' · ', size: CONTACT_PT, font: { name: FONT } })
  }

  /** Hyperlinked text run (email / LinkedIn / portfolio). */
  function link(text, href) {
    return new ExternalHyperlink({
      link: href || '#',
      children: [new TextRun({ text: text ?? '', size: CONTACT_PT, font: { name: FONT }, style: 'Hyperlink' })],
    })
  }

  function ensureHttps(url) {
    if (!url) return '#'
    return url.startsWith('http') ? url : `https://${url}`
  }

  // ─────────────────────────────────────────────────────────────────────────
  const children = []
  const c = resumeData.contact ?? {}

  // ── Name ─────────────────────────────────────────────────────────────────
  children.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 40 },
    children: [new TextRun({
      text: resumeData.name ?? '',
      bold: true,
      smallCaps: true,
      size: NAME_PT,
      font: { name: FONT },
    })],
  }))

  // ── Contact line ──────────────────────────────────────────────────────────
  children.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 0 },
    children: [
      new TextRun({ text: c.location ?? '', size: CONTACT_PT, font: { name: FONT } }),
      dot(),
      new TextRun({ text: c.phone ?? '', size: CONTACT_PT, font: { name: FONT } }),
      dot(),
      link(c.email, `mailto:${c.email ?? ''}`),
      dot(),
      link(c.linkedin, ensureHttps(c.linkedin)),
      dot(),
      link(c.portfolio, ensureHttps(c.portfolio)),
    ],
  }))

  // ── Summary ───────────────────────────────────────────────────────────────
  if (resumeData.summary) {
    children.push(heading('Summary'))
    children.push(new Paragraph({
      children: [new TextRun({ text: resumeData.summary, size: BODY_PT, font: { name: FONT } })],
      spacing: { after: 0 },
    }))
  }

  // ── Experience ────────────────────────────────────────────────────────────
  if (resumeData.experience?.length) {
    children.push(heading('Experience'))
    for (const exp of resumeData.experience) {
      // Company (bold) ←————————————→ Dates
      children.push(twoCol(
        [new TextRun({ text: exp.company ?? '', bold: true, size: BODY_PT, font: { name: FONT } })],
        exp.dates ?? '',
      ))
      // Role (italic) ←—————————————→ Location (italic)
      children.push(twoCol(
        [new TextRun({ text: exp.role ?? '', italics: true, size: BODY_PT, font: { name: FONT } })],
        exp.location ?? '',
        { italics: true },
      ))
      ;(exp.bullets ?? []).forEach((b, i) => children.push(bullet(b, i === 0)))
    }
  }

  // ── Education ─────────────────────────────────────────────────────────────
  if (resumeData.education?.length) {
    children.push(heading('Education'))
    for (const edu of resumeData.education) {
      children.push(twoCol(
        [new TextRun({ text: edu.institution ?? '', bold: true, size: BODY_PT, font: { name: FONT } })],
        edu.dates ?? '',
      ))
      children.push(twoCol(
        [new TextRun({ text: edu.degree ?? '', italics: true, size: BODY_PT, font: { name: FONT } })],
        edu.location ?? '',
        { italics: true },
      ))
      ;(edu.bullets ?? []).forEach((b, i) => children.push(bullet(b, i === 0)))
    }
  }

  // ── Leadership & Extra-Curricular ─────────────────────────────────────────
  if (resumeData.leadership?.length) {
    children.push(heading('Leadership & Extra-Curricular'))
    resumeData.leadership.forEach((b, i) => children.push(bullet(b, i === 0)))
  }

  // ── Skills ────────────────────────────────────────────────────────────────
  if (resumeData.skills) {
    children.push(heading('Skills'))
    const rows = [
      ['Product',        resumeData.skills.product],
      ['Tools',          resumeData.skills.tools],
      ['Certifications', resumeData.skills.certifications],
      ['Languages',      resumeData.skills.languages],
    ].filter(([, v]) => v)

    for (const [label, value] of rows) {
      children.push(new Paragraph({
        children: [
          new TextRun({ text: `${label}: `, bold: true, size: BODY_PT, font: { name: FONT } }),
          new TextRun({ text: value, size: BODY_PT, font: { name: FONT } }),
        ],
        spacing: { before: 0, after: 10 },
      }))
    }
  }

  // ── Build & download ──────────────────────────────────────────────────────
  const doc = new Document({
    sections: [{
      properties: {
        page: {
          size:   { width: 11906, height: 16838 },  // A4 in twips
          margin: { top: 504, bottom: 432, left: 432, right: 432 },
        },
      },
      children,
    }],
  })

  const blob = await Packer.toBlob(doc)
  triggerDownload(blob, `Sweta_Kumari_Resume_${sanitizeCompany(companyName)}.docx`)
}
