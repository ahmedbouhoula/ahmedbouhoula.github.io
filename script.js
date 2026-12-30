const WALL = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5];
const LAYERS = 18;
const SPACING = 0.42;
const SETTLE_LINE = 0.77;
const EMAIL_LENGTH = 31;
const LETTER = /[\p{L}\p{N}]/u;

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement;
const looks = document.querySelector('.looks');
const themeButton = document.querySelector('.theme');
const colorButtons = document.querySelectorAll('.color');
const ring = document.querySelector('.ring');
const canvas = document.getElementById('grid');
const ctx = canvas.getContext('2d');
const blocks = [...document.querySelectorAll('.block')].map(el => (
  { el, isName: el.matches('.name'), scale: 1, opacity: 1, push: 0, clarity: 0, target: 0, holdUntil: 0 }
));
const nameBlock = blocks[0];
const authorNames = [...document.querySelectorAll('b')].map(el => (
  { el, isName: true, opacity: 1, clarity: 1, target: 1, holdUntil: 0 }
));

let ink, width, height, pageHeight, pixelRatio;
let vanishX, vanishY, wallX, cell, fade;
let panX = 0, panY = 0, pointerX = 0, pointerY = 0;
let pageScroll = scrollY, midScroll = scrollY, softScroll = scrollY;
let started = performance.now(), lastFrame = started, lastFlicker = 0;
let drift = 0, signals = [], glide = null;

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const easeOut = k => 1 - (1 - k) ** 4;
const dock = distance => distance * distance / (distance + 0.03);
const layerScale = depth => 1 / (1 + SPACING * depth);
const layerOpacity = depth => clamp((depth + 1.1) / 0.9) * clamp((LAYERS - depth) / 6);
const scrolled = () => canvas.getBoundingClientRect().top - root.getBoundingClientRect().top;
const randomBit = () => Math.random() < 0.5 ? 0 : 1;

function glideEase(k) {
  const runUp = 0.14;
  const speed = 1 / (runUp / 2 + (1 - runUp) / 3);
  return k < runUp
    ? speed * k * k / (2 * runUp)
    : 1 - speed * (1 - runUp) / 3 * ((1 - k) / (1 - runUp)) ** 3;
}

function measure() {
  pixelRatio = Math.min(devicePixelRatio, 2);
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  ctx.scale(pixelRatio, pixelRatio);

  for (const { el } of blocks) el.style.transform = 'none';
  pageHeight = root.scrollHeight;
  const page = root.getBoundingClientRect();
  for (const block of blocks) {
    const box = block.el.getBoundingClientRect();
    const bullet = parseFloat(getComputedStyle(block.el, '::before').top) + 2.5;
    block.x = box.left - page.left;
    block.y = box.top - page.top;
    block.height = box.height;
    block.slack = parseFloat(getComputedStyle(block.el).paddingBottom) / 2;
    block.anchorY = block.y + bullet;
  }

  const wide = width > 900;
  const far = 0.2 * layerScale(LAYERS - 2);
  wallX = nameBlock.x;
  vanishX = (width + 14 - far * wallX) / (1 - far);
  vanishY = height * (wide ? 0.46 : 0.36);
  cell = (vanishX - wallX) / 2.5;

  fade = ctx.createLinearGradient(0, 0, width, 0);
  if (wide) {
    const textEnd = Math.min(0.82, (wallX + 868) / width);
    fade.addColorStop(0, 'rgb(0 0 0 / .29)');
    fade.addColorStop(Math.min(0.3, (wallX + 40) / width), 'rgb(0 0 0 / .62)');
    fade.addColorStop(textEnd * 0.86, 'rgb(0 0 0 / .64)');
    fade.addColorStop(textEnd + 0.1, 'rgb(0 0 0 / 0)');
  } else {
    fade.addColorStop(0, 'rgb(0 0 0 / .66)');
    fade.addColorStop(1, 'rgb(0 0 0 / .64)');
  }
}

function exitLine(block) {
  return Math.min(height * 0.1, block.y + block.height);
}

