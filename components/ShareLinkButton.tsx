'use client';

export function ShareLinkButton({ url, title }: { url: string; title: string }) {
  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title, text: `Voting link for ${title}`, url }); } catch { /* user cancelled the native share sheet */ }
      return;
    }
    await navigator.clipboard.writeText(url);
    alert('Voting link copied. You can paste it into WhatsApp or a message.');
  }

  return <button type="button" className="btn btn-secondary btn-sm" onClick={share}>Share link…</button>;
}
