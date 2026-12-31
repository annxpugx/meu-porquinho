/* O banco é a fonte da verdade sobre QUAIS lançamentos existem; o app guarda por cima só o que é decisão sua
   (categoria, viagem, mês, apagados). Este arquivo:
   1. concilia: o mesmo lançamento com duas identidades (ex.: lido pelo computador e pelo celular) fica um só;
   2. confere: compara o app com o total de cada fatura e com o saldo das contas, e mostra o que não bate;
   3. guarda cópias de segurança antes de cada mudança grande. */
(function () {
'use strict';
const D = window.MP_DADOS, r2 = v => Math.round(v * 100) / 100;
const dias = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;
let B = null; // última leitura do banco, resumida

// ---------------------------------------------------------------- leitura
window.lerBanco = async function (dados, hist, lido, mapa) {
  const b = { em: dados.sincronizadoEm || '', l: lido.txs.filter(t => t.src !== 'previsto').map(t => ({ id: t.id, acct: t.acct, date: t.date, month: t.month, amount: t.amount, desc: t.desc, inst: t.inst || null })), faturas: [], contas: [] };
  for (const it of dados.itens || []) for (const a of it.contas || []) {
    const acct = LeitorPluggy.contaPluggy(it, a, mapa); if (!acct || acct === '-' || acct === 'eqi') continue;
    for (const f of a.faturas || []) if (f.dueDate) b.faturas.push({ acct, mes: f.dueDate.slice(0, 7), total: +f.totalAmount || 0 });
    if (a.type !== 'CREDIT' && a.balance != null) {
      const raw = ((hist.contas[a.id] || {}).transacoes) || a.transacoes || [];
      b.contas.push({ acct, saldo: +a.balance, mov: raw.filter(t => t.status !== 'PENDING').map(t => ({ d: String(t.date).slice(0, 10), v: (t.type === 'DEBIT' || (t.type !== 'CREDIT' && t.amount < 0) ? -1 : 1) * Math.abs(+t.amount || 0) })) });
    }
  }
  B = b; await D.kvSet('banco', b);
};

// ---------------------------------------------------------------- conciliação
const doApp = t => t.demo || /^man:/.test(t.id); // criados por você: não vêm do banco
const GENERICO = /^(pix|boleto|enviado|recebido|pago|transferencia|transf|ted|tef|compra|pagamento|cartao|debito|credito|entre|contas|suas|servicos|telefone|internet|moradia|parcela|lancamento|para|com|via)$/;
const nomes = d => LeitorPluggy.semAcento(d || '').toLowerCase().replace(/\(?parcela.*$/, '').split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/^\d+$/.test(w) && !GENERICO.test(w));
// 1 = o nome é o mesmo, 0 = um dos dois não diz o nome ("Pix enviado"), -1 = nomes diferentes
function parecido(a, b) {
  const x = nomes(a), y = nomes(b); if (!x.length || !y.length) return 0;
  const X = x.join(''), Y = y.join(''), n = Math.min(6, X.length, Y.length);
  return X.includes(Y.slice(0, n)) || Y.includes(X.slice(0, n)) || x.some(w => w.length > 3 && y.includes(w)) ? 1 : -1;
}
// Qual cópia fica: a mesma regra em todos os aparelhos, senão cada um apagaria a do outro e o lançamento sumiria.
// Previsão perde de lançamento de verdade; código da Pluggy perde do código do extrato (o que o computador usa).
const peso = t => (PREVISTA.test(t.id) ? 2 : 0) + (/:pg/.test(t.id) ? 1 : 0);
const fica = (a, b) => (peso(a) - peso(b) || (a.id < b.id ? -1 : 1)) < 0;
function junta(f, x) { // f fica, x sai; state.mesmos guarda "este código é aquele lançamento"
  juntaMarcas(f, x); if (x.contaDe && !f.contaDe) f.contaDe = x.contaDe; if (!f.inst && x.inst) f.inst = x.inst;
  const M = state.mesmos = Object.assign({}, state.mesmos);
  for (const k in M) if (M[k] === x.id) M[k] = f.id;
  delete M[f.id]; M[x.id] = f.id;
}
// Lançamento que o banco não reconhece por código, mas igual a um dele: mesma conta e valor, no mesmo dia (ou até 3 dias,
// se o nome for o mesmo). Cada um do banco casa com um só. Na dúvida não junta: aparece na Conferência para você ver.
window.conciliar = function () {
  if (!B || !B.l.length) return 0;
  const porId = new Map(state.txs.map(t => [t.id, t])), M0 = state.mesmos || {}, tirar = new Set(), usado = new Set(), pares = [], G = {};
  for (const t of state.txs) { const f = porId.get(M0[t.id]); if (f && f !== t && !tirar.has(f)) { junta(f, t); tirar.add(t); } } // o outro aparelho trouxe de volta
  const M = state.mesmos || {}, conhecido = new Set();
  for (const b of B.l) { conhecido.add(b.id); if (M[b.id]) conhecido.add(M[b.id]); }
  for (const b of B.l) if (porId.has(b.id) && !tirar.has(porId.get(b.id))) { const k = b.acct + '|' + b.amount.toFixed(2); (G[k] = G[k] || []).push(b); }
  for (const t of state.txs) {
    if (conhecido.has(t.id) || tirar.has(t) || doApp(t)) continue;
    for (const b of G[t.acct + '|' + (+t.amount).toFixed(2)] || []) {
      const d = dias(t.date, b.date), x = porId.get(b.id), n = parecido(t.desc, x.desc);
      if (d > 3 || n < 0 || (d > 0 && n < 1)) continue;
      if (t.inst && x.inst && (t.inst.n !== x.inst.n || t.inst.t !== x.inst.t)) continue;
      pares.push({ t, x, p: d + (n ? 0 : 0.5) });
    }
  }
  pares.sort((a, b) => a.p - b.p || (a.t.id < b.t.id ? -1 : a.t.id > b.t.id ? 1 : a.x.id < b.x.id ? -1 : 1));
  for (const { t, x } of pares) {
    if (usado.has(t) || usado.has(x)) continue; usado.add(t); usado.add(x);
    if (fica(t, x)) { junta(t, x); tirar.add(x); } else { junta(x, t); tirar.add(t); }
  }
  if (tirar.size) { state.txs = state.txs.filter(t => !tirar.has(t)); cache = null; }
  return tirar.size;
};

// ---------------------------------------------------------------- conferência
// o que está só de um lado, já sem os pares de mesmo valor no mesmo mês (a mesma parcela com outra data)
function sobras(acct, m) {
  const fora = new Set(state.apagados || []), M = state.mesmos || {}, ids = new Set(B.l.flatMap(b => M[b.id] ? [b.id, M[b.id]] : [b.id])), aqui = new Set(state.txs.map(t => t.id)), mes = t => t.mesPago || t.monthOrig || t.month;
  const app = state.txs.filter(t => t.acct === acct && mes(t) === m && !ids.has(t.id)), banco = B.l.filter(b => b.acct === acct && b.month === m && !aqui.has(b.id) && !aqui.has(M[b.id]) && !fora.has(b.id) && !fora.has(M[b.id]));
  for (const b of banco.slice()) { const i = app.findIndex(t => Math.abs(t.amount - b.amount) <= 0.15); if (i >= 0) { app.splice(i, 1); banco.splice(banco.indexOf(b), 1); } }
  return { app_: app, banco_: banco };
}
window.conferencia = function () {
  if (!B) return null;
  const cur = curMonth(), ini = addMonth(cur, -5), F = [], C = [];
  for (const f of B.faturas) {
    if (f.mes < ini || f.mes > cur) continue;
    const ts = state.txs.filter(t => t.acct === f.acct && t.month === f.mes && t.cat !== 'fatura'), app = r2(-ts.reduce((a, t) => a + t.amount, 0)), dif = r2(app - f.total);
    F.push(Object.assign({ acct: f.acct, mes: f.mes, banco: f.total, app, dif, ok: Math.abs(dif) <= 1 }, Math.abs(dif) <= 1 ? {} : sobras(f.acct, f.mes)));
  }
  for (const c of B.contas) { if (!c.mov.length) continue; // de hoje para trás: se algum dia fecha negativo, falta ou sobra algo no que o banco informou
    const porDia = {}; c.mov.forEach(x => { porDia[x.d] = (porDia[x.d] || 0) + x.v; });
    let s = c.saldo, min = 0, dia = '';
    for (const d of Object.keys(porDia).sort().reverse()) { if (d < ini + '-01') break; if (r2(s) < min - 0.005) { min = r2(s); dia = d; } s -= porDia[d]; }
    const rep = {}; c.mov.forEach(x => { if (Math.abs(x.v) >= 20 && x.d >= ini + '-01') { const k = x.d + '|' + x.v.toFixed(2); rep[k] = (rep[k] || 0) + 1; } });
    C.push({ acct: c.acct, min, dia, ok: min > -1, iguais: Object.entries(rep).filter(([, n]) => n > 1).map(([k, n]) => ({ d: k.split('|')[0], v: +k.split('|')[1], n })) });
  }
  F.sort((a, b) => b.mes.localeCompare(a.mes) || a.acct.localeCompare(b.acct));
  return { em: B.em, F, C, ruins: F.filter(x => !x.ok).length + C.filter(x => !x.ok).length };
};
const dm = d => d.slice(8, 10) + '/' + d.slice(5, 7);
const linhas = (t, l) => l.length ? `<p class="in-nota"><b>${t}</b></p>${l.slice(0, 12).map(x => `<div class="in-cl"><span>${esc(x.desc)}<small>${dm(x.date)}</small></span><b>${fmt(-x.amount)}</b></div>`).join('')}` : '';
window.viewConferir = function () {
  const R = conferencia();
  if (!R) return '<section class="card"><h2>Ainda não dá para conferir</h2><p class="in-p">Toque em Sincronizar para ler o banco. Depois volte aqui.</p></section>';
  let h = `<section class="card"><h1 class="in-h1">${R.ruins ? `${R.ruins} ${R.ruins > 1 ? 'pontos' : 'ponto'} para olhar` : 'Tudo bate com o banco'}</h1><p class="in-p">Comparo o app com o total de cada fatura e com o saldo das contas, dos últimos 6 meses. Leitura do banco: ${R.em ? new Date(R.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}.</p></section>`;
  h += `<section class="card"><h2>Faturas do cartão</h2>${R.F.map(x => `<details class="in-loja" ${x.ok ? '' : 'data-ruim'}><summary><span><b>${esc(acctById(x.acct).name)} · ${ml(x.mes)}</b><small>banco ${fmt(x.banco)} · app ${fmt(x.app)}</small></span><b class="${x.ok ? 'pos' : 'neg'}">${x.ok ? '✓' : (x.dif > 0 ? '+' : '−') + fmt(Math.abs(x.dif))}</b></summary>
    ${x.ok ? '<p class="in-nota">Bate com o banco.</p>' : `<p class="in-nota">O app tem ${fmt(Math.abs(x.dif))} a ${x.dif > 0 ? 'mais' : 'menos'} que a fatura.</p>${linhas('Só no app', x.app_ || [])}${linhas('Só no banco', x.banco_ || [])}${(x.app_ || []).length + (x.banco_ || []).length ? '' : '<p class="in-nota">Os lançamentos são os mesmos. A diferença pode ser juros, saldo anterior ou uma compra contada na fatura vizinha.</p>'}`}</details>`).join('') || '<p class="in-p">O banco não informou faturas.</p>'}</section>`;
  h += `<section class="card"><h2>Saldo das contas</h2>${R.C.map(c => `<div class="in-cl"><span><b>${esc(acctById(c.acct).name)}</b><small>${c.ok ? 'os lançamentos explicam o saldo de hoje' : `pelos lançamentos, a conta teria ficado em <span style="white-space:nowrap">${fmt(c.min)}</span> em ${dm(c.dia)}. Se você não usou limite, o banco informou algo errado.`}</small>${c.iguais.map(i => `<small>${i.n} iguais em ${dm(i.d)}: ${fmt(i.v)}. Confira no extrato.</small>`).join('')}</span><b class="${c.ok ? 'pos' : 'neg'}">${c.ok ? '✓' : '!'}</b></div>`).join('') || '<p class="in-p">Sem saldo informado.</p>'}</section>`;
  return h + `<section class="card"><h2>Cópias de segurança</h2><p class="in-p">O app guarda uma cópia antes de cada sincronização com mudanças. Ficam só neste celular.</p><div id="mpCopias"></div></section>`;
};
window.ligarConferir = async function () {
  if (!D) return; const l = await D.kvGet('copias') || [], el = document.getElementById('mpCopias'); if (!el) return;
  el.innerHTML = l.map((c, i) => `<div class="in-cl"><span>${new Date(c.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}<small>${c.n} lançamentos · ${esc(c.motivo)}</small></span><button data-copia="${i}">Voltar</button></div>`).join('') || '<p class="in-nota">Nenhuma ainda.</p>';
  el.querySelectorAll('[data-copia]').forEach(b => b.onclick = async () => {
    const c = l[+b.dataset.copia]; if (!confirm(`Voltar o app para ${new Date(c.em).toLocaleString('pt-BR')}? O que mudou depois disso será trocado, também no outro aparelho.`)) return;
    await guardarCopia('antes de voltar uma cópia'); state = JSON.parse(c.s); save(); render(); toast('Cópia recuperada 🐷');
  });
};

// ---------------------------------------------------------------- cópias de segurança
let fila = Promise.resolve();
window.guardarCopia = function (motivo) {
  if (!state.txs.some(t => !t.demo)) return fila;
  const s = JSON.stringify(state), n = state.txs.length, em = Date.now(); // a foto é tirada agora, antes de qualquer mudança
  return fila = fila.then(async () => {
    const l = await D.kvGet('copias') || []; if (l[0] && l[0].s === s) return;
    // as 3 últimas e mais uma por dia (a mais antiga de cada dia), até 7
    const dia = c => new Date(c.em).toDateString(), todas = [{ em, motivo, n, s }, ...l];
    await D.kvSet('copias', todas.filter((c, i) => i < 3 || !todas.slice(i + 1).some(o => dia(o) === dia(c))).slice(0, 7));
  }).catch(e => console.error('cópia de segurança:', e));
};

// ---------------------------------------------------------------- ao abrir
(async () => {
  try {
    if (!D) return; // aberto no computador, sem a leitura do celular
    { const b = await D.kvGet('banco'); if (!B) B = b || null; }
    if (!B) { const u = await D.kvGet('ultimaSinc'); if (u) { await D.aplicar(u, await D.kvGet('historico') || { contas: {} }); render(); return; } } // primeira vez: usa a última leitura guardada
    if (!B) return;
    await guardarCopia('ao abrir'); const n = conciliar();
    if (n) { save(); render(); toast(n + (n > 1 ? ' lançamentos repetidos retirados' : ' lançamento repetido retirado')); }
  } catch (e) { console.error(e); }
})();
})();
