import assert from 'node:assert/strict';

// Read what Chrome gives to assistive technology: role, name, heading level and content.
// The two highlighters split code in different places, so join text that touches.
const keep = ['banner', 'main', 'contentinfo', 'navigation', 'region', 'heading', 'link', 'image', 'article', 'list', 'listitem',
  'paragraph', 'time', 'strong', 'emphasis', 'code', 'button', 'textbox'];
// `states` adds live regions, groups, descriptions, and the values and states of controls.
const live = ['alert', 'status', 'group'], shown = ['invalid', 'busy', 'disabled'];
export async function tree(page, states = false) {
  const session = await page.context().newCDPSession(page);
  const { nodes } = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  const byId = new Map(nodes.map(node => [node.nodeId, node]));
  const walk = (node, into) => {
    const role = node.role?.value, name = node.name?.value ?? '';
    if (!node.ignored && role === 'StaticText') {
      if (typeof into.at(-1) === 'string') into.push(into.pop() + name);
      else into.push(name);
      return;
    }
    let inner = into;
    if (!node.ignored && (keep.includes(role) || states && live.includes(role))) {
      const level = node.properties?.find(item => item.name === 'level')?.value.value;
      inner = [];
      into.push({ role, name, ...(role === 'heading' ? { level } : {}), ...(states ? state(node) : {}), inner });
    }
    for (const id of node.childIds ?? []) if (byId.has(id)) walk(byId.get(id), inner);
  };
  const found = [];
  walk(nodes[0], found);
  return found;
}
function state(node) {
  const found = {};
  if (node.description?.value) found.description = node.description.value;
  if (node.role.value === 'textbox') found.value = node.value?.value ?? '';
  for (const { name, value } of node.properties ?? []) {
    if (shown.includes(name) && ![false, 'false', undefined].includes(value.value)) found[name] = value.value;
  }
  return found;
}
export const flat = nodes => nodes.flatMap(node => typeof node === 'string' ? [] : [node, ...flat(node.inner)]);
export const words = nodes => nodes.map(node => typeof node === 'string' ? node : words(node.inner)).join('');

// WCAG 2.2 contrast of each visible text, and of each focus ring that the keyboard shows.
const colours = () => {
  const channels = text => {
    if (!/^rgba?\(/.test(text)) throw Error('This check cannot read the colour ' + text);
    return text.match(/[\d.]+/g).map(Number);
  };
  const light = ([r, g, b]) => [r, g, b].map(value => value / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
  const background = element => {
    let found;
    for (let at = element; at; at = at.parentElement) {
      const style = getComputedStyle(at), colour = channels(style.backgroundColor);
      if (style.opacity !== '1') throw Error('This check cannot mix opacity');
      if (found || colour[3] === 0) continue;
      if (colour[3] !== undefined) throw Error('This check cannot mix a transparent background');
      found = colour;
    }
    return found ?? [255, 255, 255];
  };
  // A transparent colour shows the background through it.
  const ratio = (text, below) => {
    const [r, g, b, alpha = 1] = channels(text);
    const shown = [r, g, b].map((value, i) => value * alpha + below[i] * (1 - alpha));
    const [high, low] = [light(shown), light(below)].sort((a, b) => b - a);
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
      // WCAG does not ask for contrast in a disabled control or its label.
      const control = element.closest('button, label');
      if ((control?.control ?? control)?.matches(':disabled')) continue;
      const style = getComputedStyle(element), size = parseFloat(style.fontSize);
      const needed = size >= 24 || (size >= 14 * 96 / 72 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      const value = ratio(style.color, background(element));
      count++;
      lowest = Math.min(lowest, value);
      if (value < needed) low.push(`${text.slice(0, 30)} ${value.toFixed(2)}`);
    }
    return { low, lowest: Number(lowest.toFixed(2)), count };
  }, colours.toString());
}

// Press Tab until the first stop comes again. A new page must start at its first stop.
// After Back, Chrome can start in the middle, so only then begin the list at the top.
export async function keyboard(page, label, restored) {
  const stops = [];
  await page.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); });
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const look = () => page.evaluate(source => {
      const { background, ratio } = eval(`(${source})`)();
      const element = document.activeElement;
      if (element === document.body) return null;
      const place = Array.from(document.all).indexOf(element);
      const style = getComputedStyle(element), box = element.getBoundingClientRect();
      const contrast = ratio(style.outlineColor, background(element.parentElement));
      return {
        place, name: element.textContent.trim().slice(0, 30), tag: element.localName,
        ring: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 && contrast >= 3,
        contrast: contrast.toFixed(2), area: box.width > 0 && box.height > 0,
        seen: element.checkVisibility({ visibilityProperty: true }) && style.opacity === '1' && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth,
      };
    }, colours.toString());
    let stop = await look();
    // After the last stop the focus goes through the browser window, which takes some time.
    for (let wait = 0; !stop && wait < 10; wait++) {
      await page.waitForTimeout(30);
      stop = await look();
    }
    if (!stop) continue;
    if (stops.some(({ place }) => place === stop.place)) {
      assert.equal(stop.place, stops[0].place, `${label} Tab does not leave ${stop.name}: ${[...stops, stop].map(({ place }) => place)}`);
      const first = restored ? stops.reduce((low, { place }, i) => place < stops[low].place ? i : low, 0) : 0;
      const order = [...stops.slice(first), ...stops.slice(0, first)];
      order.forEach(({ place }, i) => assert(i === 0 || place > order[i - 1].place, label + ' Tab does not follow the page'));
      return order;
    }
    stops.push(stop);
  }
  return assert.fail(label + ' focus never came back to the first stop');
}

