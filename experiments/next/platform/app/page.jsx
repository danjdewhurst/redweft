import { mixed, station, stop } from '../edition.mjs';

export default function Departures() {
  return <>
    <h1>Departures</h1>
    <section>
      <p className="time">10:20</p>
      <div><p className="destination">{station}</p><p>Local · Platform 2</p></div>
    </section>
    <nav>
      <a href={'/stops/' + stop + '/'}>Station guide</a>
      {mixed ? <a href="/today/">View train 08 <span aria-hidden="true">→</span></a> : <span>Printed timetable</span>}
    </nav>
  </>;
}
