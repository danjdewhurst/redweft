import localFont from 'next/font/local';
import shows from '../assets/shows.json';

const dial = localFont({
  src: [
    { path: '../assets/dial.woff2', weight: '400', style: 'normal' },
    { path: '../assets/dial-italic.woff2', weight: '700', style: 'italic' },
  ],
  display: 'swap', fallback: ['monospace'], adjustFontFallback: false,
});

export const metadata = { title: 'On air | Tide FM' };

export default function Schedule() {
  return <>
    <header id="top"><strong>Tide FM</strong><a href="/notes/">Show notes</a></header>
    <main>
      <p className="label">Friday / 12 June</p>
      <h1>On air</h1>
      <ol>{shows.map(({ time, title, detail }) =>
        <li key={time}>
          <time className={dial.className} style={{ fontVariationSettings: '"wdth" 80' }}>{time}</time>
          <div><h2>{title}</h2><p>{detail}</p></div>
        </li>
      )}</ol>
    </main>
  </>;
}
