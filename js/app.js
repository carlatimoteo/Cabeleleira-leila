(() => {
  const API = '/api/agendamentos.php';
  const $ = (id) => document.getElementById(id);

  const form = $('formAgendamento');
  const campos = ['nome', 'telefone', 'email', 'servico', 'data', 'horario'];
  const msg = $('msg');
  const lista = $('lista');
  const HORARIOS = ['09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00'];

  /* ---------- Interface ---------- */
  $('ano').textContent = new Date().getFullYear();

  const topo = $('topo');
  window.addEventListener('scroll', () => topo.classList.toggle('scrolled', window.scrollY > 60));
  $('menuBtn').addEventListener('click', () => $('menu').classList.toggle('aberto'));
  $('menu').addEventListener('click', () => $('menu').classList.remove('aberto'));

  // Data mínima = hoje
  const hoje = new Date();
  $('data').min = hoje.toISOString().split('T')[0];

  function preencherHorarios(ocupados = []) {
    const sel = $('horario');
    const atual = sel.value;
    sel.innerHTML = '<option value="">Selecione...</option>';
    HORARIOS.forEach((h) => {
      const o = document.createElement('option');
      o.value = h;
      const indisponivel = ocupados.includes(h) && h !== atual;
      o.textContent = indisponivel ? `${h} (ocupado)` : h;
      o.disabled = indisponivel;
      sel.appendChild(o);
    });
    sel.value = atual;
  }
  preencherHorarios();

  // Máscara de telefone
  function mascara(v) {
    v = v.replace(/\D/g, '').slice(0, 11);
    if (v.length > 10) return v.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
    if (v.length > 6) return v.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3');
    if (v.length > 2) return v.replace(/(\d{2})(\d{0,5})/, '($1) $2');
    return v;
  }
  [$('telefone'), $('buscaTelefone')].forEach((el) =>
    el.addEventListener('input', () => (el.value = mascara(el.value)))
  );

  // Horários ocupados ao escolher data
  $('data').addEventListener('change', async () => {
    const d = $('data').value;
    if (!d) return;
    try {
      const r = await fetch(`${API}?acao=ocupados&data=${encodeURIComponent(d)}`);
      const j = await r.json();
      preencherHorarios(j.ocupados || []);
    } catch (e) { preencherHorarios(); }
  });

  /* ---------- Validação ---------- */
  function erro(campo, texto) {
    const el = $(campo);
    const small = document.querySelector(`.erro[data-for="${campo}"]`);
    el.classList.toggle('invalido', !!texto);
    if (small) small.textContent = texto || '';
    return !texto;
  }

  function validar() {
    let ok = true;
    const nome = $('nome').value.trim();
    const tel = $('telefone').value.replace(/\D/g, '');
    const email = $('email').value.trim();

    ok = erro('nome', nome.length < 3 ? 'Informe seu nome completo.' : '') && ok;
    ok = erro('telefone', tel.length < 10 ? 'Telefone inválido.' : '') && ok;
    ok = erro('email', email && !/^\S+@\S+\.\S+$/.test(email) ? 'E-mail inválido.' : '') && ok;
    ok = erro('servico', !$('servico').value ? 'Escolha um serviço.' : '') && ok;

    const d = $('data').value;
    let msgData = '';
    if (!d) msgData = 'Escolha a data.';
    else {
      const dt = new Date(d + 'T12:00:00');
      if (dt < new Date(new Date().setHours(0, 0, 0, 0))) msgData = 'Data no passado.';
      else if ([0, 1].includes(dt.getDay())) msgData = 'Fechado aos domingos e segundas.';
    }
    ok = erro('data', msgData) && ok;
    ok = erro('horario', !$('horario').value ? 'Escolha o horário.' : '') && ok;
    return ok;
  }

  campos.forEach((c) => $(c).addEventListener('input', () => erro(c, '')));

  /* ---------- Mensagens ---------- */
  function aviso(texto, tipo) {
    msg.textContent = texto;
    msg.className = 'msg ' + (tipo || '');
  }

  /* ---------- CREATE / UPDATE ---------- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    aviso('');
    if (!validar()) return;

    const id = $('id').value;
    const dados = {
      nome: $('nome').value.trim(),
      telefone: $('telefone').value.replace(/\D/g, ''),
      email: $('email').value.trim() || null,
      servico: $('servico').value,
      data: $('data').value,
      horario: $('horario').value,
      observacoes: $('observacoes').value.trim() || null,
    };

    const btn = $('btnSalvar');
    btn.disabled = true;
    btn.textContent = 'Salvando...';

    try {
      const r = await fetch(id ? `${API}?id=${encodeURIComponent(id)}` : API, {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro || 'Erro ao salvar.');

      aviso(id ? 'Agendamento alterado com sucesso! ✅' : 'Agendamento confirmado! Te esperamos 💖', 'ok');
      const tel = dados.telefone;
      sairEdicao();
      form.reset();
      preencherHorarios();
      $('buscaTelefone').value = mascara(tel);
      buscar();
    } catch (err) {
      aviso(err.message, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = $('id').value ? 'Salvar alterações' : 'Confirmar agendamento';
    }
  });

  /* ---------- READ ---------- */
  async function buscar() {
    const tel = $('buscaTelefone').value.replace(/\D/g, '');
    if (tel.length < 10) {
      lista.innerHTML = '<li class="vazio">Digite um telefone válido.</li>';
      return;
    }
    lista.innerHTML = '<li class="vazio">Buscando...</li>';
    try {
      const r = await fetch(`${API}?acao=buscar&telefone=${tel}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro || 'Erro na busca.');
      renderizar(j.dados || []);
    } catch (err) {
      lista.innerHTML = `<li class="vazio">${err.message}</li>`;
    }
  }

  function esc(s) {
    const d = document.createElement('div');
    d.textContent = s ?? '';
    return d.innerHTML;
  }

  let cache = [];
  function renderizar(itens) {
    cache = itens;
    if (!itens.length) {
      lista.innerHTML = '<li class="vazio">Nenhum agendamento encontrado.</li>';
      return;
    }
    lista.innerHTML = itens.map((a) => {
      const [y, m, d] = a.data.split('-');
      const cancelado = a.status === 'cancelado';
      return `<li class="item">
        <span class="tag ${cancelado ? 'cancelado' : ''}">${cancelado ? 'Cancelado' : 'Confirmado'}</span>
        <strong>${esc(a.servico)}</strong>
        <span>${d}/${m}/${y} às ${esc(a.horario.slice(0, 5))} · ${esc(a.nome)}</span>
        ${cancelado ? '' : `<div class="item-acoes">
          <button class="b-editar" data-editar="${a.id}">Alterar</button>
          <button class="b-cancelar" data-cancelar="${a.id}">Cancelar</button>
        </div>`}
      </li>`;
    }).join('');
  }

  $('btnBuscar').addEventListener('click', buscar);
  $('buscaTelefone').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscar(); });

  lista.addEventListener('click', async (e) => {
    const ed = e.target.dataset.editar;
    const ca = e.target.dataset.cancelar;
    if (ed) entrarEdicao(cache.find((x) => String(x.id) === ed));
    if (ca && confirm('Deseja cancelar este agendamento?')) {
      try {
        const r = await fetch(`${API}?id=${encodeURIComponent(ca)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'cancelado' }),
        });
        if (!r.ok) throw new Error((await r.json()).erro);
        aviso('Agendamento cancelado.', 'ok');
        buscar();
      } catch (err) { aviso(err.message || 'Erro ao cancelar.', 'err'); }
    }
  });

  /* ---------- Modo edição ---------- */
  async function entrarEdicao(a) {
    if (!a) return;
    $('id').value = a.id;
    $('nome').value = a.nome;
    $('telefone').value = mascara(a.telefone);
    $('email').value = a.email || '';
    $('servico').value = a.servico;
    $('data').value = a.data;
    $('observacoes').value = a.observacoes || '';
    $('tituloForm').textContent = 'Alterar agendamento';
    $('btnSalvar').textContent = 'Salvar alterações';
    $('btnCancelarEdicao').hidden = false;
    form.classList.add('editando');

    try {
      const r = await fetch(`${API}?acao=ocupados&data=${a.data}`);
      const j = await r.json();
      $('horario').value = '';
      preencherHorarios((j.ocupados || []).filter((h) => h !== a.horario.slice(0, 5)));
    } catch (e) { preencherHorarios(); }
    $('horario').value = a.horario.slice(0, 5);
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function sairEdicao() {
    $('id').value = '';
    $('tituloForm').textContent = 'Novo agendamento';
    $('btnSalvar').textContent = 'Confirmar agendamento';
    $('btnCancelarEdicao').hidden = true;
    form.classList.remove('editando');
  }

  $('btnCancelarEdicao').addEventListener('click', () => {
    sairEdicao();
    form.reset();
    preencherHorarios();
    aviso('');
  });
})();
