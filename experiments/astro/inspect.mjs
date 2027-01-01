import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const origin = 'https://journal.invalid';
const water = '/tags/water/';
const assets = ['/404.html', '/feed.xml', '/journal.css', '/search.json', '/sitemap-0.xml', '/sitemap-index.xml'];
const file = path => path.endsWith('/') ? path + 'index.html' : path;
const read = (root, path) => readFileSync(join(root, file(path)), 'utf8');
const sample = `// Count the rushes & print "<b>" as text.
const label = '<script>alert("reeds")</script>';
console.log(label.length > 3 && 1 < 2);`;

// Old addresses of the marsh article, and of the ferry while it is published.
function moves(phase) {
  const current = `/posts/marsh/${phase === 'initial' ? 'rushes' : 'bend'}/`;
  return {
    '/posts/marsh/reeds/': current,
    ...(phase !== 'initial' && { '/posts/marsh/rushes/': current }),
    ...(['initial', 'rename', 'card'].includes(phase) && { '/posts/landing/': '/posts/ferry/' }),
  };
}

// The Markdown names these files. Only the marsh article and the ferry are published.
const cards = {
  'Rushes & ripples': ['marsh/reeds.png', 'Pale reeds above dark green water'],
  'The old ferry': ['landing.png', 'A grey sky above the landing'],
};
const bytes = (root, path) => readFileSync(join(root, path));

// Do not derive these expectations from either generator or the current content directory.
function records(phase) {
  const name = phase === 'initial' ? 'rushes' : 'bend';
  return [
    [`/posts/marsh/${name}/`, 'Rushes & ripples', 'kingfisher', true, true],
    ['/posts/ferry/', 'The old ferry', 'rowlock', true, ['initial', 'rename', 'card'].includes(phase)],
    ['/posts/wood/', 'Under the hazels', 'bluebell', false, phase !== 'delete'],
    ['/posts/nest/', 'Hidden nest', 'nuthatch', true, false],
  ].map(([path, title, term, wet, live]) => ({ path, title, term, wet, live }));
}

async function markup(page, files) {
  return page.evaluate(({ files, origin }) => {
    const parse = (text, type = 'text/html') => {
      const doc = new DOMParser().parseFromString(text, type);
      if (doc.querySelector('parsererror')) throw Error('Malformed XML');
      return doc;
    };
    const all = (root, selector) => Array.from(root.querySelectorAll(selector));
    const text = (root, selector) => all(root, selector).map(el => el.textContent);
    // Ignore layout whitespace, but retain element order, emphasis, link targets and dates.
    const contents = root => Array.from(root.childNodes, node => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent.trim().replace(/\s+/g, ' ');
      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      // Each highlighter has its own spans. The code must be the same text.
      if (node.localName === 'pre') return ['pre', node.textContent.trimEnd()];
      const href = node.getAttribute('href');
      return [node.localName, node.id, href && new URL(href, origin).href,
        node.getAttribute('datetime'),
        // Keep word boundaries across inline markup in articles and RSS.
        node.localName === 'p' ? node.textContent.trim().replace(/\s+/g, ' ') : null,
        contents(node)];
    }).filter(Boolean);
    const pages = files.pages.map(([path, html]) => {
      const doc = parse(html);
      return {
        path, title: doc.title, lang: doc.documentElement.lang,
        meta: all(doc, 'meta[property], meta[name=description]')
          .map(el => [el.getAttribute('property') ?? el.name, el.content, el.parentNode === doc.head]),
        images: all(doc, 'img').map(el => ['src', 'alt', 'width', 'height'].map(name => el.getAttribute(name))),
        code: all(doc, 'pre').map(el => [el.dataset.language, el.textContent.trimEnd()]), scripts: all(doc, 'script').length,
        canonical: all(doc, 'link[rel=canonical]').map(el => el.getAttribute('href')),
        headings: text(doc, 'main h1'), articles: all(doc, 'main article').length,
        list: all(doc, 'main li a').map(el => el.getAttribute('href')),
        links: all(doc, 'a').map(el => el.getAttribute('href')),
        body: contents(doc.body),
      };
    });
    const feed = all(parse(files.feed, 'application/xml'), 'channel > item').map(item => ({
      links: text(item, 'link'), guid: text(item, 'guid'), titles: text(item, 'title'),
      dates: text(item, 'pubDate'), summaries: text(item, 'description'), tags: text(item, 'category'),
      body: contents(parse(item.getElementsByTagNameNS('http://purl.org/rss/1.0/modules/content/',
        'encoded')[0].textContent).body),
    }));
    const maps = text(parse(files.maps, 'application/xml'), 'sitemapindex > sitemap > loc');
    const urls = text(parse(files.urls, 'application/xml'), 'urlset > url > loc').sort();
    const moved = files.moved.map(([path, html]) => {
      const doc = parse(html);
      return {
        path, refresh: all(doc, 'meta[http-equiv=refresh]').map(el => el.content),
        robots: all(doc, 'meta[name=robots]').map(el => el.content),
        canonical: all(doc, 'link[rel=canonical]').map(el => el.getAttribute('href')),
        links: all(doc, 'a').map(el => el.getAttribute('href')),
      };
    });
    return { pages, feed, maps, urls, moved };
  }, { files, origin });
}

