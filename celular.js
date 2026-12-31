window.MP_APARELHO = 'celular';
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
    const corta = new AbortController(), relogio = setTimeout(() => corta.abort(), 40000); // sem resposta: desiste em vez de ficar preso
    let r, txt;
    try { r = await fetch(caminho.startsWith('http') ? caminho : API + caminho, { signal: corta.signal,
      method: corpo ? 'POST' : 'GET', headers: Object.assign({ Accept: 'application/json' }, corpo ? { 'Content-Type': 'application/json' } : {}, chave ? { 'X-API-KEY': chave } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined });
      txt = await r.text(); }
    catch (e) { throw new Error(corta.signal.aborted ? 'a Pluggy demorou demais para responder' : 'não consegui falar com a Pluggy (confira a internet)'); }
    finally { clearTimeout(relogio); }
    if (r.status === 429 && tentativa < 2) { await espera(3000 * (tentativa + 1)); continue; }
    let j = {}; try { j = JSON.parse(txt || '{}'); } catch (e) {}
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

// Uma conexão que falhou não pode parecer um banco vazio: o leitor tiraria os lançamentos dela daqui e, pelo GitHub,
// do computador. Ela continua com a última leitura boa; se não houver nenhuma, nada é alterado.
function protegeFalhas(dados, anterior) {
  const nome = it => it.conector || 'conexão ' + it.id.slice(0, 8), avisos = [];
  const falhas = dados.itens.filter(it => it.falha);
  if (falhas.length && falhas.length === dados.itens.length) throw new Error(falhas.map(it => nome(it) + ': ' + it.falha).join(' · '));
  dados.itens = dados.itens.map(it => {
    if (!it.falha) {
      // sem a lista de faturas, as compras do cartão iriam para o mês errado: vale a última que veio
      const velho = ((anterior || {}).itens || []).find(x => x.id === it.id) || {};
      for (const c of it.contas || []) if (c.type === 'CREDIT' && !(c.faturas || []).length) c.faturas = ((velho.contas || []).find(x => x.id === c.id) || {}).faturas || [];
      if (it.erro || it.status === 'LOGIN_ERROR') avisos.push(nome(it) + ': a conexão precisa ser renovada no Meu Pluggy');
      return it;
    }
    const ant = ((anterior || {}).itens || []).find(x => x.id === it.id && (x.contas || []).length);
    if (!ant) throw new Error(nome(it) + ': ' + it.falha + '. Nada foi alterado.');
    avisos.push(nome(ant) + ': ' + it.falha);
    return Object.assign({}, ant, { falha: it.falha });
  });
  return avisos;
}

// ---------------------------------------------------------------- sincronização
const SEM_CHAVE = 'Este celular ainda não busca dados na Pluggy: faltam o Client ID, o Client Secret ou os IDs das conexões. O login feito no computador não vale aqui.';
const P = { rodando: false, msg: '', erro: '', info: jget(K.info) || {} };
function mostra() { if (ui.tab === 'importar') render(); const b = document.getElementById('mpSync'); if (b) b.textContent = P.rodando ? '⏳ Sincronizando…' : '🔄 Sincronizar'; }
async function sincronizar() {
  if (P.rodando) return;
  if (!conectado()) {
    ui.tab = 'importar'; location.hash = 'importar'; render(); toast('Coloque a chave da Pluggy primeiro'); return; }
  P.rodando = true; P.erro = ''; P.msg = 'começando…'; mostra();
  try {
    const dados = await baixar(m => { P.msg = m; const el = document.getElementById('mpMsg'); if (el) el.textContent = m; });
    const avisos = protegeFalhas(dados, await kvGet('ultimaSinc'));
    P.msg = 'organizando os lançamentos…'; mostra();
    const hist = LeitorPluggy.acumular(await kvGet('historico') || { contas: {} }, dados);
    await kvSet('historico', hist); await kvSet('ultimaSinc', dados);
    await aplicar(dados, hist);
    P.info.sincronizadoEm = new Date().toISOString(); jset(K.info, P.info);
    P.msg = ''; P.erro = avisos.join(' · '); if (!P.erro) toast('Sincronizado 🐷');
    if (typeof sincAlteracoes === 'function') await sincAlteracoes(true); // envia ao GitHub o que chegou da Pluggy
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
  if (window.guardarCopia) await guardarCopia('antes de sincronizar');
  if (window.lerBanco) await lerBanco(dados, hist, r.D, cfg.contas);
  window.DADOS_EXTRATOS = r.D; mergeExtratos(); window.DADOS_EXTRATOS = null;
  if (window.conciliar && conciliar()) save();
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
    localStorage.removeItem('mp-sinc-base'); // na próxima sincronização, o que está no GitHub vale mais que o pacote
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
window.MP_DADOS = { kvGet, kvSet, aplicar };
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
      <ol class="hint" style="margin:6px 0 0 18px;padding:0"><li>No <b>meu.pluggy.ai</b>, em <b>Acesso à API</b>, crie um acesso e copie o <b>Client ID</b> e o <b>Client Secret</b>.</li>
      <li>Em <b>Conexões na API</b>, copie o <b>ID</b> de cada banco.</li></ol>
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
window.viewImport = function () { return window.pluggyCard() + (typeof sincCard === 'function' ? sincCard() : ''); };
const bindOrig = bind.importar;
bind.importar = function () {
  if (bindOrig) try { bindOrig(); } catch (e) {}
  const $ = id => document.getElementById(id);
  if ($('mpSyncBtn')) $('mpSyncBtn').onclick = sincronizarTudo;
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
  b.onclick = e => { e.stopPropagation(); sincronizarTudo(); };
  const side = document.querySelector('.side'); if (side) side.appendChild(b); else nav.insertBefore(b, nav.firstChild);
  const curto = { mes: 'Mês', ano: '12 meses', lanc: 'Lançamentos', parcelas: 'Parcelas', recorrentes: 'Fixos', invest: 'Investimentos', viagens: 'Viagens', plano: 'Pensão', importar: 'Bancos', config: 'Ajustes' };
  const icone = { importar: '🔗' };
  nav.querySelectorAll('button[data-tab]').forEach(x => {
    const t = x.dataset.tab, ni = x.querySelector('.ni'); if (!curto[t]) return;
    x.innerHTML = '<span class="ni">' + (icone[t] || (ni ? ni.textContent : '')) + '</span><span class="nl">' + curto[t] + '</span>';
  });
  const pe = document.querySelector('.side-foot span:last-child'); if (pe) pe.textContent = 'Seus dados ficam só neste celular';
}
// ---------------------------------------------------------------- versão resumo do celular
const CEL = () => innerWidth <= 860;
// nomes curtos: "Moradia (aluguel, condomínio)" → "Moradia", "Banco do Brasil – conta" → "BB"
const curtoNome = n => String(n || '').split(/\s*\(|,\s|\s+e\s+/)[0].trim() || n;
const CONTA_CURTA = { btg: 'BTG', btgcc: 'Cartão BTG', bb: 'BB', inter: 'Inter', intercc: 'Cartão Inter' };
{ const c0 = catById, a0 = acctById;
  catById = id => { const c = c0(id); return CEL() ? Object.assign({}, c, { name: curtoNome(c.name) }) : c; };
  acctById = id => { const a = a0(id); return CEL() && CONTA_CURTA[id] ? Object.assign({}, a, { name: CONTA_CURTA[id] }) : a; }; }
// o que cada cartão vira no celular: some, fica recolhido (toque para abrir) ou ganha título curto
const SAI = ['Evolução mês a mês', 'Onde cortar', 'Análise pelo Claude', 'Mapa de calor', 'Adicionar recorrência', 'Por conta e cartão'];
const RECOLHE = ['De onde veio', 'Maiores gastos', 'Tendências', 'Rentabilidade', 'Como o dinheiro está', 'Em quanto tempo', 'Aportes e resgates',
  'Linha do tempo', '📺 Assinaturas', 'Contas fixas da casa', 'Outras recorrências', 'Nova viagem', '✈️'];
const TITULO = [['Para onde foi o dinheiro', 'Gastos por categoria'], ['De onde veio o dinheiro', 'Renda'], ['Dinheiro nas contas', 'Contas'],
  ['Maiores gastos do mês', 'Maiores gastos'], ['Evolução do patrimônio', 'Patrimônio'], ['Quanto já está comprometido nos próximos meses', 'Parcelas futuras'],
  ['Linha do tempo das parcelas', 'Todas as parcelas'], ['Como o dinheiro está distribuído', 'Carteira'], ['Em quanto tempo dá para resgatar', 'Liquidez'],
  ['Aportes e resgates (pelas suas contas)', 'Aportes e resgates'], ['Rentabilidade × CDI', 'Rentabilidade'], ['Contas fixas da casa', 'Contas da casa'],
  ['Mês a mês', 'Mês a mês']];
const ROTULO = { 'Renda do mês': 'Renda', 'Investido (líquido)': 'Investido', 'Taxa de poupança': 'Poupança', 'Renda média por mês': 'Renda média',
  'Gasto médio por mês': 'Gasto médio', 'Investido no período': 'Investido', 'Taxa de poupança média': 'Poupança média', 'Compras parceladas ativas': 'Parceladas',
  'Total recorrente por mês': 'Fixos por mês', 'Contas fixas da casa': 'Contas da casa', 'Economia planejada': 'Economia', 'Resgate rápido (até 1 dia)': 'Resgate em 1 dia',
  'Reserva total em meses': 'Reserva (meses)', 'Patrimônio na EQI': 'Patrimônio', 'Rendimento no ano': 'Rendeu no ano', 'Média por dia viajando': 'Por dia de viagem',
  'Gasto em viagens': 'Viagens', 'Ainda falta pagar': 'Falta pagar', 'Total, com investimentos': 'Total' };
const ABERTOS = new Set(); let todasCats = false;
function enxugar() {
  if (!CEL()) return;
  const main = document.querySelector('main'); if (!main) return;
  main.querySelectorAll('.ai-card').forEach(c => c.remove());
  main.querySelectorAll('.card').forEach(c => {
    const h = c.querySelector(':scope > h2') || c.querySelector(':scope > .row h2'); if (!h) return;
    const t = h.textContent.trim();
    if (SAI.some(x => t.includes(x))) { c.remove(); return; }
    const novo = TITULO.find(([a]) => t.includes(a));
    if (novo) { const emoji = (t.match(/^\p{Extended_Pictographic}\uFE0F?\s*/u) || [''])[0]; h.textContent = emoji + novo[1]; }
    if (RECOLHE.some(x => t.includes(x))) {
      c.classList.add('mp-rec'); if (ABERTOS.has(t)) c.classList.add('aberto');
      const cab = h.parentElement === c ? h : [...c.children].find(x => x.contains(h));  // o título pode estar dentro de uma linha (ex.: viagens)
      if (cab !== h) { cab.classList.add('mp-cab'); cab.querySelectorAll('.hint').forEach(x => x.classList.add('mp-mostra')); }
      cab.onclick = e => { if (e.target.closest('input,button,select,a,label')) return; c.classList.toggle('aberto'); c.classList.contains('aberto') ? ABERTOS.add(t) : ABERTOS.delete(t); rolarGraficos(c); };
    }
  });
  main.querySelectorAll('.grid').forEach(g => { if (!g.children.length) g.remove(); });
  main.querySelectorAll('.kpi .lbl').forEach(l => { const t = l.textContent.trim(); if (ROTULO[t]) l.textContent = ROTULO[t]; });
  if (ui.tab === 'mes') main.querySelectorAll('.kpi').forEach(k => {  // tocar no número abre os lançamentos que entram nele
    const t = (k.querySelector('.lbl') || {}).textContent || '', tipo = { Renda: 'income', Gastos: 'expense', Investido: 'invest' }[t.trim()];
    if (!tipo) return; k.classList.add('mp-toca'); k.onclick = () => abrirLista(tipo, t.trim());
  });
  main.querySelectorAll('.kpi .sub').forEach(s => { if (s.textContent.trim().length > 22) s.style.display = 'none'; });
  // categorias: só as que têm valor, e as 6 maiores (o resto fica num "ver todas")
  main.querySelectorAll('.bars').forEach(bs => {
    const rows = [...bs.querySelectorAll(':scope > .b')].filter(b => {
      const n = b.querySelector('.num:not(.delta)'); const zero = n && /^-?R\$\s0,00$/.test(n.textContent.replace(/\u00a0/g, ' ').trim());
      if (zero) b.remove(); return !zero; });
    if (rows.length > 7) {
      rows.slice(6).forEach(b => b.classList.toggle('mp-oculta', !todasCats));
      const v = document.createElement('button'); v.className = 'mp-vertodas'; v.textContent = todasCats ? 'mostrar menos' : 'ver todas (' + rows.length + ')';
      v.onclick = () => { todasCats = !todasCats; render(); }; bs.appendChild(v);
    }
  });
  // nomes completos de categoria e conta que vêm direto da lista → versão curta
  const curtos = new Map();
  (state.categories || []).forEach(c => { const k = curtoNome(c.name); if (k !== c.name) curtos.set(c.name, k); });
  (state.accounts || []).forEach(a => { if (CONTA_CURTA[a.id]) { curtos.set(a.name, CONTA_CURTA[a.id]); curtos.set(a.name.replace(/ \(.*\)$/, ''), CONTA_CURTA[a.id]); } });
  main.querySelectorAll('option').forEach(o => { const k = curtos.get(o.textContent.trim()); if (k) o.textContent = k; });
  // textos que sobram
  const w = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
  for (let x; (x = w.nextNode());) {
    const k = curtos.get(x.nodeValue.trim()); if (k) { x.nodeValue = k; continue; }
    if (x.nodeValue.includes('quanto mais você classifica')) x.nodeValue = '';
    else if (x.nodeValue.includes(' (informado)')) x.nodeValue = x.nodeValue.replace(' (informado)', '');
  }
  // gráficos: largos o bastante para ler, deslizando para o lado (já mostrando os meses mais recentes)
  main.querySelectorAll('svg[viewBox]').forEach(sv => {
    const vb = sv.getAttribute('viewBox').split(/\s+/).map(Number); if (!(vb[2] >= 500) || sv.parentElement.classList.contains('mp-rola')) return;
    const box = document.createElement('div'); box.className = 'mp-rola'; sv.parentNode.insertBefore(box, sv); box.appendChild(sv);
    sv.style.width = Math.round(vb[2] * 0.86) + 'px'; sv.style.height = 'auto'; sv.style.maxWidth = 'none';
  });
  rolarGraficos(main);
}
function rolarGraficos(raiz) { requestAnimationFrame(() => raiz.querySelectorAll('.mp-rola').forEach(b => { b.scrollLeft = b.scrollWidth; })); }
// lista dos lançamentos que formam a renda / os gastos / o investido do mês
function abrirLista(tipo, titulo) {
  const m = ui.month, sinal = tipo === 'income' ? 1 : -1;
  const txs = summ(m).txs.filter(t => catById(t.cat).type === tipo);
  const grupos = {};
  for (const t of txs) (grupos[t.cat] = grupos[t.cat] || []).push(t);
  const lista = Object.entries(grupos).map(([c, l]) => ({ c, l: l.sort((a, b) => sinal * (b.amount - a.amount)), tot: l.reduce((a, t) => a + sinal * t.amount, 0) }))
    .sort((a, b) => b.tot - a.tot);
  const total = lista.reduce((a, g) => a + g.tot, 0);
  const dia = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
  const el = document.createElement('div'); el.id = 'mpFolha';
  el.innerHTML = `<div class="mp-fundo"></div><div class="mp-folha" role="dialog" aria-label="${esc(titulo)}">
    <div class="mp-fcab"><div><div class="mp-ftit">${esc(titulo)} · ${ml(m)}</div><div class="mp-ftot">${fmt(total)}</div></div><button class="mp-fx" aria-label="Fechar">✕</button></div>
    <div class="mp-fcorpo">${lista.length ? lista.map(g => `<div class="mp-fgrupo"><div class="mp-fgcab"><span>${ico(g.c)} ${esc(catById(g.c).name)}</span><b>${fmt(g.tot)}</b></div>
      ${g.l.map(t => `<div class="mp-fitem"><div><div class="mp-fdesc">${esc(t.desc)}</div><div class="mp-fsub">${dia(t.date)} · ${esc(acctById(t.acct).name)}</div></div>
        <div class="mp-fval ${t.amount < 0 ? 'neg' : 'pos'}">${fmt(t.amount)}</div></div>`).join('')}</div>`).join('') : '<p class="muted">Nada neste mês.</p>'}</div></div>`;
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  const fechar = () => { el.remove(); document.body.style.overflow = ''; };
  el.querySelector('.mp-fundo').onclick = fechar; el.querySelector('.mp-fx').onclick = fechar;
}
// telas largas viram listas verticais no celular
const fmtK = v => (v < 0 ? '-' : '') + (Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : Math.round(Math.abs(v)));
let todasParc = false;
function listaMeses(itens, cor) { // [{m, v}] → linhas mês | barra | valor
  const mx = Math.max(1, ...itens.map(x => x.v));
  return `<div class="mp-lista">${itens.map(x => `<div class="mp-lin"><div class="mp-m">${ml(x.m)}</div><div class="mp-bs"><i style="width:${Math.max(x.v ? 2 : 0, x.v / mx * 100)}%;background:${cor}"></i></div><div class="mp-v">${x.v ? fmtK(x.v) : '—'}</div></div>`).join('')}</div>`;
}
const viewParcOrig = viewInstallments;
viewInstallments = function () {
  const h = viewParcOrig(); if (!CEL()) return h;
  const corte = h.indexOf('<div class="card"><div class="row"><div><h2>Linha do tempo'); if (corte < 0) return h;
  const cur = curMonth(), act = installmentGroups().filter(g => g.end >= cur).sort((a, b) => b.val - a.val || a.end.localeCompare(b.end));
  const noMes = m => act.filter(g => g.start <= m && g.end >= m).reduce((a, g) => a + g.val, 0);
  const prox = []; for (let k = 0; k < 12; k++) { const m = addMonth(cur, k); prox.push({ m, v: noMes(m) }); }
  while (prox.length > 1 && !prox[prox.length - 1].v) prox.pop(); // sem os meses já livres no fim
  const lista = (todasParc ? act : act.slice(0, 8)).map(x => {
    const pago = Math.max(0, Math.min(x.t, monthsDiff(x.start, cur))), c = catById(x.cat).color;
    const tx = txDaParcela(x), viagem = tx && tx.trip;
    return `<div class="mp-parc"><div class="mp-pt"><span>${ico(x.cat)} ${esc(x.desc.replace(/\s*\(?parcela.*$/i, ''))}</span><b>${fmt0(x.val)}</b></div>
      <div class="mp-pb"><i style="width:${pago / x.t * 100}%;background:${c}"></i></div>
      <div class="mp-ps"><span>${esc(acctById(x.acct).name)} · ${pago}/${x.t} · até ${ml(x.end)}</span>
        ${tx ? `<button class="mp-viag ${viagem ? 'on' : ''}" data-id="${esc(tx.id)}">✈️ ${viagem ? esc(viagem) : 'viagem'}</button>` : ''}</div></div>`;
  }).join('');
  return h.slice(0, corte) + `<div class="card"><h2>📆 Próximos meses</h2>${listaMeses(prox, '#b49bff')}</div>
    <div class="card"><h2>🧾 Parcelas ativas (${act.length})</h2>${lista}
    ${act.length > 8 ? `<button class="mp-vertodas" id="mpTodasParc">${todasParc ? 'mostrar menos' : 'ver todas (' + act.length + ')'}</button>` : ''}</div>`;
};
const bindParcOrig = bind.parcelas;
bind.parcelas = function () { if (bindParcOrig) bindParcOrig.apply(this, arguments); const b = document.getElementById('mpTodasParc'); if (b) b.onclick = () => { todasParc = !todasParc; render(); };
  document.querySelectorAll('.mp-viag').forEach(v => v.onclick = () => {
    const t = state.txs.find(x => x.id === v.dataset.id); if (t) pedirViagem(t);
  }); };
const viewAnoOrig = viewYear;
viewYear = function () {
  const h = viewAnoOrig(); if (!CEL()) return h;
  const i = h.indexOf('<div class="card"><h2>Mês a mês</h2>'), j = h.indexOf('<div class="card"><h2>Mapa de calor'); if (i < 0) return h;
  const cur = curMonth(), ms = allMonths().filter(m => m <= cur).slice(-12).reverse();
  const mx = Math.max(1, ...ms.map(m => Math.max(summ(m).inc, summ(m).exp)));
  const linhas = ms.map(m => { const s = summ(m), sob = s.inc - s.exp;
    return `<div class="mp-lin ym" data-m="${m}"><div class="mp-m">${ml(m)}${m === cur ? '*' : ''}</div>
      <div class="mp-bs duas"><i style="width:${s.inc / mx * 100}%;background:#8ab4ff"></i><i style="width:${s.exp / mx * 100}%;background:#ff8fab"></i></div>
      <div class="mp-v ${sob < 0 ? 'neg' : 'pos'}">${sob >= 0 ? '+' : ''}${fmtK(sob)}</div></div>`; }).join('');
  return h.slice(0, i) + `<div class="card"><h2>Mês a mês</h2><div class="legend mp-leg"><span><span class="dot" style="background:#8ab4ff"></span>Renda</span><span><span class="dot" style="background:#ff8fab"></span>Gastos</span><span>sobra</span></div>
    <div class="mp-lista">${linhas}</div></div>` + (j > i ? h.slice(j) : '');
};
const renderOrig = render;
window.render = function () { const r = renderOrig.apply(this, arguments); try { enxugar(); } catch (e) { console.error(e); } return r; };
addEventListener('resize', () => { clearTimeout(window.__mpRs); window.__mpRs = setTimeout(render, 300); });
botaoMenu();
{ const br = document.querySelector('.side .brand'); if (br) br.innerHTML = 'Meu Porquinho'; }
if (innerWidth <= 860 && ['plano', 'config'].includes(ui.tab)) { ui.tab = 'mes'; location.hash = 'mes'; } // abas que ficam só no computador
{ const h = new Date(); ui.month = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0'); } // abre no mês de hoje
render();
if (sessionStorage.getItem('mpAplicar')) { // logo depois de trazer o pacote: monta com a última sincronização do computador
  sessionStorage.removeItem('mpAplicar');
  (async () => { try { const d = await kvGet('ultimaSinc'); if (d) { await aplicar(d, await kvGet('historico') || { contas: {} }); render(); } } catch (e) { aviso(e.message); } })();
}
// ---------------------------------------------------------------- puxar para atualizar
// No app instalado o iPhone não tem o "arrastar para baixo" do Safari; este faz o mesmo:
// procura versão nova do app e, com a chave da Pluggy, sincroniza os bancos.
let swReg = null, recarregando = false;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
  const tinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (tinha && !recarregando) { recarregando = true;
    const vai = () => (P.rodando ? setTimeout(vai, 500) : location.reload()); vai(); } }); // versão nova: não corta uma sincronização no meio
}
// arrastar para baixo (e o botão 🔄): traz o que mudou no computador (GitHub), busca dados novos na Pluggy e envia tudo
async function sincronizarTudo() {
  const git = typeof sincLigado === 'function' && sincLigado();
  if (!git && !conectado()) { sincronizar(); return; }
  P.rodando = true; mostra();
  // o GitHub sem resposta não impede a Pluggy
  try { if (git) await Promise.race([sincAlteracoes(true), espera(45000)]); } finally { P.rodando = false; }
  const temPluggy = conectado();
  if (temPluggy) await sincronizar(); else { P.erro = SEM_CHAVE; mostra(); }
  if (temPluggy && P.erro) { aviso(P.erro); toast('⚠️ A Pluggy não sincronizou: veja o motivo na aba Bancos'); return; }
  const erroGit = git ? sincInfo().erro : '';
  if (erroGit) toast('⚠️ GitHub: ' + erroGit);
  else if (!temPluggy) toast('⚠️ Só o GitHub sincronizou: falta a chave da Pluggy (aba Bancos)');
  else if (git) toast('Tudo em dia 🐷');
}
async function atualizarTudo() {
  try { if (swReg) await swReg.update(); } catch (e) {}
  const git = typeof sincLigado === 'function' && sincLigado();
  if (git || conectado()) await sincronizarTudo(); else location.reload();
}
{
  const ind = document.createElement('div'); ind.id = 'mpPuxa'; document.body.appendChild(ind);
  const LIMITE = 75; let y0 = null, dy = 0;
  const topo = () => (document.scrollingElement || document.documentElement).scrollTop <= 0;
  addEventListener('touchstart', e => { y0 = (topo() && !P.rodando && e.touches.length === 1) ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 == null) return; dy = e.touches[0].clientY - y0;
    if (dy <= 0 || !topo()) { ind.className = ''; return; }
    const d = Math.min(dy, 120);
    ind.className = 'vis'; ind.style.transform = `translate(-50%, ${d * 0.6}px)`;
    ind.textContent = dy > LIMITE ? '↻ solte para atualizar' : '↓ puxe para atualizar';
  }, { passive: true });
  addEventListener('touchend', () => {
    if (y0 == null) return; y0 = null;
    if (dy > LIMITE && topo()) {
      ind.className = 'vis'; ind.textContent = '⏳ atualizando…';
      atualizarTudo().finally(() => { ind.className = ''; });
    } else ind.className = '';
  }, { passive: true });
}
})();