// Browsers report whole-pixel scroll positions, so motion in depth follows a smoothed one.
function followScroll(dt) {
  const k = 1 - Math.exp(-dt / 0.045);
  pageScroll = scrolled();
  midScroll += (pageScroll - midScroll) * k;
  softScroll += (midScroll - softScroll) * k;
  if (Math.abs(pageScroll - softScroll) + Math.abs(pageScroll - midScroll) < 0.03) {
    midScroll = softScroll = pageScroll;
  }
}

function placeBlocks(now) {
  const centerX = vanishX + panX, centerY = vanishY + panY;
  let above = null;

  blocks.forEach((block, i) => {
    const y = block.y - softScroll;
    const toSettle = y / height - SETTLE_LINE;
    const pastExit = (exitLine(block) - y - block.height) / height;
    let scale = 1, opacity = 1, clarity = 1;

    block.arriving = toSettle > 0;
    block.leaving = !block.arriving && pastExit > 0;
    if (block.arriving) {
      scale = 1 / (1 + 1.5 * dock(toSettle));
      opacity = clamp(1.12 - toSettle * 5.6);
      clarity = clamp(1 - toSettle / 0.06);
    } else if (block.leaving) {
      scale = 1 + 1.6 * dock(Math.min(pastExit, 0.15));
      opacity = clamp(1 - pastExit * 7);
    }
    block.el.classList.toggle('far', block.arriving);

    const entrance = easeOut(clamp((now - started - 120 - i * 110) / 1300));
    block.target = entrance < 0.85 || now < block.holdUntil ? 0 : clarity;
    scale *= 0.04 + 0.96 * entrance;
    opacity *= clamp((entrance - 0.4) * 1.9);
    if (Math.abs(scale - 1) < 0.00005) scale = 1;

    const top = centerY + (y - centerY) * scale;
    const push = scale < 1 && above ? Math.max(0, above.end - top) * clamp(above.opacity * 3) : 0;
    block.end = top + push + (block.height - block.slack) * scale;
    above = block;

    const shiftX = (centerX - block.x) * (1 - scale);
    const shiftY = (centerY - y) * (1 - scale) + push;
    block.el.style.transform = scale === 1 ? '' : `translate(${shiftX.toFixed(2)}px, ${shiftY.toFixed(2)}px) scale(${scale.toFixed(4)})`;
    block.el.style.opacity = opacity.toFixed(3);
    block.el.style.pointerEvents = opacity < 0.05 ? 'none' : '';
    Object.assign(block, { scale, opacity, push });
  });
}