// Go to the code block with Tab and read to the end of its longest line with the arrow key.
async function scrollCode(page, label) {
  const at = () => page.evaluate(() => {
    const pre = document.querySelector('pre');
    return {
      focused: document.activeElement === pre, left: pre.scrollLeft, page: scrollX, narrow: innerWidth === 320,
      hidden: pre.scrollWidth - pre.clientWidth, rest: pre.scrollWidth - pre.clientWidth - pre.scrollLeft,
    };
  });
  for (let i = 0; i < 30 && !(await at()).focused; i++) await page.keyboard.press('Tab');
  const start = await at();
  assert(start.focused && start.left === 0, label + ' code block has no focus');
  // The sample has lines that are longer than a narrow page.
  assert(start.hidden > 1 || !start.narrow, label + ' code does not overflow');
  for (let i = 0; i < 60 && (await at()).rest > 1; i++) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(30);
  }
  const end = await at();
  assert(end.rest <= 1 && end.page === 0 && (end.left > 0 || start.hidden <= 1), `${label} code does not scroll ${JSON.stringify(end)}`);
  return start.hidden > 1;
}

// One page at one width. Returns what the two builds must share. `expected` counts its pictures and code blocks.
export async function audit(page, label, { restored, pictures, code }) {
  const facts = await page.evaluate(() => ({
    lang: document.documentElement.lang, title: document.title,
    wide: document.documentElement.scrollWidth > innerWidth,
    images: Array.from(document.images, image => {
      // Go to the picture as a reader does. Its centre must then be on top, in the window.
      image.scrollIntoView({ block: 'center', behavior: 'instant' });
      const box = image.getBoundingClientRect();
      const shown = image.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && box.width > 0 && box.height > 0 &&
        document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === image;
      scrollTo({ top: 0, behavior: 'instant' });
      return [image.getAttribute('alt'), image.complete && image.naturalWidth > 0, shown, box.left >= 0 && box.right <= innerWidth];
    }),
    pinned: /user-scalable\s*=\s*no|maximum-scale/.test(document.querySelector('meta[name=viewport]')?.content ?? ''),
  }));
  assert.equal(facts.lang, 'en', label);
  assert(facts.title.endsWith(' · Alder & Reed'), label);
  assert.equal(facts.wide, false, label + ' scrolls sideways');
  assert.equal(facts.pinned, false, label + ' stops zoom');
  assert.equal(facts.images.length, pictures, label + ' pictures');
  for (const [alt, loaded, shown, fits] of facts.images) {
    assert(alt, label + ' picture has no text');
    assert(loaded && fits, `${label} picture "${alt}"`);
    assert(shown, `${label} picture is not visible`);
  }

  const nodes = await tree(page), all = flat(nodes), named = role => all.filter(node => node.role === role);
  for (const landmark of ['banner', 'main', 'contentinfo']) assert.equal(named(landmark).length, 1, `${label} ${landmark}`);
  assert.equal(named('image').length, pictures, label + ' picture is hidden from a screen reader');
  const levels = named('heading').map(({ level }) => level);
  assert.equal(levels[0], 1, label + ' first heading');
  assert.equal(levels.filter(level => level === 1).length, 1, label + ' h1');
  levels.forEach((level, i) => assert(i === 0 || level <= levels[i - 1] + 1, `${label} skips a heading level: ${levels}`));
  for (const { role, name } of all) {
    if (['link', 'image', 'heading', 'button', 'textbox'].includes(role)) assert(name.trim(), `${label} ${role} has no name`);
  }
  // Everything that a person can see in the page must also reach a screen reader. Spaces do not count,
  // because blocks have none between them in the tree.
  const squeeze = text => text.replace(/\s+/g, '');
  assert.equal(squeeze(words(named('main')[0].inner)), squeeze(await page.locator('main').innerText()), label + ' hides text');

  const text = await contrast(page);
  assert(text.count > 5, label + ' has no text');
  assert.deepEqual(text.low, [], label + ' contrast');
  const stops = await keyboard(page, label, restored);
  for (const stop of stops) {
    assert(stop.ring && stop.area && stop.seen, `${label} focus ${JSON.stringify(stop)}`);
  }
  // A reader without a mouse must reach each link, and a code block that scrolls.
  const links = await page.locator('a[href]').count();
  assert.equal(stops.filter(stop => stop.tag === 'a').length, links, label + ' links');
  // Chrome adds a Tab stop to a block that scrolls. Safari does not, so the page must ask for one.
  assert.equal(await page.locator('pre[tabindex="0"]').count(), code, label + ' code block needs a mouse');
  assert.equal(stops.filter(stop => stop.tag === 'pre').length, code, label + ' code blocks');
  const scrolls = code ? await scrollCode(page, label) : false;
  return { title: facts.title, nodes, lowest: text.lowest, stops: stops.map(({ tag, name }) => [tag, name]), scrolls };
}
