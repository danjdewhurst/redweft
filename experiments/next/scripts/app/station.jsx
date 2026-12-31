'use client';

import Link from 'next/link';
import Script from 'next/script';
import { useState } from 'react';

const inline = 'dispatchEvent(new CustomEvent("lights", { detail: "run:" + document.currentScript.id }));';

function events(id, ready) {
  const mark = event => dispatchEvent(new CustomEvent('lights', { detail: event + ':' + id }));
  return {
    onLoad: () => mark('load'),
    onError: () => mark('error'),
    onReady: () => { mark('ready'); ready?.(); },
  };
}

export function Notes() {
  return <Script id="notes" src="/signals/notes.js" strategy="afterInteractive" {...events('notes')} />;
}

export function Station({ id, number, title, description, href, next }) {
  const [lens, setLens] = useState(false);
  const [enabled, setEnabled] = useState(false);
  return (
    <main className={id}>
      <div className="print" aria-hidden="true"><span /></div>
      <p className="index">Light {number} / 02</p>
      <h1>{title}</h1>
      <p>{description}</p>
      <nav>
        <Link href={href} prefetch={false}>{next} →</Link>
        <button type="button" hidden={!enabled} aria-pressed="false"
          onClick={event => window.lights[id](event.currentTarget)}>Night view</button>
      </nav>
      <Script id="seal" {...events('seal')}>{inline}</Script>
      <Script id={'seal-' + id} {...events('seal-' + id)}>{inline}</Script>
      <Script id="lens" src="/signals/lens.js" {...events('lens', () => setLens(!!window.lights?.lens))} />
      {lens && <Script id={id} src={'/signals/' + id + '.js'}
        {...events(id, () => setEnabled(typeof window.lights[id] === 'function'))} />}
      {id === 'north' && <Script id="idle" src="/signals/idle.js" strategy="lazyOnload" {...events('idle')} />}
    </main>
  );
}
