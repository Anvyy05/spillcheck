const MAX_MB = 100;

// Invented people and numbers.
const SAMPLE = `order_id,full_name,email,phone,city,plan,total
1041,Amina Farouk,amina@fictional-people.dev,+1 202 555 0143,Lisbon,Pro,48.00
1042,Tom Aldous,tom.a@fictional-people.dev,+1 202 555 0178,Leeds,Free,0.00
1043,Priya Raman,priya@fictional-people.dev,+1 202 555 0112,Kochi,Pro,48.00
`;

const $ = (id) => document.getElementById(id);
const worker = new Worker('worker.js');
const waiting = new Map();
let nextId = 0;

worker.onmessage = ({ data }) => {
  waiting.get(data.id)?.(data.result);
  waiting.delete(data.id);
};
worker.onerror = () => {
  for (const done of waiting.values()) done({ status: 'unreadable', reason: 'the checker stopped. Reload the page and try again' });
  waiting.clear();
};

function check(file) {
  if (file.size > MAX_MB * 1024 * 1024) return Promise.resolve({ status: 'unreadable', reason: `it is larger than ${MAX_MB} MB` });
  return new Promise((resolve) => {
    waiting.set(++nextId, resolve);
    worker.postMessage({ id: nextId, file });
  });
}

/** File and column names are untrusted, so they are only ever added as text. */
function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

const count = (n, one) => `${n.toLocaleString('en')} ${n === 1 ? one : `${one}s`}`;

function columnCard({ name, finding }) {
  const kind = finding ? `${finding.label} (${finding.matches.toLocaleString('en')})` : 'nothing found';
  const bars = el('span', 'bars', el('i'), el('i'), el('i'));
  bars.setAttribute('aria-hidden', 'true');
  return el('li', finding?.severity, el('span', 'name', name), el('span', 'kind', kind), bars);
}

function render(name, result) {
  const card = el('article', 'file');
  const show = (title, ...rest) => card.append(el('h2', '', title), el('p', 'filename', name), ...rest);

  if (result.status === 'nothing') show('Nothing to check in this file', el('p', '', 'It may be empty, or not a type spillcheck reads.'));
  else if (result.status === 'unreadable') show('This file was not checked', el('p', '', `Reason: ${result.reason}.`));
  else if (result.status === 'secret') show("Don't share this file", el('p', '', `It holds ${result.finding.label}.`));
  else {
    const found = result.tables.flatMap((t) => t.columns).filter((c) => c.finding).length;
    show(found ? `${count(found, 'column')} with personal data` : 'No personal data found');
    for (const t of result.tables) {
      const partial = t.checked < t.total ? `, first ${t.checked.toLocaleString('en')} checked` : '';
      card.append(el('h3', '', t.name ? `${t.name} ` : '', el('span', '', `${count(t.total, 'row')}${partial}`)), el('ul', 'columns', ...t.columns.map(columnCard)));
    }
  }
  return card;
}

async function run(files) {
  if (!files.length) return;
  $('results').replaceChildren();
  let checked = 0;
  for (const [i, file] of files.entries()) {
    $('status').textContent = `Checking ${file.name} (${i + 1} of ${files.length})…`;
    const result = await check(file);
    if (result.status === 'checked' || result.status === 'secret') checked += 1;
    $('results').append(render(file.name, result));
  }
  $('status').textContent = `Checked ${checked === files.length ? '' : `${checked} of `}${count(files.length, 'file')} on this device.`;
}

$('choose').onclick = () => $('input').click();
$('input').onchange = () => {
  run([...$('input').files]);
  $('input').value = '';
};
$('sample').onclick = () => run([new File([SAMPLE], 'example-customers.csv')]);

// The whole page accepts drops, so a near miss doesn't make the browser open the file.
addEventListener('dragover', (e) => {
  e.preventDefault();
  $('drop').classList.add('over');
});
addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('drop').classList.remove('over');
});
addEventListener('drop', (e) => {
  e.preventDefault();
  $('drop').classList.remove('over');
  run([...e.dataTransfer.files]);
});
