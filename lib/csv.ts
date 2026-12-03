import { z } from 'zod';
import { normalisePhone } from './phone';

/** Minimal RFC-4180 parser (quotes, escaped quotes, CRLF, BOM). Avoids an extra dependency. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

/** Quote cells and neutralise spreadsheet formula injection (=, +, -, @ prefixes). */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export const MAX_VOTER_ROWS = 2000;

export type VoterPreviewRow = {
  line: number;
  email: string | null;
  phone: string | null;
  name: string | null;
  status: 'valid' | 'invalid' | 'duplicate' | 'existing';
  reason?: string;
};

const emailSchema = z.string().email().max(254);

/**
 * Parse a voters CSV: columns `email`, optional `phone`, optional `name` (header row optional;
 * without a header the order is email, phone, name... or email, name for old two-column files).
 * Each row needs an email or a phone. Phones are normalised to E.164.
 * `existing` = lower-cased emails and E.164 phones already on this election.
 */
export function parseVoterCsv(csv: string, existing: Set<string>, defaultCode?: string): VoterPreviewRow[] {
  const rows = parseCsv(csv);
  if (rows.length === 0) return [];
  const first = rows[0]!.map((c) => c.trim().toLowerCase());
  const hasHeader = first.includes('email') || first.includes('phone');
  const idx = (n: string, fallback: number) => (hasHeader ? first.indexOf(n) : fallback);
  const emailIdx = idx('email', 0);
  const phoneIdx = hasHeader ? first.indexOf('phone') : -1;
  const nameIdx = idx('name', 1);
  const body = hasHeader ? rows.slice(1) : rows;
  if (body.length > MAX_VOTER_ROWS) throw new Error(`Too many rows (maximum ${MAX_VOTER_ROWS} per import).`);

  const seen = new Set<string>();
  return body.map((r, i): VoterPreviewRow => {
    const line = i + (hasHeader ? 2 : 1);
    const email = emailIdx >= 0 ? (r[emailIdx] ?? '').trim().toLowerCase() : '';
    const rawPhone = phoneIdx >= 0 ? (r[phoneIdx] ?? '').trim() : '';
    const rawName = nameIdx >= 0 ? (r[nameIdx] ?? '').trim() : '';
    const name = rawName ? rawName.slice(0, 200) : null;
    const bad = (reason: string): VoterPreviewRow => ({ line, email: email || null, phone: rawPhone || null, name, status: 'invalid', reason });

    if (!email && !rawPhone) return bad('Needs an email or a phone number');
    if (email && !emailSchema.safeParse(email).success) return bad('Invalid email');
    let phone: string | null = null;
    if (rawPhone) {
      const p = normalisePhone(rawPhone, defaultCode);
      if (!p.ok) return bad(p.error);
      phone = p.e164;
    }
    const keys = [email, phone].filter((k): k is string => !!k);
    const base = { line, email: email || null, phone, name };
    if (keys.some((k) => seen.has(k))) return { ...base, status: 'duplicate', reason: 'Duplicate in file' };
    keys.forEach((k) => seen.add(k));
    if (keys.some((k) => existing.has(k))) return { ...base, status: 'existing', reason: 'Already on the voter list' };
    return { ...base, status: 'valid' };
  });
}
