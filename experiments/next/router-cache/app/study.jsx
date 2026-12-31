export default function Study({ title, print, detail, children }) {
  return (
    <main>
      {print && <div className={print} aria-hidden="true" />}
      <h1>{title}</h1>
      <p>{detail}</p>
      <label>Caption <input autoComplete="off" /></label>
      {children}
    </main>
  );
}
