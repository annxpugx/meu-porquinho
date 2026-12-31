/* Meu Porquinho no celular: leitura e classificação dos lançamentos da Pluggy.
   Versão em JavaScript do leitor do computador (leitor/atualizar.py, modo "só Pluggy").
   Não tem nenhum dado pessoal: nomes e regras pessoais vêm das configurações (cfg), salvas só no aparelho. */
(function (G) {
'use strict';

// ---------------------------------------------------------------- utilidades
const semAcento = s => String(s || '').normalize('NFD').replace(/[^\x00-\x7f]/g, '').toLowerCase();
const norm = d => semAcento(d).replace(/[^a-z]/g, '').slice(0, 12);
const r2 = x => Number((+x).toFixed(2));
const pad = n => String(n).padStart(2, '0');
const fmt2 = x => (+x).toFixed(2);
function dia(iso) { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); }
function isoDia(ms) { const d = new Date(ms); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
const maisDias = (d, n) => isoDia(dia(d) + n * 86400000);
const difDias = (a, b) => Math.round((dia(a) - dia(b)) / 86400000);
function addm(ym, k) { let y = +ym.slice(0, 4), m = +ym.slice(5, 7) + k; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1; return y + '-' + pad(m); }
function maisMeses(d, n) {
  const ym = addm(d.slice(0, 7), n), y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return ym + '-' + pad(Math.min(+d.slice(8, 10), ultimo));
}
function dataBR(iso) { // datas da Pluggy vêm em UTC: dia no horário de Brasília
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const t = Date.parse(iso); if (isNaN(t)) return iso.slice(0, 10);
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso)) return iso.slice(0, 10);
  return isoDia(t - 3 * 3600000);
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const PARC_RE = /Parcela (\d+) de (\d+)|\((\d+)\/(\d+)\)/;
function parcela(desc) { const m = PARC_RE.exec(desc); return m ? (m[1] ? [+m[1], +m[2]] : [+m[3], +m[4]]) : null; }

// md5 (para manter as mesmas identidades de lançamento do computador)
function md5(str) {
  const b = new TextEncoder().encode(str), n = ((b.length + 8) >> 6) + 1, w = new Uint32Array(n * 16);
  for (let i = 0; i < b.length; i++) w[i >> 2] |= b[i] << ((i % 4) * 8);
  w[b.length >> 2] |= 0x80 << ((b.length % 4) * 8); w[n * 16 - 2] = b.length * 8;
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], K = [];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let o = 0; o < w.length; o += 16) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; } else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; } else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const tmp = D; D = C; C = B;
      const x = (A + F + K[i] + w[o + g]) >>> 0, s = S[(i >> 4) * 4 + (i % 4)];
      B = (B + ((x << s) | (x >>> (32 - s)))) >>> 0; A = tmp;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  return [a0, b0, c0, d0].map(v => [0, 8, 16, 24].map(s => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
}

// ---------------------------------------------------------------- contas
function contaPluggy(item, a, mapa) {
  if (mapa && mapa[a.id]) return mapa[a.id];
  const txt = semAcento([item.conector, a.name, a.marketingName].map(x => x || '').join(' '));
  const cartao = a.type === 'CREDIT';
  if (!cartao && a.subtype != null && a.subtype !== 'CHECKING_ACCOUNT') return '-';
  if (!cartao && semAcento(a.name).includes('investimento')) return '-';
  if (txt.includes('eqi')) return 'eqi';
  if (txt.includes('btg')) return cartao ? 'btgcc' : 'btg';
  if (/(^|[^a-z])inter([^a-z]|$)/.test(txt)) return cartao ? 'intercc' : 'inter';
  if (txt.includes('brasil') || /(^|[^a-z])bb([^a-z]|$)/.test(txt)) return cartao ? null : 'bb';
  return null;
}

// histórico: a Pluggy só mostra 12 meses, então o aparelho guarda tudo o que ela já mostrou
function acumular(hist, dados) {
  hist = hist || { contas: {} }; hist.contas = hist.contas || {};
  for (const it of dados.itens || []) for (const a of it.contas || []) {
    const novos = a.transacoes || []; if (!novos.length) continue;
    const ini = novos.reduce((m, t) => ((t.date || '9').slice(0, 10) < m ? (t.date || '9').slice(0, 10) : m), '9');
    const antigos = ((hist.contas[a.id] || {}).transacoes) || [];
    hist.contas[a.id] = { item: it.id, transacoes: antigos.filter(t => (t.date || '').slice(0, 10) < ini).concat(novos) };
  }
  hist.atualizadoEm = dados.sincronizadoEm;
  return hist;
}

// ---------------------------------------------------------------- descrições
const TRAD_BTG = { tedsalary: 'Salário (TED)', tef: 'Transferência entre contas suas (TEF)', pix: 'Pix', bankslip: 'Boleto',
  cardbankslip: 'Pagamento de fatura do cartão BTG', valorrendimentosaldoremunerado: 'Rendimento do saldo', internaltransfer: 'Transferência interna' };
const CAT_PT = { 'Services': 'serviços', 'Transfer - PIX': 'transferência', 'Shopping': 'compras', 'Food and drinks': 'alimentação',
  'Cinema, theater and concerts': 'cinema/teatro/shows', 'Donations': 'doação', 'Housing': 'moradia', 'Telecommunications': 'telefone/internet',
  'Education': 'educação', 'Groceries': 'mercado', 'Eating out': 'restaurante', 'Health': 'saúde', 'Pharmacy': 'farmácia',
  'Same person transfer': 'entre contas suas', 'Transfers': 'transferência', 'Insurance': 'seguro', 'Utilities': 'contas da casa' };
function descPluggy(p) {
  let d = String(p.description || p.descriptionRaw || '').trim();
  if (TRAD_BTG[d.toLowerCase()]) {
    d = TRAD_BTG[d.toLowerCase()];
    const saiu = (p.amount || 0) < 0;  // o BTG não manda o nome pelo Meu Pluggy: diz pelo menos a direção
    if (d === 'Pix') d = p.categoria === 'Same person transfer' ? 'Pix entre contas suas' : (saiu ? 'Pix enviado' : 'Pix recebido');
    else if (d === 'Boleto') d = saiu ? 'Boleto pago' : 'Boleto recebido';
  }
  const outro = (p.amount || 0) < 0 ? p.recebedor : p.pagador;
  if (outro && !semAcento(d).includes(semAcento(outro).slice(0, 12))) d += ' · ' + outro.trim();
  return d || 'Lançamento';
}

// ---------------------------------------------------------------- faturas do cartão
// Descobre em que dia cada fatura fechou, procurando os dias que fazem a soma bater com o total do banco.
// As parcelas entram na conta (a 2ª cai na fatura seguinte à da compra, e assim por diante).
function faturasCalibradas(rows, bills) {
  bills = (bills || []).filter(b => b.dueDate).map(b => [b.dueDate.slice(0, 10), b.totalAmount || 0]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (!bills.length) return null;
  const G = {}; // compras agrupadas por dia e número da parcela, para a busca ser rápida
  for (const r of rows) if (!/^(pagamento|pgto)( on ?line)?$/i.test(r.desc.trim())) { const k = r._base + '|' + (r._serie || 0); G[k] = (G[k] || 0) + r._v; }
  const compras = Object.entries(G).map(([k, v]) => [k.slice(0, 10), +k.slice(11), v]);
  const nMes = m => +m.slice(0, 4) * 12 + +m.slice(5, 7), nBill = bills.map(b => nMes(b[0]));
  const pos = {}; nBill.forEach((m, i) => { pos[m] = i; });
  const antigas = {}; // compra de antes da 1ª fatura conhecida: conta os meses para trás (guardado, porque se repete muito)
  const antes = (d, f) => { const k = d + f; if (antigas[k] == null) { let n = 0; while (d <= maisMeses(f, -(n + 1))) n++; antigas[k] = n; } return antigas[k]; };
  const cal = fechs => [0, fechs.map((f, i) => [f, bills[i][0].slice(0, 7)])];
  const nota = (fechs, X) => { // fatura que bate vale muito; sem bater, importa quanto falta; na dúvida, o dia de costume
    const soma = bills.map(() => 0);
    for (const [d, n, v] of compras) {
      let i = 0; while (i < fechs.length && d > fechs[i]) i++;
      if (i === fechs.length) continue; // fatura ainda aberta
      const q = pos[nBill[i] - (i ? 0 : antes(d, fechs[0])) + n]; if (q != null) soma[q] += v;
    }
    let e = 0;
    fechs.forEach((f, i) => { const dif = Math.abs(soma[i] - bills[i][1]); e += (dif < 0.05 ? 0 : 60 + Math.min(dif, 1500)) + 2 * Math.abs(difDias(f, bills[i][0]) + X); });
    return e;
  };
  let melhor = null;
  for (let X = 1; X < 26; X++) {
    let fechs = bills.map(([due]) => maisDias(due, -X)), e = nota(fechs, X);
    for (let volta = 0, mudou = true; mudou && volta < 4; volta++) {
      mudou = false;
      for (let i = 0; i < fechs.length; i++) for (let k = -5; k <= 5; k++) {
        const c = maisDias(bills[i][0], k - X); if (c === fechs[i] || (i && c <= fechs[i - 1]) || (i + 1 < fechs.length && c >= fechs[i + 1])) continue;
        const t = fechs.slice(); t[i] = c; const n = nota(t, X); if (n < e - 1e-9) { e = n; fechs = t; mudou = true; }
      }
    }
    if (!melhor || e < melhor[0]) melhor = [e, X, fechs];
  }
  return [melhor[1], cal(melhor[2])[1]];
}
function mesFatura(d, cal) {
  const fechs = cal[1];
  for (const [f, mes] of fechs) {
    if (d <= f) {
      if (f === fechs[0][0]) { let k = 0; while (d <= maisMeses(f, -(k + 1))) k++; return addm(mes, -k); }
      return mes;
    }
  }
  const [f, mes] = fechs[fechs.length - 1]; let k = 1;
  while (d > maisMeses(f, k)) k++;
  return addm(mes, k);
}

// ---------------------------------------------------------------- montagem dos lançamentos
const INICIO = '2026-01-01';
function montar(dados, hist, arqTodos, mapa, log, aviso) {
  const sinc = (dados.sincronizadoEm || '').slice(0, 10);
  const rel = 'Pluggy (sincronizado em ' + sinc.split('-').reverse().join('/') + ')';
  const porAcct = {}, saldos = {};
  for (const it of dados.itens || []) {
    if (it.erro || it.status === 'LOGIN_ERROR') aviso('Pluggy: a conexão com ' + (it.conector || 'um banco') + ' precisa ser renovada no Meu Pluggy.');
    for (const a of it.contas || []) {
      const acct = contaPluggy(it, a, mapa);
      if (acct == null || acct === '-' || acct === 'eqi') {
        if (acct == null) aviso('Pluggy: não sei de qual banco é a conta ' + (a.name || a.id.slice(0, 8)) + '.');
        continue;
      }
      if ((acct === 'btg' || acct === 'inter') && a.balance != null) saldos[acct] = { acct, data: sinc, valor: r2(a.balance), arquivo: rel };
      const linhas = ((hist.contas[a.id] || {}).transacoes) || a.transacoes || [];
      (porAcct[acct] = porAcct[acct] || []).push([a, linhas]);
    }
  }
  let out = []; const mesesCertos = new Set();
  for (const [acct, contas] of Object.entries(porAcct)) {
    const cartao = acct.endsWith('cc');
    const arq = arqTodos.filter(t => t.acct === acct);
    const usados = new Set();
    let rows = [];
    for (const [a, linhas0] of contas) {
      const post = linhas0.filter(p => p.status !== 'PENDING');
      const temPost = p => post.some(q => Math.abs((q.amount || 0) - (p.amount || 0)) < 0.01 && norm(q.description) === norm(p.description)
        && Math.abs(difDias(q.date.slice(0, 10), p.date.slice(0, 10))) <= 5);
      const linhas = post.concat(linhas0.filter(p => p.status === 'PENDING' && !temPost(p)));
      const desta = [];
      for (const p of linhas) {
        const d = dataBR(p.date); if (!d) continue;
        let v, amt;
        if (cartao) { v = r2(+p.amount || 0); amt = -v; }
        else {
          amt = Math.abs(r2(+p.amount || 0));
          if (p.type === 'DEBIT' || (p.type !== 'CREDIT' && p.type !== 'DEBIT' && (p.amount || 0) < 0)) amt = -amt;
          v = amt;
        }
        let desc = descPluggy(p);
        const cc = p.cc || {};  // pela API com chave, a Pluggy diz o número da parcela
        if (cartao && cc.totalInstallments > 1 && cc.installmentNumber && !PARC_RE.test(desc)) desc += ' (Parcela ' + pad(cc.installmentNumber) + ' de ' + pad(cc.totalInstallments) + ')';
        desta.push({ acct, date: d, desc, amount: amt, fitid: 'pg' + String(p.id).slice(0, 18), src: 'pluggy', pcat: p.categoria || '', pid: p.id, _v: v, _base: d, _fat: cc.billId || '' });
      }
      rows = rows.concat(desta);
      if (cartao) {
        // BTG: a 1ª parcela vem com a data da compra e as seguintes com +1 dia e mesmo valor → série
        rows.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : (x.fitid < y.fitid ? -1 : x.fitid > y.fitid ? 1 : 0)));
        const series = [];
        for (const r of rows) {
          const s = series.find(s => s.nd === norm(r.desc) && Math.abs(s.val - r._v) <= 0.05 && difDias(r.date, s.d0) >= 0 && difDias(r.date, s.d0) <= 1);
          if (s) s.lst.push(r); else series.push({ nd: norm(r.desc), val: r._v, d0: r.date, lst: [r] });
        }
        for (const s of series) if (s.lst.length > 1 && s.lst[0]._v > 0) s.lst.forEach((r, i) => { r._serie = i; r._base = s.lst[0].date; });
        const cal = faturasCalibradas(rows, a.faturas || []);
        for (const r of rows) r.month = addm(cal ? mesFatura(r._base, cal) : r._base.slice(0, 7), r._serie || 0);
        // quando o banco diz de qual fatura é a compra, vale o que ele diz (desde que as somas não fiquem piores que a estimativa)
        const fat = {}; for (const b of a.faturas || []) if (b.id && b.dueDate) fat[b.id] = b.dueDate.slice(0, 7);
        if (rows.some(r => fat[r._fat])) {
          const mes = r => fat[r._fat] || r.month, meses = new Set(rows.map(r => fat[r._fat]).filter(Boolean));
          const erro = f => (a.faturas || []).filter(b => b.dueDate && meses.has(b.dueDate.slice(0, 7))).reduce((e, b) => e + Math.min(1500, Math.abs((b.totalAmount || 0)
            - rows.reduce((s, r) => (f(r) === b.dueDate.slice(0, 7) && !/^(pagamento|pgto)( on ?line)?$/i.test(r.desc.trim()) ? s + r._v : s), 0))), 0);
          if (erro(mes) <= erro(r => r.month) + 1) { for (const r of rows) r.month = mes(r); log('Pluggy ' + acct + ': mês da fatura informado pelo banco'); }
        }
        if (cal) mesesCertos.add(acct);
        if (cal) log('Pluggy ' + acct + ': fecha ~' + cal[0] + ' dias antes do vencimento');
      }
    }
    if (!cartao) { // rendimento diário do saldo vira uma linha por mês
      const rend = {};
      for (const r of rows) if (r.desc === 'Rendimento do saldo') (rend[r.date.slice(0, 7)] = rend[r.date.slice(0, 7)] || []).push(r);
      for (const lst of Object.values(rend)) if (lst.length > 1) {
        const fora = new Set(lst.slice(1)); rows = rows.filter(r => !fora.has(r));
        lst[0].amount = r2(lst.reduce((s, r) => s + r.amount, 0)); lst[0].date = lst.reduce((m, r) => (r.date > m ? r.date : m), '');
        lst[0].desc = 'Rendimento do saldo (' + lst.length + ' dias)';
      }
    }
    rows = rows.filter(r => (r.month || r.date.slice(0, 7)) >= INICIO.slice(0, 7));
    // descrições, parcelas e identidades dos extratos antigos (as mesmas do computador)
    const idx = {};
    arq.forEach((t, i) => { const k = fmt2(t.amount); (idx[k] = idx[k] || []).push(i); });
    for (const r of rows.slice().sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))) {
      for (const i of idx[fmt2(r.amount)] || []) {
        if (usados.has(i)) continue;
        const t = arq[i];
        const ok = cartao ? (t.month === r.month || (!PARC_RE.test(t.desc) && Math.abs(difDias(t.date, r.date)) <= 3)) : Math.abs(difDias(t.date, r.date)) <= 3;
        if (ok) {
          usados.add(i); r.desc = t.desc; r.date = t.date;
          if (t.fitid) r.fitid = t.fitid; else delete r.fitid;
          if (cartao && t.month && t.month !== r.month && !PARC_RE.test(t.desc)) r.month = t.month;
          if (t.refdate) r.refdate = t.refdate;
          break;
        }
      }
    }
    if (cartao) { // numera as parcelas mês a mês a partir da que tem número
      const cad = {};
      for (const r of rows) if (r.amount < 0) { const k = norm(r.desc) + '|' + r.amount.toFixed(1); (cad[k] = cad[k] || []).push(r); }
      for (const lst of Object.values(cad)) {
        const com = lst.filter(r => PARC_RE.test(r.desc)); if (!com.length) continue;
        const [n0, tt] = parcela(com[com.length - 1].desc), mref = com[com.length - 1].month;
        for (const r of lst) {
          if (PARC_RE.test(r.desc)) continue;
          const k = (+r.month.slice(0, 4) * 12 + +r.month.slice(5, 7)) - (+mref.slice(0, 4) * 12 + +mref.slice(5, 7));
          if (n0 + k >= 1 && n0 + k <= tt) r.desc += ' (Parcela ' + pad(n0 + k) + ' de ' + pad(tt) + ')';
        }
      }
    }
    if (!cartao && arq.length) { // repetidos pela Pluggy nos meses com extrato conferido
      const fim = arq.reduce((m, t) => (t.date > m ? t.date : m), '');
      const nb = {}; arq.forEach(t => { const k = t.date + '|' + fmt2(t.amount); nb[k] = (nb[k] || 0) + 1; });
      const vis = {}; const manter = [];
      for (const r of rows) { const k = r.date + '|' + fmt2(r.amount); vis[k] = (vis[k] || 0) + 1; if (r.date <= fim && nb[k] && vis[k] > nb[k]) continue; manter.push(r); }
      rows = manter;
    }
    // meses passados com extrato: o que a Pluggy não trouxe entra do extrato antigo
    const fimArq = arq.reduce((m, t) => { const v = (cartao ? t.month : t.date) || ''; return v > m ? v : m; }, '');
    const tapa = arq.filter((t, i) => !usados.has(i) && ((cartao ? t.month : t.date) || '') <= fimArq && (t.month || t.date.slice(0, 7)) >= INICIO.slice(0, 7))
      .map(t => Object.assign({}, t, { src: 'arquivo' }));
    rows = rows.concat(tapa);
    log('Pluggy ' + acct + ': ' + rows.length + ' lançamentos');
    if (cartao && rows.length) { // fatura aberta: prevê as parcelas que o banco ainda não lançou
      const aberto = rows.filter(r => r.date <= sinc).reduce((m, r) => (r.month > m ? r.month : m), '');
      const chave = r => norm(r.desc.replace(/\s*\(Parcela.*|\s*\(\d+\/\d+\).*/, '')).slice(0, 8);
      const series = [];
      const cp = rows.filter(r => parcela(r.desc) && r.amount < 0).sort((x, y) => (x.month < y.month ? -1 : x.month > y.month ? 1 : parcela(x.desc)[0] - parcela(y.desc)[0]));
      for (const r of cp) {
        const [n, tt] = parcela(r.desc);
        const s = series.find(s => s.k === chave(r) && s.t === tt && Math.abs(s.r.amount - r.amount) <= Math.max(1, Math.abs(r.amount) * 0.02) && n > s.n);
        if (s) { s.r = r; s.n = n; } else series.push({ k: chave(r), t: tt, n, r });
      }
      for (const { r, n, t: tt } of series) {
        if (n >= tt || r.month >= aberto || r.month < addm(aberto, -3)) continue;
        rows.push(Object.assign({}, r, { month: aberto, src: 'previsto', fitid: (r.fitid || ('arq' + r.date + pyNum(r.amount))) + 'p' + (n + 1),
          desc: r.desc.replace(/\(Parcela \d+ de \d+\)|\(\d+\/\d+\)/, '(Parcela ' + pad(n + 1) + ' de ' + pad(tt) + ')') }));
      }
    }
    for (const r of rows) { delete r._v; delete r._base; delete r._serie; delete r._fat; }
    out = out.concat(rows);
  }
  return { tx: out, saldos, rel, mesesCertos: [...mesesCertos] };
}
// str(float) do Python para valores como -36.4 → "-36.4", 50.0 → "50.0"
function pyNum(x) { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; }