function draw(now) {
  const centerX = vanishX + panX, centerY = vanishY + panY;
  const grow = still ? 1 : easeOut(clamp((now - started) / 1500));
  const columns = WALL.map(v => vanishX + v * cell);
  const rows = WALL.map(v => vanishY + v * cell);
  const offset = (drift % 1 + 1) % 1;
  const nodes = blocks
    .map(block => ({ block, x: block.x, y: block.anchorY - softScroll + (block.push + softScroll - pageScroll) / block.scale }))
    .filter(({ y }) => y > -height * 1.2 && y < height * 2.6);
  const project = (x, y, scale) => [centerX + (x - centerX) * scale, centerY + (y - centerY) * scale];

  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineWidth = Math.max(1 / pixelRatio, 0.55);

  for (let layer = LAYERS; layer >= 0; layer--) {
    const depth = layer - offset - 0.4;
    const scale = grow * layerScale(depth);
    const opacity = layerOpacity(depth) * grow;
    const size = clamp(5.2 * scale, 1.1, 5);
    const dot = (x, y) => {
      [x, y] = project(x, y, scale);
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
    };

    ctx.globalAlpha = 0.34 * opacity;
    ctx.beginPath();
    for (const column of columns) {
      const [x] = project(column, 0, scale);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (const row of rows) {
      const [x, y] = project(columns[0], row, scale);
      ctx.moveTo(x, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    ctx.globalAlpha = 0.95 * opacity;
    for (const column of columns) {
      dot(column, rows[0]);
      dot(column, rows[5]);
    }
    for (const row of rows.slice(1, 5)) dot(columns[5], row);
    for (const { x, y, block } of nodes) {
      if (scale < block.scale) dot(x, y);
    }
  }

  const rail = (x, y, scale) => {
    ctx.moveTo(...project(x, y, scale));
    ctx.lineTo(...project(x, y, layerScale(LAYERS) * grow));
  };
  ctx.globalAlpha = 0.47;
  ctx.beginPath();
  for (const column of columns) {
    rail(column, rows[0], 1.6 * grow);
    rail(column, rows[5], 1.6 * grow);
  }
  for (const row of rows.slice(1, 5)) rail(columns[5], row, 1.6 * grow);
  ctx.stroke();
  ctx.globalAlpha = 0.67;
  ctx.beginPath();
  for (const { x, y, block } of nodes) rail(x, y, block.scale);
  ctx.stroke();

  for (const signal of signals) {
    const node = nodes.find(({ block }) => block === signal.block);
    if (!node) continue;
    const scale = layerScale(signal.depth);
    const [x, y] = project(node.x, node.y, scale);
    const size = clamp(7 * scale, 2, 7);
    ctx.globalAlpha = layerOpacity(signal.depth);
    ctx.lineWidth = clamp(2.6 * scale, 1, 2.6);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(...project(node.x, node.y, layerScale(signal.depth + 1.2)));
    ctx.stroke();
    ctx.fillRect(x - size / 2, y - size / 2, size, size);
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';

  const [edgeX] = project(wallX, 0, grow);
  ctx.globalAlpha = 0.65 * grow;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(edgeX, 0);
  ctx.lineTo(edgeX, height);
  ctx.stroke();
}

function createBits() {
  const span = document.createElement('span');
  span.className = 'bits';
  return span;
}

function createVeil(item) {
  const el = item.el.cloneNode(true);
  el.classList.remove('block');
  el.classList.add('veil');
  el.setAttribute('aria-hidden', 'true');
  el.inert = true;
  el.querySelector('.looks')?.remove();

  const nodes = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (walker.currentNode.data.trim()) nodes.push(walker.currentNode);
  }
  const texts = [];
  let length = 0;
  for (const node of nodes) {
    const span = createBits();
    node.replaceWith(span);
    texts.push({ span, chars: [...node.data], start: length });
    length += node.data.length;
  }
  for (const text of texts) {
    text.revealAt = text.chars.map((_, i) => 0.25 + 0.5 * (text.start + i) / length + 0.25 * Math.random());
    text.bits = text.chars.map(char => LETTER.test(char) ? randomBit() : char);
  }

  const image = el.querySelector('.address');
  const imageBits = createBits();
  image?.after(imageBits);
  item.veil = { el, texts, image, imageBits, shown: false, clarity: -1 };
}

function updateVeil(item) {
  const { veil, clarity } = item;
  veil.shown = clarity < 1;
  item.el.classList.toggle('veiled', veil.shown);
  if (!veil.shown) {
    veil.el.remove();
    return;
  }

  const flipChance = veil.clarity === clarity ? 0.12 : 1;
  veil.clarity = clarity;
  for (const { span, chars, revealAt, bits } of veil.texts) {
    span.dataset.text = chars.map((char, i) => {
      if (clarity >= revealAt[i]) return char;
      if (LETTER.test(char) && Math.random() < flipChance) bits[i] = randomBit();
      return bits[i];
    }).join('');
  }

  const revealed = clamp((clarity - 0.25) / 0.75);
  veil.el.style.setProperty('--clarity', revealed);
  if (veil.image) {
    const count = Math.round(revealed * EMAIL_LENGTH);
    veil.image.style.clipPath = `inset(0 ${100 - count / EMAIL_LENGTH * 100}% 0 0)`;
    veil.imageBits.dataset.text = ' '.repeat(count) + Array.from({ length: EMAIL_LENGTH - count }, randomBit).join('');
  }
  if (!veil.el.isConnected) item.el.append(veil.el);
}

function sendSignal(block) {
  signals.push({ block, depth: LAYERS - 1, speed: 4 + Math.random() * 3 });
}

function moveSignals(now, dt) {
  signals = signals.filter(signal => {
    signal.depth -= dt * signal.speed;
    const { el, scale } = signal.block;
    if (layerScale(signal.depth) < scale) return true;
    if (el.matches('li, .contact, .name')) {
      el.classList.add('hit');
      setTimeout(() => el.classList.remove('hit'), 350);
    }
    return false;
  });

  if (now - started > 2600 && Math.random() < dt * 0.2) {
    const free = blocks.filter(block => block.scale === 1
      && block.anchorY > pageScroll && block.anchorY < pageScroll + height
      && !signals.some(signal => signal.block === block));
    if (free.length) sendSignal(free[Math.floor(Math.random() * free.length)]);
  }
}

function decode(now, dt) {
  const introDone = now - started > 2700;
  const flicker = now - lastFlicker > (introDone ? 40 : 55);
  if (flicker) lastFlicker = now;

  for (const name of authorNames) name.target = now < name.holdUntil ? 0 : 1;
  for (const item of [...blocks, ...authorNames]) {
    const revealTime = introDone && !item.isName ? 0.5 : 1.1;
    const hideTime = item.isName ? 0.22 : 0.14;
    item.clarity = item.clarity < item.target
      ? Math.min(item.target, item.clarity + dt / revealTime)
      : Math.max(item.target, item.clarity - dt / hideTime);
    const changed = item.clarity < 1 !== item.veil.shown;
    if (changed || flicker && item.veil.shown && item.opacity > 0.02) updateVeil(item);
  }
}

function tick(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;

  if (glide) {
    glide.start ??= now;
    const k = clamp((now - glide.start) / glide.duration);
    scrollTo({ top: glide.from + (glide.to - glide.from) * glideEase(k), behavior: 'instant' });
    if (k === 1) glide = null;
  }

  const previousScroll = softScroll;
  followScroll(dt);
  drift += dt * 0.2 + (softScroll - previousScroll) * 0.0024;
  panX += (pointerX - panX) * 0.05;
  panY += (pointerY - panY) * 0.05;

  moveSignals(now, dt);
  placeBlocks(now);
  decode(now, dt);
  draw(now);
  requestAnimationFrame(tick);
}

// Scrolls by the least amount that puts a block in place and fully in view.
function bringIntoView(block) {
  const maxScroll = pageHeight - innerHeight;
  const blockHeight = Math.min(block.height, innerHeight - 32);
  const inPlace = scroll => block.leaving
    ? block.y - scroll >= 16 && block.y + block.height - scroll >= exitLine(block)
    : block.y - scroll <= height * SETTLE_LINE && block.y + blockHeight - scroll <= innerHeight - 16;
  const step = block.leaving ? -1 : 1;

  let target = scrollY;
  while (!inPlace(target) && target + step >= 0 && target + step <= maxScroll) target += step;
  const distance = Math.abs(target - scrollY);
  if (distance > 0.5) glide = { from: scrollY, to: target, duration: 260 + Math.min(540, distance * 2.2) };
}

function replay(name) {
  name.holdUntil = performance.now() + 380;
  const { classList } = name.el;
  classList.remove('glitch');
  name.el.getBoundingClientRect();
  classList.toggle('glitch', root.dataset.color === 'black');
}

function makeNamesReplayable() {
  const button = document.createElement('span');
  button.className = 'replay';
  button.tabIndex = 0;
  button.setAttribute('role', 'button');
  const heading = document.querySelector('h1');
  button.append(...heading.childNodes);
  heading.append(button);

  button.addEventListener('click', () => {
    if (getSelection().isCollapsed) replay(nameBlock);
  });
  button.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) replay(nameBlock);
  });
  for (const name of authorNames) {
    name.el.addEventListener('click', () => {
      if (getSelection().isCollapsed) replay(name);
    });
  }
  for (const { el } of [nameBlock, ...authorNames]) {
    el.addEventListener('animationend', () => el.classList.remove('glitch'));
  }
}