// `source` has the posts. `leaks` names the card of each draft that Astro 7.3.3 publishes.
export async function inspect(browser, root, phase, side, source, leaks = []) {
  const label = `${side}/${phase}`;
  const posts = records(phase);
  const live = posts.filter(post => post.live);
  const paths = live.map(post => post.path);
  const urls = ['/', water, ...paths];
  const names = readdirSync(root, { recursive: true, withFileTypes: true });
  const files = names.filter(entry => !entry.isDirectory()).map(entry => {
    assert(entry.isFile(), `${label} unexpected file type ${entry.name}`);
    return join(entry.parentPath, entry.name).slice(root.length);
  });
  const redirects = Object.entries(moves(phase));
  const images = files.filter(path => path.endsWith('.png'));
  assert.deepEqual(files.filter(path => !images.includes(path)).sort(),
    [...urls, ...redirects.map(([from]) => from)].map(file).concat(assets).sort(), `${label} inventory`);
  const shown = live.filter(post => cards[post.title]).map(post => cards[post.title][0]);
  const same = (path, name) => bytes(root, path).equals(bytes(source, name));
  const wanted = [...shown, ...leaks];
  assert.equal(images.length, wanted.length, `${label} images ${images}`);
  for (const name of wanted) assert(images.some(path => same(path, name)), `${label} has no copy of ${name}`);
  const forbidden = posts.filter(post => !post.live).flatMap(post => [post.path, post.title, post.term]);
  if (phase !== 'initial') forbidden.push('/posts/marsh/rushes/');
  for (const path of files) {
    const text = read(root, path);
    for (const marker of forbidden) {
      // A redirect can name its own old address.
      if (path === file(marker)) continue;
      assert(!text.includes(marker), `${label} ${path} contains unpublished or stale ${marker}`);
    }
  }
  const page = await browser.newPage({ javaScriptEnabled: false });
  const result = await markup(page, {
    pages: urls.map(path => [path, read(root, path)]),
    moved: redirects.map(([path]) => [path, read(root, path)]),
    feed: read(root, '/feed.xml'), maps: read(root, '/sitemap-index.xml'), urls: read(root, '/sitemap-0.xml'),
  });
  await page.close();
  assert.deepEqual(result.urls, urls.map(path => origin + path).sort(), `${label} sitemap`);
  assert.deepEqual(result.maps, [origin + '/sitemap-0.xml'], `${label} sitemap index`);
  assert.deepEqual(result.feed.map(item => item.links), paths.map(path => [origin + path]), `${label} RSS`);
  const sentence = 'The reeds stood still until a kingfisher crossed the bend.';
  assert(JSON.stringify(result.feed[0].body).includes(sentence), `${label} /feed.xml sentence`);
  for (const [i, [from, to]] of redirects.entries()) {
    assert.deepEqual(result.moved[i], { path: from, refresh: ['0;url=' + to], robots: ['noindex'],
      canonical: [origin + to], links: [to] }, `${label} redirect ${from}`);
    assert(paths.includes(to), `${label} ${from} leads to a missing page`);
  }
  for (const [i, item] of result.feed.entries()) {
    assert.deepEqual(item.guid, item.links);
    assert.deepEqual(item.titles, [live[i].title]);
    assert(JSON.stringify(item.body).includes(live[i].term));
  }
  for (const doc of result.pages) {
    const post = live.find(p => p.path === doc.path);
    const title = post?.title ?? (doc.path === water ? 'Water notes' : 'Field journal');
    assert.equal(doc.lang, 'en');
    assert.equal(doc.title, title + ' · Alder & Reed');
    assert.deepEqual(doc.canonical, [origin + doc.path]);
    assert.deepEqual(doc.headings, [title]);
    assert.equal(doc.articles, post ? 1 : 0);
    if (post === live[0]) assert(JSON.stringify(doc.body).includes(sentence), `${label} ${doc.path} sentence`);
    assert.equal(doc.scripts, 0, `${label} ${doc.path} has a script`);
    assert.deepEqual(doc.code, post === live[0] ? [['js', sample]] : [], `${label} ${doc.path} code`);
    const card = cards[post?.title];
    for (const [name, , head] of doc.meta) {
      assert(head, `${label} ${doc.path} ${name} is not in the head`);
      assert.equal(doc.meta.filter(([other]) => other === name).length, 1, `${label} ${doc.path} repeats ${name}`);
    }
    doc.meta = Object.fromEntries(doc.meta);
    const image = doc.meta['og:image'];
    // The phase `card` replaces the image of the marsh article.
    const [width, height] = post !== live[0] || ['initial', 'rename'].includes(phase) ? ['1200', '630'] : ['600', '315'];
    assert.deepEqual(doc.meta, post ? {
      description: doc.meta.description, 'og:title': post.title, 'og:description': doc.meta.description,
      'og:site_name': 'Alder & Reed', 'og:type': 'article', 'og:url': origin + post.path,
      ...(card && { 'og:image': image, 'og:image:alt': card[1], 'og:image:type': 'image/png', 'og:image:width': width, 'og:image:height': height }),
    } : {}, `${label} ${doc.path} metadata`);
    if (card) {
      assert(images.some(path => origin + path === image && same(path, card[0])), `${label} ${doc.path} card`);
      if (post === live[0]) result.card = image;
      assert.deepEqual(doc.images, [[image.slice(origin.length), card[1], width, height]], `${label} ${doc.path} picture`);
      doc.images[0][0] = card[0];
      // Each side gives the image its own name. Its bytes are the same.
      doc.meta['og:image'] = card[0];
    } else assert.deepEqual(doc.images, [], `${label} ${doc.path} picture`);
    if (post) {
      assert(doc.meta.description.length > 0);
      assert(JSON.stringify(doc.body).includes(post.term));
    } else assert.deepEqual(doc.list, live.filter(p => doc.path !== water || p.wet).map(p => p.path));
    for (const href of doc.links) assert([...urls, '/feed.xml'].includes(href), `${label} broken link ${href}`);
  }
  const index = JSON.parse(read(root, '/search.json'));
  const entries = side === 'Astro' ? index : index.pages;
  assert.deepEqual(entries.map(p => [p.path, p.title]), live.map(p => [p.path, p.title]), `${label} index`);
  for (const post of posts) {
    const hits = entries.filter(entry => {
      const body = entry.body ?? entry.sections.map(s => s.text).join(' ');
      return body.includes(post.term);
    });
    assert.deepEqual(hits.map(p => p.path), post.live ? [post.path] : [], `${label} search ${post.term}`);
  }
  return result;
}

