import type { Channel, MessageProvider } from '../types';

/** Local development only. Logs metadata, never message content. */
export const consoleProvider = (channel: Channel): MessageProvider => ({
  channel,
  name: 'console',
  async send(msg) {
    console.info(`[messaging:console] channel=${channel} template=${msg.templateKey ?? '-'} chars=${msg.text.length}`);
    return { ok: true, providerId: 'console' };
  },
});
