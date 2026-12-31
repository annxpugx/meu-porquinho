/* Telas do celular para acompanhar gastos e tendências:
   Início (o que cresce e o que diminui), Gastos (cada mês), Lançamentos e Mais (todo o resto, com o Futuro).
   Investir não é gastar: em todas as contas daqui, sobra = renda − gastos. */
(function () {
'use strict';
const CEL = () => innerWidth <= 860;
const el = id => document.getElementById(id);
const mesNome = m => MNL[+m.slice(5, 7) - 1], mesMin = m => mesNome(m).toLowerCase();
const mesAno = m => mesMin(m) + (m.slice(0, 4) === curMonth().slice(0, 4) ? '' : ' de ' + m.slice(0, 4));
const med = a => { const b = a.slice().sort((x, y) => x - y), n = b.length; return !n ? 0 : n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const media = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const red = v => fmt0(Math.round(v / 10) * 10); // estimativas em dezenas: não fingem precisão
const lista = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1];

// ---------------------------------------------------------------- contas
const OCASIAO = ['viagem', 'extra'];                 // não são rotina
const gasto = (s, c) => s.byCat[c] || 0;
const rotina = s => s.exp - OCASIAO.reduce((a, c) => a + gasto(s, c), 0);
// até 6 meses completos antes de m: é com eles que se diz o que é "normal"
const mesesAntes = m => { const cur = curMonth(), ff = firstFull(); return allMonths().filter(x => x < m && x < cur && x >= ff).slice(-6); };
function normal(m) {
  const ms = mesesAntes(m); if (ms.length < 2) return null;
  return { n: ms.length, rotina: med(ms.map(x => rotina(summ(x)))), cat: id => med(ms.map(x => gasto(summ(x), id))) };
}
function mesDoInicio() { // o atual; se ele ainda não tem gasto nenhum, o anterior
  const cur = curMonth(), ms = allMonths().filter(m => m <= cur);
  return ms.slice().reverse().find(m => summ(m).exp > 0) || ms[ms.length - 1];
}
const loja = d => (d || '').replace(/\(?\s*parcela.*$/i, '').split(/\s{2,}/)[0].replace(/^(pix enviado|pix recebido|compra no (débito|debito|crédito|credito))\s*[:\-–]?\s*/i, '').trim() || d;
// no cartão a mesma loja vem escrita de vários jeitos (com cidade, em maiúsculas, com o número da parcela)
const chaveLoja = t => (acctById(t.acct).kind === 'card' && lojaChave(t.desc)) || descKey(t.desc);
function lojas(txs) {
  const g = {};
  for (const t of txs) { const k = chaveLoja(t), x = g[k] || (g[k] = { nome: loja(t.desc), v: 0, n: 0, l: [] }); x.v -= t.amount; x.n++; x.l.push(t); }
  return Object.values(g).sort((a, b) => b.v - a.v);
}
const txsCat = (m, c) => summ(m).txs.filter(t => t.cat === c);
// Tendência: média dos 3 últimos meses completos contra a dos 3 anteriores. Só é "crescendo" ou "diminuindo" quando
// a mudança continua de pé sem o mês mais alto; um mês fora da curva sozinho é pico, não tendência.
function tendencias() {
  const { R, P } = periodos(); if (R.length < 3 || P.length < 2) return null;
  const compara = f => {
    const a = R.map(f), b = P.map(f), r = media(a), p = media(b), d = r - p, semMaior = l => (l.reduce((x, y) => x + y, 0) - Math.max(...l)) / (l.length - 1);
    let tipo = 'igual', pico = '';
    if (Math.abs(d) > Math.max(40, p * 0.1)) {
      const firme = (d > 0 ? semMaior(a) - p : semMaior(b) - r) > Math.max(20, p * 0.05);
      if (firme) tipo = d > 0 ? 'sobe' : 'desce';
      else { tipo = 'pico'; const ms = d > 0 ? R : P, l = d > 0 ? a : b; pico = ms[l.indexOf(Math.max(...l))]; }
    }
    return { r, p, d, tipo, pico };
  };
  const cs = cats('expense').filter(c => !OCASIAO.includes(c.id) && c.id !== 'aclass').map(c => Object.assign({ c }, compara(m => gasto(summ(m), c.id)))).filter(x => x.r > 0.5 || x.p > 0.5);
  const de = t => cs.filter(x => x.tipo === t).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  return { R, P, geral: compara(m => rotina(summ(m))), ocasiao: compara(m => summ(m).exp - rotina(summ(m))), sobe: de('sobe'), desce: de('desce'), pico: de('pico'), igual: cs.filter(x => x.tipo === 'igual').sort((a, b) => b.r - a.r) };
}
// dentro da categoria, quais lojas mudaram (média por mês)
function lojasMudaram(id, T) {
  const g = {}, junta = (ms, k) => ms.forEach(m => txsCat(m, id).forEach(t => { const q = chaveLoja(t), x = g[q] || (g[q] = { nome: loja(t.desc), r: 0, p: 0 }); x[k] -= t.amount / ms.length; }));
  junta(T.P, 'p'); junta(T.R, 'r');
  return Object.values(g).map(x => Object.assign(x, { d: x.r - x.p })).filter(x => Math.abs(x.d) >= 15).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
}
function reservas() { // contas + investimentos, pela leitura mais recente
  const p = {}; (state.saldos || []).forEach(x => { p[x.acct] = x; });
  Object.entries(state.saldoManual || {}).forEach(([a, x]) => { if (a !== 'eqi' && (!p[a] || x.data >= p[a].data)) p[a] = x; });
  delete p.eqi;
  const contas = Object.values(p).reduce((a, x) => a + (+x.valor || 0), 0), q = eqiTotal(), inv = q ? q.valor : 0;
  return { contas, inv, total: contas + inv, tem: Object.keys(p).length > 0 || !!q };
}
// renda e gastos de um mês típico, e o que muda quando cada fonte de renda acaba
function futuro() {
  const cur = curMonth(), ms = mesesAntes(cur); if (ms.length < 2) return null;
  const P = state.settings.plan || {}, inc = P.inc || {};
  const fontes = cats('income').filter(c => !['outras_rec', 'entrada_aclass'].includes(c.id) || (inc[c.id] || {}).v).map(c => {
    const vs = ms.map(m => gasto(summ(m), c.id)).filter(v => v > 0.5), p = inc[c.id] || {};
    return { c, v: p.v != null ? p.v : vs.length * 2 >= ms.length ? med(vs) : 0, fim: p.end || '', manual: p.v != null };
  }).filter(x => x.v > 0);
  const dia = med(ms.map(m => rotina(summ(m)))), viagens = media(ms.map(m => gasto(summ(m), 'viagem')));
  const poupa = combinados().reduce((a, x) => a + x.economia, 0);
  const renda = m => fontes.reduce((a, x) => a + (!x.fim || m <= x.fim ? x.v : 0), 0);
  const sai = dia + viagens - poupa;
  const fins = [...new Set(fontes.filter(x => x.fim && x.fim >= cur).map(x => x.fim))].sort();
  const fases = [cur, ...fins.map(f => addMonth(f, 1))].map((de, i) => ({ de, ate: fins[i] || '', renda: renda(de), res: renda(de) - sai, acaba: i ? fontes.filter(x => x.fim === fins[i - 1]) : [] }));
  return { cur, ms, fontes, dia, viagens, poupa, sai, fases, prox: fases[1] || null, foco: fases[1] || fases[0] };
}

// ---------------------------------------------------------------- combinados: um limite por mês para um hábito
const ehGasto = c => t => t.cat === c && t.amount < 0;
const APP = /uber|\b99\b|99app|99 pop|pop \d|cabify/i, DELIV = /ifood|ifd|99food|rappi|ze delivery|delivery/i;
const HABITOS = [
  { id: 'corridas', i: '🚗', nome: 'Corridas de app', f: t => ehGasto('transporte')(t) && APP.test(t.desc), k: 0.4, un: ['corrida', 'corridas'] },
  { id: 'delivery', i: '🛵', nome: 'Delivery', f: t => ehGasto('restaurante')(t) && DELIV.test(t.desc), k: 0.5, un: ['pedido', 'pedidos'] },
  { id: 'bares', i: '🍜', nome: 'Restaurantes e bares', f: t => ehGasto('restaurante')(t) && !DELIV.test(t.desc), k: 0.25, un: ['vez', 'vezes'] },
  { id: 'compras', i: '🛍️', nome: 'Compras online', f: ehGasto('compras'), k: 0.3, un: ['compra', 'compras'] },
  { id: 'roupas', i: '👗', nome: 'Roupas', f: ehGasto('vestuario'), k: 0.3, un: ['compra', 'compras'] },
  { id: 'cuidados', i: '💅', nome: 'Cuidados pessoais', f: ehGasto('cuidados'), k: 0.25, un: ['vez', 'vezes'] },
  { id: 'lazer', i: '🎮', nome: 'Lazer', f: ehGasto('lazer'), k: 0.25, un: ['vez', 'vezes'] },
  { id: 'assinaturas', i: '📺', nome: 'Assinaturas', f: ehGasto('assinaturas'), k: 0.25, un: ['cobrança', 'cobranças'] },
];
const noMes = (h, m) => (index().by[m] || []).filter(h.f);
const soma = l => l.reduce((a, t) => a - t.amount, 0);
function habitos() {
  const ms = mesesAntes(curMonth()).slice(-3); if (ms.length < 2) return [];
  return HABITOS.map(h => {
    const l = ms.flatMap(m => noMes(h, m)), v = soma(l) / ms.length, n = l.length / ms.length;
    return { h, v, n, limite: Math.round(v * (1 - h.k) / 10) * 10, economia: v - Math.round(v * (1 - h.k) / 10) * 10 };
  }).filter(x => x.v >= 80).sort((a, b) => b.economia - a.economia);
}
const guardados = () => state.settings.combinados || {};
function combinados() {
  const G = guardados(), H = habitos();
  return HABITOS.filter(h => G[h.id]).map(h => { const x = H.find(y => y.h === h), lim = G[h.id].limite; return { h, limite: lim, economia: Math.max(0, (x ? x.v : 0) - lim) }; });
}
function combinar(id, limite) {
  const G = Object.assign({}, guardados()); if (limite == null) delete G[id]; else { // se o mês atual já passou do limite, vale a partir do próximo
    const cur = curMonth(); G[id] = { limite, desde: soma(noMes(HABITOS.find(h => h.id === id), cur)) > limite ? addMonth(cur, 1) : cur }; }
  state.settings.combinados = G; save(); refaz();
}
const refaz = () => { const y = scrollY; render(); scrollTo(0, y); };

// ---------------------------------------------------------------- peças
const vazio = () => emptyState();
const ir = (tab, f) => { ui.tab = tab; location.hash = tab; if (f) ui.f = Object.assign({ month: '', acct: '', cat: '', q: '' }, f); render(); scrollTo(0, 0); };
const porco = ok => `<div class="in-porco">${ok ? pig(3) : `<div class="pigwrap">${spr(PIG_WORRY, 3)}</div>`}</div>`;
const barra = (v, max, cor) => `<div class="in-bar"><i style="width:${Math.max(0, Math.min(100, max ? v / max * 100 : 0))}%;background:${cor}"></i></div>`;
const NUMEROS = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis'];
function linhaCat(x, m, sub) {
  return `<button class="in-lin" data-cat="${x.c.id}" data-m="${m}"><span class="in-ic" style="background:${x.c.color}33">${ico(x.c.id)}</span>
    <span class="in-tx"><b>${esc(catById(x.c.id).name)}</b><small>${sub}</small></span><span class="in-vl">${fmt0(x.v)}</span></button>`;
}
// a frase que explica o mês
function frase(m) {
  const s = summ(m), N = normal(m), and = m === curMonth(); if (!N) return '';
  const oc = OCASIAO.map(c => gasto(s, c)).reduce((a, b) => a + b, 0), r = rotina(s), d = r - N.rotina, perto = Math.abs(d) <= Math.max(100, N.rotina * 0.08);
  const nomes = lista(OCASIAO.filter(c => gasto(s, c) > 0.5).map(c => c === 'viagem' ? 'viagens' : 'gastos extraordinários'));
  const pre = oc > 100 ? `Tirando ${nomes} (${fmt0(oc)}), o` : 'O';
  if (and && d < 0 && !perto) return `${pre} dia a dia somou ${fmt0(r)}. Num mês normal vai a cerca de ${red(N.rotina)}.`;
  if (perto) return `${pre} seu dia a dia ficou no normal: ${fmt0(r)}.`;
  return `${pre} seu dia a dia ficou <b>${red(Math.abs(d))} ${d > 0 ? 'acima' : 'abaixo'} do normal</b>.`;
}

// ---------------------------------------------------------------- Início
const faixa = ms => ms.length > 1 ? `${MN[+ms[0].slice(5, 7) - 1]} a ${MN[+ms[ms.length - 1].slice(5, 7) - 1]}` : ml(ms[0]);
const variou = x => `<span class="in-var ${x.d > 0 ? 'neg' : 'pos'}">${x.d > 0 ? '▲' : '▼'} ${fmt0(Math.abs(x.d))}</span>`;
function mini(id, T) { // os 6 meses comparados, os 3 últimos em cor
  const ms = [...T.P, ...T.R], v = ms.map(m => Math.max(0, gasto(summ(m), id))), mx = Math.max(1, ...v), sobe = media(v.slice(T.P.length)) > media(v.slice(0, T.P.length));
  return `<span class="in-mini" aria-hidden="true">${v.map((x, i) => `<i style="height:${x / mx * 100}%;background:${i < T.P.length ? '#dccfe0' : sobe ? '#ff7d9f' : '#4fc08d'}"></i>`).join('')}</span>`;
}
function linhaTend(x, T) {
  const l = lojasMudaram(x.c.id, T).find(y => (y.d > 0) === (x.d > 0));
  const sub = x.tipo === 'pico' ? `pico em ${mesMin(x.pico)}${x.d < 0 ? ', já passou' : ''}` : `${fmt0(x.p)} → ${fmt0(x.r)}`;
  return `<button class="in-lin" data-tend="${x.c.id}"><span class="in-ic" style="background:${x.c.color}33">${ico(x.c.id)}</span>
    <span class="in-tx"><b>${esc(catById(x.c.id).name)}</b><small>${sub}</small>${x.tipo !== 'pico' && l && Math.abs(l.d) >= Math.abs(x.d) * 0.3 ? `<small class="in-cort">${esc(l.nome)}</small>` : ''}</span>
    ${mini(x.c.id, T)}${x.tipo === 'pico' ? '' : variou(x)}</button>`;
}
let verIguais = false;
function viewInicio() {
  const m = mesDoInicio(); if (!m) return vazio();
  const s = summ(m), and = m === curMonth(), sob = s.inc - s.exp, T = tendencias(), C = combinados();
  let h = state.txs.some(t => t.demo) ? '<p class="in-nota">Você está vendo dados de exemplo.</p>' : '';
  if (T) {
    const g = T.geral, estavel = Math.abs(g.d) <= Math.max(100, g.p * 0.05), ms = allMonths().filter(x => x <= curMonth()).slice(-12), mx = Math.max(1, ...ms.map(x => summ(x).exp)), oc = T.ocasiao;
    const pc = g.p ? Math.round(Math.abs(g.d / g.p) * 100) : 0;
    h += `<section class="card in-hero ${estavel ? '' : g.d > 0 ? 'ruim' : 'bom'}">${porco(estavel || g.d < 0)}<div class="in-sob">Seus gastos do dia a dia</div>
      <h1>${estavel ? 'Estão <b>estáveis</b>' : `Estão ${g.d > 0 ? 'subindo' : 'caindo'}<b>${g.d > 0 ? '▲' : '▼'} ${pc}%</b>`}</h1>
      <p class="in-comp">De <b>${red(g.p)}</b> para <b>${red(g.r)}</b> por mês<small>média de ${faixa(T.R)}, comparada com ${faixa(T.P)}</small></p>
      ${!estavel && g.tipo === 'pico' ? `<p>A diferença vem de um mês só: ${mesMin(g.pico)}.</p>` : ''}
      <div class="in-meses in-ev">${ms.map(x => { const q = summ(x), ro = Math.max(0, rotina(q)), o = Math.max(0, q.exp - rotina(q));
        return `<button data-vermes="${x}" aria-label="${mesNome(x)}: gastou ${fmt0(q.exp)}"><span class="in-col pilha"><i style="height:${o / mx * 100}%;background:#cdbcf5"></i><i style="height:${ro / mx * 100}%;background:${T.R.includes(x) ? '#ff7d9f' : '#ffc4d4'}"></i></span>${MN[+x.slice(5, 7) - 1]}${x === curMonth() ? '*' : ''}</button>`; }).join('')}</div>
      <div class="legend in-leg"><span><span class="dot" style="background:#ff7d9f"></span>dia a dia</span><span><span class="dot" style="background:#cdbcf5"></span>viagens e extraordinários</span></div>
      ${oc.r > 50 || oc.p > 50 ? `<p class="in-inv">Viagens e extraordinários, à parte: ${red(oc.p)} → ${red(oc.r)} por mês.</p>` : ''}</section>`;
    const bloco = (t, l, cor) => l.length ? `<section class="card"><h2 class="${cor}">${t}</h2>${l.map(x => linhaTend(x, T)).join('')}</section>` : '';
    h += bloco('▲ Crescendo por mês', T.sobe, 'neg') + bloco('▼ Diminuindo por mês', T.desce, 'pos');
    if (!T.sobe.length && !T.desce.length) h += '<section class="card"><h2>Nenhuma categoria mudou de patamar</h2><p class="in-p">Nada subiu ou caiu de forma constante nos últimos meses.</p></section>';
    h += bloco('Pico de um mês só', T.pico, '');
    if (T.igual.length) h += `<section class="card in-est"><button class="in-cl" id="inIguais" aria-expanded="${verIguais}"><span><b>Estáveis</b><small>${T.igual.length} ${T.igual.length > 1 ? 'categorias' : 'categoria'} sem mudança relevante</small></span><b>${verIguais ? '−' : '+'}</b></button>
      ${verIguais ? T.igual.map(x => `<button class="in-lin" data-tend="${x.c.id}"><span class="in-ic" style="background:${x.c.color}33">${ico(x.c.id)}</span><span class="in-tx"><b>${esc(catById(x.c.id).name)}</b></span><span class="in-vl">${fmt0(x.r)}</span></button>`).join('') : ''}</section>`;
  } else h += '<section class="card"><h2>As tendências aparecem com 5 meses completos</h2><p class="in-p">Comparo os 3 últimos meses com os anteriores. Enquanto isso, veja cada mês em Gastos.</p></section>';
  h += '<button class="card in-pend" data-ir="comprar">🛒 <span><b>Posso comprar?</b><small>Veja o que uma compra muda nos próximos meses</small></span><i>›</i></button>';
  h += `<button class="card in-pend" data-vermes="${m}"><span><small>${mesNome(m)}${and ? ', até agora' : ''}</small><b>Gastou ${fmt0(s.exp)}, ${sob >= 0 ? 'sobrou' : 'faltou'} ${fmt0(Math.abs(sob))}</b></span><i>›</i></button>`;
  if (C.length) h += `<section class="card"><h2>Seus combinados</h2>${C.map(c => cartaoCombinado(c, m)).join('')}</section>`;
  if (s.pend) h += `<button class="card in-pend" data-pend="${m}">❓ <span><b>${s.pend} ${s.pend > 1 ? 'lançamentos' : 'lançamento'} sem categoria</b><small>Eles ficam fora das tendências por categoria</small></span><i>›</i></button>`;
  return h;
}
function cartaoHabito(x) {
  const n = Math.round(x.n), on = guardados()[x.h.id];
  return `<div class="in-hab"><span class="in-ic">${x.h.i}</span><div class="in-tx"><b>${x.h.nome}: ${red(x.v)} por mês</b>
    <small>${n >= 1 ? `Cerca de ${n} ${x.h.un[n > 1 ? 1 : 0]}, ${fmt0(x.v / x.n)}${n > 1 ? ' cada' : ''}. ` : ''}Com limite de ${fmt0(x.limite)}, você economiza ${red(x.economia)}.</small></div>
    <button class="in-top ${on ? 'on' : ''}" data-hab="${x.h.id}" data-lim="${x.limite}" aria-pressed="${!!on}">${on ? '✓ Combinado' : 'Combinar'}</button></div>`;
}
function cartaoCombinado(c, m) {
  const v = soma(noMes(c.h, m)), r = c.limite - v, desde = guardados()[c.h.id].desde;
  if (desde > m) return `<div class="in-comb"><div class="in-dois"><b>${c.h.i} ${c.h.nome}</b><span>até ${fmt0(c.limite)}</span></div><div class="in-dois peq"><span>começa em ${mesMin(desde)}</span><button class="in-tira" data-tira="${c.h.id}">desfazer</button></div></div>`;
  return `<div class="in-comb"><div class="in-dois"><b>${c.h.i} ${c.h.nome}</b><span class="${r < 0 ? 'neg' : ''}">${r >= 0 ? `ainda cabem ${fmt0(r)}` : `passou ${fmt0(-r)}`}</span></div>
    ${barra(v, c.limite, r < 0 ? '#ff5c86' : '#5fd3a0')}<div class="in-dois peq"><span>${fmt0(v)} de ${fmt0(c.limite)}</span><button class="in-tira" data-tira="${c.h.id}">desfazer</button></div></div>`;
}

// ---------------------------------------------------------------- Gastos
let todas = false, maisHab = false;
function viewGastos() {
  const cur = curMonth(), ms = allMonths().filter(m => m <= cur).slice(-12); if (!ms.length) return vazio();
  if (!ms.includes(ui.gm)) ui.gm = mesDoInicio();
  const m = ui.gm, s = summ(m), sob = s.inc - s.exp, N = normal(m), mx = Math.max(1, ...ms.map(x => Math.max(summ(x).exp, summ(x).inc)));
  const ex = cats('expense').map(c => ({ c, v: gasto(s, c.id) })).filter(x => x.v > 0.5).sort((a, b) => b.v - a.v);
  const ver = todas ? ex : ex.slice(0, 6);
  const sub = x => {
    if (OCASIAO.includes(x.c.id)) return 'gasto de ocasião'; if (!N) return pct(x.v / s.exp) + ' dos gastos';
    const b = N.cat(x.c.id), d = x.v - b; if (b < 1) return 'não é um gasto de todo mês';
    if (Math.abs(d) <= Math.max(40, b * 0.1)) return 'no seu normal';
    return d > 0 ? `<span class="neg">${fmt0(d)} acima do normal</span>` : m === cur ? `seu normal é ${fmt0(b)}` : `<span class="pos">${fmt0(-d)} abaixo do normal</span>`;
  };
  return `<section class="card"><div class="in-meses">${ms.map(x => { const q = summ(x);
      return `<button class="${x === m ? 'on' : ''}" data-mes="${x}" aria-label="${mesNome(x)}: gastou ${fmt0(q.exp)}, entrou ${fmt0(q.inc)}"><span class="in-col"><i style="height:${q.inc / mx * 100}%;background:#bcd3ff"></i><i style="height:${q.exp / mx * 100}%;background:${q.exp > q.inc ? '#ff5c86' : '#ffb3c7'}"></i></span>${MN[+x.slice(5, 7) - 1]}</button>`; }).join('')}</div>
      <div class="legend in-leg"><span><span class="dot" style="background:#bcd3ff"></span>entrou</span><span><span class="dot" style="background:#ffb3c7"></span>gastou</span><span><span class="dot" style="background:#ff5c86"></span>gastou mais do que entrou</span></div></section>
    <section class="card"><div class="in-sob">${mesNome(m)} ${m.slice(0, 4)}${m === cur ? ', até agora' : ''}</div><h1 class="in-h1">Gastou ${fmt0(s.exp)}</h1>
      <p class="in-p">Entrou ${fmt0(s.inc)}, ${sob >= 0 ? `sobrou <b class="pos">${fmt0(sob)}</b>` : `faltou <b class="neg">${fmt0(-sob)}</b>`}. ${frase(m)}</p>
      ${ver.map(x => linhaCat(x, m, sub(x))).join('') || '<p class="in-p">Sem gastos neste mês.</p>'}
      ${ex.length > 6 ? `<button class="mp-vertodas" id="inTodas">${todas ? 'mostrar menos' : `ver as outras ${ex.length - 6}`}</button>` : ''}</section>`;
}

// ---------------------------------------------------------------- Futuro
function viewFuturo() {
  if (!allMonths().length) return vazio();
  const F = futuro(); if (!F) return '<section class="card"><h2>Ainda não dá para prever</h2><p class="in-p">Preciso de pelo menos dois meses completos de lançamentos.</p></section>';
  const x = F.foco, falta = Math.max(0, -x.res), R = reservas(), H = habitos(), G = guardados(), nm = lista(x.acaba.map(y => y.c.name.toLowerCase()));
  const meses = falta > 0 && R.total > 0 ? Math.floor(R.total / falta) : 0;
  const parc = installmentGroups().filter(g => g.start <= addMonth(F.cur, 1) && g.end >= addMonth(F.cur, 1)).reduce((a, g) => a + g.val, 0);
  const dura = !R.tem ? '' : R.total <= 0 ? 'Hoje não há reserva para cobrir essa diferença.' : meses < 1 ? `Suas reservas (${fmt0(R.total)}) não cobrem um mês dessa diferença.` :
    `Suas reservas (${fmt0(R.total)}, com os investimentos) cobririam essa diferença por ${meses >= 36 ? 'mais de 3 anos' : meses === 1 ? 'cerca de 1 mês' : `cerca de ${meses} meses`}.`;
  let h = `<section class="card in-hero ${falta ? 'ruim' : 'bom'}">${porco(!falta)}<div class="in-sob">${nm ? 'A partir de ' + mesAno(x.de) : 'Num mês normal'}</div>
    <h1>${falta ? 'Faltam' : 'Sobram'} <b>${red(Math.abs(x.res))}</b> por mês</h1>
    ${nm ? `<p>Hoje, num mês normal, ${F.fases[0].res >= 0 ? 'sobram' : 'faltam'} ${red(Math.abs(F.fases[0].res))}. Isso muda quando acabar: ${esc(nm)}.</p>` : ''}
    ${falta && dura ? `<p>${dura}</p>` : ''}</section>`;
  if (H.length) h += `<section class="card"><h2>${falta ? 'Como fechar essa conta' : 'Onde ainda dá para economizar'}</h2><p class="in-p">Escolha o que topa. O número lá em cima muda na hora, e o Início mostra quanto ainda cabe no mês.</p>
    ${H.filter((x, i) => i < 3 || maisHab || G[x.h.id]).map(cartaoHabito).join('')}
    ${H.length > 3 ? `<button class="mp-vertodas" id="inHab">${maisHab ? 'mostrar menos' : 'ver mais ideias'}</button>` : ''}
    ${F.poupa > 0 ? `<div class="in-tot"><span>Seus combinados economizam</span><b>${red(F.poupa)} por mês</b></div>` : ''}</section>`;
  h += `<section class="card"><h2>A conta ${nm ? 'de ' + mesAno(x.de) : 'de um mês normal'}</h2><div class="in-conta">
    ${F.fontes.map(f => { const fora = f.fim && f.fim < x.de; return `<button class="in-cl ${fora ? 'fora' : ''}" data-fonte="${f.c.id}"><span>${ico(f.c.id)} ${esc(f.c.name)}<small>${f.fim ? `até ${mesAno(f.fim)}` : 'sem data para acabar'} · mudar</small></span><b>${fmt0(f.v)}</b></button>`; }).join('')}
    <div class="in-cl"><span>🛒 Dia a dia<small>seu mês típico dos últimos ${NUMEROS[F.ms.length]} meses</small></span><b>−${fmt0(F.dia)}</b></div>
    ${F.viagens > 20 ? `<div class="in-cl"><span>✈️ Viagens<small>média por mês</small></span><b>−${fmt0(F.viagens)}</b></div>` : ''}
    ${F.poupa > 0 ? `<div class="in-cl"><span>🤝 Combinados</span><b class="pos">+${fmt0(F.poupa)}</b></div>` : ''}
    <div class="in-cl tot"><span>Por mês</span><b class="${x.res < 0 ? 'neg' : 'pos'}">${x.res < 0 ? '−' : '+'}${fmt0(Math.abs(x.res))}</b></div></div>
    <p class="in-nota">Estimativa. Não entram gastos extraordinários nem entradas avulsas, e investir não conta como gasto.</p></section>`;
  if (F.fases.length > 2) h += `<section class="card"><h2>O que vem depois</h2>${F.fases.map((f, i) => `<div class="in-cl"><span>${i ? 'A partir de ' + mesAno(f.de) : 'Hoje'}<small>${i ? 'acaba: ' + esc(lista(f.acaba.map(y => y.c.name.toLowerCase()))) : 'mês normal'}</small></span><b class="${f.res < 0 ? 'neg' : 'pos'}">${f.res < 0 ? '−' : '+'}${red(Math.abs(f.res))}</b></div>`).join('')}</section>`;
  if (parc > 0) h += `<button class="card in-pend" data-ir="parcelas">📆 <span><b>${mesNome(addMonth(F.cur, 1))} já começa com ${fmt0(parc)} em parcelas</b><small>Ver quando cada uma acaba</small></span><i>›</i></button>`;
  return h;
}

// ---------------------------------------------------------------- Mais
const MAIS = [['comprar', '🛒', 'Posso comprar?', 'Analisa a compra e guarda o que você decidiu'], ['futuro', '🔮', 'Futuro', 'A conta quando a pensão acabar'], ['parcelas', '📆', 'Parcelas', 'O que falta pagar e até quando'], ['recorrentes', '🔁', 'Assinaturas e fixos', 'O que se repete todo mês'],
  ['invest', '🌱', 'Investimentos', 'Quanto tem e quanto rendeu'], ['viagens', '✈️', 'Viagens', 'Quanto custou cada uma'], ['mes', '🌸', 'Mês detalhado', 'Saldos das contas e tabelas'], ['ano', '📅', '12 meses', 'Renda e gastos mês a mês'], ['conferir', '🔎', 'Conferência', 'O app bate com o banco?'], ['importar', '🔗', 'Bancos', 'Conexões e sincronização']];
const viewMais = () => `<section class="card in-mais">${MAIS.map(([t, i, n, d]) => `<button class="in-lin" data-ir="${t}"><span class="in-ic">${i}</span><span class="in-tx"><b>${n}</b><small>${d}</small></span><span class="in-vl">›</span></button>`).join('')}</section>`;

// ---------------------------------------------------------------- folhas (sobem de baixo)
function folha(titulo, total, corpo) {
  const f = document.createElement('div'); f.id = 'mpFolha';
  f.innerHTML = `<div class="mp-fundo"></div><div class="mp-folha" role="dialog" aria-label="${esc(titulo)}"><div class="mp-fcab"><div><div class="mp-ftit">${esc(titulo)}</div><div class="mp-ftot">${total}</div></div><button class="mp-fx" aria-label="Fechar">✕</button></div><div class="mp-fcorpo">${corpo}</div></div>`;
  document.body.appendChild(f); document.body.style.overflow = 'hidden';
  const fecha = () => { f.remove(); document.body.style.overflow = ''; };
  f.querySelector('.mp-fundo').onclick = f.querySelector('.mp-fx').onclick = fecha; return { f, fecha };
}
function historico(id, T) {
  const ms = allMonths().filter(x => x <= curMonth()).slice(-12), v = ms.map(x => Math.max(0, gasto(summ(x), id))), mx = Math.max(1, ...v), k = x => Math.round(x) >= 1000 ? (x / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'k' : String(Math.round(x));
  return `<div class="in-meses in-hist">${ms.map((x, i) => `<div><em>${v[i] > 0.5 ? k(v[i]) : ''}</em><span class="in-col"><i style="height:${v[i] / mx * 100}%;background:${T && T.R.includes(x) ? '#ff7d9f' : '#e6d5e8'}"></i></span>${MN[+x.slice(5, 7) - 1]}${x === curMonth() ? '*' : ''}</div>`).join('')}</div>`;
}
function abrirTend(id) {
  const T = tendencias(), x = [...T.sobe, ...T.desce, ...T.pico, ...T.igual].find(y => y.c.id === id), L = lojasMudaram(id, T), ult = T.R[T.R.length - 1];
  const parte = (t, l) => l.length ? `<h3 class="in-h3">${t}</h3>${l.slice(0, 5).map(y => `<div class="in-cl"><span>${esc(y.nome)}<small>${y.p < 1 ? 'não aparecia antes' : y.r < 1 ? 'não apareceu mais' : `${fmt0(y.p)} → ${fmt0(y.r)} por mês`}</small></span>${variou(y)}</div>`).join('')}` : '';
  const { f, fecha } = folha(catById(id).name, `${fmt0(x.r)} por mês`, `<p class="in-p">${x.tipo === 'pico' ? `Teve um pico em ${mesMin(x.pico)}. Os outros meses não mudaram de patamar.` : x.tipo === 'igual' ? `Estável: antes era ${fmt0(x.p)} por mês.` : `${x.d > 0 ? 'Subiu' : 'Caiu'} ${fmt0(Math.abs(x.d))} por mês${x.p > 1 ? `: antes era ${fmt0(x.p)}` : ''}.`} Média de ${faixa(T.R)}, comparada com ${faixa(T.P)}.</p>
    ${historico(id, T)}${parte('O que aumentou', L.filter(y => y.d > 0))}${parte('O que diminuiu', L.filter(y => y.d < 0))}<button class="mp-vertodas" id="inMes">ver os gastos de ${mesMin(ult)}</button>`);
  f.querySelector('#inMes').onclick = () => { fecha(); abrirCat(id, ult); };
}
// conta paga no fim do mês: de que mês ela é, com um toque para trocar
function doMes(t) {
  if (!contaPodeMudar(t) || (!t.mesPago && (+t.date.slice(8, 10) < 20 || t.month !== t.date.slice(0, 7)))) return '';
  return `${t.mesPago ? `<br>conta de ${mesAno(t.month)}` : ''}<br><button class="in-conta-mes" data-conta="${esc(t.id)}">${t.mesPago ? `passar para ${mesMin(t.mesPago)}` : `é conta de ${mesMin(addMonth(t.month, 1))}`}</button>`;
}
function abrirCat(id, m) { // agrupado por loja: "Uber, 14 vezes" diz mais que 14 linhas
  const c = catById(id), l = txsCat(m, id), dia = d => d.slice(8, 10) + '/' + d.slice(5, 7);
  const { f, fecha } = folha(`${c.name} · ${mesMin(m)}`, fmt0(gasto(summ(m), id)), historico(id, tendencias()) + lojas(l).map(g => `<details class="in-loja"><summary><span><b>${esc(g.nome)}</b><small>${g.n > 1 ? `${g.n} vezes` : dia(g.l[0].date) + (g.l[0].inst ? ` · parcela ${g.l[0].inst.n} de ${g.l[0].inst.t}` : '')}</small></span><b>${fmt(g.v)}</b></summary>
    ${g.l.sort((a, b) => b.date.localeCompare(a.date)).map(t => `<div class="mp-fitem"><div class="mp-fsub">${dia(t.date)} · ${esc(acctById(t.acct).name)}${t.inst ? ` · parcela ${t.inst.n} de ${t.inst.t}` : ''}${doMes(t)}</div><div class="mp-fval">${fmt(-t.amount)}</div></div>`).join('')}</details>`).join('') + '<button class="mp-vertodas" id="inCorr">corrigir categorias</button>');
  f.querySelectorAll('[data-conta]').forEach(b => b.onclick = () => {
    const t = state.txs.find(y => y.id === b.dataset.conta), prox = !t.mesPago; t.contaDe = prox ? 'prox' : 'mesmo'; save(); fecha(); refaz(); toast('Agora conta em ' + mesAno(t.month));
  });
  f.querySelector('#inCorr').onclick = () => { fecha(); ir('lanc', { month: m, cat: id }); };
}
function editarFonte(id) {
  const F = futuro(), x = F.fontes.find(y => y.c.id === id);
  const { f, fecha } = folha(x.c.name, fmt0(x.v) + ' por mês', `<div class="in-form"><label>Quanto entra por mês<input type="number" inputmode="decimal" id="inV" value="${Math.round(x.v)}"></label>
    <label>Último mês em que entra<input type="month" id="inF" value="${x.fim}"></label><small>Deixe vazio se não tem data para acabar.</small><button class="primary" id="inOk">Salvar</button></div>`);
  f.querySelector('#inOk').onclick = () => {
    const v = parseFloat(f.querySelector('#inV').value), fim = f.querySelector('#inF').value; if (isNaN(v) || v < 0) { toast('Coloque um valor válido'); return; }
    if (fim && !/^\d{4}-(0[1-9]|1[0-2])$/.test(fim)) { toast('Escreva o mês assim: 2027-01'); return; }
    const P = state.settings.plan, p = Object.assign({}, P.inc[id]); if (Math.round(x.v) !== v) p.v = v; p.end = fim; P.inc[id] = p; save(); fecha(); refaz();
  };
}

// ---------------------------------------------------------------- navegação
window.MP_TELA = { futuro, tendencias, reservas, habitos, guardados, rotina, gasto, med, media, mesMin, mesAno, porco, folha, refaz, OCASIAO };
const TELAS = { comprar: () => window.viewComprar(), conferir: () => window.viewConferir(), inicio: viewInicio, gastos: viewGastos, futuro: viewFuturo, mais: viewMais };
const NAV = [['inicio', '🐷', 'Início'], ['gastos', '🛍️', 'Gastos'], ['lanc', '📒', 'Lançamentos'], ['mais', '☰', 'Mais']];
el('nav').insertAdjacentHTML('afterbegin', NAV.map(([t, i, n]) => `<button class="in-nav" data-tab="${t}"><span class="ni">${i}</span><span class="nl">${n}</span></button>`).join(''));
const todos = (s, f) => document.querySelectorAll('#app ' + s).forEach(b => b.onclick = () => f(b.dataset, b));
function ligar() {
  if (ui.tab === 'conferir') ligarConferir();
  if (ui.tab === 'comprar') ligarComprar();
  todos('[data-tend]', d => abrirTend(d.tend)); todos('[data-vermes]', d => { ui.gm = d.vermes; todas = false; ir('gastos'); });
  if (el('inIguais')) el('inIguais').onclick = () => { verIguais = !verIguais; refaz(); };
  todos('[data-ir]', d => ir(d.ir)); todos('[data-cat]', d => abrirCat(d.cat, d.m)); todos('[data-mes]', d => { ui.gm = d.mes; todas = false; refaz(); });
  todos('[data-pend]', d => ir('lanc', { month: d.pend, cat: '__pend' })); todos('[data-fonte]', d => editarFonte(d.fonte));
  todos('[data-hab]', d => combinar(d.hab, guardados()[d.hab] ? null : +d.lim)); todos('[data-tira]', d => combinar(d.tira, null));
  if (el('inHab')) el('inHab').onclick = () => { maisHab = !maisHab; refaz(); };
  if (el('inTodas')) el('inTodas').onclick = () => { todas = !todas; refaz(); };
}
const renderAntes = window.render;
window.render = function () {
  const nova = TELAS[ui.tab];
  if (nova && !CEL()) ui.tab = 'mes';           // telas só do celular
  const principal = NAV.some(n => n[0] === ui.tab);
  if (!nova || !CEL()) renderAntes.apply(this, arguments);
  else { el('app').innerHTML = `<div class="in">${nova()}</div>`; ligar(); }
  if (CEL() && !principal) { el('app').insertAdjacentHTML('afterbegin', '<button class="in-volta">‹ Mais</button>'); el('app').querySelector('.in-volta').onclick = () => ir('mais'); }
  const on = CEL() && !principal ? 'mais' : ui.tab;
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === on));
};
{ const n = tirarRepetidas(); if (n) { save(); setTimeout(() => toast(n + (n > 1 ? ' lançamentos repetidos retirados' : ' lançamento repetido retirado')), 1500); } } // o que já estava guardado
if (CEL() && ui.tab === 'mes') ui.tab = 'inicio';
render();
})();
