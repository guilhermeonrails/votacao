// Admin: guarda tudo no localStorage e atende os celulares via PeerJS.
(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = 'karaoke-admin-v1';
  const GRACE_MS = 1500; // tolerância para votos enviados no último segundo

  // state = { roomId, singers: [{id, name, status}], votes: {singerId: {voterId: score}}, current: {singerId, endsAt} | null }
  const state = loadJSON(KEY, null) || { roomId: 'karaoke-' + uid(10), singers: [], votes: {}, current: null };
  const save = () => saveJSON(KEY, state);
  save();

  const statusPill = $('status');
  const conns = new Set();
  let peer = null;

  // ---------- Dados ----------
  function stats(singerId) {
    const v = Object.values(state.votes[singerId] || {});
    const count = v.length;
    const avg = count ? v.reduce((a, b) => a + b, 0) / count : 0;
    return { count, avg };
  }

  function publicSingers() {
    return state.singers.map((s) => ({ id: s.id, name: s.name, status: s.status, ...stats(s.id) }));
  }

  function findSinger(id) {
    return state.singers.find((s) => s.id === id);
  }

  function startVoting(id) {
    const s = findSinger(id);
    if (!s || s.status !== 'pending' || state.current) return;
    s.status = 'voting';
    state.votes[id] = state.votes[id] || {};
    state.current = { singerId: id, endsAt: Date.now() + VOTE_SECONDS * 1000 };
    save();
    changed();
  }

  function finishVoting() {
    if (!state.current) return;
    const s = findSinger(state.current.singerId);
    if (s) s.status = 'done';
    state.current = null;
    save();
    changed();
  }

  function handleVote(conn, msg) {
    const reply = (ok, reason, score) =>
      conn.send({ type: 'voteResult', ok, reason, singerId: msg.singerId, score });

    const voterId = String(msg.voterId || '').slice(0, 40);
    const score = Number(msg.score);
    const cur = state.current;

    if (!voterId || !Number.isInteger(score) || score < 0 || score > 100) return reply(false, 'invalid');
    const prev = state.votes[msg.singerId]?.[voterId];
    if (prev != null) return reply(false, 'already', prev);
    if (!cur || cur.singerId !== msg.singerId || Date.now() > cur.endsAt + GRACE_MS) return reply(false, 'closed');

    state.votes[msg.singerId][voterId] = score;
    save();
    reply(true, null, score);
    changed();
  }

  // ---------- Rede ----------
  function stateFor(conn) {
    const cur = state.current;
    const s = cur && findSinger(cur.singerId);
    return {
      type: 'state',
      singers: publicSingers(),
      current: cur && s ? { singerId: s.id, name: s.name, endsIn: Math.max(0, cur.endsAt - Date.now()) } : null,
      youVoted: cur && conn.voterId ? state.votes[cur.singerId]?.[conn.voterId] ?? null : null,
    };
  }

  function broadcast() {
    for (const c of conns) {
      if (c.open) {
        try { c.send(stateFor(c)); } catch (e) { console.warn(e); }
      }
    }
  }

  function updateDevices() {
    const n = [...conns].filter((c) => c.open).length;
    $('devices').textContent = `${n} celular${n === 1 ? '' : 'es'} conectado${n === 1 ? '' : 's'}`;
  }

  let idRetries = 0;
  function startPeer() {
    setStatus(statusPill, 'Conectando…');
    peer = new Peer(state.roomId, PEER_OPTS);

    peer.on('open', () => {
      idRetries = 0;
      setStatus(statusPill, 'Online — recebendo votos', 'ok');
    });

    peer.on('connection', (conn) => {
      conns.add(conn);
      conn.on('open', () => { updateDevices(); conn.send(stateFor(conn)); });
      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'hello') {
          conn.voterId = String(msg.voterId || '').slice(0, 40);
          conn.send(stateFor(conn));
        } else if (msg.type === 'vote') {
          handleVote(conn, msg);
        }
      });
      const drop = () => { conns.delete(conn); updateDevices(); };
      conn.on('close', drop);
      conn.on('error', drop);
    });

    peer.on('disconnected', () => {
      setStatus(statusPill, 'Reconectando…', 'err');
      setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000);
    });

    peer.on('error', (err) => {
      console.warn('peer error', err.type, err);
      if (err.type === 'unavailable-id') {
        // Normal logo após recarregar a página: o servidor ainda segura o ID por alguns segundos.
        idRetries++;
        setStatus(statusPill, idRetries > 6 ? 'Admin aberto em outra aba/aparelho?' : 'Aguardando sala liberar…', 'err');
        peer.destroy();
        setTimeout(startPeer, 5000);
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        setStatus(statusPill, 'Sem internet — tentando…', 'err');
        peer.destroy();
        setTimeout(startPeer, 4000);
      }
    });
  }

  // ---------- UI ----------
  function changed() {
    renderSingers();
    renderNow();
    renderRanking($('ranking'), publicSingers());
    broadcast();
  }

  function renderSingers() {
    const ul = $('singers');
    ul.replaceChildren();
    if (!state.singers.length) {
      ul.append(el('li', { class: 'muted' }, 'Nenhum cantor cadastrado ainda.'));
      return;
    }
    const labels = { pending: 'aguardando', voting: 'votando', done: 'votação encerrada' };
    for (const s of state.singers) {
      const st = stats(s.id);
      ul.append(
        el('li', { class: 'singer-row' + (s.status === 'voting' ? ' voting' : '') },
          el('span', { class: 'name' }, s.name),
          el('span', { class: 'badge ' + s.status },
            labels[s.status] + (s.status === 'done' ? ` · ${fmtScore(st.avg)} (${st.count})` : '')),
          s.status === 'pending' && el('button', {
            class: 'btn primary small',
            disabled: !!state.current,
            onclick: () => startVoting(s.id),
          }, '🎤 Receber nota'),
          s.status === 'pending' && el('button', {
            class: 'btn danger small',
            title: 'Remover',
            onclick: () => {
              if (!confirm(`Remover ${s.name}?`)) return;
              state.singers = state.singers.filter((x) => x.id !== s.id);
              save();
              changed();
            },
          }, '✕')
        )
      );
    }
  }

  function renderNow() {
    const cur = state.current;
    $('now-idle').classList.toggle('hidden', !!cur);
    $('now-active').classList.toggle('hidden', !cur);
    if (!cur) return;
    const s = findSinger(cur.singerId);
    const st = stats(cur.singerId);
    $('now-name').textContent = s ? s.name : '';
    $('now-count').textContent = st.count;
    $('now-avg').textContent = st.count ? fmtScore(st.avg) : '–';
    tick();
  }

  function tick() {
    const cur = state.current;
    if (!cur) return;
    const left = Math.max(0, Math.ceil((cur.endsAt - Date.now()) / 1000));
    const t = $('now-timer');
    t.textContent = left;
    t.classList.toggle('ending', left <= 10);
    if (Date.now() > cur.endsAt + GRACE_MS) finishVoting();
  }
  setInterval(tick, 250);

  $('add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('new-name');
    const name = input.value.trim().replace(/\s+/g, ' ');
    if (!name) return;
    if (state.singers.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      toast('Esse nome já está cadastrado.');
      return;
    }
    state.singers.push({ id: uid(8), name, status: 'pending' });
    save();
    input.value = '';
    input.focus();
    changed();
  });

  $('reset').addEventListener('click', () => {
    const typed = prompt('Isso apaga TODOS os cantores e notas.\nDigite APAGAR para confirmar:');
    if (typed !== 'APAGAR') return;
    state.singers = [];
    state.votes = {};
    state.current = null;
    save();
    changed();
    toast('Sessão reiniciada.');
  });

  // QR code + link
  const voteUrl = new URL('../', location.href);
  voteUrl.search = '?sala=' + encodeURIComponent(state.roomId);
  voteUrl.hash = '';
  $('vote-link').value = voteUrl.href;
  new QRCode($('qr'), { text: voteUrl.href, width: 260, height: 260, correctLevel: QRCode.CorrectLevel.M });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(voteUrl.href); toast('Link copiado!'); }
    catch { $('vote-link').select(); }
  });

  // Mantém a tela do admin ligada (se o navegador permitir).
  async function keepAwake() {
    try { if ('wakeLock' in navigator) await navigator.wakeLock.request('screen'); } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
  keepAwake();

  window.addEventListener('beforeunload', () => { if (peer) peer.destroy(); });

  // Se a página foi recarregada no meio de uma votação, o timer continua de onde parou.
  tick();
  changed();
  updateDevices();
  startPeer();
})();
