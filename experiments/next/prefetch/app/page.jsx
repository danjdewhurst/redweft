import Link from 'next/link';

export default function Timetable() {
  return <>
    <h1>Departures</h1>
    <Link data-time="08:00" href="/bay/">Silver Bay</Link>
    <Link data-time="08:30" href="/pier/">West Pier</Link>
    <Link data-time="09:10" href="/lock/">Sea Lock</Link>
    <Link data-time="09:40" href="/bay/">Silver Bay</Link>
    <Link data-time="10:15" href="/ticket/" prefetch={false}>My ticket</Link>
    <footer><Link data-time="14:00" href="/isle/">Rook Island</Link></footer>
  </>;
}
