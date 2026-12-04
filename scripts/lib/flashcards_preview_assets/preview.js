// Flashcard preview: topic menu, sections, deck navigation, flip, self-rating,
// past-paper viewer, circuit symbols and theme toggle.
const DATA = JSON.parse(document.getElementById('cards').textContent);
const SESS = { 'jan': 'January', 'may-jun': 'June', 'oct-nov': 'November' };
const $ = (s) => document.querySelector(s);
const ANIM_MS = 380;
let topicIdx = 0, section = 'all', deck = [], pos = 0, flipped = false, picked = null, doc = 'qp', busy = false;
const ratings = {};

// Standard circuit symbols, drawn on a 160 x 80 grid with the wire along y = 40.
const W = (x1, x2) => `<line x1="${x1}" y1="40" x2="${x2}" y2="40"/>`;
const ARROW = (x1, y1, x2, y2) => {
  const a = Math.atan2(y2 - y1, x2 - x1), h = 9;
  const p1 = [x2 - h * Math.cos(a - 0.45), y2 - h * Math.sin(a - 0.45)];
  const p2 = [x2 - h * Math.cos(a + 0.45), y2 - h * Math.sin(a + 0.45)];
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><polygon class="fill" points="${x2},${y2} ${p1} ${p2}"/>`;
};
const RES = '<rect x="52" y="30" width="56" height="20"/>';
const SYMBOLS = {
  cell: W(10, 72) + '<line x1="72" y1="18" x2="72" y2="62"/><line x1="86" y1="29" x2="86" y2="51" stroke-width="7"/>' + W(86, 150),
  battery: W(10, 50) + '<line x1="50" y1="18" x2="50" y2="62"/><line x1="62" y1="29" x2="62" y2="51" stroke-width="7"/>' +
    W(62, 98) + '<line x1="98" y1="18" x2="98" y2="62"/><line x1="110" y1="29" x2="110" y2="51" stroke-width="7"/>' + W(110, 150),
  switch: W(10, 55) + '<circle class="fill" cx="55" cy="40" r="3.5"/><line x1="55" y1="40" x2="102" y2="20"/>' +
    '<circle class="fill" cx="105" cy="40" r="3.5"/>' + W(105, 150),
  lamp: W(10, 62) + '<circle cx="80" cy="40" r="18"/><line x1="67.3" y1="27.3" x2="92.7" y2="52.7"/>' +
    '<line x1="92.7" y1="27.3" x2="67.3" y2="52.7"/>' + W(98, 150),
  resistor: W(10, 52) + RES + W(108, 150),
  variable_resistor: W(10, 52) + RES + W(108, 150) + ARROW(48, 64, 114, 16),
  ldr: W(10, 52) + RES + W(108, 150) + '<circle cx="80" cy="40" r="34"/>' + ARROW(28, 2, 56, 20) + ARROW(44, -4, 72, 14),
  thermistor: W(10, 52) + RES + W(108, 150) + '<polyline points="38,62 50,62 112,16"/>',
  diode: W(10, 66) + '<polygon points="66,24 66,56 94,40"/><line x1="94" y1="22" x2="94" y2="58"/>' + W(94, 150),
  led: W(10, 66) + '<polygon points="66,24 66,56 94,40"/><line x1="94" y1="22" x2="94" y2="58"/>' + W(94, 150) +
    ARROW(84, 18, 104, -2) + ARROW(96, 24, 116, 4),
  ammeter: W(10, 62) + '<circle cx="80" cy="40" r="18"/><text x="80" y="47" text-anchor="middle">A</text>' + W(98, 150),
  voltmeter: W(10, 62) + '<circle cx="80" cy="40" r="18"/><text x="80" y="47" text-anchor="middle">V</text>' + W(98, 150),
  fuse: W(10, 52) + '<rect x="52" y="32" width="56" height="16"/>' + W(52, 108) + W(108, 150),
  ac_supply: W(10, 58) + '<circle cx="80" cy="40" r="22"/><path d="M66 40 C 70 26, 76 26, 80 40 S 90 54, 94 40"/>' + W(102, 150),
};
function symbolSvg(key) {
  return `<svg class="sym" viewBox="0 -8 160 88" role="img" aria-label="circuit symbol">${SYMBOLS[key] || ''}</svg>`;
}

function esc(t) {
  return String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function paperName(p) { // '2022_may-jun_P1R' -> { year: '2022', text: 'June 2022 · Paper 1R' }
  const [y, s, c] = p.split('_');
  const m = c.match(/^P?(\d)P?(R?)/) || [];
  return { year: y, text: `${SESS[s] || s} ${y} · Paper ${m[1] || c}${m[2] || ''}` };
}
const topic = () => DATA.topics[topicIdx];

function build() {
  const t = topic();
  deck = section === 'paper' ? t.paper_cards : t.cards.filter((c) => section === 'all' || String(c.tier) === section);
  pos = 0;
  $('#topicname').textContent = `Topic ${t.number}: ${t.name}`;
  if (!deck.length) {
    $('#front').innerHTML = '<div class="q">No cards in this section yet.</div>';
    $('#back').innerHTML = ''; $('#papers').innerHTML = ''; $('#count').textContent = '0 cards';
    ['#prev', '#next', '#flipbtn'].forEach((s) => { $(s).disabled = true; });
    return;
  }
  $('#flipbtn').disabled = false;
  render();
  $('#mover').className = 'mover enter-stack';
}

function tagsFor(c) {
  if (c.kind === 'paper') {
    return `<span class="tag withpaper">With the paper</span><span class="tag">${c.marks} mark${c.marks === 1 ? '' : 's'}</span>`;
  }
  return `<span class="tag t${c.tier}">Tier ${c.tier}</span><span class="tag">Spec ${esc(c.spec_ref)}</span>` +
    `<span class="tag">${c.marks} mark${c.marks === 1 ? '' : 's'}</span>`;
}

function frontHtml(c) {
  if (c.kind === 'paper') {
    const q = c.questions[0];
    return `<div class="tags">${tagsFor(c)}</div><div class="q paperq"><span>${esc(paperName(q.paper).text)}</span>` +
      `${esc(c.front)}<small>This question needs its diagram, data or set-up. Answer it from the paper on the right, then reveal the mark scheme.</small></div>`;
  }
  const sym = c.symbol ? symbolSvg(c.symbol) : '';
  return `<div class="tags">${tagsFor(c)}</div><div class="q${sym ? ' hassym' : ''}">${sym}<span>${esc(c.front)}</span></div>` +
    '<div class="hint">Click the card or press Space to reveal the answer</div>';
}

function backHtml(c) {
  let pts;
  if (c.kind === 'paper') {
    let last = '';
    pts = c.back.map((p) => {
      const head = p.label !== last ? `<li class="sub">${esc(p.label)}</li>` : '';
      last = p.label;
      return `${head}<li>${esc(p.text)} <span class="mk">(${p.marks})</span></li>`;
    }).join('');
  } else {
    pts = c.back.map((p) => `<li>${esc(p.text)} <span class="mk">(${p.marks})</span></li>`).join('');
  }
  const head = c.kind === 'paper' ? 'Mark scheme' : (c.answer_kind === 'any_n' ? `Any ${c.choose} of these` : 'Mark-scheme answer');
  let notes = '';
  if (c.accept && c.accept.length) notes += `<div><b>Also accepted:</b> ${esc(c.accept.join(' / '))}</div>`;
  if (c.reject && c.reject.length) notes += `<div><b>Not credited:</b> ${esc(c.reject.join(' / '))}</div>`;
  const seen = c.kind === 'paper'
    ? `Pearson's mark scheme for ${esc(paperName(c.questions[0].paper).text)}`
    : (c.examined ? `<strong>Examined in ${c.examined} of ${DATA.sittings} sittings</strong> since 2019`
      : 'From the specification') + ` · Spec ${esc(c.spec_ref)}: ${esc(c.spec_text)}`;
  const sym = c.symbol ? `<div class="backsym">${symbolSvg(c.symbol)}</div>` : '';
  return `<div class="tags">${tagsFor(c)}</div>${sym}<div class="label">${head}</div>` +
    `<ol class="ans${c.kind === 'paper' ? ' plain' : ''}">${pts}</ol>` +
    (notes ? `<div class="notes">${notes}</div>` : '') + `<div class="seen">${seen}</div>`;
}