// Serve the files of one build as the live site.
const serve = (page, root) => page.route('**/*', route => {
  const { origin: host, pathname } = new URL(route.request().url());
  if (host !== origin) return route.abort();
  const type = { '.css': 'text/css', '.png': 'image/png' }[extname(pathname)] ?? 'text/html';
  return route.fulfill({ contentType: type, body: bytes(root, file(pathname)) });
});

// A reader must see a comment, a keyword and a string in their own colours.
export async function colours(browser, root, path, label) {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await serve(page, root);
  await page.goto(origin + path);
  const seen = await page.locator('pre').evaluate(pre => {
    const walk = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT), found = { plain: getComputedStyle(pre).color };
    while (walk.nextNode()) {
      const { textContent: text, parentElement } = walk.currentNode;
      for (const [name, start] of [['comment', '// Count'], ['keyword', 'const'], ['string', "'<script>"]]) {
        if (text.trimStart().startsWith(start)) found[name] ??= getComputedStyle(parentElement).color;
      }
    }
    return found;
  });
  await page.close();
  assert.deepEqual(seen, { plain: 'rgb(225, 228, 232)', comment: 'rgb(157, 167, 177)', keyword: 'rgb(249, 117, 131)', string: 'rgb(158, 203, 255)' },
    `${label} code colours`);
}

export async function exercise(browser, root, capture) {
  for (const width of [320, 1024]) {
    const page = await browser.newPage({ viewport: { width, height: 580 }, javaScriptEnabled: false });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (['warning', 'error'].includes(msg.type())) errors.push(msg.text()); });
    await serve(page, root);
    await page.goto(origin + '/');
    assert.equal(await page.title(), 'Field journal · Alder & Reed');
    assert.equal(await page.locator('li').count(), 3);
    if (capture) await page.screenshot({ path: join(capture, `After-journal-${width}.png`), fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator('footer').scrollIntoViewIfNeeded();
    assert(await page.evaluate(() => scrollY > 0));
    await page.locator('header').scrollIntoViewIfNeeded();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').innerText(), 'Rushes & ripples');
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + '/posts/marsh/rushes/');
    assert.equal(await page.locator('article strong').innerText(), 'kingfisher');
    assert.equal(await page.locator('pre').innerText(), sample);
    if (capture) await page.screenshot({ path: join(capture, `After-journal-article-${width}.png`), fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.locator('article a').click();
    await page.waitForURL(origin + water);
    assert.equal(await page.locator('li').count(), 2);
    // An old address still opens the article, also without scripts.
    await page.goto(origin + '/posts/marsh/reeds/', { waitUntil: 'commit' });
    await page.waitForURL(origin + '/posts/marsh/rushes/');
    assert.equal(await page.locator('h1').innerText(), 'Rushes & ripples');
    assert.deepEqual(errors, []);
    await page.close();
  }
}
