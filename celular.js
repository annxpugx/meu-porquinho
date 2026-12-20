/* Meu Porquinho no celular: sincronização direto do aparelho pela API da Pluggy (com a sua chave,
   guardada só aqui), e o "pacote" que traz do computador os ajustes já feitos.
   Os dados e as chaves de acesso ficam só neste aparelho. Nada aqui é enviado para outro lugar além da Pluggy. */
(function () {
'use strict';
const K = { chave: 'mp-pluggy-chave', info: 'mp-celular-info' };

// ---------------------------------------------------------------- armazenamento grande (IndexedDB)
const db = new Promise((ok, erro) => { const r = indexedDB.open('meu-porquinho', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
const kvGet = async k => { const d = await db; return new Promise((ok, erro) => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); }); };
const kvSet = async (k, v) => { const d = await db; return new Promise((ok, erro) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => ok(); t.onerror = () => erro(t.error); }); };
const jget = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const jset = (k, v) => v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v));

// ---------------------------------------------------------------- chave da API da Pluggy (fica só neste aparelho)
const API = 'https://api.pluggy.ai';
const chaves = () => jget(K.chave) || {};
const conectado = () => { const c = chaves(); return !!(c.clientId && c.clientSecret && (c.itens || []).length); };
function desconectar() { jset(K.chave, null); }
const espera = ms => new Promise(ok => setTimeout(ok, ms));
async function req(caminho, chave, corpo) {
  for (let tentativa = 0; ; tentativa++) {
    const r = await fetch(caminho.startsWith('http') ? caminho : API + caminho, {
      method: corpo ? 'POST' : 'GET', headers: Object.assign({ Accept: 'application/json' }, corpo ? { 'Content-Type': 'application/json' } : {}, chave ? { 'X-API-KEY': chave } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined });
    if (r.status === 429 && tentativa < 2) { await espera(3000 * (tentativa + 1)); continue; }
    const txt = await r.text(); let j = {}; try { j = JSON.parse(txt || '{}'); } catch (e) {}
    if (!r.ok) { const e = new Error((j && j.message) || ('erro da Pluggy (' + r.status + ')')); e.codigo = r.status; throw e; }
    return j;
  }
}
async function autenticar() {
  const c = chaves();
  try { return (await req('/auth', null, { clientId: c.clientId, clientSecret: c.clientSecret })).apiKey; }
  catch (e) { if ([400, 401, 403].includes(e.codigo)) throw new Error('Client ID ou Client Secret recusados pela Pluggy'); throw e; }
}
async function paginas(caminho, chave) {
  const out = []; let pag = 1;
  for (;;) {
    const r = await req(caminho + (caminho.includes('?') ? '&' : '?') + 'page=' + pag + '&pageSize=500', chave);
    out.push(...(r.results || [])); if (pag >= (r.totalPages || 1)) return out; pag++;
  }
}
async function transacoes(conta, chave, desde, progresso) {
  const out = []; let prox = '?' + new URLSearchParams({ accountId: conta, dateFrom: desde });
  while (prox) {
    const r = await req('/v2/transactions' + prox, chave);
    out.push(...(r.results || [])); progresso(out.length);
    prox = r.next || null; if (prox && !prox.startsWith('?')) prox = '?' + prox.split('?').slice(1).join('?');
  }
  return out;
}
function enxuga(t) {
  const cc = t.creditCardMetadata || {}, pd = t.paymentData || {}, nome = p => (p && typeof p === 'object' ? p.name || '' : '');
  const ccx = {}; for (const k of ['installmentNumber', 'totalInstallments', 'totalAmount', 'purchaseDate', 'billId']) if (cc[k] != null) ccx[k] = cc[k];
  const m = t.merchant || {};
  const x = { id: t.id, date: t.date, description: t.description, descriptionRaw: t.descriptionRaw, amount: t.amount, type: t.type, status: t.status,
    categoria: t.category, pagador: nome(pd.payer), recebedor: nome(pd.receiver), cc: Object.keys(ccx).length ? ccx : null, merchant: m.businessName || m.name };
  for (const k of Object.keys(x)) if (x[k] == null || x[k] === '') delete x[k];
  return x;
}
async function baixar(progresso) {
  const c = chaves(); progresso('entrando na Pluggy…');
  const chave = await autenticar();
  const desde = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const itens = [];
  for (const itemId of c.itens) {
    const it = { id: itemId };
    try {
      const i = await req('/items/' + encodeURIComponent(itemId), chave), con = i.connector || {};
      Object.assign(it, { conector: con.name, status: i.status, execucao: i.executionStatus, atualizadoEm: i.lastUpdatedAt, erro: (i.error || {}).code });
      if (!it.erro) delete it.erro;
      it.contas = [];
      for (const a of await paginas('/accounts?itemId=' + encodeURIComponent(itemId), chave)) {
        const ct = {}; for (const k of ['id', 'type', 'subtype', 'name', 'marketingName', 'number', 'balance', 'currencyCode']) ct[k] = a[k] ?? null;
        const nomeC = String(a.name || '').toLowerCase();
        const pular = !(a.subtype == null || a.subtype === 'CHECKING_ACCOUNT' || a.subtype === 'CREDIT_CARD') || nomeC.includes('investimento') || String(con.name || '').toUpperCase().includes('EQI');
        ct.transacoes = pular ? [] : (await transacoes(a.id, chave, desde, n => progresso((con.name || '') + ' · ' + (a.name || '') + ': ' + n + ' lançamentos…'))).map(enxuga);
        if (a.type === 'CREDIT') {
          try { ct.faturas = (await paginas('/bills?accountId=' + a.id, chave)).map(b => ({ id: b.id, dueDate: b.dueDate, totalAmount: b.totalAmount })); }
          catch (e) { ct.faturas = []; }
        }
        it.contas.push(ct);
      }
      progresso((con.name || '') + ': investimentos…');
      try {
        it.investimentos = (await paginas('/investments?itemId=' + encodeURIComponent(itemId), chave)).map(v => {
          const o = {}; for (const k of ['id', 'name', 'type', 'subtype', 'code', 'issuer', 'balance', 'amount', 'amountProfit', 'rate', 'rateType', 'quantity', 'date', 'dueDate', 'status']) o[k] = v[k] ?? null; return o;
        });
      } catch (e) { it.investimentos = []; }
    } catch (e) {
      it.falha = e.codigo === 404 ? 'conexão não encontrada (o ID está certo?)' : e.message; it.contas = [];
    }
    itens.push(it);
  }
  const agora = new Date(), pad = n => String(n).padStart(2, '0');
  return { sincronizadoEm: agora.getFullYear() + '-' + pad(agora.getMonth() + 1) + '-' + pad(agora.getDate()) + 'T' + pad(agora.getHours()) + ':' + pad(agora.getMinutes()) + ':' + pad(agora.getSeconds()),
    fonte: 'api', itens };
}

// ---------------------------------------------------------------- sincronização
const P = { rodando: false, msg: '', erro: '', info: jget(K.info) || {} };
function mostra() { if (ui.tab === 'importar') render(); const b = document.getElementById('mpSync'); if (b) b.textContent = P.rodando ? '⏳ Sincronizando…' : '🔄 Sincronizar'; }
async function sincronizar() {
  if (P.rodando) return;
  if (!conectado()) { ui.tab = 'importar'; location.hash = 'importar'; render(); toast('Coloque a chave da Pluggy primeiro'); return; }
  P.rodando = true; P.erro = ''; P.msg = 'começando…'; mostra();
  try {
    const dados = await baixar(m => { P.msg = m; const el = document.getElementById('mpMsg'); if (el) el.textContent = m; });
    P.msg = 'organizando os lançamentos…'; mostra();
    const hist = LeitorPluggy.acumular(await kvGet('historico') || { contas: {} }, dados);
    await kvSet('historico', hist); await kvSet('ultimaSinc', dados);
    await aplicar(dados, hist);
    P.info.sincronizadoEm = new Date().toISOString(); jset(K.info, P.info);
    P.msg = ''; toast('Sincronizado 🐷');
  } catch (e) {
    P.erro = e.message || String(e); P.msg = '';
  } finally { P.rodando = false; render(); mostra(); }
}
// lê os dados da Pluggy (com o histórico e o pacote do computador) e junta no app
async function aplicar(dados, hist) {
  const base = await kvGet('base') || {};
  const cfg = { contas: Object.assign({}, base.contas || {}, P.info.contas || {}), pessoal: base.pessoal || {} };
  const r = LeitorPluggy.ler(dados, hist, base, cfg);
  base.idsAnteriores = r.idsAtuais; base.removidos = r.removidos; base.invest = r.D.investimentos;
  await kvSet('base', base);
  window.DADOS_EXTRATOS = r.D; mergeExtratos(); window.DADOS_EXTRATOS = null;
  P.info.logs = r.logs; P.info.resumo = resumoConexoes(dados, cfg.contas); jset(K.info, P.info);
  return r;
}
function resumoConexoes(dados, mapa) {
  return (dados.itens || []).map(it => ({ conector: it.conector || it.id.slice(0, 8), status: it.status, erro: it.erro || it.falha, atualizadoEm: it.atualizadoEm,
    investimentos: (it.investimentos || []).length, investTotal: (it.investimentos || []).reduce((s, v) => s + (v.balance || 0), 0),
    contas: (it.contas || []).map(a => ({ id: a.id, tipo: a.type, nome: a.name, numero: a.number, saldo: a.balance, lancamentos: (a.transacoes || []).length,
      manual: mapa[a.id] || '', conta: LeitorPluggy.contaPluggy(it, a, mapa) || '' })) }));
}

// ---------------------------------------------------------------- pacote do computador
async function importarPacote(arquivo) {
  try {
    const p = JSON.parse(await arquivo.text());
    if (p.tipo !== 'meu-porquinho-pacote') throw new Error('esse arquivo não é o pacote do Meu Porquinho');
    if (state.txs.some(t => !t.demo) && !confirm('Isso troca os dados deste aparelho pelos do computador. Continuar?')) return;
    await kvSet('historico', p.historico || { contas: {} });
    await kvSet('base', { arq: p.arq || [], idsAnteriores: p.idsAnteriores || [], removidos: p.removidos || [], saldosFixos: p.saldosFixos || {},
      config: p.config || null, invest: p.invest || null, contas: p.contas || {}, pessoal: p.pessoal || {} });
    if (p.ultimaSinc) await kvSet('ultimaSinc', p.ultimaSinc);
    if (p.estado && p.estado.v) { localStorage.setItem(STORE, JSON.stringify(p.estado)); }
    P.info.pacoteEm = p.geradoEm; P.info.contas = {};
    if ((p.itensPluggy || []).length) { const c = chaves(); if (!(c.itens || []).length) { c.itens = p.itensPluggy; jset(K.chave, c); } }
    if (p.ultimaSinc) P.info.sincronizadoEm = p.ultimaSinc.sincronizadoEm;
    jset(K.info, P.info);
    sessionStorage.setItem('mpAplicar', '1');
    toast('Dados do computador trazidos 🐷'); setTimeout(() => location.reload(), 600);
  } catch (e) { aviso('Não consegui ler o pacote: ' + e.message); }
}

// ---------------------------------------------------------------- telas
function aviso(m) { P.erro = m; if (typeof render === 'function') { ui.tab = 'importar'; location.hash = 'importar'; render(); } }
const dt = x => x ? new Date(x).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
window.pluggyCard = function () {
  const T = '🔗 Seus bancos pela Pluggy', I = P.info, con = conectado(), c = chaves();
  const cx = (I.resumo || []).map(c => `<div style="margin:8px 0"><b>${esc(c.conector || 'Conexão')}</b> <span class="tag ${c.erro ? '' : 'ess'}">${esc(c.erro ? String(c.erro) : (c.status === 'UPDATED' ? 'atualizado' : (c.status || 'ok')))}</span>
    <span class="muted" style="font-size:12px">${c.atualizadoEm ? 'banco lido pela Pluggy em ' + dt(c.atualizadoEm) : ''}</span>
    <table>${(c.contas || []).map(a => `<tr style="${a.conta === '-' ? 'opacity:.5' : ''}"><td>${a.tipo === 'CREDIT' ? '💳' : '🏦'} ${esc(a.nome || '')}</td><td class="num">${a.saldo != null && a.tipo !== 'CREDIT' ? fmt(a.saldo) : ''}</td>
      <td class="num muted">${a.conta === '-' ? '' : a.conta === 'eqi' ? (c.investimentos ? `${c.investimentos} investimentos · ${fmt0(c.investTotal)}` : '') : a.lancamentos + ' lanç.'}</td>
      <td><select class="mpMap" data-id="${esc(a.id)}">${[['', '(automático)'], ['btg', 'BTG – conta'], ['btgcc', 'BTG – cartão'], ['inter', 'Inter – conta'], ['intercc', 'Inter – cartão'], ['bb', 'Banco do Brasil'], ['eqi', 'EQI – investimentos'], ['-', 'Ignorar']]
        .map(([k, n]) => `<option value="${k}" ${(a.manual || '') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></td></tr>`).join('')}</table></div>`).join('');
  return `<div class="card"><h2>${T}</h2>
    ${P.erro ? `<div class="alert warn">⚠️ ${esc(P.erro)}</div>` : ''}
    <p class="hint">${con ? `Chave guardada neste aparelho. Última sincronização: <b>${dt(I.sincronizadoEm)}</b>.` : 'Coloque uma vez a sua chave da API da Pluggy. Depois é só tocar em <b>Sincronizar</b> quando quiser dados novos.'}
    O celular fala direto com a Pluggy: os dados e a chave ficam só neste aparelho.</p>
    ${P.rodando ? `<div class="alert info">⏳ <span id="mpMsg">${esc(P.msg)}</span></div>` : ''}
    ${con ? `<div class="row" style="gap:8px;flex-wrap:wrap"><button class="primary" id="mpSyncBtn" ${P.rodando ? 'disabled' : ''}>🔄 Sincronizar agora</button></div>` : ''}
    <details ${con ? '' : 'open'} style="margin-top:12px"><summary><b>Chave da Pluggy</b></summary>
      <div style="display:grid;gap:8px;margin-top:8px">
        <label>Client ID<br><input id="mpCid" autocomplete="off" autocapitalize="off" spellcheck="false" style="width:100%" value="${esc(c.clientId || '')}"></label>
        <label>Client Secret<br><input id="mpSec" type="password" autocomplete="off" style="width:100%" placeholder="${c.clientSecret ? '•••••• (guardado; deixe vazio para manter)' : ''}"></label>
        <label>IDs das conexões (um por linha)<br><textarea id="mpItens" rows="3" autocapitalize="off" spellcheck="false" style="width:100%">${esc((c.itens || []).join('\n'))}</textarea></label>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="primary" id="mpSalvar">Salvar chave e sincronizar</button>${c.clientId ? '<button id="mpDes">Apagar a chave deste aparelho</button>' : ''}</div>
      </div></details>
    ${cx ? `<div style="margin-top:12px">${cx}</div>` : ''}
    ${(I.logs || []).length ? `<details style="margin-top:8px"><summary>Detalhes da última leitura</summary><pre style="white-space:pre-wrap;font-size:12px">${esc(I.logs.join('\n'))}</pre></details>` : ''}
  </div>
  <div class="card"><h2>💻 Trazer os dados do computador</h2>
    <p class="hint">Uma vez só: no computador, abra o Meu Porquinho; ele salva o arquivo <b>pacote-celular.json</b> na pasta <b>Finanças › Celular</b> do OneDrive. Aqui, toque abaixo e escolha esse arquivo (Arquivos › OneDrive). Assim as suas categorias, viagens e o histórico antigo vêm junto.
    ${I.pacoteEm ? `<br>Último pacote trazido: <b>${esc(I.pacoteEm)}</b>.` : ''}</p>
    <label class="btn" style="display:inline-block;cursor:pointer"><input type="file" id="mpPacote" accept=".json,application/json" style="display:none">📥 Escolher o pacote</label></div>`;
};
window.autoCard = function () { return ''; };
window.viewImport = function () { return window.pluggyCard(); };
const bindOrig = bind.importar;
bind.importar = function () {
  if (bindOrig) try { bindOrig(); } catch (e) {}
  const $ = id => document.getElementById(id);
  if ($('mpSyncBtn')) $('mpSyncBtn').onclick = sincronizar;
  if ($('mpSalvar')) $('mpSalvar').onclick = () => {
    const c = chaves(), cid = $('mpCid').value.trim(), sec = $('mpSec').value.trim();
    const itens = $('mpItens').value.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
    if (cid) c.clientId = cid; if (sec) c.clientSecret = sec; c.itens = itens;
    if (!c.clientId || !c.clientSecret || !itens.length) { toast('Preencha o Client ID, o Client Secret e pelo menos um ID de conexão'); return; }
    jset(K.chave, c); P.erro = ''; sincronizar();
  };
  if ($('mpDes')) $('mpDes').onclick = () => { if (confirm('Apagar a chave da Pluggy deste aparelho?')) { desconectar(); render(); } };
  if ($('mpPacote')) $('mpPacote').onchange = e => { const f = e.target.files[0]; if (f) importarPacote(f); };
  document.querySelectorAll('.mpMap').forEach(s => s.onchange = () => {
    P.info.contas = P.info.contas || {}; if (s.value) P.info.contas[s.dataset.id] = s.value; else delete P.info.contas[s.dataset.id];
    jset(K.info, P.info); toast('Escolha salva: vale na próxima sincronização');
  });
};

// botão de sincronizar sempre à mão, no menu
function botaoMenu() {
  const nav = document.getElementById('nav'); if (!nav || document.getElementById('mpSync')) return;
  const b = document.createElement('button'); b.id = 'mpSync'; b.textContent = '🔄 Sincronizar';
  b.onclick = e => { e.stopPropagation(); sincronizar(); };
  const side = document.querySelector('.side'); if (side) side.appendChild(b); else nav.insertBefore(b, nav.firstChild);
  const curto = { mes: 'Mês', ano: '12 meses', lanc: 'Lançamentos', parcelas: 'Parcelas', recorrentes: 'Fixos', invest: 'Investimentos', viagens: 'Viagens', plano: 'Pensão', importar: 'Bancos', config: 'Ajustes' };
  const icone = { importar: '🔗' };
  nav.querySelectorAll('button[data-tab]').forEach(x => {
    const t = x.dataset.tab, ni = x.querySelector('.ni'); if (!curto[t]) return;
    x.innerHTML = '<span class="ni">' + (icone[t] || (ni ? ni.textContent : '')) + '</span><span class="nl">' + curto[t] + '</span>';
  });
  const pe = document.querySelector('.side-foot span:last-child'); if (pe) pe.textContent = 'Seus dados ficam só neste celular';
}
// menos é mais: no celular, some o que não ajuda a decidir nada
const ESCONDER = ['Por conta e cartão'];
function enxugar() {
  if (innerWidth > 860) return;
  document.querySelectorAll('main .card').forEach(c => { const h = c.querySelector('h2'); if (h && ESCONDER.some(t => h.textContent.includes(t))) c.style.display = 'none'; });
  document.querySelectorAll('.bars .b').forEach(b => { const n = b.querySelector('.num:not(.delta)'); if (n && /^-?R\$\s0,00$/.test(n.textContent.replace(/\u00a0/g, ' ').trim())) b.style.display = 'none'; });
  const w = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  for (let t; (t = w.nextNode());) if (t.nodeValue.includes('quanto mais você classifica')) t.nodeValue = '';
}
const renderOrig = render;
window.render = function () { const r = renderOrig.apply(this, arguments); try { enxugar(); } catch (e) {} return r; };
botaoMenu();
{ const br = document.querySelector('.side .brand'); if (br) br.innerHTML = 'Meu Porquinho'; }
if (innerWidth <= 860 && ['plano', 'config'].includes(ui.tab)) { ui.tab = 'mes'; location.hash = 'mes'; } // abas que ficam só no computador
{ const h = new Date(); ui.month = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0'); } // abre no mês de hoje
render();
if (sessionStorage.getItem('mpAplicar')) { // logo depois de trazer o pacote: monta com a última sincronização do computador
  sessionStorage.removeItem('mpAplicar');
  (async () => { try { const d = await kvGet('ultimaSinc'); if (d) { await aplicar(d, await kvGet('historico') || { contas: {} }); render(); } } catch (e) { aviso(e.message); } })();
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
