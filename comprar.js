/* "Posso comprar?": simula a compra mês a mês com a renda, os gastos típicos, as parcelas e o dinheiro que sai rápido.
   O que você marca como "comprei" fica reservado até a cobrança aparecer no banco; depois conta pelo extrato, nunca duas vezes.
   Comprar conta como gasto, mesmo quando o dinheiro vem do investimento. */
(function () {
'use strict';
const X = () => window.MP_TELA, r2 = v => Math.round(v * 100) / 100, IR = 0.225; // imposto na alíquota mais alta, para não prometer demais
const hojeISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const dias = (a, b) => (new Date(b) - new Date(a)) / 864e5, dm = d => d.slice(8, 10) + '/' + d.slice(5, 7);
const num = s => { s = String(s == null ? '' : s).replace(/[^\d.,]/g, ''); if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return parseFloat(s) || 0; };
const txt = v => v ? v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) : '';
const umaCasa = v => (Math.floor(Math.max(0, v) * 10 + 1e-6) / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

// ---------------------------------------------------------------- investimento que sai rápido (D+0)
const ativos = () => ((state.invest || {}).alocacao || []).filter(a => a.cod);
function d0() { // o que você marcou; antes disso, sugere o maior fundo de renda fixa
  const s = state.settings.d0, l = ativos(); if (s) return l.filter(a => s.includes(a.cod));
  return l.filter(a => a.classe === 'Fundo de Investimento' && a.sub === 'Renda fixa').sort((a, b) => b.v - a.v).slice(0, 1);
}
// valor da cota a cada leitura: mede o rendimento sem confundir com o que foi depositado ou resgatado
window.guardarCotas = function () {
  let mudou = false; const C = Object.assign({}, state.cotas);
  for (const a of d0()) { if (!(a.q > 0) || !a.dia) continue; const h = C[a.cod] || {}; if (h[a.dia]) continue; C[a.cod] = Object.assign({}, h, { [a.dia]: [+(a.b / a.q).toFixed(6), a.q] }); mudou = true; }
  if (mudou) state.cotas = C; return mudou;
};
function rendimento() {
  let ganho = 0, desde = '', ate = '', cres = 0, peso = 0;
  for (const a of d0()) {
    const h = (state.cotas || {})[a.cod] || {}, ds = Object.keys(h).sort(); if (!ds.length) continue;
    if (!desde || ds[0] < desde) desde = ds[0]; if (ds[ds.length - 1] > ate) ate = ds[ds.length - 1];
    let f = 1; for (let i = 1; i < ds.length; i++) { const p = h[ds[i - 1]], q = h[ds[i]], k = q[0] / p[0]; if (Math.abs(k - 1) > 0.05) continue; ganho += p[1] * (q[0] - p[0]); f *= k; } // salto de cota não é rendimento
    const n = dias(ds[0], ds[ds.length - 1]); if (n >= 20) { cres += (Math.pow(f, 30 / n) - 1) * a.v; peso += a.v; }
  }
  const cdi = ((state.invest || {}).meses || []).slice(-3).map(m => +m.cdi).filter(v => v > 0 && v < 3), usado = lista('comprei').reduce((a, c) => a + (c.rend || 0), 0);
  const bruto = peso ? cres / peso : cdi.length ? cdi.reduce((a, b) => a + b, 0) / cdi.length / 100 : 0.009;
  const liq = Math.max(0, ganho) * (1 - IR);
  return { mes: Math.max(0, bruto) * (1 - IR), fonte: peso ? 'medido' : cdi.length ? 'cdi' : 'hipotese', desde, ate, ganho: liq, usado, livre: Math.max(0, liq - usado) };
}

// ---------------------------------------------------------------- lista de compras (state.compras: id → compra)
const lista = st => Object.values(state.compras || {}).filter(c => c.st === st).sort((a, b) => b.em - a.em);
function grava(c) { c.em = Date.now(); state.compras = Object.assign({}, state.compras, { [c.id]: c }); save(); }
const total = c => c.como === 'parc' ? r2(c.parcela * c.n) : c.vista;
const palavras = d => LeitorPluggy.semAcento(d || '').split(/[^a-z0-9]+/).filter(w => w.length > 3);
// acha no banco a cobrança de cada compra. Certeza: valor igual e único, com nome parecido ou valor alto. Senão, só sugere.
function ligacoes() {
  const usado = new Set(), out = {}, porId = new Map(state.txs.map(t => [t.id, t])), M = state.mesmos || {};
  const cs = lista('comprei').filter(c => !c.saiu).sort((a, b) => (b.tx ? 1 : 0) - (a.tx ? 1 : 0) || (a.dia < b.dia ? -1 : 1));
  for (const c of cs) {
    const parc = c.como === 'parc', alvo = parc ? c.parcela : c.vista, tol = Math.max(0.05, Math.min(5, alvo * 0.005));
    let t = c.tx && (porId.get(c.tx) || porId.get(M[c.tx])), sug = null;
    if (!t) {
      const l = state.txs.filter(t => t.amount < 0 && !usado.has(t.id) && !(c.nao || []).includes(t.id) && Math.abs(-t.amount - alvo) <= tol && !['transfer', 'invest'].includes(catById(t.cat).type)
        && dias(c.dia, t.date) >= -3 && dias(c.dia, t.date) <= (parc ? 70 : 40) && (parc ? (!t.inst || t.inst.t === c.n) && acctById(t.acct).kind === 'card' : !t.inst));
      const p = palavras(c.nome), nome = l.filter(t => { const q = LeitorPluggy.semAcento(t.desc); return p.some(w => q.includes(w)); });
      const um = (nome.length ? nome : l).sort((a, b) => a.date < b.date ? -1 : 1), lojas = new Set(um.map(t => lojaChave(t.desc)));
      if (parc ? lojas.size === 1 : um.length === 1) { if (nome.length || (alvo >= 100 && Math.abs(-um[0].amount - alvo) < 0.02)) t = um[0]; else sug = um[0]; } else if (um.length) sug = um[0];
    }
    if (t) {
      usado.add(t.id);
      const irmas = parc ? state.txs.filter(x => x.acct === t.acct && x.amount < 0 && lojaChave(x.desc) === lojaChave(t.desc) && Math.abs(x.amount - t.amount) <= 1.5 && x.date >= t.date && !usado.has(x.id)).slice(0, c.n - 1) : [];
      irmas.forEach(x => usado.add(x.id)); out[c.id] = { t, l: [t, ...irmas] };
    } else out[c.id] = { sug, l: [] };
  }
  return out;
}
// o que ainda vai sair e o banco não mostra: { mês → valor }
function prometido(L, cur) {
  const m = {}, por = {}, soma = (c, k, v) => { k = k < cur ? cur : k; m[k] = (m[k] || 0) + v; por[c.id] = (por[c.id] || 0) + v; };
  for (const c of lista('comprei')) {
    if (c.saiu) continue; const g = L[c.id];
    if (c.como !== 'parc') { if (!g.t) soma(c, cur, c.vista); continue; }
    if (g.l.some(t => t.inst)) continue; // o banco numera as parcelas: as que faltam já estão nas suas parcelas
    const ini = g.t ? g.t.month : addMonth(c.dia.slice(0, 7), 1);
    for (let k = g.l.length; k < c.n; k++) { const q = addMonth(ini, k); if (q >= cur || !g.t) soma(c, q, c.parcela); }
  }
  return { m, por, total: Object.values(m).reduce((a, b) => a + b, 0) };
}

// ---------------------------------------------------------------- o que acontece mês a mês, sem a compra
function contexto() {
  const F = X().futuro(); if (!F) return null;
  const { med, media, rotina, gasto } = X(), cur = F.cur, hoje = hojeISO(), dia = +hoje.slice(8, 10), noMes = new Date(+cur.slice(0, 4), +cur.slice(5, 7), 0).getDate();
  const L = ligacoes(), P = prometido(L, cur), avulsa = new Set(Object.values(L).flatMap(g => g.l).filter(t => !t.inst).map(t => t.id));
  const eGasto = t => catById(t.cat).type === 'expense', cartao = t => acctById(t.acct).kind === 'card', de = m => summ(m).txs.filter(eGasto), soma = l => l.reduce((a, t) => a - t.amount, 0);
  const fora = t => (t.inst && t.amount < 0) || avulsa.has(t.id); // parcelas têm conta própria; compras daqui não são rotina
  const tipico = F.ms.map(m => rotina(summ(m)) - soma(de(m).filter(t => fora(t) && !X().OCASIAO.includes(t.cat))));
  const base = med(tipico), ord = tipico.slice().sort((a, b) => b - a), aperto = Math.max(0, (ord.length >= 5 ? ord[1] : ord[0]) - base);
  const viagens = media(F.ms.map(m => soma(de(m).filter(t => t.cat === 'viagem' && !fora(t))))), IG = installmentGroups(), parc = m => IG.filter(g => g.start <= m && g.end >= m).reduce((a, g) => a + g.val, 0);
  const pagou = (acct, m, v) => (m === cur && dia >= 20) || state.txs.some(t => t.acct === acct && t.cat === 'fatura' && Math.abs(Math.abs(t.amount) - v) <= Math.max(5, v * 0.03) && t.date >= addMonth(m, -1) + '-15' && t.date.slice(0, 7) <= m);
  const R = X().reservas(), D = d0(), inv = D.reduce((a, x) => a + x.v, 0), caixa = R.contas + inv, meses = [];
  let c = caixa;
  for (let i = 0; i <= 25; i++) {
    const m = addMonth(cur, i), l = de(m), ja = soma(l), normal = base + viagens + parc(m), extra = soma(l.filter(t => avulsa.has(t.id)));
    const gasta = i ? Math.max(ja - extra, normal) + extra : ja + Math.max(0, normal - (ja - extra)) * (noMes - dia) / noMes;
    const porConta = {}; l.filter(cartao).forEach(t => { porConta[t.acct] = (porConta[t.acct] || 0) - t.amount; });
    const pago = soma(l.filter(t => !cartao(t))) + Object.entries(porConta).reduce((a, [k, v]) => a + (v > 0 && pagou(k, m, v) ? v : 0), 0);
    const entrou = F.fontes.reduce((a, f) => a + gasto(summ(m), f.c.id), 0), falta = !i && dia > 25 ? 0 : F.fontes.reduce((a, f) => a + (!f.fim || m <= f.fim ? Math.max(0, f.v - gasto(summ(m), f.c.id)) : 0), 0);
    const p = P.m[m] || 0, renda = Math.max(i ? 0 : summ(m).inc, entrou) + falta;
    c += falta - Math.max(0, gasta - pago) - p; // o que já foi investido neste mês continua sendo sobra, mas não está mais à mão para pagar a compra
    const s = summ(m).byCat, foi = i ? 0 : Math.max(0, (s.investimento || 0) + (s.resgate || 0)), res = renda - gasta - p;
    meses.push({ m, renda, gasta, p, res, mao: res - foi, caixa: c });
  }
  const G = base + viagens + parc(addMonth(cur, 1)), alvo = state.settings.reservaMeses || 6;
  const velho = (state.saldos || []).filter(s => s.acct !== 'eqi').map(s => s.data).sort()[0] || '';
  return { F, cur, L, P, meses, G, alvo, R: G * alvo, aperto, contas: R.contas, D, inv, caixa, livre: caixa - P.total, rend: rendimento(), saldoVelho: velho && dias(velho, hoje) > 7 ? velho : '' };
}

// ---------------------------------------------------------------- a análise
// pag: { índice do mês → valor }. sim = a reserva mínima continua de pé (até num mês ruim) ou a sobra dos meses paga sozinha.
function avalia(C, pag) {
  const ks = Object.keys(pag).map(Number), ult = Math.max(...ks), ini = Math.min(...ks), fim = Math.min(25, Math.max(ult, ini + 3));
  let ac = 0, min = Infinity, semCompra = Infinity, nega = null;
  for (let i = 0; i <= fim; i++) {
    ac += pag[i] || 0; if (i >= ini) { min = Math.min(min, C.meses[i].caixa - ac); semCompra = Math.min(semCompra, C.meses[i].caixa); }
    if (pag[i] && !nega && C.meses[i].mao - pag[i] < -0.5) nega = { m: C.meses[i].m, falta: pag[i] - C.meses[i].mao, antes: -C.meses[i].mao };
  }
  const cabe = !nega, valor = ac, noRend = ult === ini && valor <= C.rend.livre && C.meses[ini].res >= 0, parcelado = ult > ini;
  let nivel = 'aperta';
  if (min < 0 || (min < C.R / 2 && !cabe)) nivel = 'nao';
  else if (min >= C.R / 2 && (cabe || noRend)) nivel = min - C.aperto >= C.R / 2 ? 'sim' : 'aperta';
  else if (!parcelado && min - C.aperto >= C.R) nivel = 'sim';
  return { nivel, min, semCompra, nega, cabe, noRend, valor };
}
const parcelas = (n, v) => { const p = {}; for (let i = 1; i <= n; i++) p[i] = v; return p; };
const valorHoje = (n, v, i) => i > 0 ? v * (1 - Math.pow(1 + i, -n)) / i : v * n;
function juros(vista, n, v) { // taxa ao mês embutida no parcelado
  if (v * n <= vista * 1.001) return 0; let a = 0, b = 1; for (let k = 0; k < 60; k++) { const x = (a + b) / 2; if (valorHoje(n, v, x) > vista) a = x; else b = x; } return a;
}
// tudo o que o site permite: à vista, cada número de parcelas sem juros até o limite e o parcelado com juros
const aVista = q => q.pix || q.preco;
function opcoes(q) {
  const l = [{ k: 'vista', nome: q.pix ? 'À vista no Pix' : 'À vista', n: 1, parcela: 0, total: aVista(q), pag: { 0: aVista(q) } }];
  if (q.pix) l.push({ k: 'card', nome: '1x no cartão', n: 1, parcela: 0, total: q.preco, pag: { 1: q.preco } });
  for (let n = 2; n <= (q.sj || 0); n++) l.push({ k: 'sj' + n, nome: `${n}x de ${fmt(q.preco / n)}`, n, parcela: r2(q.preco / n), total: q.preco, pag: parcelas(n, q.preco / n) });
  if (q.cjN > 1) l.push({ k: 'cj', nome: `${q.cjN}x de ${fmt(q.cjP)}`, n: q.cjN, parcela: q.cjP, total: r2(q.cjN * q.cjP), pag: parcelas(q.cjN, q.cjP), comJuros: true });
  return l;
}
const RANK = { nao: 0, aperta: 1, sim: 2 };
function analisa(q, C) {
  const v = aVista(q), i = C.rend.mes * Math.min(1, v > 0 ? C.inv / v : 0); // só rende o que está mesmo no D+0
  const ops = opcoes(q).map(o => Object.assign(o, { av: avalia(C, o.pag), hoje: o.k === 'vista' ? o.total : valorHoje(o.n, o.n > 1 ? o.total / o.n : o.total, i), juros: o.n > 1 ? juros(v, o.n, o.total / o.n) : 0 }));
  // entre os que apertam: parcela que deixa o mês no vermelho perde do à vista, e pagar juros perde de qualquer jeito sem juros
  ops.forEach(o => { const k = RANK[o.av.nivel]; o.rank = !k ? 0 : o.comJuros ? 0.5 : k === 1 && o.n > 1 && o.av.nega ? 0.75 : k; });
  const topo = Math.max(...ops.map(o => o.rank)), l = ops.filter(o => o.rank === topo).sort((a, b) => a.hoje - b.hoje || a.n - b.n), vista = ops[0];
  // ganho pequeno não compensa uma conta todo mês
  const m = l.includes(vista) && vista.hoje - l[0].hoje < Math.max(15, v * 0.01) ? vista : l[0];
  const A = { q, C, ops, m, vista, nivel: ['nao', 'aperta', 'sim'][Math.ceil(topo)], dicas: [], i };
  A.mesesRend = C.inv * C.rend.mes > 1 ? v / (C.inv * C.rend.mes) : 0; A.deixa = v * (Math.pow(1 + C.rend.mes, 12) - 1);
  if (A.nivel !== 'sim') {
    let a = 0, b = Math.floor(v / 10); while (a < b) { const x = Math.ceil((a + b) / 2); if (avalia(C, { 0: x * 10 }).nivel === 'sim') a = x; else b = x - 1; }
    if (a * 10 >= Math.max(30, v * 0.2)) A.dicas.push(`Até <b>${fmt0(a * 10)}</b> à vista, seria sim.`);
    for (let w = 1; w <= 9; w++) if (avalia(C, { [w]: v }).nivel === 'sim') { A.dicas.push(`Esperando até <b>${X().mesAno(C.meses[w].m)}</b>, seria sim.`); break; }
    const g = m.n > 1 && m.av.nega, h = X().habitos().filter(h => !X().guardados()[h.h.id])[0];
    if (A.dicas.length < 2 && g && h && h.economia >= g.falta) A.dicas.push(`Combinar ${h.h.nome.toLowerCase()} em ${fmt0(h.limite)} por mês cobriria o que falta.`);
  }
  const T = X().tendencias(); A.sobe = T && q.cat ? T.sobe.find(x => x.c.id === q.cat) : null;
  return A;
}

// ---------------------------------------------------------------- tela
const NOTA = { sim: 'sim', aperta: 'aperta', nao: 'melhor não' };
const F0 = () => ui.compra || (ui.compra = { nome: '', preco: '', pix: '', sj: '10', cjn: '12', cjp: '', on: {}, cat: '' });
function pedido() {
  const f = F0(), nome = f.nome.trim(), g = nome ? categorize({ desc: nome, amount: -1, acct: '' }) : '';
  return { nome: nome || 'Compra', preco: num(f.preco), pix: f.on.pix ? num(f.pix) : 0, sj: f.on.sj ? +f.sj : 0, cjN: f.on.cj ? +f.cjn : 0, cjP: f.on.cj ? num(f.cjp) : 0, cat: f.cat || (g && catById(g).type === 'expense' && g !== 'aclass' ? g : '') };
}
function falta(q) { // o que ainda impede a análise
  const f = F0(); if (!(q.preco > 0)) return 'Coloque o preço';
  if (f.on.pix && !(q.pix > 0)) return 'Coloque o preço no Pix'; if (q.pix >= q.preco && f.on.pix) return 'O preço no Pix precisa ser menor que o preço cheio';
  if (f.on.cj && !(q.cjP > 0)) return 'Coloque o valor da parcela com juros'; if (f.on.cj && q.cjN * q.cjP < q.preco * 0.999) return 'Confira a parcela com juros: o total dá menos que o preço';
  return '';
}
// a oferta de uma compra guardada (as da primeira versão tinham só preço à vista e parcelas)
function oferta(c) {
  if (c.of) return Object.assign({ nome: c.nome, cat: c.cat }, c.of);
  const t = r2((c.n || 1) * (c.parcela || 0)); return { nome: c.nome, cat: c.cat, preco: c.n > 1 && t > c.vista * 1.001 ? t : c.vista, pix: c.n > 1 && t > c.vista * 1.001 ? c.vista : 0, sj: c.n > 1 ? c.n : 0, cjN: 0, cjP: 0 };
}
const mesPt = v => `${umaCasa(v)} ${v >= 2 ? 'meses' : 'mês'}`;
const pc = v => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
function curto(o, A) { // uma linha por opção
  const { C } = A, a = o.av, min = X().mesMin;
  const t = a.min < 0 ? 'o dinheiro que sai rápido acabaria' : o.n > 1 && a.nega ? `em ${min(a.nega.m)} faltariam ${fmt0(a.nega.falta)}` : o.n > 1 ? `cabe todos os meses, até ${X().mesAno(C.meses[o.n].m)}` : a.noRend ? 'cabe no que o D+0 rendeu' : a.cabe ? 'cabe na sobra do mês' : `deixa ${mesPt(a.min / C.G)} de gastos livres`;
  return `${o.comJuros ? `${fmt0(o.total - aVista(A.q))} de juros · ` : ''}${t}`;
}
function porque(A) { // por que esta é a melhor
  const { m, vista, ops, q } = A, outras = ops.filter(o => o !== m && o.k !== 'card'), parc = ops.filter(o => o.n > 1 && !o.comJuros), sj = parc.sort((a, b) => a.hoje - b.hoje)[0];
  if (m.comJuros) return `São ${fmt0(m.total - aVista(q))} de juros (${pc(m.juros)} ao mês). Só compensa se não der para esperar.`;
  if (m.k === 'card') return 'Pagar só na próxima fatura cabe melhor do que o Pix agora.';
  if (m.n > 1) { const g = vista.hoje - m.hoje; return vista.rank < m.rank ? `À vista pesaria na sua reserva.${g < -5 ? ` Você abre mão de ${fmt0(-g)} do desconto do Pix.` : ' Sem juros, não custa nada a mais.'}` : `Sem juros, o dinheiro fica no D+0 e rende uns ${fmt0(g)} até a última parcela.`; }
  if (!outras.length) return ''; if (!sj) return 'Assim você não paga juros.';
  const g = sj.hoje - vista.hoje;
  if (g > 5) return `O desconto do Pix vale ${fmt0(g)} a mais do que parcelar.${sj.juros > 0.001 ? ` Perto dele, o ${sj.n}x “sem juros” custa ${pc(sj.juros)} ao mês.` : ''}`;
  return sj.rank < m.rank ? `Parcelar ${-g > 5 ? `renderia ${fmt0(-g)} no D+0, mas ` : ''}apertaria seus próximos meses.` : `Parcelar renderia só ${fmt0(Math.max(0, -g))}. Não compensa ter mais uma conta todo mês.`;
}
function detalhe(o, C) {
  const a = o.av, min = X().mesMin;
  if (o.n > 1) return a.min < 0 ? 'O dinheiro que sai rápido acabaria antes da última parcela.' : a.nega ? (a.nega.antes > 0.5 ? `Em ${min(a.nega.m)} já faltariam ${fmt0(a.nega.antes)}. Com a parcela, faltariam ${fmt0(a.nega.falta)}.` : `Em ${min(a.nega.m)}, passariam a faltar ${fmt0(a.nega.falta)} no mês.`) : a.nivel === 'sim' ? `A parcela cabe na sobra de todos os meses, até ${X().mesAno(C.meses[o.n].m)}.` : 'A parcela cabe na sobra dos meses, mas sua reserva está baixa para assumir uma conta fixa.';
  const t = a.noRend ? `Cabe no que seu D+0 rendeu: dos ${fmt0(C.rend.livre)} livres, sobram ${fmt0(C.rend.livre - o.total)}.` : a.cabe ? `Cabe na sobra ${o.k === 'card' ? 'do próximo mês' : 'deste mês'}.` : `Pagas as contas que faltam, seu dinheiro livre ficaria em ${mesPt(a.min / C.G)} de gastos${a.min >= 0 && a.min < C.R && a.semCompra >= C.R ? `, menos que sua reserva de ${C.alvo}` : ''}. Sem a compra, em ${mesPt(a.semCompra / C.G)}.`;
  return t + (a.min < 0 ? ' O dinheiro que sai rápido acabaria.' : a.nivel === 'sim' ? '' : a.semCompra < C.R ? ` Mesmo sem comprar, já é menos que sua reserva de ${C.alvo} meses.` : a.min < C.R ? (a.cabe || a.noRend ? ` Mas a reserva ficaria abaixo de ${C.alvo} meses.` : '') : ' Num mês ruim, ficaria abaixo da sua reserva.');
}
const minusc = o => o.k === 'vista' ? o.nome.replace('À', 'à') : 'em ' + o.nome;
function resultado(A, C) {
  const { q, m, ops } = A, cor = { sim: 'bom', aperta: 'meio', nao: 'ruim' }[A.nivel], so = ops.length === 1;
  const sj = ops.filter(o => o.n > 1 && !o.comJuros), melhorSj = sj.slice().sort((a, b) => b.rank - a.rank || a.hoje - b.hoje)[0];
  const ver = [...new Set([m, A.vista, melhorSj, sj[sj.length - 1], ops.find(o => o.comJuros)])].filter(Boolean);
  const titulo = { sim: 'Pode', aperta: 'Aperta', nao: 'Melhor não, por enquanto' }[A.nivel];
  return `<section class="card in-hero ${cor}" id="mpRes">${X().porco(A.nivel === 'sim')}<div class="in-sob">${esc(q.nome)}, ${fmt0(q.preco)}</div><h1><b class="mp-veredito">${titulo}</b></h1>
    ${A.nivel === 'nao' ? `<p>${detalhe(m, C)}</p>` : `${so ? '' : `<p class="mp-melhor">${A.nivel === 'sim' ? 'O melhor jeito é' : 'Se for comprar, o melhor jeito é'} <b>${minusc(m)}</b>.</p>`}<p>${detalhe(m, C)}</p>${so || !porque(A) ? '' : `<p>${porque(A)}</p>`}`}
    ${so ? '' : `<div class="mp-ops"><div class="in-sob">O que comparei</div>${ver.map(o => `<div class="in-cl"><span><b>${o.nome}</b>${o === m && A.nivel !== 'nao' ? ' <em>melhor</em>' : ''}<small>${curto(o, A)}</small></span><b class="mp-${o.av.nivel}">${NOTA[o.av.nivel]}</b></div>`).join('')}
      ${sj.length > 2 ? `<p class="in-nota">Testei de 2x a ${sj.length + 1}x sem juros.</p>` : ''}</div>`}
    ${A.dicas.length ? `<div class="mp-dica"><b>O que mudaria a resposta</b>${A.dicas.slice(0, 2).map(d => `<span>${d}</span>`).join('')}</div>` : ''}
    ${A.sobe ? `<p>📈 ${esc(A.sobe.c.name)} já está crescendo: ${fmt0(A.sobe.p)} → ${fmt0(A.sobe.r)} por mês.</p>` : ''}
    <div class="mp-dec"><button class="primary" id="cpSim">Comprei</button><button id="cpNao">Não comprei</button><button id="cpDep">Decidir depois</button></div>
    <details class="in-loja" data-abre="conta" ${(ui.abre || {}).conta ? 'open' : ''}><summary><span><b>Ver a conta</b><small>Meses, rendimento e o que considerei</small></span><b>+</b></summary>${conta(A, C)}</details></section>`;
}
function conta(A, C) {
  const { m } = A, n = Math.max(3, Math.min(12, m.n > 1 ? m.n : 3));
  return `<div class="in-cl"><span>Você deixa de ganhar em 1 ano<small>se o valor ficasse no D+0</small></span><b>${fmt0(A.deixa)}</b></div>
    ${A.mesesRend ? `<div class="in-cl"><span>Equivale a<small>do que seu D+0 rende</small></span><b>${A.mesesRend < 1 ? 'menos de 1 mês' : mesPt(A.mesesRend)}</b></div>` : ''}
    <h3 class="in-h3">Quanto sobra em cada mês</h3>${C.meses.slice(0, n + 1).map((x, i) => { const pg = m.pag[i] || 0, d = x.res - pg;
      return `<div class="in-cl"><span>${ml(x.m)}<small>entra ${fmt0(x.renda)}, sai ${fmt0(x.gasta + x.p)}${pg ? ` + ${fmt0(pg)} desta compra` : ''}</small></span><b class="${d < 0 ? 'neg' : 'pos'}">${d < 0 ? '−' : '+'}${fmt0(Math.abs(d))}</b></div>`; }).join('')}
    <p class="in-nota">${A.ops.length > 1 ? `Pagando ${minusc(m)}. ` : ''}Uso seu mês típico, a média de viagens, as parcelas que faltam e a data em que cada renda acaba. Um mês ruim custa ${fmt0(C.aperto)} a mais. Não conto com 13º, entradas avulsas nem com seus combinados.</p>`;
}
function cartaoLivre(C) {
  const r = C.rend, nomeD = C.D.map(a => a.ativo.split(' · ')[0]).join(', '), pc = (r.mes * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return `<section class="card"><details class="in-loja mp-livre" data-abre="livre" ${(ui.abre || {}).livre ? 'open' : ''}><summary><span><b>Seu dinheiro livre: ${fmt0(C.livre)}</b><small>${mesPt(C.livre / C.G)} de gastos. Sua reserva mínima é de ${C.alvo}</small></span><b>+</b></summary>
    <div class="in-cl"><span>Nas contas${C.saldoVelho ? `<small class="neg">saldo de ${dm(C.saldoVelho)}: sincronize antes</small>` : ''}</span><b>${fmt0(C.contas)}</b></div>
    <button class="in-cl" id="cpD0"><span>Investido em D+0<small>${nomeD ? esc(nomeD) : 'nenhum marcado'} · mudar</small></span><b>${fmt0(C.inv)}</b></button>
    ${C.P.total > 0.5 ? `<div class="in-cl"><span>Já prometido<small>comprado, mas ainda não apareceu no banco</small></span><b class="neg">−${fmt0(C.P.total)}</b></div>` : ''}
    <button class="in-cl" id="cpRes"><span>Reserva mínima<small>${C.alvo} meses de ${fmt0(C.G)} · mudar</small></span><b>${fmt0(C.R)}</b></button>
    ${C.D.length ? `<div class="in-cl"><span>Rendimento livre do D+0<small>${!r.desde ? 'começo a medir na próxima sincronização' : r.ate === r.desde ? `comecei a medir em ${dm(r.desde)}` : `rendeu ${fmt0(r.ganho)} desde ${dm(r.desde)}${r.usado ? `, ${fmt0(r.usado)} já usados` : ''}`}</small></span><b>${fmt0(r.livre)}</b></div>
    <p class="in-nota">Rende ${pc}% ao mês, já sem imposto${r.fonte === 'medido' ? ', medido pelo valor da cota' : r.fonte === 'cdi' ? '. É uma estimativa pelo CDI do seu último relatório, até eu ter 20 dias de medição' : '. É uma hipótese minha, até eu ter 20 dias de medição'}.</p>` : ''}
    <p class="in-nota">Só conta o que sai rápido. Os outros investimentos ficam de fora.</p></details></section>`;
}
const ABAS = [['pensando', 'A decidir'], ['comprei', 'Comprei'], ['nao', 'Não comprei']];
function historico(C) {
  const n = ABAS.map(([s]) => lista(s)); if (!n.some(l => l.length)) return '';
  if (!ABAS.some(([s], i) => s === ui.compraAba && n[i].length)) ui.compraAba = ABAS[n.findIndex(l => l.length)][0];
  const st = ui.compraAba, l = lista(st), sub = c => { if (st !== 'comprei') return `${c.como === 'parc' || (st === 'pensando' && c.n > 1) ? `${c.n}x de ${fmt0(c.parcela)} · ` : ''}${st === 'nao' ? 'desistiu' : 'analisada'} em ${dm(c.dia)}${c.nivel ? ` · resposta: ${NOTA[c.nivel]}` : ''}`;
    const g = (C && C.L || ligacoes())[c.id] || {}, falta = C ? C.P.por[c.id] || 0 : 0; return `${c.como === 'parc' ? `${c.n}x de ${fmt0(c.parcela)} · ` : ''}${c.saiu ? 'já saiu da conta' : g.t ? `no banco em ${dm(g.t.date)}${falta ? `, faltam ${fmt0(falta)}` : ''}` : g.sug ? '<span class="neg">achei uma cobrança parecida: é esta?</span>' : `${fmt0(falta)} reservados, ainda não apareceu no banco`}`; };
  return `<section class="card"><h2>Suas compras</h2><div class="mp-abas" role="tablist">${ABAS.map(([s, t], i) => `<button data-aba="${s}" role="tab" aria-selected="${s === st}" class="${s === st ? 'on' : ''}">${t}${n[i].length ? ` ${n[i].length}` : ''}</button>`).join('')}</div>
    ${st === 'nao' && l.length ? `<p class="in-p">Você deixou passar ${l.length > 1 ? `${l.length} compras` : '1 compra'}: <b>${fmt0(l.reduce((a, c) => a + c.vista, 0))}</b>.</p>` : ''}
    ${l.map(c => `<button class="in-cl" data-compra="${c.id}"><span>${esc(c.nome)}<small>${sub(c)}</small></span><b>${fmt0(st === 'comprei' ? total(c) : c.vista)}</b></button>`).join('') || '<p class="in-nota">Nada aqui ainda.</p>'}</section>`;
}
const OFERTAS = [['pix', 'Desconto no Pix'], ['sj', 'Parcela sem juros'], ['cj', 'Parcela com juros']];
const vezes = v => Array.from({ length: 23 }, (_, i) => `<option value="${i + 2}" ${+v === i + 2 ? 'selected' : ''}>${i + 2}x</option>`).join('');
window.viewComprar = function () {
  const f = F0(), C = contexto(), q = pedido(), A = C && f.ver && !falta(q) ? analisa(q, C) : null, cs = cats('expense').filter(c => c.id !== 'aclass');
  if (!C) return '<section class="card"><h2>Ainda não dá para responder</h2><p class="in-p">Preciso de pelo menos dois meses completos de lançamentos.</p></section>' + historico(null);
  return `<section class="card"><h1 class="in-h1">Posso comprar?</h1><div class="in-form"><label>O que é<input id="cpNome" value="${esc(f.nome)}" placeholder="Ex.: tênis" autocomplete="off"></label>
    <label>Preço<input id="cpPreco" inputmode="decimal" value="${esc(f.preco)}" placeholder="0,00" autocomplete="off"></label>
    <div class="mp-of"><b>O site oferece</b><small>Marque tudo o que tiver. Eu escolho o melhor jeito.</small><div class="mp-chips">${OFERTAS.map(([k, t]) => `<button type="button" data-of="${k}" aria-pressed="${!!f.on[k]}" class="${f.on[k] ? 'on' : ''}">${f.on[k] ? '✓ ' : ''}${t}</button>`).join('')}</div></div>
    ${f.on.pix ? `<label>Preço no Pix<input id="cpPix" inputmode="decimal" value="${esc(f.pix)}" placeholder="0,00" autocomplete="off"></label>` : ''}
    ${f.on.sj ? `<label>Sem juros em até<select id="cpSj">${vezes(f.sj)}</select></label>` : ''}
    ${f.on.cj ? `<div class="mp-2"><label>Com juros em<select id="cpCjn">${vezes(f.cjn)}</select></label><label>Valor da parcela<input id="cpCjp" inputmode="decimal" value="${esc(f.cjp)}" placeholder="0,00" autocomplete="off"></label></div>` : ''}
    ${A ? `<label>Categoria<select id="cpCat"><option value="">não sei</option>${cs.map(c => `<option value="${c.id}" ${c.id === q.cat ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
    <button class="primary" id="cpVer">${A ? 'Analisar de novo' : 'Analisar'}</button></div></section>${A ? resultado(A, C) : ''}${cartaoLivre(C)}${historico(C)}`;
};

// ---------------------------------------------------------------- ações
function decidir(st, extra) {
  const q = pedido(), C = contexto(), id = F0().id, velha = id && (state.compras || {})[id];
  const { m } = analisa(q, C), nivel = analisa(q, C).nivel, base = { nome: q.nome, cat: q.cat, vista: aVista(q), n: m.n, parcela: m.parcela, of: { preco: q.preco, pix: q.pix, sj: q.sj, cjN: q.cjN, cjP: q.cjP } };
  const c = Object.assign({ id: id || 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }, velha, base, { st, dia: hojeISO(), nivel }, extra); if (st !== 'comprei') { delete c.como; delete c.rend; }
  grava(c); ui.compra = null; ui.compraAba = st; X().refaz(); scrollTo(0, 0); return c;
}
function folhaComprei(q, feito) {
  const r = rendimento(), livre = Math.floor(r.livre), C = contexto(), ops = opcoes(q), melhor = C ? analisa(q, C).m.k : 'vista', op = () => ops.find(o => o.k === (s ? s.value : 'vista'));
  const { f, fecha } = X().folha('Comprei', esc(q.nome), `<div class="in-form">${ops.length > 1 ? `<label>Como pagou<select id="fcComo">${ops.map(o => `<option value="${o.k}" ${o.k === melhor ? 'selected' : ''}>${o.nome}${o.comJuros ? ' com juros' : ''}</option>`).join('')}</select></label>` : ''}
    <label id="fcL">Quanto pagou<input id="fcV" inputmode="decimal" autocomplete="off"></label><label>Quando<input type="date" id="fcD" value="${hojeISO()}" max="${hojeISO()}"></label>
    ${livre >= 1 ? `<label class="mp-ck"><input type="checkbox" id="fcR"> Usar o rendimento do D+0 (${fmt0(livre)} livres)</label>` : ''}
    <small>Esse dinheiro fica reservado até a compra aparecer no banco.</small><button class="primary" id="fcOk">Salvar</button></div>`);
  const s = f.querySelector('#fcComo'), v = f.querySelector('#fcV'), L = f.querySelector('#fcL'), k = f.querySelector('#fcR');
  const troca = () => { const o = op(); L.style.display = o.n > 1 ? 'none' : ''; v.value = txt(o.total); if (k) k.checked = o.total <= livre; }; troca(); if (s) s.onchange = troca;
  f.querySelector('#fcOk').onclick = () => {
    const o = op(), parc = o.n > 1, vista = parc ? aVista(q) : num(v.value), dia = f.querySelector('#fcD').value || hojeISO(); if (!(vista > 0)) { toast('Coloque quanto pagou'); return; } fecha();
    feito({ como: parc ? 'parc' : 'vista', vista, n: o.n, parcela: o.parcela, dia, saiu: false, tx: '', nao: [], rend: k && k.checked ? r2(Math.min(r.livre, parc ? o.total : vista)) : 0 }); toast('Anotado 🐷');
  };
}
function abrir(id) {
  const c = state.compras[id], g = c.st === 'comprei' ? ligacoes()[id] || {} : {}, t = g.t || g.sug, b = (i, n, k) => `<button class="${k || ''}" id="${i}">${n}</button>`;
  const { f, fecha } = X().folha(esc(c.nome), fmt0(c.st === 'comprei' ? total(c) : c.vista), `${t ? `<p class="in-p">${g.t ? 'Achei no banco:' : 'É esta a cobrança?'}</p><div class="in-cl"><span>${esc(t.desc)}<small>${dm(t.date)} · ${esc(acctById(t.acct).name)}</small></span><b>${fmt(-t.amount)}</b></div>` : c.st === 'comprei' && !c.saiu ? '<p class="in-p">Ainda não apareceu no banco. O dinheiro continua reservado.</p>' : ''}
    ${c.rend ? `<p class="in-nota">Usou ${fmt0(c.rend)} do rendimento do D+0.</p>` : ''}<div class="mp-acoes">${g.sug ? b('faE', 'É esta', 'primary') : ''}${t ? b('faN', 'Não é essa') : ''}${c.st === 'comprei' && !g.t && !c.saiu ? b('faS', 'Já saiu da conta') : ''}
    ${c.st !== 'comprei' ? b('faC', 'Comprei', g.sug ? '' : 'primary') : ''}${c.st !== 'nao' ? b('faX', 'Não comprei') : ''}${c.st !== 'comprei' ? b('faA', 'Analisar de novo') : ''}${b('faD', 'Apagar', 'mp-ap')}</div>`);
  const em = (i, fn) => { const x = f.querySelector('#' + i); if (x) x.onclick = fn; }, muda = (o, m) => { fecha(); grava(Object.assign({}, state.compras[id], o)); X().refaz(); if (m) toast(m); };
  em('faE', () => muda({ tx: t.id }, 'Ligada à cobrança')); em('faN', () => muda({ tx: '', nao: [...(c.nao || []), t.id] })); em('faS', () => muda({ saiu: true }, 'O dinheiro não está mais reservado'));
  em('faX', () => { ui.compraAba = 'nao'; const o = { st: 'nao', dia: hojeISO(), rend: 0, tx: '', saiu: false, como: '' }; muda(o, 'Dinheiro liberado'); });
  em('faC', () => { fecha(); folhaComprei(oferta(c), x => { ui.compraAba = 'comprei'; grava(Object.assign({}, state.compras[id], x, { st: 'comprei' })); X().refaz(); }); });
  em('faA', () => { fecha(); const o = oferta(c); ui.compra = { id, nome: c.nome, preco: txt(o.preco), pix: txt(o.pix), sj: String(o.sj || 10), cjn: String(o.cjN || 12), cjp: txt(o.cjP), on: { pix: o.pix > 0, sj: o.sj > 1, cj: o.cjN > 1 }, cat: c.cat || '', ver: true }; X().refaz(); scrollTo(0, 0); });
  em('faD', () => { if (confirm(`Apagar ${c.nome} da lista?`)) muda({ st: 'x' }); });
}
window.ligarComprar = function () {
  const el = id => document.getElementById(id), f = F0(), le = (id, k) => { if (el(id)) el(id).oninput = () => { f[k] = el(id).value; }; };
  le('cpNome', 'nome'); le('cpPreco', 'preco'); le('cpPix', 'pix'); le('cpCjp', 'cjp'); const sel = (id, k) => { if (el(id)) el(id).onchange = () => { f[k] = el(id).value; if (f.ver) X().refaz(); }; }; sel('cpSj', 'sj'); sel('cpCjn', 'cjn'); sel('cpCat', 'cat');
  document.querySelectorAll('[data-of]').forEach(b => b.onclick = () => { f.on[b.dataset.of] = !f.on[b.dataset.of]; X().refaz(); });
  if (el('cpVer')) el('cpVer').onclick = () => { const e = falta(pedido()); if (e) { toast(e); return; } f.ver = true; X().refaz(); if (el('mpRes')) scrollTo({ top: el('mpRes').getBoundingClientRect().top + scrollY - 90, behavior: 'smooth' }); };
  if (el('cpSim')) el('cpSim').onclick = () => folhaComprei(pedido(), x => decidir('comprei', x));
  if (el('cpNao')) el('cpNao').onclick = () => { decidir('nao'); toast('Anotado 🐷'); }; if (el('cpDep')) el('cpDep').onclick = () => { decidir('pensando'); toast('Guardei para depois. O dinheiro não fica reservado'); };
  document.querySelectorAll('[data-abre]').forEach(d => d.ontoggle = () => { (ui.abre || (ui.abre = {}))[d.dataset.abre] = d.open; });
  document.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { ui.compraAba = b.dataset.aba; X().refaz(); }); document.querySelectorAll('[data-compra]').forEach(b => b.onclick = () => abrir(b.dataset.compra));
  if (el('cpRes')) el('cpRes').onclick = () => { const { f, fecha } = X().folha('Reserva mínima', 'em meses de gastos', `<div class="in-form"><label>Quantos meses<select id="frM">${[1, 2, 3, 4, 5, 6, 9, 12].map(n => `<option ${n === (state.settings.reservaMeses || 6) ? 'selected' : ''}>${n}</option>`).join('')}</select></label><button class="primary" id="frOk">Salvar</button></div>`); f.querySelector('#frOk').onclick = () => { state.settings.reservaMeses = +f.querySelector('#frM').value; save(); fecha(); X().refaz(); }; };
  if (el('cpD0')) el('cpD0').onclick = () => { const D = d0().map(a => a.cod), l = ativos();
    const { f, fecha } = X().folha('O que é D+0', 'dinheiro que sai no mesmo dia', l.length ? `<div class="in-form">${l.map(a => `<label class="mp-ck"><input type="checkbox" value="${esc(a.cod)}" ${D.includes(a.cod) ? 'checked' : ''}> <span>${esc(a.ativo.split(' · ')[0])}<small>${fmt0(a.v)}</small></span></label>`).join('')}<button class="primary" id="fdOk">Salvar</button></div>` : '<p class="in-p">Sincronize para eu ler seus investimentos.</p>');
    if (l.length) f.querySelector('#fdOk').onclick = () => { state.settings.d0 = [...f.querySelectorAll('input:checked')].map(i => i.value); guardarCotas(); save(); fecha(); X().refaz(); }; };
};
window.MP_COMPRAR = { contexto, analisa, opcoes, oferta, avalia, ligacoes, prometido, rendimento, juros, valorHoje, num, lista };
})();
