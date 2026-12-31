export const metadata = { title: 'The evening watch', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return (
    <html lang="en">
      <head><link rel="stylesheet" href="/watch.css" /></head>
      <body>{children}</body>
    </html>
  );
}
