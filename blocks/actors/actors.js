/*
 * Who is driving the browser: a comparison of crawler, fetcher, personal agent and person.
 * Authoring:
 *  - optional two-cell rows "Source | …" and "Actor | …": the two questions, shown as a strip
 *  - a header row: an empty cell, then one cell per kind of visitor; the bold one is highlighted
 *  - one row per property: its name, then one cell per kind of visitor
 * Wide screens get a table; narrow screens one card per kind of visitor.
 */

const STRIP_KEYS = ['source', 'actor'];

function moveContent(from, to) {
  to.append(...from.childNodes);
  return to;
}

/**
 * Decorates the actors block.
 * @param {Element} block The actors block element
 */
export default function decorate(block) {
  const strip = [];
  const table = [];
  [...block.children].forEach((row) => {
    const cells = [...row.children];
    const key = cells[0]?.textContent.trim().toLowerCase();
    if (cells.length === 2 && STRIP_KEYS.includes(key)) strip.push({ key, cells });
    else if (cells.length > 2) table.push(cells);
  });
  if (!table.length) return;

  const [head, ...rows] = table;
  const kinds = head.slice(1).map((c) => ({
    name: c.textContent.trim(),
    current: !!c.querySelector('strong'),
  }));

  // the two questions
  const questions = document.createElement('dl');
  questions.className = 'actors-strip';
  strip.forEach(({ key, cells }) => {
    const item = document.createElement('div');
    item.className = `actors-question actors-${key}`;
    const dt = document.createElement('dt');
    dt.textContent = cells[0].textContent.trim();
    item.append(dt, moveContent(cells[1], document.createElement('dd')));
    questions.append(item);
  });

  // wide: a table, one column per kind of visitor
  const tableEl = document.createElement('table');
  tableEl.className = 'actors-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const corner = document.createElement('td');
  headRow.append(corner);
  kinds.forEach((kind) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = kind.name;
    if (kind.current) th.className = 'is-current';
    headRow.append(th);
  });
  thead.append(headRow);
  const tbody = document.createElement('tbody');

  // narrow: one card per kind of visitor (built from clones, so both views keep all content)
  const cards = document.createElement('ul');
  cards.className = 'actors-cards';
  const cardLists = kinds.map((kind) => {
    const li = document.createElement('li');
    li.className = kind.current ? 'actors-card is-current' : 'actors-card';
    const h = document.createElement('p');
    h.className = 'actors-card-name';
    h.textContent = kind.name;
    const dl = document.createElement('dl');
    li.append(h, dl);
    cards.append(li);
    return dl;
  });

  rows.forEach(([label, ...cells]) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label.textContent.trim();
    tr.append(th);
    kinds.forEach((kind, i) => {
      const cell = cells[i];
      const td = document.createElement('td');
      if (kind.current) td.className = 'is-current';
      if (cell) {
        const dd = document.createElement('dd');
        dd.append(...[...cell.childNodes].map((n) => n.cloneNode(true)));
        const dt = document.createElement('dt');
        dt.textContent = th.textContent;
        cardLists[i].append(dt, dd);
        moveContent(cell, td);
      }
      tr.append(td);
    });
    tbody.append(tr);
  });
  tableEl.append(thead, tbody);

  const wrap = document.createElement('div');
  wrap.className = 'actors-wide';
  wrap.append(tableEl);
  block.replaceChildren(...(strip.length ? [questions] : []), wrap, cards);
}
