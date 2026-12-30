import React, { useEffect, useState } from 'react';
import { announce } from './lifecycle.js';

export default function Prints({ code, title, children }) {
  const [copies, setCopies] = useState(1);
  useEffect(() => announce(code), [code]);
  return (
    <article data-card={code}>
      <h3>{title}</h3>
      {children}
      <div className="quantity">
        <output aria-live="polite">{copies}</output>
        <button type="button" aria-label={'Add one ' + title} onClick={() => setCopies(n => n + 1)}>+1</button>
      </div>
    </article>
  );
}
