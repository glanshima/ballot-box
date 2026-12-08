import type { Channel } from './types';
import { renderElectionEmailBranding, type ElectionEmailBranding } from '@/lib/email-branding';

/** Fixed templates only: managers can never send free-text bodies. */
export type TemplateKey = 'invitation' | 'reminder' | 'otp' | 'access_code_notice' | 'blind_code' | 'schedule_update';
export const TEMPLATE_KEYS: TemplateKey[] = ['invitation', 'reminder', 'otp', 'access_code_notice', 'blind_code', 'schedule_update'];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export type Vars = { name?: string; electionTitle: string; link?: string; code?: string; opens?: string; closes?: string; minutes?: string; branding?: ElectionEmailBranding };

export type Rendered = { subject?: string; text: string; html?: string; whatsappVars: Record<string, string> };

export function renderTemplate(key: TemplateKey, channel: Channel, v: Vars): Rendered {
  const hello = v.name ? `Hello ${v.name},` : 'Hello,';
  const t = v.electionTitle;
  let subject = '';
  let lines: string[] = [];
  let sms = '';
  let wa: Record<string, string> = {};

  switch (key) {
    case 'invitation':
    case 'reminder': {
      const remind = key === 'reminder';
      subject = `${remind ? 'Reminder: ' : ''}Your voting link: ${t}`;
      lines = [
        remind ? `A reminder to vote in "${t}".` : `You are invited to vote in "${t}".`,
        `Your personal link (works once, do not share it):\n${v.link}`,
        v.closes ? `Voting closes: ${v.closes}` : '',
      ];
      sms = `${t}: your one-time voting link ${v.link}`;
      wa = { name: v.name ?? 'Voter', title: t, link: v.link ?? '' };
      break;
    }
    case 'otp':
      subject = `Your voting code: ${t}`;
      lines = [`Your code to vote in "${t}" is:\n\n${v.code}\n\nIt expires in ${v.minutes ?? '10'} minutes and works once. If you did not request it, ignore this message.`];
      sms = `${t} code: ${v.code} (expires in ${v.minutes ?? '10'} min)`;
      wa = { code: v.code ?? '' };
      break;
    case 'access_code_notice':
      subject = `Access code notice: ${t}`;
      lines = [`Your access code for "${t}" has been issued. Collect it from your election officer.`];
      sms = `${t}: your access code has been issued by your election officer.`;
      wa = { name: v.name ?? 'Voter', title: t, link: '' };
      break;
    case 'blind_code':
      subject = `Your access code: ${t}`;
      lines = [
        `Your personal access code for "${t}" is:\n\n${v.code}\n\nThis code replaces any earlier one. Keep it private; use it with the shared voting link.`,
      ];
      sms = `${t} access code: ${v.code}. Replaces any earlier code. Keep private.`;
      wa = { title: t, code: v.code ?? '' };
      break;
    case 'schedule_update':
      subject = `Updated voting schedule: ${t}`;
      lines = [`The voting schedule for "${t}" has changed.`, `Voting opens: ${v.opens ?? 'see the election link from your organiser'}`, `Voting closes: ${v.closes ?? 'see the election link from your organiser'}`, 'Your existing voting link remains the same.'];
      sms = `${t}: voting schedule updated. Opens ${v.opens ?? 'as announced'}; closes ${v.closes ?? 'as announced'}. Your existing link remains the same.`;
      wa = { name: v.name ?? 'Voter', title: t, opens: v.opens ?? '', closes: v.closes ?? '' };
      break;
  }

  const text = channel === 'email' ? [hello, ...lines.filter(Boolean)].join('\n\n') + '\n' : sms;
  const html =
    channel === 'email'
      ? `<div style="max-width:600px;margin:0 auto;padding:24px;font-family:Arial,sans-serif;color:#0f172a;">${v.branding ? renderElectionEmailBranding(v.branding) : ''}` +
        `<p>${esc(hello)}</p>` + lines.filter(Boolean).map((l) => `<p>${esc(l).replace(/\n/g, '<br>')}</p>`).join('') + '</div>'
      : undefined;
  return { subject: channel === 'email' ? subject : undefined, text, html, whatsappVars: wa };
}
