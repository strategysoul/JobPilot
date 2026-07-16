/**
 * Client-side DOCX generation utility.
 * Uses dynamic import so the `docx` module is never loaded during SSR.
 *
 * Resume format: ATS-friendly single-column layout.
 *   – No tables, no text boxes, no graphics
 *   – Sections: Contact Info, Summary, Experience, Education, Skills
 *   – Calibri 11pt body, bold uppercase section headers with a hairline rule
 *
 * Filenames:
 *   Sweta_Kumari_Resume_{Company}.docx
 *   Sweta_Kumari_CoverLetter_{Company}.docx
 */

function sanitizeCompany(name: string): string {
  return name.replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')
}

function triggerDownload(blob: Blob, filename: string) {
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
 * Split text on **bold** and *italic* markers, returning an array of
 * { text, bold?, italics? } descriptors for use with TextRun.
 */
function parseInline(
  text: string,
  defaults: { bold?: boolean } = {}
): Array<{ text: string; bold?: boolean; italics?: boolean }> {
  const parts  = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean)
  if (parts.length === 0) return [{ text, ...defaults }]

  return parts.map((part) => {
    if (part.startsWith('**') && part.endsWith('**'))
      return { text: part.slice(2, -2), bold: true }
    if (part.startsWith('*') && part.endsWith('*'))
      return { text: part.slice(1, -1), italics: true }
    return { text: part, bold: defaults.bold }
  })
}

// ─── Resume ──────────────────────────────────────────────────────────────────

export async function downloadResumeDocx(markdown: string, companyName: string) {
  const {
    Document, Paragraph, TextRun, Packer, BorderStyle, convertInchesToTwip,
  } = await import('docx')

  const FONT    = 'Calibri'
  const BODY_PT = 22   // half-points → 11pt
  const H1_PT   = 44   // 22pt  (name)
  const H2_PT   = 24   // 12pt  (section headers)
  const H3_PT   = 22   // 11pt bold (role/company lines)

  const children: InstanceType<typeof Paragraph>[] = []

  for (const rawLine of markdown.split('\n')) {
    const line = rawLine.trimEnd()
    const t    = line.trim()

    if (!t) {
      // Preserve blank lines as spacing rather than empty paragraphs
      // (handled by spacing.after on the preceding paragraph)
      continue
    }

    // ── H1: candidate name ──────────────────────────────────────────────────
    if (t.startsWith('# ')) {
      children.push(new Paragraph({
        children: [new TextRun({
          text: t.slice(2),
          bold: true,
          size: H1_PT,
          font: { name: FONT },
        })],
        spacing: { after: 80 },
      }))
      continue
    }

    // ── H2: section header ──────────────────────────────────────────────────
    if (t.startsWith('## ')) {
      children.push(new Paragraph({
        children: [new TextRun({
          text: t.slice(3).toUpperCase(),
          bold: true,
          size: H2_PT,
          font: { name: FONT },
        })],
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'AAAAAA' },
        },
        spacing: { before: 300, after: 120 },
      }))
      continue
    }

    // ── H3: role / company / degree line ────────────────────────────────────
    if (t.startsWith('### ')) {
      children.push(new Paragraph({
        children: parseInline(t.slice(4), { bold: true }).map(
          (r) => new TextRun({ ...r, size: H3_PT, font: { name: FONT } })
        ),
        spacing: { before: 140, after: 40 },
      }))
      continue
    }

    // ── Bullet point ─────────────────────────────────────────────────────────
    if (t.startsWith('- ') || t.startsWith('* ')) {
      children.push(new Paragraph({
        children: [new TextRun({
          text: `• ${t.slice(2)}`,  // bullet + en-space + text
          size: BODY_PT,
          font: { name: FONT },
        })],
        indent:  { left: 360 },
        spacing: { after: 40 },
      }))
      continue
    }

    // ── Body text (with inline bold/italic) ──────────────────────────────────
    children.push(new Paragraph({
      children: parseInline(t).map(
        (r) => new TextRun({ ...r, size: BODY_PT, font: { name: FONT } })
      ),
      spacing: { after: 60 },
    }))
  }

  const doc = new Document({
    sections: [{
      properties: {
        page: {
          margin: {
            top:    convertInchesToTwip(0.75),
            right:  convertInchesToTwip(0.75),
            bottom: convertInchesToTwip(0.75),
            left:   convertInchesToTwip(0.75),
          },
        },
      },
      children,
    }],
  })

  const blob = await Packer.toBlob(doc)
  triggerDownload(blob, `Sweta_Kumari_Resume_${sanitizeCompany(companyName)}.docx`)
}

// ─── Cover letter ─────────────────────────────────────────────────────────────

export async function downloadCoverLetterDocx(text: string, companyName: string) {
  const { Document, Paragraph, TextRun, Packer, convertInchesToTwip } = await import('docx')

  const FONT    = 'Calibri'
  const BODY_PT = 22  // 11pt

  // Split on blank lines; join soft-wrapped lines within a paragraph
  const blocks = text
    .split(/\n{2,}/)
    .map((b) => b.replace(/\n/g, ' ').trim())
    .filter(Boolean)

  const children = blocks.map(
    (block) =>
      new Paragraph({
        children: [new TextRun({ text: block, size: BODY_PT, font: { name: FONT } })],
        spacing: { after: 220, line: 280 },
      })
  )

  const doc = new Document({
    sections: [{
      properties: {
        page: {
          margin: {
            top:    convertInchesToTwip(1),
            right:  convertInchesToTwip(1),
            bottom: convertInchesToTwip(1),
            left:   convertInchesToTwip(1),
          },
        },
      },
      children,
    }],
  })

  const blob = await Packer.toBlob(doc)
  triggerDownload(blob, `Sweta_Kumari_CoverLetter_${sanitizeCompany(companyName)}.docx`)
}

// ─── Smart resume download ─────────────────────────────────────────────────────
//
// Always generates a single-page A4 PDF via generateResumePDF.
// Detects whether the stored value is a JSON ResumeData object (new format)
// or a plain markdown string (legacy format) and passes the right type.

export async function downloadResumeAuto(
  storedValue: string,   // raw DB string: either JSON-stringified ResumeData or markdown
  companyName: string,
): Promise<void> {
  const { downloadResumePDF } = await import('./generateResumePDF')
  try {
    const parsed = JSON.parse(storedValue)
    if (parsed && typeof parsed === 'object' && 'name' in parsed) {
      return await downloadResumePDF(parsed, companyName)
    }
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e   // re-throw non-parse errors
  }
  // Legacy markdown format
  return downloadResumePDF(storedValue, companyName)
}
