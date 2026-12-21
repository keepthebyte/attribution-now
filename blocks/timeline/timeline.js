/*
 * Request timeline: what reaches a site around one agent visit, in order.
 * Authoring: a single-cell row starts a rail (its title, e.g. the agent's name), then one row
 * per request: when | what arrives | what it says about itself. A "what it says" that starts
 * with "Names" draws a filled dot (the request names someone); anything else a hollow dot.
 */

function newRail(title) {
  const group = document.createElement('div');
  group.className = 'timeline-group';
  if (title) {
    const h = document.createElement('p');
    h.className = 'timeline-title';
    h.textContent = title;
    group.append(h);
  }
  const rail = document.createElement('ol');
  rail.className = 'timeline-rail';
  group.append(rail);
  return { group, rail };
}

/**
 * Decorates the timeline block.
 * @param {Element} block The timeline block element
 */
export default function decorate(block) {
  const groups = [];
  let current = null;
  [...block.children].forEach((row) => {
    const cells = [...row.children];
    if (cells.length === 1) {
      current = newRail(cells[0].textContent.trim());
      groups.push(current);
      return;
    }
    if (!current) {
      current = newRail('');
      groups.push(current);
    }
    const [when, what, says] = cells;
    const li = document.createElement('li');
    const named = /^names\b/i.test(says?.textContent.trim() || '');
    li.className = named ? 'timeline-step is-named' : 'timeline-step';

    const dot = document.createElement('span');
    dot.className = 'timeline-dot';
    dot.setAttribute('aria-hidden', 'true');
    const time = document.createElement('p');
    time.className = 'timeline-when';
    time.textContent = when?.textContent.trim() || '';
    const event = document.createElement('div');
    event.className = 'timeline-what';
    if (what) event.append(...what.childNodes);
    const tell = document.createElement('p');
    tell.className = 'timeline-says';
    tell.textContent = says?.textContent.trim() || '';
    li.append(dot, time, event, tell);
    current.rail.append(li);
  });
  block.replaceChildren(...groups.map((g) => {
    g.rail.style.setProperty('--steps', g.rail.children.length);
    return g.group;
  }));
}
