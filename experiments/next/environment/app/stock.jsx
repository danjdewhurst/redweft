'use client';

import { useEffect, useState, version } from 'react';
import { version as domVersion } from 'react-dom';

export default function Stock() {
  const [paper, setPaper] = useState('');
  const [result, setResult] = useState('');
  useEffect(() => {
    if (process.env.PRESS_FEED !== undefined) throw Error('Unexpected client input');
    setPaper((process.env.NEXT_PUBLIC_PAPER || 'Natural') + ' · ' + (process.env.NEXT_PUBLIC_INK_COUNT || '3') + ' inks');
  }, []);
  async function check() {
    try {
      const response = await fetch('/api/stock');
      if (!response.ok) throw Error();
      setResult((await response.json()).available ? 'In stock' : 'Sold out');
    } catch {
      setResult('Unavailable');
    }
  }
  return <>
    <p id="paper" data-client-react={paper && version} data-client-dom={paper && domVersion}>{paper}</p>
    <a id="stock" href="/api/stock" hidden={!!paper}>Stock data</a>
    <button type="button" hidden={!paper} onClick={check}>Check stock</button>
    <output>{result}</output>
  </>;
}
