'use client';

export function ShareLinkButton({ url, title, message = `Voting link for ${title}`, onShare }: { url: string; title: string; message?: string; onShare?: () => void }) {
  async function share() {
    onShare?.();
    if (navigator.share) {
      try { await navigator.share({ title, text: message, url }); } catch { /* user cancelled the native share sheet */ }
      return;
    }
    try { await navigator.clipboard.writeText(url); alert('Link copied. You can paste it into WhatsApp, SMS, or email.'); }
    catch { alert('Sharing is not supported here. Copy the link from the text field.'); }
  }

  return <button type="button" aria-label={`Share ${title}`} className="btn btn-secondary btn-sm" onClick={share}><svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.7 6.6-4.4M8.7 13.3l6.6 4.4"/></svg></button>;
}
