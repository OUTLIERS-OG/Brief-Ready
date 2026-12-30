import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/source-sans-3';
import './globals.css';

export const metadata: Metadata = { title: 'BriefReady: turn vague requests into clear briefs', description: 'See what a client request really says, what is unclear, and what is missing.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
