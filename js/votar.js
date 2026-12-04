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
  if (!voterId || !VALID_ID.test(voterId)) {
    voterId = uid(16);
    localStorage.setItem('karaoke-voter-id', voterId);
  }
  const MY_VOTES_KEY = 'karaoke-my-votes-' + room;
  const myVotes = loadJSON(MY_VOTES_KEY, {});
  const T = topics(room);

  let currentId = null;
  let localEnd = 0;
  let sending = false;
  let gotState = false;

  const scoreInput = $('score');
  const scoreValue = $('score-value');
  const sendBtn = $('send');

  // ---------- Conexão ----------
  const client = connectMqtt((st) => {
    if (st === 'online') setStatus(statusPill, gotState ? 'Conectado' : 'Aguardando admin…', gotState ? 'ok' : '');
    else if (st === 'connecting') setStatus(statusPill, 'Conectando…');
    else setStatus(statusPill, 'Sem internet — tentando…', 'err');
  });

  const sayHello = () => {
    if (client.connected) client.publish(T.hello, JSON.stringify({ voterId }), { qos: 0 });
  };

  client.on('connect', () => {
    client.subscribe([T.state, T.ack(voterId)], { qos: 1 });
    sayHello();
  });
  setInterval(sayHello, 20000);

  client.on('message', (topic, buf) => {
    const m = parseMsg(buf);
    if (!m) return;
    if (topic === T.state) onState(m);
    else onAck(m);
  });

  // ---------- Mensagens do admin ----------
  function onState(s) {
    if (!gotState) {
      gotState = true;
      setStatus(statusPill, 'Conectado', 'ok');
    }
    renderRanking($('ranking'), s.singers || []);

    if (!s.current) {
      currentId = null;
      $('waiting').classList.remove('hidden');
      $('voting').classList.add('hidden');
      return;
    }

    const cur = s.current;
    localEnd = Date.now() + cur.endsIn; // tempo relativo: imune a relógio errado no celular

    if (currentId !== cur.singerId) {
      currentId = cur.singerId;
      sending = false;
      setScore(50);
      $('singer-name').textContent = cur.name;
      sayHello(); // o admin responde se este celular já tiver votado
    }

    $('waiting').classList.add('hidden');
    $('voting').classList.remove('hidden');
    renderVotingPanel();
  }

  function onAck(r) {
    if (r.type === 'status') {
      if (r.singerId && r.score != null && myVotes[r.singerId] == null) {
        myVotes[r.singerId] = r.score;
        saveJSON(MY_VOTES_KEY, myVotes);
        renderVotingPanel();
      }
      return;
    }
    if (r.type !== 'voteResult') return;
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
    if (!client.connected) {
      toast('Sem conexão. Aguarde reconectar e tente de novo.');
      return;
    }
    const score = +scoreInput.value;
    const singerId = currentId;
    const name = $('singer-name').textContent;
    if (!confirm(`Dar nota ${score} para ${name}?\n\nNão será possível alterar depois.`)) return;
    sending = true;
    renderVotingPanel();
    client.publish(T.vote, JSON.stringify({ voterId, singerId, score }), { qos: 1 });
    // Sem resposta em 8s → libera o botão para tentar de novo (o admin ignora voto duplicado).
    setTimeout(() => {
      if (sending && currentId === singerId) {
        sending = false;
        renderVotingPanel();
        toast('Sem resposta do admin. Tente de novo.');
      }
    }, 8000);
  });
})();
