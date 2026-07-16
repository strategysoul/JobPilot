/**
 * lib/generateResumePDF.ts
 *
 * Client-side single-page A4 PDF generator for the tailored resume.
 * Accepts either a structured ResumeData object (new prompt format) or a
 * plain markdown string (legacy format) and always produces a one-page PDF.
 *
 * Strategy: estimate total content height at 9pt, then scale the font size
 * down in 0.25pt steps (floor: 6.5pt) until everything fits on one page.
 * Content that still overflows after minimum scale is soft-clipped at the
 * bottom margin — a truncated single page is better than two pages.
 *
 * Uses jsPDF (lazy dynamic import — never loaded during SSR).
 */

import type { ResumeData } from './types'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sanitizeCompany(name: string): string {
  return name.replace(/[^a-zA-Z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')
}

/** Approximate number of lines that `text` will wrap to at the given width/size. */
function approxLines(text: string, contentWidth: number, fontSize: number): number {
  const avgCharW   = fontSize * 0.52          // Helvetica average glyph width
  const charsPerLn = Math.floor(contentWidth / avgCharW) || 1
  return Math.max(1, Math.ceil(text.length / charsPerLn))
}

// ─── Markdown fallback (legacy string format) ─────────────────────────────────

async function pdfFromMarkdown(markdown: string, companyName: string): Promise<void> {
  const { jsPDF } = await import('jspdf')

  const PAGE_W = 595.28, PAGE_H = 841.89
  const ML = 36, MR = 36, MT = 36, MB = 36
  const CW      = PAGE_W - ML - MR
  const AVAIL_H = PAGE_H - MT - MB

  // Rough line count for scaling
  let lineCount = 0
  for (const raw of markdown.split('\n')) {
    const t = raw.trim()
    if (!t)              { lineCount += 0.4; continue }
    if (t.startsWith('# '))  lineCount += 2
    else if (t.startsWith('## ')) lineCount += 1.5
    else lineCount += approxLines(t.replace(/\*\*/g, ''), CW, 9)
  }

  const BASE = 9
  const estH = lineCount * BASE * 1.35
  const fs   = Math.max(BASE * Math.min(1, AVAIL_H / estH), 6.5)
  const LH   = fs * 1.35

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
  let y = MT
  const fits = (h: number) => y + h <= PAGE_H - MB

  for (const raw of markdown.split('\n')) {
    const t = raw.trim()
    if (!t) { y += LH * 0.35; continue }

    if (t.startsWith('# ')) {
      const ns = Math.min(fs * 1.75, 14)
      if (!fits(ns + 4)) break
      doc.setFont('helvetica', 'bold'); doc.setFontSize(ns)
      doc.text(t.slice(2), PAGE_W / 2, y + ns, { align: 'center' })
      y += ns + 4

    } else if (t.startsWith('## ')) {
      if (!fits(fs + 9)) break
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs)
      doc.text(t.slice(3).toUpperCase(), ML, y + fs)
      y += fs + 2
      doc.setLineWidth(0.5); doc.line(ML, y, PAGE_W - MR, y); y += 6

    } else if (t.startsWith('### ')) {
      if (!fits(LH)) break
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs)
      doc.text(t.slice(4).replace(/\*\*/g, ''), ML, y + fs); y += LH

    } else if (t.startsWith('- ') || t.startsWith('* ')) {
      const plain = t.slice(2).replace(/\*\*/g, '')
      doc.setFont('helvetica', 'normal'); doc.setFontSize(fs)
      const lines = doc.splitTextToSize(plain, CW - 12)
      const bh = lines.length * LH
      if (!fits(bh)) break
      doc.text('•', ML + 2, y + fs)
      lines.forEach((ln: string, i: number) => doc.text(ln, ML + 10, y + fs + i * LH))
      y += bh

    } else {
      const plain = t.replace(/\*\*/g, '')
      doc.setFont('helvetica', 'normal'); doc.setFontSize(fs)
      const lines = doc.splitTextToSize(plain, CW)
      const bh = lines.length * LH
      if (!fits(bh)) break
      lines.forEach((ln: string, i: number) => doc.text(ln, ML, y + fs + i * LH))
      y += bh
    }
  }

  doc.save(`Sweta_Kumari_Resume_${sanitizeCompany(companyName)}.pdf`)
}

// ─── Structured PDF (ResumeData format) ──────────────────────────────────────

