import './globals.css';

export const metadata = {
  title: 'New Talents Content Protection',
  description: 'AI-free content protection and monitoring for newtalentsg.co.rw',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
