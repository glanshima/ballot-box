import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import type { IntegrityReport } from './integrity';
import type { ElectionResults } from './results';
import { resultsPayloadHash } from './results';
import type { PdfBranding } from './pdf-branding';
import type { PublishedRunoffPosition, RunoffRoundPresentation } from './runoff-results';

const PAGE_WIDTH = 595.28; // A4 portrait
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BOTTOM = MARGIN + 24;

export const PDF_LIMITS = {
  /** Nominees included in one nominations export. */
  nominees: 100,
  /** Attachment files embedded in one nominations export. */
  attachments: 80,
  attachmentBytes: 20 * 1024 * 1024,
  /** Rows included in one invitations export. */
  invitationRows: 2000,
  /** Pages copied from an attached PDF. */
  attachedPdfPages: 5,
} as const;

const INK = rgb(0.1, 0.13, 0.2);
const MUTED = rgb(0.38, 0.42, 0.5);
const RULE = rgb(0.82, 0.85, 0.89);
const INDIGO = rgb(0.31, 0.27, 0.9);
const GREEN = rgb(0.05, 0.45, 0.3);
const RED = rgb(0.65, 0.1, 0.1);
const BAND = rgb(0.96, 0.97, 0.99);

function asPdfText(value: string): string {
  return value
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25CF]/g, '-')
    .replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF]/g, '?');
}