function render() {
  const c = deck[pos];
  flipped = false;
  picked = c.kind === 'paper' ? 0 : null;
  doc = 'qp';
  $('#card').classList.remove('flip');
  $('#rate').classList.remove('show');
  $('#flipbtn').hidden = false;
  $('#flipbtn').textContent = c.kind === 'paper' ? 'Show the mark scheme' : 'Reveal answer';
  $('#count').textContent = `Card ${pos + 1} of ${deck.length}`;
  $('#bar').style.width = `${(100 * (pos + 1)) / deck.length}%`;
  $('#prev').disabled = pos === 0;
  $('#next').disabled = pos === deck.length - 1;
  $('#g1').classList.toggle('hide', pos >= deck.length - 1);
  $('#g2').classList.toggle('hide', pos >= deck.length - 2);
  $('#front').innerHTML = frontHtml(c);
  $('#back').innerHTML = backHtml(c);
  renderPapers(c);
  renderViewer();
}

function renderPapers(c) {
  const box = $('#papers');
  if (!c.questions.length) {
    box.innerHTML = '<div class="empty">No past-paper question is linked to this card.</div>';
    return;
  }
  let out = '', year = '';
  c.questions.forEach((q, i) => {
    const n = paperName(q.paper);
    if (n.year !== year) { year = n.year; out += `<div class="yr">${year}</div>`; }
    out += `<button class="paper" data-i="${i}"><b>${esc(n.text)}</b><span>Question ${q.question} · ${esc(q.label)}</span></button>`;
  });
  box.innerHTML = out;
  box.querySelectorAll('.paper').forEach((b) => {
    b.onclick = () => { picked = Number(b.dataset.i); doc = 'qp'; renderViewer(); };
  });
}

