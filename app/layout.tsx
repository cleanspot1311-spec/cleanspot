import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'CleanSpot — Report Waste & Earn Points',
  description: 'Mobile-first waste reporting and NGO dispatch platform',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
