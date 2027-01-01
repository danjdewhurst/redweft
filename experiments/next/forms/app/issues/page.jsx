import { connection } from 'next/server';
import { issues } from '../store';

export default async function Issues() {
  await connection();
  const { render, titles } = await issues();
  return (
    <>
      <h1>Issues</h1>
      <ol data-render={render}>{titles.map((title, index) => <li key={index}>{title}</li>)}</ol>
      <a href="/">Edit issue #1</a>
    </>
  );
}
