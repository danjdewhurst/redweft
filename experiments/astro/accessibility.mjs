import assert from 'node:assert/strict';

// Read what Chrome gives to assistive technology. Keep the order of the page.
async function tree(page) {
  const session = await page.context().newCDPSession(page);
  const { nodes } = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  const byId = new Map(nodes.map(node => [node.nodeId, node])), found = [];
  const keep = ['banner', 'main', 'contentinfo', 'navigation', 'region', 'heading', 'link', 'image', 'article', 'list', 'listitem', 'button', 'textbox'];
  (function walk(node) {
    const role = node.role?.value;
    if (!node.ignored && keep.includes(role)) {
      const level = node.properties?.find(item => item.name === 'level')?.value.value;
      found.push([role, node.name?.value ?? '', ...(role === 'heading' ? [level] : [])]);
    }
    for (const id of node.childIds ?? []) if (byId.has(id)) walk(byId.get(id));
  })(nodes[0]);
  return found;
}

// WCAG 2.2 contrast of each visible text, and of each focus ring that the keyboard shows.
const colours = () => {
  const channels = text => text.match(/[\d.]+/g).map(Number);
  const light = ([r, g, b]) => [r, g, b].map(value => value / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
  const background = element => {
    for (let at = element; at; at = at.parentElement) {
      const colour = channels(getComputedStyle(at).backgroundColor);
      if (colour[3] === 0) continue;
      if (colour[3] !== undefined) throw Error('This check cannot mix a transparent background');
      return colour;
    }
    return [255, 255, 255];
  };
  const ratio = (one, two) => {
    const [high, low] = [light(channels(one)), light(two)].sort((a, b) => b - a);
    return (high + .05) / (low + .05);
  };
  return { background, ratio };
};

export async function contrast(page) {
  return page.evaluate(source => {
    const { background, ratio } = eval(`(${source})`)();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), low = [];
    let lowest = 21, count = 0;
    while (walk.nextNode()) {
      const text = walk.currentNode.textContent.trim(), element = walk.currentNode.parentElement;
      if (!text || !element.checkVisibility()) continue;
      const style = getComputedStyle(element), size = parseFloat(style.fontSize);
      const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      const value = ratio(style.color, background(element));
      count++;
      lowest = Math.min(lowest, value);
      if (value < needed) low.push(`${text.slice(0, 30)} ${value.toFixed(2)}`);
    }
    return { low, lowest: Number(lowest.toFixed(2)), count };
  }, colours.toString());
}

// Press Tab until a stop comes again. After Back, Chrome can start in the middle of the page.
export async function keyboard(page) {
  const stops = [];
  await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(source => {
      const { background, ratio } = eval(`(${source})`)();
      const element = document.activeElement;
      if (element === document.body) return null;
      const place = Array.from(document.all).indexOf(element);
      const style = getComputedStyle(element), box = element.getBoundingClientRect();
      return {
        place, name: element.textContent.trim().slice(0, 30), tag: element.localName,
        ring: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2,
        ringContrast: Number(ratio(style.outlineColor, background(element.parentElement)).toFixed(2)),
        seen: box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth,
      };
    }, colours.toString());
    if (!stop) continue;
    if (stops.some(({ place }) => place === stop.place)) {
      const first = stops.reduce((low, { place }, i) => place < stops[low].place ? i : low, 0);
      const order = [...stops.slice(first), ...stops.slice(0, first)];
      order.forEach(({ place }, i) => assert(i === 0 || place > order[i - 1].place, 'Tab does not follow the page'));
      return order;
    }
    stops.push(stop);
  }
  return assert.fail('The focus never came back to the first stop');
}

// One page at one width. Returns what the two builds must share.
export async function audit(page, label) {
  const facts = await page.evaluate(() => ({
    lang: document.documentElement.lang, title: document.title,
    wide: document.documentElement.scrollWidth > innerWidth,
    images: Array.from(document.images, image => [image.alt, image.complete && image.naturalWidth > 0, image.getBoundingClientRect().right <= innerWidth]),
    pinned: /user-scalable\s*=\s*no|maximum-scale/.test(document.querySelector('meta[name=viewport]')?.content ?? ''),
  }));
  assert.equal(facts.lang, 'en', label);
  assert(facts.title.endsWith(' · Alder & Reed'), label);
  assert.equal(facts.wide, false, label + ' scrolls sideways');
  assert.equal(facts.pinned, false, label + ' stops zoom');
  for (const [alt, loaded, fits] of facts.images) assert(alt && loaded && fits, `${label} image "${alt}"`);

  const nodes = await tree(page);
  for (const landmark of ['banner', 'main', 'contentinfo']) {
    assert.equal(nodes.filter(([role]) => role === landmark).length, 1, `${label} ${landmark}`);
  }
  const levels = nodes.filter(([role]) => role === 'heading').map(([, , level]) => level);
  assert.equal(levels[0], 1, label + ' first heading');
  assert.equal(levels.filter(level => level === 1).length, 1, label + ' h1');
  levels.forEach((level, i) => assert(i === 0 || level <= levels[i - 1] + 1, `${label} skips a heading level: ${levels}`));
  for (const [role, name] of nodes) {
    if (['link', 'image', 'heading', 'button', 'textbox'].includes(role)) assert(name.trim(), `${label} ${role} has no name`);
  }

  const text = await contrast(page);
  assert(text.count > 5, label + ' has no text');
  assert.deepEqual(text.low, [], label + ' contrast');
  const stops = await keyboard(page);
  for (const stop of stops) {
    assert(stop.ring && stop.ringContrast >= 3 && stop.seen, `${label} focus ${JSON.stringify(stop)}`);
  }
  // A reader without a mouse must reach each link, and a code block that scrolls.
  const links = await page.locator('a[href]').count();
  assert.equal(stops.filter(stop => stop.tag === 'a').length, links, label + ' links');
  // Chrome adds a Tab stop to a block that scrolls. Safari does not, so the page must ask for one.
  assert(await page.locator('pre').evaluateAll(all => all.every(pre => pre.tabIndex === 0 && pre.hasAttribute('tabindex'))), label + ' code block needs a mouse');
  return { title: facts.title, nodes, lowest: text.lowest, stops: stops.map(({ tag, name }) => [tag, name]) };
}
