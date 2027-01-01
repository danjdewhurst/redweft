import { Inter } from 'next/font/google';
import '../assets/station.css';

const station = Inter({
  subsets: ['latin'], weight: 'variable', display: 'swap', fallback: ['sans-serif'],
});

export default function Layout({ children }) {
  return <html lang="en"><body className={station.className}>
    {children}
    <footer><span>91.8 FM</span><a href="#top">Back to top</a></footer>
  </body></html>;
}
