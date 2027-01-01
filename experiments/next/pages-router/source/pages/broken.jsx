export default function Broken() {
  return <h1>Never shown</h1>;
}

export function getServerSideProps() {
  throw new Error('private-broken');
}
