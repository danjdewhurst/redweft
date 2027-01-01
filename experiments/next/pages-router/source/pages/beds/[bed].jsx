import Head from 'next/head';

// Every path is known at build time. Another one is a 404.
export default function Bed({ bed }) {
  return <><Head><title>{bed + ' bed'}</title></Head><h1>{bed} bed</h1></>;
}

export const getStaticPaths = () => ({ paths: [{ params: { bed: 'north' } }, { params: { bed: 'south' } }], fallback: false });
export const getStaticProps = ({ params }) => ({ props: { bed: params.bed } });
