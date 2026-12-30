export const metadata = { title: 'Tidal studies' };

export default function Layout({ children }) {
  return <html lang="en"><head><style>{`
    body { max-width: 32rem; margin: 3rem auto; padding: 0 1rem; background: #faf7ee; color: #183f48; font: 18px/1.5 Georgia, serif }
    article { padding: 1.5rem; background: #f3deb7; border-top: 6px solid #ab4228 }
    h2, p { margin: .5rem 0 }
    small, aside { font: 1rem/1.5 system-ui, sans-serif }
    aside { margin: 1.5rem 0; overflow-wrap: anywhere }
    a { color: #11636b; padding: .5rem 0 }
  `}</style></head><body>{children}</body></html>;
}