function wrapText(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const text = asPdfText(value);
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (paragraph === '') {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > maxWidth && rest.length > 1) {
        let cut = rest.length;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

type Cell = { text: string; width: number; bold?: boolean; color?: RGB; image?: PDFImage; avatarText?: string };
type PdfIdentity = { name?: string; address?: string; phone?: string; email?: string; website?: string };

class Writer {
  readonly doc: PDFDocument;
  readonly regular: PDFFont;
  readonly bold: PDFFont;
  private pages: PDFPage[] = [];
  private page: PDFPage;
  private y = PAGE_HEIGHT - MARGIN;
  private header?: { banner?: PDFImage; left?: PDFImage; right?: PDFImage; letterhead?: PdfIdentity; identity?: PdfIdentity };

  constructor(doc: PDFDocument, regular: PDFFont, bold: PDFFont, header?: { banner?: PDFImage; left?: PDFImage; right?: PDFImage; letterhead?: PdfIdentity; identity?: PdfIdentity }) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.header = header;
    this.page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.pages.push(this.page);
    this.drawHeader();
  }

  newPage() {
    this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.pages.push(this.page);
    this.drawHeader();
  }

  private drawHeader() {
    if (this.header?.letterhead) {
      const identityBottom = this.drawIdentity(this.header.letterhead, PAGE_HEIGHT - MARGIN - 14, CONTENT_WIDTH);
      this.drawBrandDivider(identityBottom - 3);
      this.y = identityBottom - 15;
      return;
    }
    if (this.header?.banner) {
      const width = CONTENT_WIDTH;
      const height = width / 4;
      this.page.drawImage(this.header.banner, { x: MARGIN, y: PAGE_HEIGHT - MARGIN - height, width, height });
      const dividerY = PAGE_HEIGHT - MARGIN - height - 8;
      this.drawBrandDivider(dividerY);
      this.y = dividerY - 14;
      return;
    }
    const logoHeader = this.header;
    if (logoHeader?.left || logoHeader?.right || logoHeader?.identity?.name) {
      const boxHeight = 58;
      const hasTwoLogos = !!logoHeader.left && !!logoHeader.right;
      for (const [image, side] of [[logoHeader.left, hasTwoLogos ? 'left' : 'center'], [logoHeader.right, 'right']] as const) {
        if (!image) continue;
        const scale = Math.min(1, 100 / image.width, boxHeight / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        const x = !hasTwoLogos ? MARGIN + (CONTENT_WIDTH - width) / 2 : side === 'left' ? MARGIN : PAGE_WIDTH - MARGIN - width;
        this.page.drawImage(image, { x, y: PAGE_HEIGHT - MARGIN - height, width, height });
      }
      const identityStart = PAGE_HEIGHT - MARGIN - boxHeight - 8;
      const identityBottom = logoHeader.identity?.name
        ? this.drawIdentity(logoHeader.identity, identityStart, CONTENT_WIDTH)
        : identityStart;
      const dividerY = identityBottom - 5;
      this.drawBrandDivider(dividerY);
      this.y = dividerY - 14;
      return;
    }
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private drawBrandDivider(y: number) {
    this.page.drawLine({
      start: { x: MARGIN, y },
      end: { x: MARGIN + CONTENT_WIDTH, y },
      thickness: 2,
      color: INDIGO,
    });
  }

  private drawIdentity(identity: PdfIdentity, startY: number, maxWidth: number): number {
    let y = startY;
    const drawCentered = (value: string, size: number, font: PDFFont, bold = false) => {
      const safe = asPdfText(value);
      this.page.drawText(safe, { x: (PAGE_WIDTH - font.widthOfTextAtSize(safe, size)) / 2, y, size, font: bold ? this.bold : font, color: INK, maxWidth });
      y -= size + 4;
    };
    if (identity.name) drawCentered(identity.name, 15, this.bold, true);
    if (identity.address) for (const line of wrapText(identity.address, this.regular, 8.5, maxWidth)) drawCentered(line, 8.5, this.regular);
    const contacts = [identity.phone, identity.email, identity.website].filter(Boolean).join(' · ');
    if (contacts) for (const line of wrapText(contacts, this.regular, 8.5, maxWidth)) drawCentered(line, 8.5, this.regular);
    return y;
  }

  /** Adds a page if `height` does not fit and reports whether it did. */
  ensure(height: number): boolean {
    if (this.y - height < BOTTOM) {
      this.newPage();
      return true;
    }
    return false;
  }

  gap(height: number) {
    this.y -= height;
  }

  text(
    value: string,
    opts: { size?: number; font?: 'regular' | 'bold'; color?: RGB; indent?: number; gap?: number } = {},
  ) {
    const size = opts.size ?? 10;
    const font = opts.font === 'bold' ? this.bold : this.regular;
    const maxWidth = CONTENT_WIDTH - (opts.indent ?? 0);
    for (const line of wrapText(value, font, size, maxWidth)) {
      this.ensure(size * 1.35);
      this.page.drawText(line, {
        x: MARGIN + (opts.indent ?? 0),
        y: this.y - size,
        size,
        font,
        color: opts.color ?? INK,
      });
      this.y -= size * 1.35;
    }
    this.y -= opts.gap ?? 4;
  }

  centeredText(
    value: string,
    opts: { size?: number; font?: 'regular' | 'bold'; color?: RGB; gap?: number } = {},
  ) {
    const size = opts.size ?? 10;
    const font = opts.font === 'bold' ? this.bold : this.regular;
    for (const line of wrapText(value, font, size, CONTENT_WIDTH)) {
      this.ensure(size * 1.35);
      const width = font.widthOfTextAtSize(line, size);
      this.page.drawText(line, {
        x: MARGIN + (CONTENT_WIDTH - width) / 2,
        y: this.y - size,
        size,
        font,
        color: opts.color ?? INK,
      });
      this.y -= size * 1.35;
    }
    this.y -= opts.gap ?? 4;
  }

  brand() {
    if (!this.header) this.text('BALLOT BOX', { size: 9, font: 'bold', color: INDIGO, gap: 10 });
  }

  h1(value: string) {
    this.text(value, { size: 20, font: 'bold', gap: 8 });
  }

  h2(value: string) {
    this.text(value, { size: 13, font: 'bold', gap: 4 });
  }

  label(value: string) {
    this.text(value, { size: 8.5, font: 'bold', color: MUTED, gap: 2 });
  }

  rule() {
    this.ensure(10);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: MARGIN + CONTENT_WIDTH, y: this.y },
      thickness: 0.7,
      color: RULE,
    });
    this.y -= 10;
  }

  private rowLines(cells: Cell[], size: number) {
    return cells.map((c) =>
      wrapText(c.text, c.bold ? this.bold : this.regular, size, Math.max(8, c.width - (c.image || c.avatarText ? 34 : 8))),
    );
  }

  private rowHeight(cells: Cell[], size: number) {
    const lines = this.rowLines(cells, size);
    return Math.max(...lines.map((l) => l.length), 1) * size * 1.25 + 6;
  }

  private drawRow(cells: Cell[], size: number, header = false) {
    const height = Math.max(this.rowHeight(cells, size), cells.some((cell) => !!cell.image || !!cell.avatarText) ? 30 : 0);
    const lines = this.rowLines(cells, size);
    if (header) {
      this.page.drawRectangle({
        x: MARGIN,
        y: this.y - height,
        width: CONTENT_WIDTH,
        height,
        color: BAND,
      });
    }
    let x = MARGIN;
    lines.forEach((cellLines, i) => {
      const cell = cells[i]!;
      const font = cell.bold || header ? this.bold : this.regular;
      if (!header && (cell.image || cell.avatarText)) {
        const avatarX = x + 4, avatarY = this.y - height + (height - 22) / 2;
        if (cell.image) this.page.drawImage(cell.image, { x: avatarX, y: avatarY, width: 22, height: 22 });
        else {
          this.page.drawCircle({ x: avatarX + 11, y: avatarY + 11, size: 11, color: BAND });
          const initials = asPdfText(cell.avatarText ?? '').slice(0, 2).toUpperCase();
          const initialsWidth = this.bold.widthOfTextAtSize(initials, 7);
          this.page.drawText(initials, { x: avatarX + (22 - initialsWidth) / 2, y: avatarY + 8, size: 7, font: this.bold, color: MUTED });
        }
      }
      cellLines.forEach((line, j) => {
        this.page.drawText(line, {
          x: x + (cell.image || cell.avatarText ? 30 : 4),
          y: this.y - 3 - size - j * size * 1.25,
          size,
          font,
          color: cell.color ?? INK,
        });
      });
      x += cell.width;
    });
    this.page.drawLine({
      start: { x: MARGIN, y: this.y - height },
      end: { x: MARGIN + CONTENT_WIDTH, y: this.y - height },
      thickness: 0.5,
      color: RULE,
    });
    this.y -= height;
  }

  /** Header row repeats after a page break. */
  table(header: Cell[], rows: Cell[][], size = 9) {
    this.ensure(this.rowHeight(header, size));
    this.drawRow(header, size, true);
    for (const row of rows) {
      if (this.ensure(this.rowHeight(row, size))) this.drawRow(header, size, true);
      this.drawRow(row, size);
    }
    this.y -= 6;
  }

  async appendPdf(bytes: Uint8Array) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const total = src.getPageCount();
    const copied = await this.doc.copyPages(src, src.getPageIndices().slice(0, PDF_LIMITS.attachedPdfPages));
    for (const p of copied) this.doc.addPage(p);
    if (total > PDF_LIMITS.attachedPdfPages) {
      this.newPage();
      this.text(`[Attached PDF truncated to the first ${PDF_LIMITS.attachedPdfPages} of ${total} pages]`, {
        size: 8.5,
        color: MUTED,
      });
    }
    // Continue on a fresh page so later text never lands on an appended document.
    this.newPage();
  }

  async image(bytes: Uint8Array, contentType: string) {
    const img =
      contentType === 'image/png' ? await this.doc.embedPng(bytes) : await this.doc.embedJpg(bytes);
    const maxHeight = PAGE_HEIGHT - MARGIN * 2 - 40;
    const scale = Math.min(CONTENT_WIDTH / img.width, maxHeight / img.height, 1);
    const width = img.width * scale;
    const height = img.height * scale;
    this.ensure(height + 12);
    this.page.drawImage(img, {
      x: MARGIN + (CONTENT_WIDTH - width) / 2,
      y: this.y - height,
      width,
      height,
    });
    this.y -= height + 10;
  }

  finish(footer: string) {
    this.pages.forEach((page, i) => {
      page.drawLine({
        start: { x: MARGIN, y: MARGIN + 14 },
        end: { x: MARGIN + CONTENT_WIDTH, y: MARGIN + 14 },
        thickness: 0.5,
        color: RULE,
      });
      page.drawText(asPdfText(footer), {
        x: MARGIN,
        y: MARGIN,
        size: 7.5,
        font: this.regular,
        color: MUTED,
        maxWidth: CONTENT_WIDTH - 70,
      });
      page.drawText(`Page ${i + 1} of ${this.pages.length}`, {
        x: PAGE_WIDTH - MARGIN - 60,
        y: MARGIN,
        size: 7.5,
        font: this.regular,
        color: MUTED,
      });
    });
  }
}

