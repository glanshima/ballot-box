import { z } from 'zod';
import { normaliseCsvPhone } from './phone';
import { membershipNumberKey, normalizeMembershipNumber, type MembershipNumberFormat, type MembershipImportRow } from './membership/identity';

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
      const p = normaliseCsvPhone(rawPhone, defaultCode);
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

/** Membership register CSV. Header columns: membershipNumber, fullName, email, phone. */
export function parseMembershipCsv(
  csv: string,
  opts: {
    existing: Set<string>;
    format: MembershipNumberFormat;
    maxLength: number;
    requireEmail: boolean;
    requirePhone: boolean;
    defaultCode?: string;
    sharedEnabled?: boolean;
    relationshipMode?: 'strict' | 'relaxed';
    existingGroups?: Map<string, { memberId?: string; hasMember: boolean; hasSpouse: boolean }>;
    existingContacts?: Set<string>;
  },
): MembershipImportRow[] {
  const rows = parseCsv(csv);
  if (rows.length === 0) return [];
  const header = rows[0]!.map((c) => c.trim().toLowerCase());
  const hasHeader = header.includes('membershipnumber') || header.includes('membership_number') || header.includes('membership number');
  const body = hasHeader ? rows.slice(1) : rows;
  const col = (names: string[], fallback: number) => {
    if (!hasHeader) return fallback;
    return header.findIndex((h) => names.includes(h));
  };
  const numberCol = col(['membershipnumber', 'membership_number', 'membership number'], 0);
  const nameCol = col(['fullname', 'full_name', 'full name', 'name'], 1);
  const emailCol = col(['email'], 2);
  const phoneCol = col(['phone', 'mobile'], 3);
  const roleCol = hasHeader ? header.findIndex((h) => ['memberstatus', 'member_status', 'member status', 'relationship'].includes(h)) : -1;
  if (body.length > MAX_VOTER_ROWS) throw new Error(`Too many rows (maximum ${MAX_VOTER_ROWS} per import).`);
  const seenContacts = new Set<string>();
  const parsed = body.map((row, i): { result: MembershipImportRow; key?: string } => {
    const line = i + (hasHeader ? 2 : 1);
    const rawNumber = (row[numberCol] ?? '').trim();
    const rawName = (row[nameCol] ?? '').trim();
    const emailValue = (row[emailCol] ?? '').trim().toLowerCase();
    const rawPhone = (row[phoneCol] ?? '').trim();
    const rawRole = roleCol >= 0 ? (row[roleCol] ?? '').trim().toLowerCase() : 'member';
    const base = {
      line,
      membershipNumber: rawNumber || null,
      fullName: rawName ? rawName.slice(0, 200) : null,
      email: emailValue || null,
      phone: rawPhone || null,
      memberRole: rawRole === 'spouse' ? 'spouse' as const : 'member' as const,
    };
    const invalid = (reason: string): MembershipImportRow => ({ ...base, status: 'invalid', reason });
    if (roleCol >= 0 && !rawRole) return { result: invalid('Member Status is required: use Member or Spouse.') };
    if (rawRole && rawRole !== 'member' && rawRole !== 'spouse') return { result: invalid('Member Status must be Member or Spouse.') };
    if (rawRole === 'spouse' && !opts.sharedEnabled) return { result: invalid('Enable shared membership IDs in the election settings before importing Spouse rows.') };
    if (!rawNumber) return { result: invalid('Membership number is required.') };
    if (!rawName || rawName.length > 200) return { result: invalid('Full name is required (maximum 200 characters).') };
    let number: string;
    try {
      number = normalizeMembershipNumber(rawNumber, opts.format, opts.maxLength);
    } catch (e) {
      return { result: invalid(e instanceof Error ? e.message : 'Invalid membership number.') };
    }
    if (emailValue && !emailSchema.safeParse(emailValue).success) return { result: invalid('Invalid email.') };
    if (opts.requireEmail && !emailValue) return { result: invalid('Email is required by this election’s verification settings.') };
    let phone: string | null = null;
    if (rawPhone) {
      const parsed = normaliseCsvPhone(rawPhone, opts.defaultCode);
      if (!parsed.ok) return { result: invalid(parsed.error) };
      phone = parsed.e164;
    }
    if (opts.requirePhone && !phone) return { result: invalid('Phone is required by this election’s verification settings.') };
    if (opts.sharedEnabled && rawRole === 'spouse' && (!emailValue || !phone)) return { result: invalid('A spouse must have both a unique email and a unique phone number.') };
    const key = membershipNumberKey(number, opts.format);
    const result: MembershipImportRow = { ...base, membershipNumber: number, phone, status: 'valid' };
    const contacts = [emailValue && `email:${emailValue}`, phone && `phone:${phone}`].filter((v): v is string => !!v);
    if (contacts.some((contact) => opts.existingContacts?.has(contact) || seenContacts.has(contact))) {
      return { result: { ...result, status: 'invalid', reason: 'Email or phone is already used by another register record.' }, key };
    }
    contacts.forEach((contact) => seenContacts.add(contact));
    return { result, key };
  });

  const groups = new Map<string, number[]>();
  parsed.forEach((entry, index) => { if (entry.key && entry.result.status === 'valid') groups.set(entry.key, [...(groups.get(entry.key) ?? []), index]); });
  for (const [key, indexes] of groups) {
    const existing = opts.existingGroups?.get(key);
    const legacyExists = opts.existing.has(key) && !existing;
    const rowsForKey = indexes.map((i) => parsed[i]!.result);
    if (!opts.sharedEnabled) {
      if (legacyExists || existing?.hasMember || existing?.hasSpouse) {
        for (const i of indexes) parsed[i]!.result = { ...parsed[i]!.result, status: 'existing', reason: 'Membership number is already in this election’s register.' };
      } else if (indexes.length > 1) {
        for (const i of indexes.slice(1)) parsed[i]!.result = { ...parsed[i]!.result, status: 'duplicate', reason: 'Duplicate membership number in this file.' };
      }
      continue;
    }
    const members = rowsForKey.filter((r) => r.memberRole === 'member');
    const spouses = rowsForKey.filter((r) => r.memberRole === 'spouse');
    const orphanSpouse = members.length === 0 && spouses.length === 1 && (!existing?.hasMember || existing.hasSpouse);
    let reason: string | null = null;
    if (legacyExists) reason = 'Membership number is already in this election’s register.';
    else if (indexes.length > 2 || members.length > 1 || spouses.length > 1) reason = 'A shared membership number allows one Member and one Spouse only.';
    else if (members.length === 1 && spouses.length === 1 && (existing?.hasMember || existing?.hasSpouse)) reason = 'This membership number already has a register record.';
    else if (members.length === 1 && spouses.length === 0 && (existing?.hasMember || existing?.hasSpouse)) reason = 'Membership number is already in this election’s register.';
    else if (orphanSpouse) reason = 'Spouse must be paired with a matching primary Member and there can only be one Spouse.';
    else if (!((members.length === 1 && spouses.length === 1 && !existing?.hasMember && !existing?.hasSpouse)
      || (members.length === 1 && spouses.length === 0 && !existing?.hasMember && !existing?.hasSpouse)
      || (members.length === 0 && spouses.length === 1 && !!existing?.hasMember && !existing.hasSpouse))) reason = 'Use one Member record and at most one Spouse record for this membership number.';
    if (reason) {
      const errorStatus = existing?.hasMember || existing?.hasSpouse || legacyExists ? 'existing' : orphanSpouse ? 'invalid' : 'duplicate';
      for (const i of indexes) parsed[i]!.result = { ...parsed[i]!.result, status: errorStatus, reason };
    } else {
      for (const i of indexes) if (parsed[i]!.result.memberRole === 'spouse') parsed[i]!.result = { ...parsed[i]!.result, relationshipPending: opts.relationshipMode !== 'relaxed' };
    }
  }
  return parsed.map((entry) => entry.result);
}
