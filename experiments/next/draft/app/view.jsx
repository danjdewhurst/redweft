import Visit from './link';

function Action({ name, children }) {
  return <form action={'/preview/' + name + '/'} method="post"><button>{children}</button></form>;
}

export default function View({ note, preview = false }) {
  return (
    <>
      <article>
        <div className="plate" aria-hidden="true" />
        <p className="edition">{!note ? 'Notebook 08' : preview ? 'Private preview' : 'Published edition'}</p>
        <h1>{note?.title ?? 'Field notes'}</h1>
        <p>{note?.body ?? 'A monthly letter from the salt marsh, written and printed on the estuary.'}</p>
      </article>
      <nav aria-label="Field notes">
        {note ? <Visit href="/" preview={preview}>All field notes</Visit> :
          <Visit href="/marsh/">Read the note</Visit>}
        {!note && process.env.STUDIES_EXPORT !== '1' && <Action name="enable">Preview next edition</Action>}
        {preview && <Action name="disable">Close preview</Action>}
        {preview && <Action name="sign-out">Sign out</Action>}
      </nav>
    </>
  );
}
