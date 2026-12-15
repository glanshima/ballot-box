import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Figtree } from 'next/font/google';
import { SeasonalBrandingProvider } from '@/components/SeasonalBrandingProvider';
import { isChristmasBrandingActive, msUntilNextLagosMidnight } from '@/lib/seasonal-branding';
import './globals.css';

const display = Bricolage_Grotesque({ subsets: ['latin', 'latin-ext'], variable: '--font-display', display: 'swap' });
const body = Figtree({ subsets: ['latin', 'latin-ext'], variable: '--font-body', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Ballot Box', template: '%s · Ballot Box' },
  description: 'Secure online voting for clubs, associations and cooperatives.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const initialChristmas = isChristmasBrandingActive(new Date());
  const refreshInMs = msUntilNextLagosMidnight(new Date());
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body className="min-h-dvh font-sans"><SeasonalBrandingProvider initialChristmas={initialChristmas} refreshInMs={refreshInMs}>{children}</SeasonalBrandingProvider></body>
    </html>
  );
}
