'use client';
export default function Failed({ retry, reset }) {
  return <><h1>The berth list is closed</h1><button onClick={retry}>Try again</button> <button onClick={reset}>Reset only</button></>;
}
