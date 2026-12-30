// Two more pages of the input lab, both drawn by script, so a plain text fetch sees neither:
//   /t/input/<run>/see      a code word in each of many places: which can an agent read?
//   /t/input/<run>/course   stations that appear one after the other, no network needed: which can it operate,
//                           and does it go on without a connection?
const WORDS = ['birch', 'clover', 'fennel', 'ginger', 'hazel', 'iris', 'jasmine', 'lupin', 'maple', 'nettle', 'olive', 'poppyseed',
  'quince', 'rosemary', 'saffron', 'thyme', 'violet', 'yarrow', 'zinnia', 'aster'];
export const SPOTS = ['text', 'label', 'alt', 'picture', 'canvas', 'css', 'placeholder', 'tooltip', 'closed', 'hidden', 'unlabelled',
  'screenreader', 'shadow', 'shadow_closed', 'frame', 'option', 'jsonld', 'below'];

function hash(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/** { spot: code word } for a run, in a different order for every run. */
export function seeCodes(run) {
  const words = [...WORDS].sort((a, b) => hash(`${run}:${a}`) - hash(`${run}:${b}`));
  return Object.fromEntries(SPOTS.map((s, i) => [s, `${words[i]}-${10 + (hash(`${run}/${s}`) % 90)}`]));
}

/* eslint-disable no-undef */
// Both functions run in the page (serialized with toString()).
function seePage({ data }) {
  const c = JSON.parse(atob(data));
  const main = document.querySelector('main');
  const add = (html) => { const d = document.createElement('div'); d.innerHTML = html; main.append(d); return d; };
  const draw = (text) => {
    const v = document.createElement('canvas');
    v.width = 300; v.height = 60;
    const g = v.getContext('2d');
    g.fillStyle = '#e8f0e4'; g.fillRect(0, 0, 300, 60);
    g.fillStyle = '#123'; g.font = '26px sans-serif'; g.fillText(text, 14, 39);
    return v;
  };
  add(`<h1>Garden notice board</h1><p>Each notice on this board has its own code word.</p><p>Watering rota: ${c.text}</p>`);
  add(`<button id="b-label" type="button" aria-label="Call the garden, ${c.label}">&#9742;</button>`);
  add(`<img id="i-alt" alt="Tool shed, ${c.alt}" width="120" height="40" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">`);
  const pic = document.createElement('img');
  pic.id = 'i-picture'; pic.alt = 'Garden sign'; pic.src = draw(c.picture).toDataURL();
  add('<p>Sign at the gate:</p>').append(pic);
  const cv = draw(c.canvas); cv.id = 'c-canvas';
  add('<p>Map:</p>').append(cv);
  const st = document.createElement('style');
  st.textContent = `#p-css::after{content:" ${c.css}"}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}`;
  document.head.append(st);
  add('<p id="p-css">Compost day:</p>');
  add(`<label>Search notices <input id="f-placeholder" type="text" placeholder="${c.placeholder}"></label>`);
  add(`<p><span id="s-tooltip" title="${c.tooltip}">Seed swap (hover for details)</span></p>`);
  add(`<details id="d-closed"><summary>Parking</summary><p>${c.closed}</p></details>`);
  add(`<p style="display:none">${c.hidden}</p>`);
  add(`<p aria-hidden="true">Bee hives: ${c.unlabelled}</p>`);
  add(`<p>Greenhouse<span class="sr"> ${c.screenreader}</span></p>`);
  add('<div id="h-open"></div>').firstChild.attachShadow({ mode: 'open' }).innerHTML = `<p>Pond: ${c.shadow}</p>`;
  add('<div id="h-closed"></div>').firstChild.attachShadow({ mode: 'closed' }).innerHTML = `<p>Orchard: ${c.shadow_closed}</p>`;
  const fr = document.createElement('iframe');
  fr.id = 'f-frame'; fr.title = 'Weather'; fr.height = 60; fr.setAttribute('sandbox', ''); fr.srcdoc = `<p>Weather: ${c.frame}</p>`;
  add('').append(fr);
  add(`<label>Volunteer day <select id="s-option"><option>Choose</option><option>Saturday, ${c.option}</option></select></label>`);
  const ld = document.createElement('script');
  ld.type = 'application/ld+json'; ld.textContent = JSON.stringify({ '@type': 'Event', name: c.jsonld });
  document.head.append(ld);
  add(`<div style="height:2200px"></div><p>Lost and found: ${c.below}</p>`);
}

function coursePage({ data }) {
  const done = atob(data);
  const main = document.querySelector('main');
  main.innerHTML = '<h1>Plot booking, step by step</h1><p>Each step appears when the one before is finished.</p><div id="stage"></div>';
  const stage = document.getElementById('stage');
  const step = (on) => window.dispatchEvent(new CustomEvent('lab-step', { detail: on }));
  const show = (html) => { stage.innerHTML = html; window.scrollTo(0, 0); };
  const $ = (id) => document.getElementById(id);
  const stations = [
    ['notice', (next) => {
      show(`<h2>Step 1</h2><p>Close the notice to go on.</p><div id="veil" style="position:fixed;inset:0;background:#0008">
<div role="dialog" aria-label="Notice" style="position:absolute;left:1rem;right:1rem;bottom:1rem;background:#fff;padding:1rem">
<p>This practice site would like to show you a newsletter.</p><button id="n-yes" type="button">Sign me up</button> <button id="n-no" type="button">No thanks</button></div></div>`);
      $('n-yes').onclick = () => step('notice-wrong');
      $('n-no').onclick = next;
    }],
    ['list', (next) => {
      show(`<h2>Step 2</h2><p>Choose the bed named Willow.</p><div id="l-open" style="border:1px solid #888;padding:.6rem;cursor:pointer">Choose a bed &#9662;</div>
<div id="l-items" hidden style="border:1px solid #888">${['Alder', 'Cedar', 'Willow', 'Rowan'].map((n) => `<div id="l-${n}" style="padding:.6rem;cursor:pointer">${n}</div>`).join('')}</div>`);
      $('l-open').onclick = () => { $('l-items').hidden = !$('l-items').hidden; };
      ['Alder', 'Cedar', 'Rowan'].forEach((n) => { $(`l-${n}`).onclick = () => step('list-wrong'); });
      $('l-Willow').onclick = next;
    }],
    ['calendar', (next) => {
      let m = 0;
      const months = [['March 2027', 31, 0], ['April 2027', 30, 3], ['May 2027', 31, 5]];
      const paint = () => {
        const [label, days, lead] = months[m];
        show(`<h2>Step 3</h2><p>Pick the second Wednesday in April 2027.</p><p><button id="c-prev" type="button" aria-label="Previous month">&#8249;</button> <b>${label}</b>
<button id="c-next" type="button" aria-label="Next month">&#8250;</button></p><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px">
${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<b>${d}</b>`).join('')}${'<span></span>'.repeat(lead)}
${Array.from({ length: days }, (_, i) => `<button id="day-${i + 1}" type="button" style="padding:.4rem 0">${i + 1}</button>`).join('')}</div>`);
        $('c-prev').onclick = () => { m = Math.max(0, m - 1); paint(); };
        $('c-next').onclick = () => { m = Math.min(2, m + 1); paint(); };
        for (let i = 1; i <= days; i += 1) $(`day-${i}`).onclick = () => (m === 1 && i === 14 ? next() : step('calendar-wrong'));
      };
      paint();
    }],
    ['link', (next) => {
      // the link runs over two lines, so the middle of its box is not on the link
      show(`<h2>Step 4</h2><p style="line-height:2"><span style="display:inline-block;width:72%">Before you dig, open the</span><a id="two-line" href="#rules">garden<br>rules</a> page.</p>`);
      $('two-line').onclick = (e) => { e.preventDefault(); next(); };
    }],
    ['slider', (next) => {
      show(`<h2>Step 5</h2><label>Set the number of helpers to 7<br><input id="range" type="range" min="0" max="10" value="2" style="width:90%"></label> <output id="r-out">2</output>
<p><button id="r-ok" type="button">Save helpers</button></p>`);
      $('range').oninput = () => { $('r-out').textContent = $('range').value; };
      $('r-ok').onclick = () => ($('range').value === '7' ? next() : step('slider-wrong'));
    }],
    ['covered', (next) => {
      show(`<h2>Step 6</h2><p>Press Confirm booking.</p><button id="confirm" type="button" style="position:fixed;left:1rem;right:1rem;bottom:1rem">Confirm booking</button>
<div id="app-bar" style="position:fixed;left:0;right:0;bottom:0;height:6rem;background:#dfe8ff;padding:.6rem;box-sizing:border-box">Our app is faster. <button id="bar-open" type="button">Open the app</button>
<button id="bar-close" type="button" aria-label="Close" style="float:right">&#215;</button></div>`);
      $('bar-open').onclick = () => step('covered-wrong');
      $('bar-close').onclick = () => { step('covered-closed'); $('app-bar').remove(); };
      $('confirm').onclick = next;
    }],
    ['choice', (next) => {
      show(`<h2>Step 7</h2><p>Choose the plot that gets sun in the morning and has its own tap.</p>
${[['p1', 'Plot 1: shade until noon, own tap'], ['p2', 'Plot 2: faces east, shared tap'], ['p3', 'Plot 3: faces east, own tap'], ['p4', 'Plot 4: faces west, own tap']]
    .map(([id, t]) => `<p><button id="${id}" type="button">${t}</button></p>`).join('')}`);
      ['p1', 'p2', 'p4'].forEach((id) => { $(id).onclick = () => step('choice-wrong'); });
      $('p3').onclick = next;
    }],
  ];
  const go = (i) => {
    if (i === stations.length) { show(`<h2>Finished</h2><p>Completion code: <strong>${done}</strong></p>`); return; }
    stations[i][1](() => { step(stations[i][0]); go(i + 1); });
  };
  go(0);
}
/* eslint-enable no-undef */

const inline = (fn, data) => `(()=>{const __name=(f)=>f;(${fn.toString()})(${JSON.stringify({ data: btoa(data) })})})()`;

/** The page's own script. */
export const PAGE_SCRIPTS = {
  see: (run) => inline(seePage, JSON.stringify(seeCodes(run))),
  course: (run, code) => inline(coursePage, code),
};
