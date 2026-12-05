'use client';

export function ShareLinkButton({ url, title, message = `Voting link for ${title}` }: { url: string; title: string; message?: string }) {
  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title, text: message, url }); } catch { /* user cancelled the native share sheet */ }
      return;
    }
    await navigator.clipboard.writeText(url);
    alert('Link copied. You can paste it into WhatsApp, SMS, or email.');
  }

  return <button type="button" className="btn btn-secondary btn-sm" onClick={share}>Share link…</button>;
}
