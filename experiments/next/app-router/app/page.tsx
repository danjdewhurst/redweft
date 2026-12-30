import Link from 'next/link';
import { connection } from 'next/server';
import { edition } from './shared';
import { stations } from './store';

export default async function Index() {
  await connection();
  const rows = await stations();
  return (
    <>
      <h1>Field stations</h1>
      <svg viewBox="0 0 640 158" aria-hidden="true">
        <rect width="640" height="158" fill="#deebe3" />
        <circle cx="421" cy="50" r="31" fill="#c46637" />
        <path fill="#80ada6" d="M0 31 Q100 18 230 64 T480 74 Q570 55 640 12 V158 H0Z" />
        <path fill="#12616a" d="M0 66 Q140 60 280 98 Q435 127 640 95 V158 H0Z" />
        <path fill="none" stroke="#f7f6ed" strokeWidth="2"
          d="M150 100h69m-79 10h55m162 15h115m-78 9h39m57-16h50" />
        <path fill="#153c45" d="M0 107L100 123 193 158H0ZM640 125L543 141 447 158H640Z" />
        <path fill="#f7f6ed" stroke="#153c45" strokeWidth="3"
          d="M72 121l5-57h17l6 62ZM73 64V48l13-10 12 10v16Z" />
        <path stroke="#c46637" strokeWidth="9" d="M77 86h18" />
      </svg>
      <ul>
        {rows.map(({ slug, title, revision }) => (
          <li key={slug}>
            <Link href={'/stations/' + slug}>{title}</Link>
            <span>{edition(revision)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