function listen() {
  for (const block of blocks) {
    block.el.addEventListener('click', event => {
      const fromKeyboard = event.detail === 0;
      if (fromKeyboard || !getSelection().isCollapsed) return;
      const onControl = event.target.closest('a, button, .replay');
      if (!block.arriving && (!block.leaving || onControl)) return;
      event.preventDefault();
      event.stopPropagation();
      bringIntoView(block);
    }, true);
    block.el.addEventListener('focusin', event => {
      if (block.arriving && event.target.matches(':focus-visible')) bringIntoView(block);
    });
  }
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    addEventListener(type, () => { glide = null; }, { passive: true, capture: true });
  }
  addEventListener('pointermove', event => {
    pointerX = (event.clientX / innerWidth - 0.5) * -26;
    pointerY = (event.clientY / innerHeight - 0.5) * -26;
  });
}

function animate() {
  makeNamesReplayable();
  for (const item of [...blocks, ...authorNames]) {
    createVeil(item);
    updateVeil(item);
  }
  listen();
  new ResizeObserver(() => {
    measure();
    placeBlocks(lastFrame);
    draw(lastFrame);
  }).observe(canvas);
  requestAnimationFrame(now => {
    const skipIntro = scrollY > 50;
    started = skipIntro ? now - 9000 : now;
    if (!skipIntro) setTimeout(sendSignal, 2600, nameBlock);
    lastFrame = now;
    pageScroll = midScroll = softScroll = scrolled();
    tick(now);
  });
}

