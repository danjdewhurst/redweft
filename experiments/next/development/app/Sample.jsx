'use client';
import { useState } from 'react';

export default function Sample() {
  const [text, setText] = useState('');
  return <label>Sample label<input id="sample" autoComplete="off" placeholder="Write a pencil note" value={text} onChange={event => setText(event.target.value)} /></label>;
}
