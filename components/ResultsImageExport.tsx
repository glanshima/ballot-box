'use client';

import { useState } from 'react';
import { HelpTip } from './HelpTip';
import type { ElectionResults } from '@/lib/results';
import { rankOptionResults } from '@/lib/result-presentation';
import type { PublishedRunoffPosition, RunoffRoundPresentation } from '@/lib/runoff-results';

const WIDTH = 1600;
const PAD = 72;
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
const INK = '#0f172a';
const MUTED = '#64748b';
const BLUE = '#2563eb';
const GREEN = '#16a34a';
const RULE = '#e2e8f0';
const PALE = '#f1f5f9';

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'results';
}

function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    if (ctx.measureText(word).width <= maxWidth) {
      line = word;
      continue;
    }
    line = '';
    for (const character of word) {
      if (ctx.measureText(line + character).width > maxWidth && line) {
        lines.push(line);
        line = character;
      } else line += character;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function drawWrapped(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, font: string, color: string, lineHeight: number): number {
  ctx.font = font;
  ctx.fillStyle = color;
  const lines = wrap(ctx, text, maxWidth);
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
  return y + lines.length * lineHeight;
}

function rank<T extends { optionId: string; votes: number }>(values: T[]): T[] {
  return rankOptionResults(values);
}

function drawAbstentions(ctx: CanvasRenderingContext2D, abstentions: number, totalBallots: number, y: number): number {
  if (abstentions === 0) return drawWrapped(ctx, 'Abstentions: 0', PAD + 10, y + 2, WIDTH - PAD * 2 - 20, `500 18px ${SANS}`, MUTED, 24) + 8;
  const percentage = totalBallots === 0 ? 0 : Math.round((abstentions / totalBallots) * 1000) / 10;
  ctx.fillStyle = PALE;
  ctx.beginPath();
  ctx.roundRect(PAD, y, WIDTH - PAD * 2, 44, 10);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.font = `600 18px ${SANS}`;
  ctx.fillText(`Abstentions: ${abstentions} (${percentage}%)`, PAD + 16, y + 12);
  return y + 56;
}

function drawCandidateRows(ctx: CanvasRenderingContext2D, candidates: {
  optionId: string; label: string; votes: number; percent: number; isWinner?: boolean; imageUrl?: string | null;
}[], y: number, winnerIds: string[] = [], winnerLabel = 'Winner', runnerUpId?: string, layout: 'photos' | 'compact' = 'photos', photos: Map<string, HTMLImageElement> = new Map()): number {
  const left = PAD + 22;
  const scoreWidth = 240;
  const labelWidth = WIDTH - PAD * 2 - scoreWidth - 54;
  // Keep the vote bar visually secondary and contained within each candidate card.
  // The percentage still uses the full 0–100 scale; only the track's display width is shorter.
  const barWidth = Math.round((WIDTH - PAD * 2 - 44) * 0.35);
  for (const candidate of candidates) {
    const isWinner = winnerIds.includes(candidate.optionId) || candidate.isWinner === true;
    const isRunnerUp = !isWinner && candidate.optionId === runnerUpId;
    const font = `${isWinner ? '700' : '600'} 24px ${SANS}`;
    ctx.font = font;
    const lines = wrap(ctx, candidate.label.replace(/\b\w/g, (letter) => letter.toUpperCase()), labelWidth - (layout === 'photos' ? 62 : 0));
    const badgeHeight = isWinner || isRunnerUp ? 24 : 0;
    const rowHeight = 24 + lines.length * 31 + badgeHeight + 30 + 16;
    ctx.fillStyle = isWinner ? '#f0fdf4' : '#ffffff';
    ctx.strokeStyle = isWinner ? '#86efac' : RULE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(PAD, y, WIDTH - PAD * 2, rowHeight, 14);
    ctx.fill();
    ctx.stroke();

    ctx.font = font;
    ctx.fillStyle = INK;
    if (layout === 'photos') {
      const photo = photos.get(candidate.optionId);
      const px = PAD + 14, py = y + 12, size = 44;
      ctx.save(); ctx.beginPath(); ctx.arc(px + size / 2, py + size / 2, size / 2, 0, Math.PI * 2); ctx.clip();
      if (photo) { const scale = Math.max(size / photo.width, size / photo.height); const sw = size / scale, sh = size / scale; ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, px, py, size, size); }
      else { ctx.fillStyle = '#e2e8f0'; ctx.fillRect(px, py, size, size); ctx.fillStyle = '#334155'; ctx.font = `700 16px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(candidate.label.trim().split(/\s+/).slice(0,2).map(x=>x[0]??'').join('').toUpperCase(), px+size/2, py+size/2); ctx.textAlign = 'start'; ctx.textBaseline = 'top'; }
      ctx.restore();
    }
    lines.forEach((line, index) => ctx.fillText(line, left + (layout === 'photos' ? 56 : 0), y + 13 + index * 31));
    const score = `${candidate.percent}%  (${candidate.votes})`;
    ctx.font = `700 24px ${SANS}`;
    ctx.fillStyle = INK;
    ctx.fillText(score, WIDTH - PAD - 22 - ctx.measureText(score).width, y + 13);
    let barY = y + 13 + lines.length * 31;
    if (isWinner || isRunnerUp) {
      const badge = isWinner ? winnerLabel : 'Runner-up';
      ctx.font = `600 15px ${SANS}`;
      ctx.fillStyle = isWinner ? '#166534' : '#334155';
      if (isWinner) {
        ctx.fillStyle = '#16a34a'; ctx.beginPath(); ctx.arc(left + 7, barY + 8, 7, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(left + 3.5, barY + 8); ctx.lineTo(left + 6, barY + 10.5); ctx.lineTo(left + 10.5, barY + 5); ctx.stroke();
        ctx.fillStyle = '#166534'; ctx.fillText(badge, left + 19, barY);
      } else ctx.fillText(badge, left, barY);
      barY += 23;
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(left, barY, barWidth, 10, 5);
    ctx.fill();
    const fillWidth = Math.max(0, Math.min(barWidth, (candidate.percent / 100) * barWidth));
    if (fillWidth > 0) {
      ctx.fillStyle = isWinner ? GREEN : BLUE;
      ctx.beginPath();
      ctx.roundRect(left, barY, fillWidth, 10, 5);
      ctx.fill();
    }
    y += rowHeight + 12;
  }
  return y;
}

function drawRound(ctx: CanvasRenderingContext2D, round: RunoffRoundPresentation, label: string, y: number, layout: 'photos' | 'compact', photos: Map<string, HTMLImageElement>): number {
  y = drawWrapped(ctx, `${label} · ${round.totalBallots} ballot(s) · ${round.participation} of ${round.eligibleVoters} eligible voters participated`, PAD + 12, y, WIDTH - PAD * 2 - 24, `700 19px ${SANS}`, INK, 25);
  y += 6;
  y = drawCandidateRows(ctx, round.candidates, y, [], 'Winner', undefined, layout, photos);
  return drawAbstentions(ctx, round.abstentions, round.totalBallots, y + 2);
}

type RenderArgs = {
  title: string;
  results: ElectionResults;
  runoffs: PublishedRunoffPosition[];
  hash: string;
  orgName?: string | null;
  status: string;
  publishedAt: string | null;
  timezone: string;
  layout: 'photos' | 'compact';
  photos: Map<string, HTMLImageElement>;
};

function drawResults(ctx: CanvasRenderingContext2D, args: RenderArgs): number {
  const { title, results, runoffs, hash, orgName, status, publishedAt, timezone, layout, photos } = args;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, ctx.canvas.height);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, WIDTH, 12);
  let y = PAD;
  ctx.font = `700 22px ${SANS}`;
  ctx.fillStyle = '#1d4ed8';
  ctx.fillText(orgName || 'Ballot Box', PAD, y);
  ctx.fillStyle = MUTED;
  ctx.font = `600 18px ${SANS}`;
  const statusText = status === 'published' ? 'Official Results Published' : status === 'open' ? 'Live results · Provisional' : 'Closed · Awaiting publication';
  ctx.fillText(statusText, WIDTH - PAD - ctx.measureText(statusText).width, y + 2);
  y += 46;

  y = drawWrapped(ctx, title, PAD, y, WIDTH - PAD * 2, `700 50px ${SANS}`, INK, 60) + 10;
  const publishedText = publishedAt
    ? `Published ${new Intl.DateTimeFormat('en-GB', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(publishedAt))} (${timezone})`
    : status === 'published' ? 'Publication timestamp unavailable in audit history.' : 'Results have not been published.';
  y = drawWrapped(ctx, publishedText, PAD, y, WIDTH - PAD * 2, `500 18px ${SANS}`, MUTED, 24) + 16;

  const scope = runoffs.length > 0
    ? 'Hash v2 covers the original election result payload and the published runoff rounds shown here, kept separate by round.'
    : 'Hash v1 covers the existing original election result payload; no published runoff data is included.';
  const scopeLines = wrap(ctx, scope, WIDTH - PAD * 2 - 48);
  const hashHeight = 38 + scopeLines.length * 22 + 38;
  ctx.fillStyle = PALE;
  ctx.beginPath();
  ctx.roundRect(PAD, y, WIDTH - PAD * 2, hashHeight, 14);
  ctx.fill();
  ctx.fillStyle = MUTED;
  ctx.font = `700 15px ${SANS}`;
  ctx.fillText(`RESULTS SHA-256 · ${runoffs.length > 0 ? 'V2' : 'V1'}`, PAD + 22, y + 14);
  ctx.fillStyle = INK;
  ctx.font = `500 18px ${MONO}`;
  ctx.fillText(hash, PAD + 22, y + 36);
  ctx.fillStyle = MUTED;
  ctx.font = `500 15px ${SANS}`;
  scopeLines.forEach((line, index) => ctx.fillText(line, PAD + 22, y + 64 + index * 22));
  y += hashHeight + 24;

  const stats: [string, string][] = [
    ['Turnout Rate', `${results.turnout.percent}%`],
    ['Ballots Cast', String(results.turnout.voted)],
    ['Eligible Voters', String(results.turnout.total)],
  ];
  const gap = 18;
  const boxWidth = (WIDTH - PAD * 2 - gap * 2) / 3;
  stats.forEach(([label, value], index) => {
    const x = PAD + index * (boxWidth + gap);
    ctx.fillStyle = PALE;
    ctx.beginPath();
    ctx.roundRect(x, y, boxWidth, 92, 14);
    ctx.fill();
    ctx.fillStyle = MUTED;
    ctx.font = `700 16px ${SANS}`;
    ctx.fillText(label.toUpperCase(), x + 20, y + 17);
    ctx.fillStyle = INK;
    ctx.font = `700 34px ${SANS}`;
    ctx.fillText(value, x + 20, y + 44);
  });
  y += 122;

  const runoffByPosition = new Map(runoffs.map((runoff) => [runoff.position, runoff]));
  for (const position of results.positions) {
    y += 10;
    y = drawWrapped(ctx, position.position ?? 'Results', PAD, y, WIDTH - PAD * 2, `700 30px ${SANS}`, INK, 38) + 4;
    const runoff = runoffByPosition.get(position.position ?? '');
    const decidingRound = runoff?.rounds.at(-1);
    const runoffOutcome = !!runoff && !!decidingRound && position.resolution?.method === 'runoff';
    const seats = position.seats ?? 1;
    if (runoffOutcome) {
      y = drawWrapped(ctx, `Decided in Runoff ${decidingRound.roundNumber} · ${decidingRound.participation} of ${decidingRound.eligibleVoters} eligible voters participated · ${decidingRound.totalBallots} runoff ballots cast`, PAD + 10, y, WIDTH - PAD * 2 - 20, `600 18px ${SANS}`, '#166534', 25) + 6;
      const fixed = rank(position.options).filter((option) => runoff.fixedWinnerOptionIds.includes(option.optionId));
      if (fixed.length) {
        const fixedText = `Seats secured in Round 1: ${fixed.map((option) => `${option.label} (${option.votes} votes, ${option.percent}%)`).join(', ')}`;
        y = drawWrapped(ctx, fixedText, PAD + 10, y, WIDTH - PAD * 2 - 20, `500 17px ${SANS}`, '#166534', 23) + 8;
      }
      const winners = runoff.winnerOptionIds.filter((id) => !runoff.fixedWinnerOptionIds.includes(id));
      const runnerUpId = decidingRound.candidates.length === 2 && winners.length === 1
        ? decidingRound.candidates.find((candidate) => !winners.includes(candidate.optionId))?.optionId
        : undefined;
      y = drawCandidateRows(ctx, decidingRound.candidates, y, winners, 'Winner (Runoff)', runnerUpId, layout, photos);
      y = drawAbstentions(ctx, decidingRound.abstentions, decidingRound.totalBallots, y);

      const tiedCounts = rank(position.options).map((option) => option.votes).join('–');
      y = drawWrapped(ctx, `Round 1 Breakdown (Tied ${tiedCounts})`, PAD + 8, y, WIDTH - PAD * 2 - 16, `700 20px ${SANS}`, BLUE, 28) + 4;
      y = drawWrapped(ctx, `${position.totalBallots} original-election ballot(s)`, PAD + 12, y, WIDTH - PAD * 2 - 24, `500 15px ${SANS}`, MUTED, 20) + 4;
      const firstRoundCandidates = rank(position.options).map((option) => ({ ...option }));
      const cutoff = rank(position.options)[Math.min(seats, position.options.length) - 1]?.votes ?? 0;
      const tieIds = position.tie && cutoff > 0 ? position.options.filter((option) => option.votes === cutoff).map((option) => option.optionId) : [];
      y = drawCandidateRows(ctx, firstRoundCandidates, y, [], 'Winner', undefined, layout, photos);
      if (tieIds.length) y = drawWrapped(ctx, `Tied at the available-seat cutoff: ${tieIds.map((id) => position.options.find((option) => option.optionId === id)?.label).filter(Boolean).join(', ')}`, PAD + 12, y, WIDTH - PAD * 2 - 24, `500 15px ${SANS}`, MUTED, 20) + 4;
      y = drawAbstentions(ctx, position.abstentions, position.totalBallots, y);
      for (const earlier of runoff!.rounds.slice(0, -1)) y = drawRound(ctx, earlier, `Earlier Runoff ${earlier.roundNumber}`, y, layout, photos);
    } else {
      const winners = position.resolution && ['resolved', 'vacant'].includes(position.resolution.status)
        ? position.resolution.winnerOptionIds
        : position.options.filter((option) => option.isWinner).map((option) => option.optionId);
      const candidates = rank(position.options);
      y = drawWrapped(ctx, `${position.totalBallots} election ballot(s)`, PAD + 10, y, WIDTH - PAD * 2 - 20, `500 17px ${SANS}`, MUTED, 23) + 4;
      const winnerLabel = position.resolution?.status === 'resolved'
        ? position.resolution.publishedAt ? 'Winner' : 'Approved outcome'
        : status === 'published' ? 'Winner' : 'Leading';
      y = drawCandidateRows(ctx, candidates, y, winners, winnerLabel, undefined, layout, photos);
      y = drawAbstentions(ctx, position.abstentions, position.totalBallots, y);
      if (position.tie && (!position.resolution || !['resolved', 'vacant'].includes(position.resolution.status))) {
        y = drawWrapped(ctx, 'Tie at the available-seat cutoff. No single winner is declared.', PAD + 10, y, WIDTH - PAD * 2 - 20, `600 17px ${SANS}`, '#92400e', 23) + 6;
      }
      if (position.noResult) y = drawWrapped(ctx, 'No result: no votes were cast for this position.', PAD + 10, y, WIDTH - PAD * 2 - 20, `600 17px ${SANS}`, MUTED, 23) + 6;
      if (position.resolution?.status === 'resolved' && position.resolution.reason) y = drawWrapped(ctx, `Outcome note: ${position.resolution.reason}`, PAD + 10, y, WIDTH - PAD * 2 - 20, `500 16px ${SANS}`, MUTED, 22) + 6;
      if (position.resolution?.status === 'vacant') y = drawWrapped(ctx, `Position declared vacant. ${position.resolution.reason ?? ''}`, PAD + 10, y, WIDTH - PAD * 2 - 20, `500 16px ${SANS}`, MUTED, 22) + 6;
    }
    y += 20;
  }

  y = drawWrapped(ctx, 'Methodology: Candidate percentages use ballots cast for the relevant position and round as the denominator, including abstentions. Runoff percentages use only runoff-round ballots and are never combined with Round 1 ballots.', PAD, y + 10, WIDTH - PAD * 2, `500 17px ${SANS}`, MUTED, 24) + 16;
  ctx.strokeStyle = RULE;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(WIDTH - PAD, y);
  ctx.stroke();
  drawWrapped(ctx, 'Generated by Ballot Box. Verify the result data against the SHA-256 hash above.', PAD, y + 16, WIDTH - PAD * 2, `500 15px ${SANS}`, MUTED, 20);
  return y + 64;
}

function render(canvas: HTMLCanvasElement, args: RenderArgs): void {
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = WIDTH;
  const measureContext = measureCanvas.getContext('2d');
  if (!measureContext) throw new Error('Canvas is not available');
  const measuredHeight = drawResults(measureContext, args);
  const height = Math.ceil(measuredHeight + PAD);
  if (height > 32000) throw new Error('These results are too long for one image. Use the PDF export to keep the complete report together.');
  canvas.width = WIDTH;
  canvas.height = Math.max(height, 900);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available');
  drawResults(context, args);
}

export function ResultsImageExport({
  title,
  results,
  runoffs = [],
  hash,
  status,
  publishedAt,
  timezone,
  orgName,
  showLayoutToggle = false,
}: {
  title: string;
  results: ElectionResults;
  runoffs?: PublishedRunoffPosition[];
  hash: string;
  status: string;
  publishedAt: string | null;
  timezone: string;
  orgName?: string | null;
  showLayoutToggle?: boolean;
}) {
  const [layout, setLayout] = useState<'photos' | 'compact'>('photos');
  const [busy, setBusy] = useState<'png' | 'jpeg' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download(type: 'png' | 'jpeg') {
    setError(null);
    setBusy(type);
    try {
      const canvas = document.createElement('canvas');
      const photos = new Map<string, HTMLImageElement>();
      if (layout === 'photos') {
        const photoOptions = [...results.positions.flatMap(position => position.options), ...runoffs.flatMap(runoff => runoff.rounds.flatMap(round => round.candidates))].filter(option => !!option.imageUrl);
        await Promise.all(photoOptions.map(async option => { if (!('imageUrl' in option) || !option.imageUrl) return; try { const img = new Image(); img.crossOrigin = 'anonymous'; img.src = option.imageUrl; await new Promise<void>((resolve,reject)=>{ img.onload=()=>resolve(); img.onerror=()=>reject(new Error('photo unavailable')); }); photos.set(option.optionId,img); } catch { /* initials fallback */ } }));
      }
      render(canvas, { title, results, runoffs, hash, status, publishedAt, timezone, orgName, layout, photos });
      canvas.toBlob((blob) => {
        setBusy(null);
        if (!blob) {
          setError('The image could not be generated. Please try again or use the PDF export.');
          return;
        }
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${slug(title)}-results-${stamp()}.${type === 'png' ? 'png' : 'jpg'}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      }, type === 'png' ? 'image/png' : 'image/jpeg', 0.92);
    } catch (cause) {
      setBusy(null);
      setError(cause instanceof Error ? cause.message : 'The image could not be generated in this browser.');
    }
  }

  return <div className="card">
    <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold text-slate-900">Export results image</h2><HelpTip label="Image export details">The image includes publication status, results hash, round-separated totals, candidate ranking, methodology note, and the full Round 1 breakdown regardless of the page disclosure state. PNG is sharpest; JPEG is smaller for messaging apps.</HelpTip></div>
    {showLayoutToggle && <div className="mt-3 flex flex-wrap items-center gap-3">
      <span className="text-sm font-semibold text-slate-700">Image layout</span>
      <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="group" aria-label="Image export layout">
        <button type="button" aria-pressed={layout === 'photos'} onClick={() => setLayout('photos')} className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${layout === 'photos' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>With Photos</button>
        <button type="button" aria-pressed={layout === 'compact'} onClick={() => setLayout('compact')} className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${layout === 'compact' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>Compact List</button>
      </div>
    </div>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className="btn btn-secondary" onClick={() => download('png')} disabled={busy !== null}>{busy === 'png' ? <><svg aria-hidden="true" className="h-4 w-4 animate-bb-spin" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>Rendering…</> : 'Download PNG'}</button>
      <button type="button" className="btn btn-secondary" onClick={() => download('jpeg')} disabled={busy !== null}>{busy === 'jpeg' ? <><svg aria-hidden="true" className="h-4 w-4 animate-bb-spin" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>Rendering…</> : 'Download JPEG'}</button>
    </div>
    {error && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
  </div>;
}
