'use client';
export default function Failed({ retry }) {
  return <><h1>No tide report</h1><button onClick={retry}>Try again</button></>;
}
