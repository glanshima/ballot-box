export type Channel = 'email' | 'sms' | 'whatsapp';
export const ALL_CHANNELS: Channel[] = ['email', 'sms', 'whatsapp'];

export type SendInput = {
  to: string;
  fromName?: string;
  subject?: string;
  html?: string;
  text: string;
  templateKey?: string;
  vars?: Record<string, string>;
  tags?: Record<string, string>;
};

export type SendResult =
  | { ok: true; providerId?: string }
  | { ok: false; retryable: boolean; reason: string; quotaExceeded?: boolean };

export interface MessageProvider {
  channel: Channel;
  name: string;
  send(msg: SendInput): Promise<SendResult>;
}