export async function downloadResumePDF(
  data: ResumeData | string,
  companyName: string,
): Promise<void> {
  if (typeof data === 'string') return pdfFromMarkdown(data, companyName)

  // After the string guard, TypeScript can't narrow `data` inside closures.
  // Bind to a typed local so nested functions see ResumeData, not the union.
  const rd: ResumeData = data

  const { jsPDF } = await import('jspdf')

  const PAGE_W = 595.28, PAGE_H = 841.89
  const ML = 36, MR = 36, MT = 40, MB = 36
  const CW      = PAGE_W - ML - MR
  const AVAIL_H = PAGE_H - MT - MB

  // ── Height estimator ───────────────────────────────────────────────────────
  function estHeight(fs: number): number {
    const LH = fs * 1.35
    const SH = fs + 10          // section heading: text + border + gap
    let h = 0

    h += Math.min(fs * 1.75, 14) + 4   // name
    h += fs * 0.9 + 6                  // contact

    if (rd.summary) {
      h += SH
      h += approxLines(rd.summary, CW, fs) * LH + 4
    }
    if (rd.experience?.length) {
      h += SH
      for (const exp of rd.experience) {
        h += LH * 2
        for (const b of (exp.bullets ?? []))
          h += approxLines(b.replace(/\*\*/g, ''), CW - 12, fs) * LH
        h += 4
      }
    }
    if (rd.education?.length) {
      h += SH
      for (const edu of rd.education) {
        h += LH * 2
        for (const b of (edu.bullets ?? []))
          h += approxLines(b.replace(/\*\*/g, ''), CW - 12, fs) * LH
        h += 4
      }
    }
    if (rd.leadership?.length) {
      h += SH
      for (const b of rd.leadership)
        h += approxLines(b.replace(/\*\*/g, ''), CW - 12, fs) * LH
    }
    if (rd.skills) {
      const skillVals = [rd.skills.product, rd.skills.tools,
                         rd.skills.certifications, rd.skills.languages].filter(Boolean) as string[]
      if (skillVals.length) {
        h += SH
        // Each label is ~10% of CW; value gets the rest — estimate multi-line wrapping
        for (const val of skillVals)
          h += approxLines(val, CW * 0.85, fs) * LH
      }
    }
    return h
  }

  // ── Auto-scale font to fit one page ───────────────────────────────────────
  let fs = 9
  while (fs > 6.5 && estHeight(fs) > AVAIL_H) fs -= 0.25

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
  const LH = fs * 1.35
  const c  = rd.contact ?? {}

  let y = MT
  const fits = (h: number) => y + h <= PAGE_H - MB

  // ── Name ──────────────────────────────────────────────────────────────────
  const nameSize = Math.min(fs * 1.75, 14)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(nameSize)
  doc.text((rd.name ?? '').toUpperCase(), PAGE_W / 2, y + nameSize, { align: 'center' })
  y += nameSize + 4

  // ── Contact ───────────────────────────────────────────────────────────────
  const contactStr = [c.location, c.phone, c.email, c.linkedin, c.portfolio]
    .filter(Boolean).join('  ·  ')
  if (contactStr && fits(fs)) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(fs * 0.9)
    doc.text(contactStr, PAGE_W / 2, y + fs * 0.9, { align: 'center' })
    y += fs * 0.9 + 6
  }

  // ── Section heading ───────────────────────────────────────────────────────
  function heading(title: string): boolean {
    if (!fits(fs + 10)) return false
    doc.setFont('helvetica', 'bold'); doc.setFontSize(fs)
    doc.text(title.toUpperCase(), ML, y + fs)
    y += fs + 2
    doc.setLineWidth(0.5); doc.line(ML, y, PAGE_W - MR, y); y += 6
    return true
  }

  // ── Two-column row ────────────────────────────────────────────────────────
  function row(left: string, right: string, style: 'bold' | 'italic' | 'normal'): boolean {
    if (!fits(LH)) return false
    doc.setFont('helvetica', style); doc.setFontSize(fs)
    if (left)  doc.text(left,  ML,          y + fs)
    if (right) doc.text(right, PAGE_W - MR, y + fs, { align: 'right' })
    y += LH; return true
  }

  // ── Inline bold renderer ─────────────────────────────────────────────────
  // Parses **bold** markers and word-wraps with font switching mid-line.
  function renderMixed(text: string, startX: number, maxW: number): number {
    // Build word list: each word tagged bold or normal
    type W = { word: string; bold: boolean; trailSpace: number }
    const words: W[] = []
    const parts = text.split('**')
    for (let i = 0; i < parts.length; i++) {
      const bold = i % 2 === 1
      const tokens = parts[i].split(/(\s+)/)
      for (let j = 0; j < tokens.length; j++) {
        const tok = tokens[j]
        if (/^\s+$/.test(tok)) {
          if (words.length) words[words.length - 1].trailSpace = tok.length
        } else if (tok) {
          words.push({ word: tok, bold, trailSpace: 1 })
        }
      }
    }

    // Word-wrap manually so we can switch fonts mid-line
    let x     = startX
    let lineY = y
    let lines = 1

    for (const w of words) {
      doc.setFont('helvetica', w.bold ? 'bold' : 'normal')
      doc.setFontSize(fs)
      const ww = doc.getTextWidth(w.word)
      const sw = doc.getTextWidth(' '.repeat(w.trailSpace || 1))

      if (x + ww > startX + maxW && x > startX) {
        lineY += LH; x = startX; lines++
      }
      doc.text(w.word, x, lineY + fs)
      x += ww + (w.trailSpace ? sw : 0)
    }

    return lines * LH
  }

  // ── Bullet ────────────────────────────────────────────────────────────────
  function bullet(text: string): boolean {
    const plain = text.replace(/\*\*/g, '')
    doc.setFont('helvetica', 'normal'); doc.setFontSize(fs)
    const estLines = doc.splitTextToSize(plain, CW - 12).length
    const bh = estLines * LH
    if (!fits(bh)) return false
    doc.text('•', ML + 2, y + fs)
    const used = renderMixed(text, ML + 10, CW - 12)
    y += used; return true
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  if (rd.summary && fits(fs + 10 + LH)) {
    if (heading('Summary')) {
      // Strip ** markers — summary is plain prose, no bold
      const plainSummary = rd.summary.replace(/\*\*/g, '')
      doc.setFont('helvetica', 'normal'); doc.setFontSize(fs)
      const lines = doc.splitTextToSize(plainSummary, CW)
      if (fits(lines.length * LH)) {
        lines.forEach((ln: string, i: number) => doc.text(ln, ML, y + fs + i * LH))
        y += lines.length * LH + 4
      }
    }
  }

  // ── Experience ────────────────────────────────────────────────────────────
  if (rd.experience?.length && fits(fs + 10 + LH * 2)) {
    heading('Experience')
    for (const exp of rd.experience) {
      if (!fits(LH * 2)) break
      row(exp.company ?? '', exp.dates ?? '', 'bold')
      row(exp.role ?? '',    exp.location ?? '', 'italic')
      for (const b of (exp.bullets ?? [])) { if (!bullet(b)) break }
      y += 4
    }
  }

  // ── Education ─────────────────────────────────────────────────────────────
  if (rd.education?.length && fits(fs + 10 + LH * 2)) {
    heading('Education')
    for (const edu of rd.education) {
      if (!fits(LH * 2)) break
      row(edu.institution ?? '', edu.dates ?? '',    'bold')
      row(edu.degree ?? '',      edu.location ?? '', 'italic')
      for (const b of (edu.bullets ?? [])) { if (!bullet(b)) break }
      y += 4
    }
  }

  // ── Leadership ────────────────────────────────────────────────────────────
  if (rd.leadership?.length && fits(fs + 10 + LH)) {
    heading('Leadership & Extra-Curricular')
    for (const b of rd.leadership) { if (!bullet(b)) break }
  }

  // ── Skills ────────────────────────────────────────────────────────────────
  if (rd.skills && fits(fs + 10 + LH)) {
    const rows = [
      ['Product',        rd.skills.product],
      ['Tools',          rd.skills.tools],
      ['Certifications', rd.skills.certifications],
      ['Languages',      rd.skills.languages],
    ].filter(([, v]) => v) as [string, string][]

    if (rows.length) {
      heading('Skills')
      for (const [label, value] of rows) {
        // Measure label width so the value can start right after it
        doc.setFont('helvetica', 'bold'); doc.setFontSize(fs)
        const lw = doc.getTextWidth(label + ': ')
        // Wrap the value across the remaining width
        doc.setFont('helvetica', 'normal'); doc.setFontSize(fs)
        const cleanVal   = value.replace(/\*\*/g, '')
        const valueLines = doc.splitTextToSize(cleanVal, CW - lw)
        const rowH       = valueLines.length * LH
        if (!fits(rowH)) break
        // Draw bold label
        doc.setFont('helvetica', 'bold'); doc.setFontSize(fs)
        doc.text(label + ': ', ML, y + fs)
        // Draw wrapped value — each line aligned to where the value starts
        doc.setFont('helvetica', 'normal'); doc.setFontSize(fs)
        valueLines.forEach((ln: string, i: number) => doc.text(ln, ML + lw, y + fs + i * LH))
        y += rowH
      }
    }
  }

  // ── Save ──────────────────────────────────────────────────────────────────
  doc.save(`Sweta_Kumari_Resume_${sanitizeCompany(companyName)}.pdf`)
}
