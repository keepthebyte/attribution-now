/*
 * Agent × signal matrix: one row per personal agent, one column per signal a site can use.
 * Authoring: a header row (empty first cell, then the signals; the last column is the outcome),
 * then one row per agent: its name (a link to its section), then one cell per signal. A cell
 * that starts with a status word ("Works: Claude-Agent/1.0", "Partial: some sites", "Missing")
 * gets a status mark; the rest of the cell is the detail. Optional single-cell rows after the
 * table become notes.
 * Wide screens get a table; narrow screens one card per agent.
 */
import { statusMark, takeLeadingStatus } from '../../scripts/status-mark.js';

function cellContent(cell) {
  const frag = document.createDocumentFragment();
  const status = takeLeadingStatus(cell);
  if (status) frag.append(statusMark(status));
  const detail = document.createElement('span');
  detail.className = 'agent-matrix-detail';
  // unwrap a single paragraph so the detail flows after the mark
  const only = cell.children.length === 1 && cell.firstElementChild.tagName === 'P'
    ? cell.firstElementChild : cell;
  detail.append(...only.childNodes);
  if (detail.textContent.trim()) frag.append(detail);
  return frag;
}

/**
 * Decorates the agent-matrix block.
 * @param {Element} block The agent-matrix block element
 */
export default function decorate(block) {
  const rows = [...block.children];
  const tableRows = rows.filter((r) => r.children.length > 1);
  const notes = rows.filter((r) => r.children.length === 1);
  if (tableRows.length < 2) return;

  const [head, ...agents] = tableRows;
  const signals = [...head.children].slice(1).map((c) => c.textContent.trim());
  const outcome = signals.length - 1;

  const table = document.createElement('table');
  table.className = 'agent-matrix-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const corner = document.createElement('th');
  corner.scope = 'col';
  corner.textContent = head.children[0].textContent.trim() || 'Agent';
  headRow.append(corner);
  signals.forEach((s, i) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = s;
    if (i === outcome) th.className = 'is-outcome';
    headRow.append(th);
  });
  thead.append(headRow);

  const tbody = document.createElement('tbody');
  const cards = document.createElement('ul');
  cards.className = 'agent-matrix-cards';

  agents.forEach((row) => {
    const [nameCell, ...cells] = [...row.children];
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    const nameSource = nameCell.querySelector('p') || nameCell;
    th.append(...nameSource.childNodes);
    tr.append(th);

    const card = document.createElement('li');
    card.className = 'agent-matrix-card';
    const cardName = document.createElement('p');
    cardName.className = 'agent-matrix-card-name';
    cardName.append(...[...th.childNodes].map((n) => n.cloneNode(true)));
    const dl = document.createElement('dl');
    card.append(cardName, dl);

    signals.forEach((signal, i) => {
      const td = document.createElement('td');
      if (i === outcome) td.className = 'is-outcome';
      if (cells[i]) td.append(cellContent(cells[i]));
      tr.append(td);
      const dt = document.createElement('dt');
      dt.textContent = signal;
      const dd = document.createElement('dd');
      if (i === outcome) dd.className = 'is-outcome';
      dd.append(...[...td.childNodes].map((n) => n.cloneNode(true)));
      dl.append(dt, dd);
    });
    tbody.append(tr);
    cards.append(card);
  });
  table.append(thead, tbody);

  const wide = document.createElement('div');
  wide.className = 'agent-matrix-wide';
  wide.append(table);

  const noteEls = notes.map((r) => {
    const div = document.createElement('div');
    div.className = 'agent-matrix-note';
    div.append(...r.firstElementChild.childNodes);
    return div;
  });

  block.replaceChildren(wide, cards, ...noteEls);
}
