/*
 * Labelling ladder: checks in order, stop at the first match.
 * Authoring: an optional single-cell first row (the label), then one row per rung:
 * check | how to tell | the label it gives | what it catches today. The last rung is the floor
 * (what's left counts as a person) and is drawn with a dashed outline.
 */

/**
 * Decorates the ladder block.
 * @param {Element} block The ladder block element
 */
export default function decorate(block) {
  const rows = [...block.children];
  const labelRow = rows.length > 1 && rows[0].children.length === 1 ? rows.shift() : null;

  const label = document.createElement('p');
  label.className = 'ladder-label';
  label.id = 'ladder-label';
  label.textContent = labelRow?.textContent.trim() || 'Check in this order, stop at the first match';

  const list = document.createElement('ol');
  list.className = 'ladder-rungs';
  list.setAttribute('aria-labelledby', label.id);

  rows.forEach((row, i) => {
    const [check, how, tag, caught] = [...row.children];
    const li = document.createElement('li');
    li.className = i === rows.length - 1 ? 'ladder-rung is-floor' : 'ladder-rung';

    const head = document.createElement('div');
    head.className = 'ladder-head';
    const step = document.createElement('span');
    step.className = 'ladder-step';
    step.setAttribute('aria-hidden', 'true');
    step.textContent = i + 1;
    const name = document.createElement('strong');
    name.className = 'ladder-check';
    name.textContent = check?.textContent.trim() || '';
    head.append(step, name);
    if (tag?.textContent.trim()) {
      const pill = document.createElement('span');
      pill.className = 'ladder-tag';
      const hidden = document.createElement('span');
      hidden.className = 'visually-hidden';
      hidden.textContent = 'labels the visit ';
      pill.append(hidden, tag.textContent.trim());
      head.append(pill);
    }
    li.append(head);

    if (how) {
      const body = document.createElement('div');
      body.className = 'ladder-how';
      body.append(...how.childNodes);
      li.append(body);
    }
    if (caught?.textContent.trim()) {
      const today = document.createElement('p');
      today.className = 'ladder-caught';
      const lead = document.createElement('span');
      lead.className = 'ladder-caught-label';
      lead.textContent = i === rows.length - 1 ? 'Lands here today' : 'Catches today';
      const text = caught.querySelector('p') || caught;
      today.append(lead, ' ', ...text.childNodes);
      li.append(today);
    }
    list.append(li);
  });

  block.replaceChildren(label, list);
}