// ---------------------------------------------------------------- classificação
function classificar(tx, cfg) {
  const P = cfg.pessoal || {};
  const proprioRe = P.proprio ? new RegExp('(^|[^a-z])(' + P.proprio.map(x => semAcento(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')') : null;
  const temProprio = ds => !!(proprioRe && proprioRe.test(ds));
  const lista = arr => (arr || []).map(semAcento);
  const pensaoNomes = lista(P.pensao), transfPessoas = lista(P.transfPessoas), bolsaNomes = lista(P.bolsaNome);
  const bolsaVals = (P.bolsaValores || []).map(Number);
  const conj = (acct, sinal) => new Set(tx.filter(t => t.acct === acct && t.amount * sinal > 0).map(t => t.date + '|' + fmt2(Math.abs(t.amount))));
  const btgIn = conj('btg', 1), interIn = conj('inter', 1), btgOut = conj('btg', -1);
  const proximo = (d, amt, c) => [-1, 0, 1].some(k => c.has(maisDias(d, k) + '|' + fmt2(amt)));
  const sal = {};
  for (const t of tx) if (t.acct === 'btg' && t.desc.startsWith('Salário') && t.amount > 0) (sal[t.date.slice(0, 7)] = sal[t.date.slice(0, 7)] || []).push(t);
  const decimo = new Set();
  for (const [m, l] of Object.entries(sal)) if ((m.slice(5) === '11' || m.slice(5) === '12') && l.length > 1) {
    const mx = l.reduce((a, b) => (b.amount > a.amount ? b : a)); for (const t of l) if (t !== mx && t.amount > 1000) decimo.add(t);
  }
  function pluggy(t) {
    const d = t.desc, a = t.amount, acct = t.acct, ds = semAcento(d), pcat = t.pcat || '';
    const proprio = temProprio(ds) || pcat === 'Same person transfer';
    if (acct === 'btgcc' || acct === 'intercc') { if (a > 0 && /pagamento|pagto|pgto/.test(ds)) { t.cat = 'fatura'; return true; } return false; }
    if (a < 0 && /fatura|cartao de credito|pagamento cartao/.test(ds)) { t.cat = 'fatura'; return true; }
    if ((acct === 'btg' || acct === 'inter') && !proprio) {
      const c = { 'Proceeds interests and dividends': 'outras_rec', 'Telecommunications': 'contas', 'Housing': 'moradia', 'Insurance': 'taxas' }[pcat];
      if (c) { t.cat = c; return true; }
    }
    if (acct === 'btg') {
      if (a > 0 && /salario|folha|proventos/.test(ds)) { if (!d.startsWith('Salário')) t.desc = 'Salário · ' + d; return false; }
      if (a > 0 && ds.includes('transferencia interna')) { t.cat = 'transf'; return true; }
      if (/fidelidade|cashback|pontos|beneficio/.test(ds) && a > 0) { t.cat = 'outras_rec'; return true; }
      if (/(^|[^a-z])(invest|aplicacao|resgate|cdb|lci|lca|tesouro|fundo)/.test(ds)) { t.cat = a > 0 ? 'resgate' : 'investimento'; return true; }
      if (proprio) { t.cat = (a > 0 || proximo(t.date, -a, interIn)) ? 'transf' : 'investimento'; return true; }
    }
    if (acct === 'inter' && proprio) {
      if (a > 0) {
        if (proximo(t.date, a, btgOut)) t.cat = 'transf';
        else if (bolsaVals.includes(r2(a)) || bolsaNomes.some(n => n && ds.includes(n))) t.cat = 'bolsa';
        else t.cat = 'transf';
      } else t.cat = proximo(t.date, -a, btgIn) ? 'transf' : 'investimento';
      return true;
    }
    return false;
  }
  for (const t of tx) {
    if (t.cat) continue;
    const d = t.desc, a = t.amount, acct = t.acct, D = semAcento(d);
    if (t.src === 'pluggy' && pluggy(t)) { delete t.pcat; continue; }
    delete t.pcat;
    if (acct === 'btg') {
      if (decimo.has(t)) { t.cat = 'outras_rec'; t.desc += t.date.slice(5, 7) === '11' ? ' (provável 1ª parcela do 13º)' : ' (provável 13º)'; }
      else if (d.startsWith('Salário')) t.cat = 'salario';
      else if (d.startsWith('Investimentos')) t.cat = a > 0 ? 'resgate' : 'investimento';
      else if (d.includes('Pagamento de fatura')) t.cat = 'fatura';
      else if (temProprio(D)) t.cat = 'transf';
      else if (d.includes('Programa de fidelidade')) t.cat = 'outras_rec';
      else if (transfPessoas.some(n => n && D.includes(n))) t.cat = 'transf';
      else if ((P.regrasBTG || []).some(g => {
        if (!D.includes(semAcento(g.texto))) return false;
        if (g.valor != null && Math.abs(a - g.valor) >= 0.01) return false;
        if (g.min != null && !(a > g.min)) return false;
        if (g.max != null && !(a < g.max)) return false;
        t.cat = g.cat; if (g.sufixo) t.desc += g.sufixo; return true;
      })) { /* regra pessoal das configurações */ }
      else if (/(^|[^A-Za-z])(Claro|Vivo|Tim|Oi|Cemig|Copasa|Enel|Light|Sabesp|Comgas)([^A-Za-z]|$)/.test(d) && a < 0) t.cat = 'contas';
      else for (const [k, c] of [['lazer', 'lazer'], ['alimentação', 'restaurante'], ['compras', 'compras'], ['educação', 'educacao'], ['cuidados pessoais', 'cuidados'], ['viagem', 'viagem'], ['supermercado', 'mercado'], ['doações', 'presentes']])
        if (d.toLowerCase().startsWith(k + ' ')) { t.cat = c; break; }
    } else if (acct === 'inter') {
      if (d.includes('Pagamento fatura cartao Inter') || /pagamento fatura/i.test(d)) t.cat = 'fatura';
      else if (temProprio(D)) {
        if (a > 0) t.cat = proximo(t.date, a, btgOut) ? 'transf' : (bolsaNomes.some(n => n && D.includes(n)) ? 'bolsa' : 'transf');
        else t.cat = proximo(t.date, -a, btgIn) ? 'transf' : 'investimento';
      }
      else if (pensaoNomes.some(n => n && D.includes(n)) && a >= 2500) t.cat = 'pensao';
      else if (pensaoNomes.some(n => n && D.includes(n)) && a > 0) t.cat = 'outras_rec';
      else if (d.includes('RECEITA FEDERAL')) t.cat = 'outras_rec';
      else if (a > 0 && d.includes('Pix recebido')) t.cat = 'outras_rec';
      else if (d.includes('Protegido')) t.cat = 'taxas';
    } else if (acct === 'intercc' || acct === 'btgcc') {
      if (/PAGAMENTO ?ON ?LINE|Pagamento de fatura/i.test(d)) t.cat = 'fatura';
    }
    delete t.refdate;
  }
}

// ---------------------------------------------------------------- investimentos (EQI)
const CLASSE_PL = { MUTUAL_FUND: 'Fundo de Investimento', FIXED_INCOME: 'Renda Fixa', EQUITY: 'Ações', ETF: 'Ações', COE: 'COE', SECURITY: 'Previdência', OTHER: 'Outros' };
const SUB_PL = { DEBENTURES: 'Debêntures', CRI: 'CRI/CRA', CRA: 'CRI/CRA', LCA: 'LCI/LCA', LCI: 'LCI/LCA', CDB: 'CDB', TREASURY: 'Tesouro Direto',
  FIXED_INCOME_FUND: 'Renda fixa', INVESTMENT_FUND: 'Imobiliário e crédito (FII/FIDC)', MULTIMARKET_FUND: 'Multimercado', STOCK_FUND: 'Ações' };
function investimentos(dados, inv, log) {
  const pos = [];
  for (const it of dados.itens || []) if (String(it.conector || '').toUpperCase() === 'EQI')
    for (const v of it.investimentos || []) if ((v.status || 'ACTIVE') === 'ACTIVE' && (v.balance || 0) > 0) pos.push(v);
  if (!pos.length) return inv;
  const data = pos.reduce((m, v) => ((v.date || '').slice(0, 10) > m ? (v.date || '').slice(0, 10) : m), '') || (dados.sincronizadoEm || '').slice(0, 10);
  if (inv && inv.data && inv.data > data) return inv;
  inv = Object.assign({}, inv || { meses: [], liquidez: [], retorno: {} });
  const bruto = r2(pos.reduce((s, v) => s + (v.amount || v.balance || 0), 0)), liquido = r2(pos.reduce((s, v) => s + (v.balance || 0), 0));
  const taxa = v => (v.rate && v.rateType ? ' · ' + String(v.rate).replace('.', ',') + '% ' + v.rateType : '');
  const venc = v => (v.dueDate ? ' · vence ' + v.dueDate.slice(0, 10).split('-').reverse().join('/') : '');
  const dataRel = inv.fonte !== 'pluggy' ? (inv.dataRelatorio || inv.data) : inv.dataRelatorio;
  Object.assign(inv, { data, bruto, liquido, fonte: 'pluggy', dataRelatorio: dataRel,
    alocacao: pos.slice().sort((a, b) => (b.balance || 0) - (a.balance || 0)).map(v => ({
      classe: CLASSE_PL[v.type] || 'Outros', sub: SUB_PL[v.subtype] || cap(String(v.subtype || '').replace(/_/g, ' ')),
      cod: v.code || v.name || '', q: v.quantity || 0, b: r2(v.amount || v.balance || 0), dia: (v.date || '').slice(0, 10),
      ativo: (v.name || v.code || '') + taxa(v) + venc(v), v: r2(v.balance || 0), pct: liquido ? r2((v.balance || 0) / liquido * 100) : 0 })) });
  log('EQI pela Pluggy: ' + pos.length + ' investimentos, R$ ' + liquido.toFixed(2));
  return inv;
}

// ---------------------------------------------------------------- leitura completa
// base = { arq, idsAnteriores, removidos, saldosFixos, config, invest }  (vem do pacote do computador e das leituras anteriores)
function ler(dados, hist, base, cfg) {
  const logs = [], avisos = [], log = s => logs.push(s), aviso = s => { avisos.push(s); logs.push('AVISO: ' + s); };
  const { tx, saldos, rel, mesesCertos } = montar(dados, hist, base.arq || [], cfg.contas || {}, log, aviso);
  for (const t of tx) { t.month = t.month || t.date.slice(0, 7); t.amount = r2(t.amount); }
  classificar(tx, cfg);
  const seen = {};
  for (const t of tx) {
    delete t.pcat;
    if (t.fitid) { t.id = t.acct + ':' + t.fitid + ':' + t.date + ':' + fmt2(t.amount); delete t.fitid; }
    else {
      delete t.fitid;
      const b = t.acct + '|' + t.date + '|' + fmt2(t.amount) + '|' + t.desc;
      seen[b] = (seen[b] || 0) + 1;
      t.id = t.acct + ':' + md5(b + '|' + seen[b]).slice(0, 12);
    }
    delete t.pid;
    const p = parcela(t.desc);
    if ((t.acct === 'intercc' || t.acct === 'btgcc') && p) t.inst = { n: p[0], t: p[1] };
  }
  const atuais = new Set(tx.map(t => t.id));
  const ant = new Set(base.idsAnteriores || []);
  const removidos = [...new Set([...(base.removidos || []), ...[...ant].filter(i => !atuais.has(i))])].filter(i => !atuais.has(i)).sort();
  const todosSaldos = Object.assign({}, base.saldosFixos || {}, saldos);
  const agora = new Date(), geradoEm = pad(agora.getDate()) + '/' + pad(agora.getMonth() + 1) + '/' + agora.getFullYear() + ' ' + pad(agora.getHours()) + ':' + pad(agora.getMinutes());
  const D = { geradoEm, saldos: Object.values(todosSaldos), removidos, arquivos: [[rel, tx.length, 'fonte principal dos lançamentos']], avisos,
    txs: tx, mesesCertos, config: base.config || null, investimentos: investimentos(dados, base.invest || null, log) };
  return { D, idsAtuais: [...atuais].sort(), removidos, logs };
}

G.LeitorPluggy = { ler, acumular, contaPluggy, md5, semAcento, _montar: montar, _classificar: classificar };
})(typeof window !== 'undefined' ? window : globalThis);
