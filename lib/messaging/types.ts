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
  /** Transactional messages use the primary provider; bulk messages may use a dedicated bulk provider. */
  purpose?: 'transactional' | 'bulk';
  /** Stable logical-message key reused for retries at the same provider. */
  idempotencyKey?: string;
};

export type SendResult =
  | { ok: true; providerId?: string; provider?: string }
  | { ok: false; retryable: boolean; reason: string; quotaExceeded?: boolean; /** True only when an HTTP response confirms rejection without acceptance. */ safeToFallback?: boolean; provider?: string };

export interface MessageProvider {
  channel: Channel;
  name: string;
  send(msg: SendInput): Promise<SendResult>;
}
