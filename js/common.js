// Código compartilhado entre a página de votação e o admin.

// PeerJS usa o servidor público gratuito (0.peerjs.com) só para "apresentar"
// os aparelhos; depois os dados vão direto entre o celular e o admin (WebRTC).
const PEER_OPTS = { debug: 1 };

const VOTE_SECONDS = 60;

function uid(n = 12) {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (const b of bytes) s += abc[b % abc.length];
  return s;
}

function loadJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// Cria elementos sem usar innerHTML (protege contra nomes com HTML).
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === '' || c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function fmtScore(n) {
  return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function toast(msg, ms = 2500) {
  const t = el('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

// singers: [{ id, name, status, avg, count }]
function renderRanking(box, singers) {
  const ranked = singers
    .filter((s) => s.count > 0)
    .sort((a, b) => b.avg - a.avg || b.count - a.count);

  box.replaceChildren();
  if (!ranked.length) {
    box.append(el('p', { class: 'muted center' }, 'Ainda sem notas.'));
    return;
  }
  const medals = ['🥇', '🥈', '🥉'];
  const ol = el('ol', { class: 'ranking' });
  ranked.forEach((s, i) => {
    ol.append(
      el('li', { class: 'rank-item' + (i < 3 ? ` top${i + 1}` : '') },
        el('span', { class: 'pos' }, medals[i] || `${i + 1}º`),
        el('span', { class: 'name' }, s.name, s.status === 'voting' ? el('span', { class: 'live' }, 'ao vivo') : ''),
        el('span', { class: 'score' }, fmtScore(s.avg)),
        el('span', { class: 'votes' }, `${s.count} voto${s.count === 1 ? '' : 's'}`)
      )
    );
  });
  box.append(ol);
}

function setStatus(pill, text, kind) {
  pill.textContent = text;
  pill.className = 'pill' + (kind ? ' ' + kind : '');
}