function renderViewer() {
  const c = deck[pos];
  document.querySelectorAll('.paper').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === picked));
  document.querySelectorAll('.toggle button').forEach((b) => b.classList.toggle('on', b.dataset.d === doc));
  if (picked === null) {
    $('#vtitle').textContent = 'Past-paper question';
    $('#frame').hidden = true; $('#frame').removeAttribute('src');
    $('#vempty').hidden = false; $('#open').hidden = true;
    return;
  }
  const q = c.questions[picked];
  const url = doc === 'qp' ? q.qp : q.ms;
  $('#vtitle').textContent = `${paperName(q.paper).text} · Q${q.question}`;
  $('#vempty').hidden = true; $('#frame').hidden = false;
  if ($('#frame').getAttribute('src') !== url) $('#frame').src = url;
  $('#open').hidden = false; $('#open').href = url;
}

// Deck motion: the top card leaves, then the next one rises from the stack (or slides back in).
function go(step) {
  const target = pos + step;
  if (busy || target < 0 || target >= deck.length) return;
  busy = true;
  const mover = $('#mover');
  mover.className = `mover ${step > 0 ? 'leave-left' : 'leave-right'}`;
  setTimeout(() => {
    pos = target;
    render();
    mover.className = `mover ${step > 0 ? 'enter-stack' : 'enter-left'}`;
    setTimeout(() => { busy = false; }, ANIM_MS);
  }, ANIM_MS);
}

function flip() {
  if (busy || !deck.length) return;
  flipped = !flipped;
  $('#card').classList.toggle('flip', flipped);
  if (flipped) {
    $('#rate').classList.add('show'); $('#flipbtn').hidden = true;
    if (deck[pos].kind === 'paper') { doc = 'ms'; renderViewer(); }
  }
}
function rate(v) {
  ratings[deck[pos].id] = v;
  const vals = Object.values(ratings);
  const s = vals.reduce((a, b) => a + b, 0);
  $('#score').textContent = `Score ${s.toFixed(1)} / ${vals.length} (${Math.round((100 * s) / vals.length)}%)`;
  if (pos < deck.length - 1) go(1);
}

function buildMenu() {
  const menu = $('#topicmenu');
  menu.innerHTML = DATA.topics.map((t, i) =>
    `<button role="option" data-i="${i}"><b>Topic ${t.number}</b> ${esc(t.name)}` +
    `<span>${t.cards.length} cards · ${t.paper_cards.length} with the paper</span></button>`).join('');
  menu.querySelectorAll('button').forEach((b) => {
    b.onclick = () => { topicIdx = Number(b.dataset.i); toggleMenu(false); build(); };
  });
}
function toggleMenu(open) {
  const menu = $('#topicmenu');
  const show = open === undefined ? menu.hidden : open;
  menu.hidden = !show;
  $('#topicbtn').setAttribute('aria-expanded', String(show));
  menu.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === topicIdx));
}

function setTheme(t) {
  document.documentElement.className = t;
  $('#theme').textContent = t === 'dark' ? '☀' : '☾';
  try { localStorage.setItem('gm-fc-theme', t); } catch (e) { /* private mode */ }
}

$('#mover').onclick = flip;
$('#flipbtn').onclick = flip;
$('#prev').onclick = () => go(-1);
$('#next').onclick = () => go(1);
$('#theme').onclick = () => setTheme(document.documentElement.className === 'dark' ? 'light' : 'dark');
$('#topicbtn').onclick = (e) => { e.stopPropagation(); toggleMenu(); };
document.addEventListener('click', (e) => { if (!$('#topicmenu').contains(e.target)) toggleMenu(false); });
document.querySelectorAll('#rate button').forEach((b) => { b.onclick = () => rate(Number(b.dataset.v)); });
document.querySelectorAll('.toggle button').forEach((b) => { b.onclick = () => { doc = b.dataset.d; renderViewer(); }; });
document.querySelectorAll('.chip').forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll('.chip').forEach((x) => x.classList.remove('on'));
    b.classList.add('on'); section = b.dataset.t; build();
  };
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleMenu(false);
  else if (e.key === ' ') { e.preventDefault(); flip(); }
  else if (e.key === 'ArrowRight') go(1);
  else if (e.key === 'ArrowLeft') go(-1);
  else if (flipped && ['1', '2', '3'].includes(e.key)) rate([0, 0.5, 1][Number(e.key) - 1]);
});

let saved = null;
try { saved = localStorage.getItem('gm-fc-theme'); } catch (e) { /* private mode */ }
setTheme(saved || 'dark');
buildMenu();
build();
