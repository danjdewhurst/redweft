import Image from 'next/image';
import coast from './coast.png';

export default function Watch() {
  const terns = 'http://127.0.0.1:' + process.env.PLATE_PORT + '/terns.png';
  return (
    <main>
      <header>
        <p>Cape Finch <span>Field notes · 09</span></p>
        <h1>The evening watch</h1>
        <a href="#last-light">Follow the terns ↓</a>
      </header>
      <Image src={coast} alt="Two sails off Cape Finch" placeholder="blur"
        sizes="(min-width: 800px) 800px, 100vw" quality={82}
        loading="eager" decoding="sync" fetchPriority="high" />
      <article>
        <h2 id="last-light">Last light</h2>
        <p>Look just above the ridge. The first bird turns inland, then the others follow its line.</p>
        <p><Image src={terns} alt="Three terns & a crescent moon above the inlet"
          width={640} height={400} sizes="(min-width: 640px) 640px, 100vw" quality={82} /></p>
      </article>
    </main>
  );
}
