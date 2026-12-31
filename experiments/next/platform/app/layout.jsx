export const metadata = { title: 'Departures · Bramble Line', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return <html lang="en">
    <head><link rel="stylesheet" href="/line.css" /></head>
    <body><main>
      <header><a href="/">Bramble Line</a><span>Local services</span></header>
      {children}
    </main></body>
  </html>;
}