async function openDocument(title: string, branding?: PdfBranding) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor('Ballot Box');
  doc.setCreator('Ballot Box');
  doc.setProducer('Ballot Box');
  doc.setCreationDate(new Date());
  const header = branding ? branding.mode === 'letterhead'
    ? { letterhead: branding }
    : branding.mode === 'banner'
    ? { banner: branding.banner.contentType === 'image/png' ? await doc.embedPng(branding.banner.bytes) : await doc.embedJpg(branding.banner.bytes) }
    : {
        left: branding.left ? (branding.left.contentType === 'image/png' ? await doc.embedPng(branding.left.bytes) : await doc.embedJpg(branding.left.bytes)) : undefined,
        right: branding.right ? (branding.right.contentType === 'image/png' ? await doc.embedPng(branding.right.bytes) : await doc.embedJpg(branding.right.bytes)) : undefined,
        identity: branding.name ? branding : undefined,
      }
    : undefined;
  const writer = new Writer(
    doc,
    await doc.embedFont(StandardFonts.Helvetica),
    await doc.embedFont(StandardFonts.HelveticaBold),
    header,
  );
  return { doc, w: writer };
}

function footerFor(exportedBy: string, exportedAt: Date): string {
  return `Exported by ${exportedBy} at ${exportedAt.toISOString()} (confidential)`;
}

const bytesOf = (dataBase64: string) => new Uint8Array(Buffer.from(dataBase64, 'base64'));

/** Copies into a plain ArrayBuffer so route handlers can pass it to NextResponse. */
export function pdfResponseBody(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer as ArrayBuffer;
}

// ---------- Results ----------

