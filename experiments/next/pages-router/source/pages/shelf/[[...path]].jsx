export default function Shelf({ path }) {
  return <h1>Shelf {path.join(' then ') || 'index'}</h1>;
}

export const getServerSideProps = ({ params }) => ({ props: { path: params.path ?? [] } });
