import Link from 'next/link';
import { Language } from './language';
import { notFound } from 'next/navigation';
import en from '../dictionaries/en.json';
import fr from '../dictionaries/fr.json';
import { languages } from '../languages';

function words(lang) {
  if (!languages.includes(lang)) notFound();
  if (!en.caption?.trim()) throw Error('missing_translation: caption');
  return lang === 'fr' ? fr : en;
}

export function metadataFor(lang, path) {
  const book = words(lang);
  const ferry = path === '/ferry/';
  const url = code => 'https://islands.example/' + code + path;
  return {
    title: (ferry ? book.ferry : book.title) + ' · ' + book.journal,
    description: ferry ? book.crossing : book.intro,
    alternates: { canonical: url(lang), languages: { en: url('en'), fr: url('fr') } },
  };
}

export function Journal({ lang, ferry, late, search = '' }) {
  const book = words(lang);
  const hasCaption = Boolean(book.caption?.trim());
  const other = lang === 'fr' ? 'en' : 'fr';
  const alternate = '/' + other + (ferry ? '/ferry/' : '/') + search;
  const section = !ferry ? book.section + ' · 07'
    : late ? book.evening + ' · 18:30' : book.morning + ' · 08:15';
  return <>
    <header>
      <strong>{book.journal}</strong>
      <Language lang={other} href={alternate}>{words(other).language}</Language>
    </header>
    <main>
      <article>
        <p className="section">{section}</p>
        <h1>{ferry ? book.ferry : book.title}</h1>
        <p>{ferry ? book.crossing : book.intro}</p>
        {process.env.STUDIES_EXPORT !== '1' && <Link className="action"
          href={'/' + lang + (ferry ? '/' : '/ferry/?trip=late')}>{ferry ? book.back : book.times}</Link>}
      </article>
      <figure>
        <img src="/light.svg" width="480" height="440" alt={book.alt} />
        <figcaption lang={hasCaption ? lang : 'en'}>{hasCaption ? book.caption : en.caption}</figcaption>
      </figure>
    </main>
  </>;
}
