// Página de votação (quem leu o QR code).
(() => {
  const $ = (id) => document.getElementById(id);
  const room = new URLSearchParams(location.search).get('sala');
  const statusPill = $('status');

  if (!room) {
    $('no-room').classList.remove('hidden');
    $('vote-card').classList.add('hidden');
    setStatus(statusPill, 'Sem sala', 'err');
    $('ranking').replaceChildren(el('p', { class: 'muted center' }, 'Abra pelo QR code.'));
    return;
  }

  // Identidade fixa deste aparelho (garante 1 voto por cantor por celular).
  let voterId = localStorage.getItem('karaoke-voter-id');
  if (!voterId) {
    voterId = uid(16);
    localStorage.setItem('karaoke-voter-id', voterId);
  }
  const MY_VOTES_KEY = 'karaoke-my-votes-' + room;
  const myVotes = loadJSON(MY_VOTES_KEY, {});

  let peer = null;
  let conn = null;
  let retryTimer = null;
  let currentId = null;
  let localEnd = 0;
  let sending = false;

  const scoreInput = $('score');
  const scoreValue = $('score-value');
  const sendBtn = $('send');

  // ---------- Conexão ----------
  function scheduleRetry(delay = 3000) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, delay);
  }

  function connect() {
    clearTimeout(retryTimer);
    if (conn && conn.open) return;
    setStatus(statusPill, 'Conectando…');

    if (!peer || peer.destroyed) {
      peer = new Peer(PEER_OPTS);
      peer.on('open', openConn);
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
      peer.on('error', (err) => {
        console.warn('peer error', err.type, err);
        if (err.type === 'peer-unavailable') {
          setStatus(statusPill, 'Admin offline — tentando…', 'err');
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
          setStatus(statusPill, 'Sem internet — tentando…', 'err');
          peer.destroy();
        }
        scheduleRetry(4000);
      });
    } else if (peer.open) {
      openConn();
    } else if (peer.disconnected) {
      peer.reconnect();
    }
  }

  function openConn() {
    if (conn) { try { conn.close(); } catch {} }
    const c = peer.connect(room, { reliable: true });
    conn = c;
    const timeout = setTimeout(() => {
      if (!c.open) { try { c.close(); } catch {} scheduleRetry(1000); }
    }, 10000);

    c.on('open', () => {
      clearTimeout(timeout);
      setStatus(statusPill, 'Conectado', 'ok');
      c.send({ type: 'hello', voterId });
    });
    c.on('data', onData);
    c.on('close', () => {
      clearTimeout(timeout);
      if (conn === c) { setStatus(statusPill, 'Reconectando…', 'err'); scheduleRetry(2000); }
    });
    c.on('error', () => {
      clearTimeout(timeout);
      if (conn === c) scheduleRetry(2000);
    });
  }

  // Celular voltou da tela bloqueada → reconecta se precisar.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !(conn && conn.open)) connect();
  });

  // ---------- Mensagens do admin ----------
  function onData(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'state') onState(msg);
    if (msg.type === 'voteResult') onVoteResult(msg);
  }

  function onState(s) {
    renderRanking($('ranking'), s.singers || []);

    if (!s.current) {
      currentId = null;
      $('waiting').classList.remove('hidden');
      $('voting').classList.add('hidden');
      return;
    }

    const cur = s.current;
    localEnd = Date.now() + cur.endsIn; // usa tempo relativo: imune a relógio errado no celular

    if (currentId !== cur.singerId) {
      currentId = cur.singerId;
      sending = false;
      setScore(50);
      $('singer-name').textContent = cur.name;
    }

    if (s.youVoted != null && myVotes[cur.singerId] == null) {
      myVotes[cur.singerId] = s.youVoted;
      saveJSON(MY_VOTES_KEY, myVotes);
    }

    $('waiting').classList.add('hidden');
    $('voting').classList.remove('hidden');
    renderVotingPanel();
  }

  function onVoteResult(r) {
    sending = false;
    if (r.ok || r.reason === 'already') {
      if (r.score != null) {
        myVotes[r.singerId] = r.score;
        saveJSON(MY_VOTES_KEY, myVotes);
      }
      if (r.ok) toast('Nota enviada! 🎉');
    } else if (r.reason === 'closed') {
      toast('A votação deste cantor já foi encerrada.');
    } else {
      toast('Não foi possível registrar o voto.');
    }
    renderVotingPanel();
  }

  // ---------- UI de votação ----------
  function remaining() {
    return Math.max(0, Math.ceil((localEnd - Date.now()) / 1000));
  }

  function renderVotingPanel() {
    if (!currentId) return;
    const mine = myVotes[currentId];
    const left = remaining();
    const show = (id, on) => $(id).classList.toggle('hidden', !on);

    if (mine != null) {
      $('my-score').textContent = mine;
      show('vote-form', false); show('vote-done', true); show('vote-closed', false);
    } else if (left <= 0) {
      show('vote-form', false); show('vote-done', false); show('vote-closed', true);
    } else {
      show('vote-form', true); show('vote-done', false); show('vote-closed', false);
      sendBtn.disabled = sending;
      sendBtn.textContent = sending ? 'Enviando…' : 'Confirmar nota';
    }
  }

  setInterval(() => {
    if (!currentId) return;
    const left = remaining();
    const t = $('timer');
    t.textContent = left > 0 ? `⏱ ${left}s` : '⏱ Encerrada';
    t.classList.toggle('ending', left > 0 && left <= 10);
    renderVotingPanel();
  }, 250);

  function setScore(v) {
    const n = Math.max(0, Math.min(100, Math.round(v)));
    scoreInput.value = n;
    scoreValue.textContent = n;
  }

  scoreInput.addEventListener('input', () => setScore(+scoreInput.value));
  document.querySelectorAll('[data-step]').forEach((b) =>
    b.addEventListener('click', () => setScore(+scoreInput.value + +b.dataset.step))
  );

  sendBtn.addEventListener('click', () => {
    if (!currentId || sending) return;
    if (!(conn && conn.open)) {
      toast('Sem conexão com o admin. Tentando reconectar…');
      connect();
      return;
    }
    const score = +scoreInput.value;
    const name = $('singer-name').textContent;
    if (!confirm(`Dar nota ${score} para ${name}?\n\nNão será possível alterar depois.`)) return;
    sending = true;
    renderVotingPanel();
    conn.send({ type: 'vote', voterId, singerId: currentId, score });
    // Se não houver resposta em 8s, libera o botão para tentar de novo.
    setTimeout(() => { if (sending) { sending = false; renderVotingPanel(); toast('Sem resposta. Tente de novo.'); } }, 8000);
  });

  connect();
})();