function drawStill() {
  pageScroll = softScroll = scrolled();
  draw();
}

for (const button of document.querySelectorAll('.bibtex')) {
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(button.dataset.bibtex);
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = 'BibTeX'; }, 1600);
  });
}

function setLook(dark, color) {
  root.classList.toggle('dark', dark);
  root.dataset.color = color;
  themeButton.ariaPressed = dark;
  for (const button of colorButtons) {
    const chosen = button.dataset.color === color;
    button.ariaPressed = chosen;
    if (chosen) ring.style.translate = `0 ${button.offsetTop}px`;
  }
  ink = getComputedStyle(document.body).color;
  draw(lastFrame);
}

function changeLook(dark, color) {
  for (const el of document.querySelectorAll('.glitch')) el.classList.remove('glitch');
  setLook(dark, color);
}

function recolor(color) {
  const oldPaper = getComputedStyle(root).getPropertyValue('--paper');
  changeLook(isDark(), color);
  if (still) return;

  root.animate([{ '--paper': oldPaper, offset: 0 }], 500);
  const now = performance.now();
  for (const block of blocks) {
    block.holdUntil = now + 200 + 400 * clamp((block.y - pageScroll) / height);
  }
}

function passMonth() {
  const crescent = 'translate(3.7px, -3.2px)';
  document.querySelector('.shadow').animate([
    { transform: crescent, easing: 'ease-in' },
    { transform: 'translate(12px, -10.4px)', easing: 'step-end', offset: 0.35 },
    { transform: 'translate(-12px, 10.4px)', easing: 'ease-out', offset: 0.4 },
    { transform: crescent },
  ], 1300);
}

const isDark = () => root.classList.contains('dark');
themeButton.addEventListener('click', () => {
  changeLook(!isDark(), root.dataset.color);
  if (!still) passMonth();
  localStorage.dark = isDark() ? 'on' : 'off';
});
for (const button of colorButtons) {
  button.addEventListener('click', () => {
    recolor(button.dataset.color);
    localStorage.color = button.dataset.color;
  });
}

let closing;
looks.addEventListener('pointerenter', () => {
  clearTimeout(closing);
  looks.classList.add('open');
});
looks.addEventListener('pointerleave', event => {
  closing = setTimeout(() => {
    looks.classList.remove('open');
    if (looks.contains(document.activeElement)) document.activeElement.blur();
  }, event.pointerType === 'mouse' ? 0 : 3000);
});
addEventListener('pointerdown', event => {
  if (!looks.contains(event.target)) looks.classList.remove('open');
});

measure();
setLook(isDark(), root.dataset.color);
if (still) {
  addEventListener('scroll', drawStill);
  new ResizeObserver(() => { measure(); drawStill(); }).observe(canvas);
} else {
  animate();
}
