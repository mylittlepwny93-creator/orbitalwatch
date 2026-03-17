import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'OrbitalWatch',
  description: 'Satellite intelligence MVP'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
