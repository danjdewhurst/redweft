import Stock from './stock';

export default function Page() {
  return <>
    <header>Quay Press <span>Print 08</span></header>
    <div className="print" aria-hidden="true" />
    <h1>{process.env.PRESS_EDITION}</h1>
    <Stock />
  </>;
}
