export default function Log({ day }) {
  return <h1>Log {day.join(' then ')}</h1>;
}

export const getServerSideProps = ({ params }) => ({ props: { day: params.day } });