export type ResultsPdfInput = {
  electionId: string;
  title: string;
  status: string;
  results: ElectionResults;
  runoffs?: PublishedRunoffPosition[];
  publishedAt?: string | null;
  integrity: IntegrityReport;
  exportedBy: string;
  exportedAt: Date;
  branding?: PdfBranding;
  layout?: 'photos' | 'compact';
  candidateImages?: Record<string, { bytes: Uint8Array; contentType: 'image/png' | 'image/jpeg' }>;
};

export async function buildResultsPdf(input: ResultsPdfInput): Promise<Uint8Array> {
  const { electionId, title, status, results, integrity, exportedBy, exportedAt } = input;
  const runoffs = input.runoffs ?? [];
  const hash = resultsPayloadHash(electionId, results, runoffs);
  const { doc, w } = await openDocument(`${title} — Results`, input.branding);
  const candidateImages = new Map<string, PDFImage>();
  if (input.layout === 'photos') for (const [id, image] of Object.entries(input.candidateImages ?? {})) {
    try { candidateImages.set(id, image.contentType === 'image/png' ? await doc.embedPng(image.bytes) : await doc.embedJpg(image.bytes)); } catch { /* use initials-free text fallback for unsupported images */ }
  }
  const titleCase = (value: string) => value.toLocaleLowerCase().replace(/(^|[\s'-])\p{L}/gu, (match) => match.toLocaleUpperCase());
  const initials = (value: string) => titleCase(value).trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('');
  const candidateCell = (label: string, optionId: string, bold = false): Cell => ({ text: titleCase(label), width: 250, bold, image: candidateImages.get(optionId), avatarText: input.layout === 'photos' ? initials(label) : undefined });

  w.brand();
  w.centeredText(title, { size: 14, font: 'bold', gap: 2 });
  w.centeredText('Election results', { size: 12, font: 'bold', gap: 2 });
  const statusLabel =
    status === 'open' ? 'Open (live view — not final)' : status === 'published' ? 'Published (final)' : 'Closed (awaiting publication)';
  w.text(statusLabel, { size: 10, color: MUTED, gap: 2 });
  if (input.publishedAt) w.text(`Official results published: ${input.publishedAt}`, { size: 9, color: MUTED, gap: 1 });
  w.text(`Exported: ${exportedAt.toISOString()}`, { size: 9, color: MUTED, gap: 1 });
  w.text(`Exported by: ${exportedBy}`, { size: 9, color: MUTED, gap: 1 });
  w.text(`Election reference: ${electionId}`, { size: 9, color: MUTED, gap: 8 });

  w.rule();
  w.label(`RESULTS PAYLOAD SHA-256 · V${runoffs.length > 0 ? '2' : '1'}`);
  w.text(runoffs.length > 0
    ? 'Covers the original results and the published runoff rounds below; round totals remain separate.'
    : 'Covers the original election results payload; no published runoff data is included.', { size: 8, color: MUTED, gap: 3 });
  w.text(hash, { size: 8, gap: 10 });

  w.h2('Turnout');
  w.text(
    `${results.turnout.voted} of ${results.turnout.total} eligible voters voted (${results.turnout.percent}%).`,
    { size: 10, gap: 8 },
  );

  w.h2('Original election integrity check');
  w.text(integrity.ok ? 'PASS — ballot rows reconcile with turnout.' : 'FAILED — see the checks below.', {
    size: 10,
    font: 'bold',
    color: integrity.ok ? GREEN : RED,
    gap: 4,
  });
  for (const check of integrity.checks) {
    w.text(`${check.ok ? 'OK' : 'FAILED'} — ${check.label}: ${check.detail}`, {
      size: 9,
      color: check.ok ? INK : RED,
      gap: 2,
    });
  }
  w.gap(6);

  for (const position of results.positions) {
    w.ensure(60);
    w.h2(position.position ?? (results.positions.length === 1 ? 'Poll result' : 'No position'));
    const runoff = runoffs.find((item) => item.position === (position.position ?? ''));
    const decidingRound = runoff?.rounds.at(-1);
    const hasPublishedRunoff = !!runoff && !!decidingRound && position.resolution?.method === 'runoff';
    const roundTable = (candidates: RunoffRoundPresentation['candidates'], abstentions: number, totalBallots: number, winnerIds: string[] = [], runnerUpId?: string) => {
      const rows: Cell[][] = [...candidates].sort((a, b) => b.votes - a.votes || a.optionId.localeCompare(b.optionId)).map((candidate) => {
        const winner = winnerIds.includes(candidate.optionId);
        const runnerUp = !winner && candidate.optionId === runnerUpId;
        return [
          candidateCell(candidate.label, candidate.optionId, winner),
          { text: String(candidate.votes), width: 60 },
          { text: `${candidate.percent}%`, width: 80 },
          { text: winner ? '✓ Winner (Runoff)' : runnerUp ? 'Runner-up' : '', width: 100 },
        ];
      });
      if (abstentions > 0) rows.push([
        { text: '(abstain)', width: 250, color: MUTED },
        { text: String(abstentions), width: 60 },
        { text: `${totalBallots === 0 ? 0 : Math.round((abstentions / totalBallots) * 1000) / 10}%`, width: 80 },
        { text: '', width: 100 },
      ]);
      w.table([
        { text: 'Candidate', width: 250, bold: true },
        { text: 'Votes', width: 60, bold: true },
        { text: '% of ballots', width: 80, bold: true },
        { text: 'Outcome', width: 100, bold: true },
      ], rows);
      if (abstentions === 0) w.text('Abstentions: 0', { size: 8, color: MUTED, gap: 4 });
    };

    if (hasPublishedRunoff) {
      w.text(`Decided in Runoff ${decidingRound.roundNumber} — ${decidingRound.participation} of ${decidingRound.eligibleVoters} eligible voters participated; ${decidingRound.totalBallots} runoff ballot(s).`, { size: 9, color: MUTED, gap: 5 });
      const fixed = position.options.filter((option) => runoff!.fixedWinnerOptionIds.includes(option.optionId)).sort((a, b) => b.votes - a.votes || a.optionId.localeCompare(b.optionId));
      if (fixed.length) w.text(`Seats secured in Round 1: ${fixed.map((option) => `${titleCase(option.label)} (${option.votes} votes, ${option.percent}%)`).join(', ')}`, { size: 9, color: GREEN, gap: 5 });
      const winnerIds = runoff!.winnerOptionIds.filter((id) => !runoff!.fixedWinnerOptionIds.includes(id));
      const runnerUpId = decidingRound.candidates.length === 2 && winnerIds.length === 1 ? decidingRound.candidates.find((candidate) => !winnerIds.includes(candidate.optionId))?.optionId : undefined;
      roundTable(decidingRound.candidates, decidingRound.abstentions, decidingRound.totalBallots, winnerIds, runnerUpId);

      w.text('Round 1 Breakdown', { size: 10, font: 'bold', gap: 3 });
      w.text(`${position.totalBallots} original-election ballot(s); candidate percentages use Round 1 ballots only.`, { size: 8, color: MUTED, gap: 4 });
      const roundOneCutoff = [...position.options].sort((a, b) => b.votes - a.votes)[Math.min(position.seats ?? 1, position.options.length) - 1]?.votes ?? 0;
      const originalRows: Cell[][] = [...position.options].sort((a, b) => b.votes - a.votes || a.optionId.localeCompare(b.optionId)).map((option) => [
        candidateCell(option.label, option.optionId, option.isWinner),
        { text: String(option.votes), width: 60 },
        { text: `${option.percent}%`, width: 80 },
        { text: option.isWinner ? '✓ Winner (Round 1)' : position.tie && roundOneCutoff > 0 && option.votes === roundOneCutoff ? 'Tied at cutoff' : '', width: 100 },
      ]);
      if (position.abstentions > 0) originalRows.push([
        { text: '(abstain)', width: 250, color: MUTED },
        { text: String(position.abstentions), width: 60 },
        { text: `${position.totalBallots === 0 ? 0 : Math.round((position.abstentions / position.totalBallots) * 1000) / 10}%`, width: 80 },
        { text: '', width: 100 },
      ]);
      w.table([{ text: 'Candidate', width: 250, bold: true }, { text: 'Votes', width: 60, bold: true }, { text: '% of ballots', width: 80, bold: true }, { text: 'Outcome', width: 100, bold: true }], originalRows);
      if (position.abstentions === 0) w.text('Abstentions: 0', { size: 8, color: MUTED, gap: 4 });

      for (const earlierRound of runoff!.rounds.slice(0, -1)) {
        w.text(`Earlier Runoff ${earlierRound.roundNumber}`, { size: 10, font: 'bold', gap: 3 });
        w.text(`${earlierRound.participation} of ${earlierRound.eligibleVoters} eligible voters participated; ${earlierRound.totalBallots} runoff ballot(s).`, { size: 8, color: MUTED, gap: 4 });
        roundTable(earlierRound.candidates, earlierRound.abstentions, earlierRound.totalBallots);
      }
      continue;
    }

    w.text(`${position.totalBallots} ballot(s) for this position.`, { size: 9, color: MUTED, gap: 3 });
    const winnerIds = position.resolution && ['resolved', 'vacant'].includes(position.resolution.status)
      ? position.resolution.winnerOptionIds
      : position.options.filter((option) => option.isWinner).map((option) => option.optionId);
    const positionCutoff = [...position.options].sort((a, b) => b.votes - a.votes)[Math.min(position.seats ?? 1, position.options.length) - 1]?.votes ?? 0;
    const rows: Cell[][] = [...position.options].sort((a, b) => b.votes - a.votes || a.optionId.localeCompare(b.optionId)).map((option) => {
      const winner = winnerIds.includes(option.optionId);
      return [
        candidateCell(option.label, option.optionId, winner),
        { text: String(option.votes), width: 60 },
        { text: `${option.percent}%`, width: 80 },
        { text: winner ? position.resolution?.status === 'resolved' && !position.resolution.publishedAt ? 'Approved outcome' : '✓ Winner' : position.tie && positionCutoff > 0 && option.votes === positionCutoff ? 'Tied at cutoff' : '', width: 100 },
      ];
    });
    if (position.abstentions > 0) rows.push([
      { text: '(abstain)', width: 250, color: MUTED },
      { text: String(position.abstentions), width: 60 },
      { text: `${position.totalBallots === 0 ? 0 : Math.round((position.abstentions / position.totalBallots) * 1000) / 10}%`, width: 80 },
      { text: '', width: 100 },
    ]);
    w.table([{ text: 'Candidate', width: 250, bold: true }, { text: 'Votes', width: 60, bold: true }, { text: '% of ballots', width: 80, bold: true }, { text: 'Outcome', width: 100, bold: true }], rows);
    if (position.abstentions === 0) w.text('Abstentions: 0', { size: 8, color: MUTED, gap: 4 });
    if (position.tie) w.text('Tie at the available-seat cutoff: no winner is declared for the tied seat(s).', { size: 9, color: RED, gap: 6 });
    if (position.noResult) w.text('No result: no votes were cast for this position.', { size: 9, color: MUTED, gap: 5 });
    if (position.resolution?.status === 'resolved' && position.resolution.reason) w.text(`Outcome note: ${position.resolution.reason}`, { size: 8, color: MUTED, gap: 4 });
    if (position.resolution?.status === 'vacant') w.text(`Position declared vacant. ${position.resolution.reason ?? ''}`, { size: 8, color: MUTED, gap: 4 });
  }

  w.gap(6);
  w.text('Methodology: Candidate percentages use ballots cast for the relevant position and round, including abstentions. Runoff percentages use only runoff-round ballots; they are never combined with Round 1 ballots.', { size: 8, color: MUTED, gap: 8 });

  w.finish(footerFor(exportedBy, exportedAt));
  return doc.save();
}

// ---------- Ballot options ----------

export type BallotOptionPdfInput = {
  electionTitle: string;
  electionType: 'candidate' | 'poll';
  positions: string[];
  options: { label: string; position: string | null }[];
  branding?: PdfBranding;
};

/** Public-facing ballot preview. Contains only the labels and positions voters see. */
export async function buildBallotOptionsPdf(input: BallotOptionPdfInput): Promise<Uint8Array> {
  const { doc, w } = await openDocument(`${input.electionTitle} — Ballot options`, input.branding);
  w.brand();
  w.centeredText(input.electionTitle, { size: 14, font: 'bold', gap: 2 });
  w.centeredText(input.electionType === 'candidate' ? 'Ballot options' : 'Poll choices', { size: 12, font: 'bold', gap: 8 });
  w.rule();

  if (input.electionType === 'poll') {
    w.h2('Choices');
    if (input.options.length === 0) w.text('No choices have been added.');
    input.options.forEach((option, index) => w.text(`${index + 1}. ${option.label}`, { size: 11, gap: 5 }));
  } else {
    const positions = [...new Set([...input.positions, ...input.options.map((option) => option.position).filter((position): position is string => !!position)])];
    if (input.options.some((option) => !option.position)) positions.push('Unassigned candidates');
    if (positions.length === 0) positions.push('Candidates');
    for (const position of positions) {
      w.ensure(44);
      w.h2(position);
      const candidates = input.options.filter((option) => position === 'Unassigned candidates' ? !option.position : (option.position || 'Candidates') === position);
      if (candidates.length === 0) w.text('No candidates listed.');
      else candidates.forEach((option, index) => w.text(`${index + 1}. ${option.label}`, { size: 11, gap: 5 }));
      w.gap(5);
    }
  }

  w.finish(`Ballot options · ${input.electionTitle}`);
  return doc.save();
}

// ---------- Nominations ----------

export type AttachmentExport = {
  kind: string;
  contentType: string;
  dataBase64: string;
  size: number;
};

export type NominatorExport = {
  name: string | null;
  email: string;
  createdAt: Date;
  attachments: AttachmentExport[];
};

export type NomineeExport = {
  position: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  status: string;
  bio: string | null;
  reviewNote: string | null;
  consentExpiresAt: Date | null;
  createdAt: Date;
  nominators: NominatorExport[];
};

export type SelfNominationExport = {
  fullName: string;
  email: string;
  phone: string | null;
  position: string | null;
  status: string;
  manifesto: string | null;
  receiptReference: string | null;
  hasReceipt: boolean;
  reviewNote: string | null;
  createdAt: Date;
};

export type NominationsPdfInput = {
  electionTitle: string;
  electionId: string;
  mode: 'member' | 'self';
  nominees: NomineeExport[];
  nominations: SelfNominationExport[];
  exportedBy: string;
  exportedAt: Date;
  omittedNominees?: number;
  omittedAttachments?: number;
  branding?: PdfBranding;
};

const ATTACHMENT_LABEL: Record<string, string> = {
  membership_proof: 'Proof of membership',
  signature: 'Signature',
};

async function appendAttachments(w: Writer, nominator: NominatorExport, skipped: { n: number }) {
  if (nominator.attachments.length === 0) {
    w.text('No proof or signature attached.', { size: 9, color: MUTED, gap: 6 });
    return;
  }
  for (const a of nominator.attachments) {
    if (skipped.n > 0) {
      skipped.n--;
      continue;
    }
    w.label(`${ATTACHMENT_LABEL[a.kind] ?? a.kind} — ${a.contentType}, ${Math.round(a.size / 1024)} KB`);
    try {
      const bytes = bytesOf(a.dataBase64);
      if (a.contentType === 'application/pdf') await w.appendPdf(bytes);
      else if (a.contentType === 'image/png' || a.contentType === 'image/jpeg') await w.image(bytes, a.contentType);
      else {
        w.text(
          `[${a.contentType} attachments cannot be embedded in a PDF. Open it in the admin panel while the attachment is retained.]`,
          { size: 9, color: MUTED, gap: 6 },
        );
      }
    } catch {
      w.text('[This attachment could not be rendered.]', { size: 9, color: RED, gap: 6 });
    }
  }
}

export async function buildNominationsPdf(input: NominationsPdfInput): Promise<Uint8Array> {
  const { electionTitle, electionId, mode, nominees, nominations, exportedBy, exportedAt } = input;
  const { doc, w } = await openDocument(`${electionTitle} — Nominations`, input.branding);

  w.brand();
  w.centeredText(electionTitle, { size: 14, font: 'bold', gap: 2 });
  w.centeredText('Nominations report', { size: 12, font: 'bold', gap: 2 });
  w.centeredText(mode === 'member' ? 'Verified-member nominations' : 'Self nominations', { size: 9, color: MUTED, gap: 2 });
  w.text(`Exported: ${exportedAt.toISOString()}`, { size: 9, color: MUTED, gap: 1 });
  w.text(`Exported by: ${exportedBy}`, { size: 9, color: MUTED, gap: 1 });
  w.text(`Election reference: ${electionId}`, { size: 9, color: MUTED, gap: 6 });
  w.rule();
  w.text(
    'This report contains private membership evidence and signatures. Handle it as sensitive personal data and keep it only as long as the election records require.',
    { size: 9, color: MUTED, gap: 10 },
  );

  if (mode === 'member') {
    const nominatorCount = nominees.reduce((n, x) => n + x.nominators.length, 0);
    w.h2('Summary');
    w.text(`${nominees.length} nominee(s); ${nominatorCount} verified nominator record(s).`, { size: 10, gap: 6 });
    if (input.omittedNominees) {
      w.text(
        `${input.omittedNominees} further nominee(s) were left out of this export (limit ${PDF_LIMITS.nominees}).`,
        { size: 9, color: RED, gap: 6 },
      );
    }
    if (input.omittedAttachments) {
      w.text(
        `${input.omittedAttachments} attachment(s) were left out of this export to keep it within the size limit.`,
        { size: 9, color: RED, gap: 6 },
      );
    }

    const skipped = { n: input.omittedAttachments ?? 0 };
    for (const n of nominees) {
      w.ensure(90);
      w.rule();
      w.h2(n.fullName || '(no name)');
      w.text(`Position: ${n.position ?? 'None'} · Status: ${n.status}`, { size: 9.5, color: MUTED, gap: 2 });
      w.text(`Contact: ${n.email}${n.phone ? ` · ${n.phone}` : ''}`, { size: 9.5, gap: 2 });
      w.text(`Nominators: ${n.nominators.length}`, { size: 9.5, gap: 2 });
      w.text(`Recorded: ${n.createdAt.toISOString()}`, { size: 9, color: MUTED, gap: 2 });
      if (n.consentExpiresAt) w.text(`Consent link expiry: ${n.consentExpiresAt.toISOString()}`, { size: 9, color: MUTED, gap: 2 });
      if (n.bio) w.text(n.bio, { size: 9.5, gap: 4 });
      if (n.reviewNote) w.text(`Review note: ${n.reviewNote}`, { size: 9, color: MUTED, gap: 4 });

      w.gap(2);
      if (n.nominators.length === 0) w.text('No verified nominators recorded.', { size: 9, color: MUTED, gap: 6 });
      for (const [i, nominator] of n.nominators.entries()) {
        w.ensure(40);
        w.text(`${i + 1}. ${nominator.name ?? '(no name)'} — ${nominator.email}`, { size: 9.5, gap: 1 });
        w.text(`Nominated: ${nominator.createdAt.toISOString()}`, { size: 8.5, color: MUTED, gap: 3 });
        await appendAttachments(w, nominator, skipped);
      }
    }
  } else {
    w.h2('Summary');
    w.text(`${nominations.length} self nomination(s).`, { size: 10, gap: 6 });
    for (const n of nominations) {
      w.ensure(70);
      w.rule();
      w.h2(n.fullName || '(no name)');
      w.text(`Position: ${n.position ?? 'None'} · Status: ${n.status}`, { size: 9.5, color: MUTED, gap: 2 });
      w.text(`Contact: ${n.email}${n.phone ? ` · ${n.phone}` : ''}`, { size: 9.5, gap: 2 });
      w.text(`Received: ${n.createdAt.toISOString()}`, { size: 9, color: MUTED, gap: 2 });
      w.text(
        n.hasReceipt
          ? `Receipt attached${n.receiptReference ? ` · Ref: ${n.receiptReference}` : ''}. Open it in the admin panel.`
          : `No receipt${n.receiptReference ? ` · Ref: ${n.receiptReference}` : ''}.`,
        { size: 9, color: MUTED, gap: 2 },
      );
      if (n.manifesto) w.text(n.manifesto, { size: 9.5, gap: 3 });
      if (n.reviewNote) w.text(`Review note: ${n.reviewNote}`, { size: 9, color: MUTED, gap: 3 });
    }
    w.gap(4);
    w.text('Self-nomination photos and receipts are stored as public links and are not embedded in this PDF.', {
      size: 8.5,
      color: MUTED,
      gap: 4,
    });
  }

  w.finish(footerFor(exportedBy, exportedAt));
  return doc.save();
}

// ---------- Invitations status ----------

export type InvitationPdfRow = {
  name: string | null;
  email: string;
  inviteStatus: string;
  hasVoted: boolean;
};

/**
 * Whitelists the columns that may ever reach the invitations PDF. Voting links
 * and token hashes are deliberately not part of this shape.
 */
export function invitationPdfRows(
  voters: { name: string | null; email: string | null; phone?: string | null; inviteStatus: string; hasVoted: boolean }[],
): InvitationPdfRow[] {
  return voters.map((v) => ({ name: v.name, email: v.email ?? v.phone ?? '', inviteStatus: v.inviteStatus, hasVoted: v.hasVoted }));
}

export type InvitationsPdfInput = {
  electionTitle: string;
  electionId: string;
  rows: InvitationPdfRow[];
  exportedBy: string;
  exportedAt: Date;
  omittedRows?: number;
  branding?: PdfBranding;
};

export async function buildInvitationsPdf(input: InvitationsPdfInput): Promise<Uint8Array> {
  const { electionTitle, electionId, rows, exportedBy, exportedAt } = input;
  const { doc, w } = await openDocument(`${electionTitle} — Invitations status`, input.branding);

  const count = (s: string) => rows.filter((r) => r.inviteStatus === s && !r.hasVoted).length;
  const voted = rows.filter((r) => r.hasVoted).length;

  w.brand();
  w.h1('Invitations status report');
  w.text(electionTitle, { size: 14, font: 'bold', gap: 2 });
  w.text(`Exported: ${exportedAt.toISOString()}`, { size: 9, color: MUTED, gap: 1 });
  w.text(`Exported by: ${exportedBy}`, { size: 9, color: MUTED, gap: 1 });
  w.text(`Election reference: ${electionId}`, { size: 9, color: MUTED, gap: 6 });
  w.text('This report never contains voting links or tokens.', { size: 9, font: 'bold', gap: 8 });
  w.rule();

  w.h2('Summary');
  w.text(
    `${rows.length} voter(s): ${count('sent')} sent, ${count('exported')} exported, ${count('failed')} failed, ${count('pending')} not sent, ${voted} voted.`,
    { size: 10, gap: 6 },
  );
  if (input.omittedRows) {
    w.text(`${input.omittedRows} further voter(s) were left out of this export (limit ${PDF_LIMITS.invitationRows}).`, {
      size: 9,
      color: RED,
      gap: 6,
    });
  }

  w.table(
    [
      { text: 'Name', width: 130, bold: true },
      { text: 'Email', width: 220, bold: true },
      { text: 'Invite status', width: 80, bold: true },
      { text: 'Voted', width: 60, bold: true },
    ],
    rows.map((r) => [
      { text: r.name ?? '', width: 130 },
      { text: r.email, width: 220 },
      { text: r.hasVoted ? 'sent' : r.inviteStatus, width: 80 },
      { text: r.hasVoted ? 'Yes' : 'No', width: 60 },
    ]),
    8.5,
  );

  w.finish(footerFor(exportedBy, exportedAt));
  return doc.save();
}
