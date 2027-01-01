import Sample from './Sample';

export default function Frame({ title, children }) {
  return <main>
    <header><a href="/">Clay Yard</a><a href="#sample">Label a sample</a></header>
    <section><div className="plate" aria-hidden="true" /><div><h1>{title}</h1>{children}</div></section>
    <Sample />
    <footer>Clay Yard <span>Workshop journal</span></footer>
  </main>;
}
