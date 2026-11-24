#!/usr/bin/env node
/**
 * Gerador do Relatório de Uso de Usuários - SAFEMED (edição ampliada)
 * Uso: node relatorios/gerar-relatorio.js
 * Sai: relatorio-uso-usuarios.html + dados-registros-login.csv + metricas-extraidas.json
 */
const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')

let Database
try {
  Database = require('better-sqlite3')
} catch (e) {
  Database = require(path.join(__dirname, '..', 'api', 'node_modules', 'better-sqlite3'))
}

const RAIZ = path.resolve(__dirname, '..')
const BANCO = path.join(RAIZ, 'api', 'db', 'safemed.db')
const SaidaHTML = path.join(__dirname, 'relatorio-uso-usuarios.html')
const SaidaCSV = path.join(__dirname, 'dados-registros-login.csv')
const SaidaJSON = path.join(__dirname, 'metricas-extraidas.json')

// ===========================================================================
// 1. COLETA — Banco de dados
// ===========================================================================
const db = new Database(BANCO, { readonly: true })

const usuarios = db.prepare(`
  SELECT id, nome_completo, email, cpf, data_nascimento, tipo, especialidade, criado_em, ativo
  FROM usuarios ORDER BY id
`).all()

const logs = db.prepare(`
  SELECT id, usuario_id, email, sucesso, ip, user_agent, criado_em
  FROM registros_login ORDER BY criado_em
`).all()

const NOMES_TABELAS = {
  usuarios: ['Usuários', 'Conta e autenticação'],
  exames: ['Exames', 'Prontuário — resultados laboratoriais'],
  receitas: ['Receitas', 'Prontuário — prescrições médicas'],
  consultas: ['Consultas', 'Prontuário — atendimentos agendados'],
  medicamentos: ['Medicamentos', 'Controle de medicação contínua'],
  horarios_medicamento: ['Horários de medicação', 'Doses e agendas por medicamento'],
  notificacoes: ['Notificações', 'Alertas enviados ao usuário'],
  sintomas: ['Sintomas', 'Diário de saúde (escala 1–10)'],
  compromissos: ['Compromissos', 'Agenda — eventos e consultas'],
  lembretes: ['Lembretes', 'Agenda — lembretes recorrentes'],
  registros_login: ['Registros de login', 'Auditoria de autenticação']
}
const tabelasConteudo = ['exames', 'receitas', 'consultas', 'medicamentos', 'horarios_medicamento',
  'notificacoes', 'sintomas', 'compromissos', 'lembretes']

const contagens = {}
const schemas = {}
const colunasPorTabela = {}
for (const t of Object.keys(NOMES_TABELAS)) {
  contagens[t] = db.prepare(`SELECT COUNT(*) c FROM "${t}"`).get().c
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(t)
  schemas[t] = row ? row.sql : ''
  colunasPorTabela[t] = db.prepare(`PRAGMA table_info("${t}")`).all()
}
const totalRegistrosLogin = logs.length
const totalConteudo = () => tabelasConteudo.reduce((a, t) => a + contagens[t], 0)

const pragma = k => { try { const r = db.prepare(`PRAGMA ${k}`).get(); return Object.values(r)[0] } catch (e) { return null } }
const dbInfo = {
  page_count: pragma('page_count'),
  page_size: pragma('page_size'),
  integrity: pragma('integrity_check'),
  journal: pragma('journal_mode'),
  foreign_keys: pragma('foreign_keys'),
  tamanho_bytes: fs.statSync(BANCO).size
}
const indices = db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").all()

// ===========================================================================
// 2. COLETA — Git
// ===========================================================================
function git(cmd) {
  try { return execSync(`git ${cmd}`, { cwd: RAIZ, encoding: 'utf8' }) } catch (e) { return '' }
}

const rawNumstat = git(`log --numstat --format='C|%h|%ad|%s' --date=short`)
const commits = []
let atual = null
for (const linha of rawNumstat.split('\n')) {
  if (linha.startsWith('C|')) {
    if (atual) commits.push(atual)
    const partes = linha.split('|')
    atual = { hash: partes[1], data: partes[2], mensagem: partes.slice(3).join('|'), add: 0, rem: 0, arquivos: 0 }
  } else if (atual && linha.trim()) {
    const p = linha.split('\t')
    if (p.length === 3) {
      const a = parseInt(p[0], 10), r = parseInt(p[1], 10)
      if (!isNaN(a)) atual.add += a
      if (!isNaN(r)) atual.rem += r
      atual.arquivos++
    }
  }
}
if (atual) commits.push(atual)
commits.reverse()

const commitsPorMes = {}
for (const c of commits) { const m = c.data.slice(0, 7); commitsPorMes[m] = (commitsPorMes[m] || 0) + 1 }

// ===========================================================================
// 3. COLETA — Código-fonte
// ===========================================================================
function wcArquivos() {
  let saida = ''
  try {
    saida = execSync(`find api/src frontend/js frontend/css frontend/index.html -type f \\( -name '*.js' -o -name '*.css' -o -name '*.html' \\) | sort`,
      { cwd: RAIZ, encoding: 'utf8' })
  } catch (e) { return [] }
  const detalhes = []
  for (const arq of saida.trim().split('\n').filter(Boolean)) {
    try {
      const conteudo = fs.readFileSync(path.join(RAIZ, arq), 'utf8')
      detalhes.push({ arquivo: arq, linhas: conteudo.split('\n').length, bytes: Buffer.byteLength(conteudo) })
    } catch (e) { /* ignore */ }
  }
  detalhes.sort((a, b) => b.linhas - a.linhas)
  return detalhes
}
const locDetalhes = wcArquivos()
const locTotal = locDetalhes.reduce((a, f) => a + f.linhas, 0)
const arquivosCodigo = locDetalhes.length

const locPorArea = {}
for (const f of locDetalhes) {
  const area = f.arquivo.startsWith('frontend/js') ? 'frontend/js'
    : f.arquivo.startsWith('frontend/css') ? 'frontend/css'
      : f.arquivo.endsWith('.html') ? 'frontend/html'
        : f.arquivo.startsWith('api/src') ? 'api/src' : 'outros'
  locPorArea[area] = (locPorArea[area] || 0) + f.linhas
}

function parsearEndpoints() {
  const rotasDir = path.join(RAIZ, 'api', 'src', 'rotas')
  const eps = []
  for (const arq of fs.readdirSync(rotasDir)) {
    const conteudo = fs.readFileSync(path.join(rotasDir, arq), 'utf8')
    const re = /rotas\.(get|post|put|patch|delete)\(\s*'([^']+)'/g
    let m
    while ((m = re.exec(conteudo))) eps.push({ metodo: m[1].toUpperCase(), rota: m[2], arquivo: arq })
  }
  return eps
}
const endpoints = parsearEndpoints()
const endpointsPorArquivo = {}
for (const e of endpoints) endpointsPorArquivo[e.arquivo] = (endpointsPorArquivo[e.arquivo] || 0) + 1
const endpointsPorMetodo = {}
for (const e of endpoints) endpointsPorMetodo[e.metodo] = (endpointsPorMetodo[e.metodo] || 0) + 1

const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'api', 'package.json'), 'utf8'))

let temTestes = '0'
try {
  temTestes = execSync(`find . -path ./api/node_modules -prune -o -type f \\( -name '*.test.js' -o -name '*.spec.js' \\) -print 2>/dev/null | wc -l`,
    { cwd: RAIZ, encoding: 'utf8' }).trim()
} catch (e) { temTestes = '0' }
const temCI = fs.existsSync(path.join(RAIZ, '.github'))
const temLicense = fs.readdirSync(RAIZ).some(f => /^license/i.test(f))

let envChaves = []
try {
  envChaves = fs.readFileSync(path.join(RAIZ, 'api', '.env'), 'utf8')
    .split('\n').map(l => l.split('=')[0].trim()).filter(l => /^[A-Z_]+$/.test(l))
} catch (e) { /* ignore */ }

// ===========================================================================
// 4. ANÁLISE
// ===========================================================================
function parseUA(ua = '') {
  let nav = 'Desconhecido', so = 'Desconhecido', disp = 'Desktop', motor = '—', ver = ''
  let m
  if ((m = ua.match(/Firefox\/([\d.]+)/))) { nav = 'Firefox'; ver = m[1]; motor = 'Gecko' }
  else if ((m = ua.match(/Code\/([\d.]+).*?Chrome\/([\d.]+)/))) { nav = 'VS Code (Electron)'; ver = m[1]; motor = 'Chromium ' + m[2].split('.')[0] }
  else if ((m = ua.match(/Edg\/([\d.]+)/))) { nav = 'Edge'; ver = m[1]; motor = 'Chromium' }
  else if ((m = ua.match(/Chrome\/([\d.]+)/))) { nav = 'Chrome'; ver = m[1]; motor = 'Chromium' }
  else if (/Safari\//.test(ua)) { nav = 'Safari'; motor = 'WebKit' }
  if (/Ubuntu/.test(ua)) so = 'Ubuntu Linux'
  else if (/Android/.test(ua)) { so = 'Android'; disp = 'Mobile' }
  else if (/iPhone|iPad/.test(ua)) { so = 'iOS'; disp = 'Mobile' }
  else if (/Windows/.test(ua)) so = 'Windows'
  else if (/Linux/.test(ua)) so = 'Linux'
  if (/Electron/.test(ua) && disp === 'Desktop') disp = 'Desktop (Electron)'
  return { nav, so, disp, motor, ver }
}

function rotuloIP(ip) {
  if (!ip) return '—'
  if (ip === '::ffff:127.0.0.1') return '127.0.0.1 (IPv4 local)'
  if (ip === '::1') return '::1 (IPv6 local)'
  return ip
}

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

const sucessos = logs.filter(l => l.sucesso === 1)
const falhas = logs.filter(l => l.sucesso === 0)

const porDia = {}, porHora = {}, porNav = {}, porSO = {}, porDisp = {}, porIP = {},
  porUsuarioEmail = {}, porDiaSemana = {}, porDiaSemanaHora = {}

for (const l of logs) {
  const dia = l.criado_em.slice(0, 10)
  const hora = l.criado_em.slice(11, 13)
  const dt = new Date(l.criado_em.replace(' ', 'T'))
  const ds = DIAS_SEMANA[dt.getDay()]

  porDia[dia] = porDia[dia] || { total: 0, sucesso: 0, falha: 0 }
  porDia[dia].total++
  porDia[dia][l.sucesso ? 'sucesso' : 'falha']++

  porHora[hora] = (porHora[hora] || 0) + 1
  porDiaSemana[ds] = (porDiaSemana[ds] || 0) + 1
  porDiaSemanaHora[dia + '|' + hora] = (porDiaSemanaHora[dia + '|' + hora] || 0) + 1

  const p = parseUA(l.user_agent)
  const chaveNav = p.nav + (p.ver ? ' ' + p.ver.split('.')[0] : '')
  porNav[chaveNav] = (porNav[chaveNav] || 0) + 1
  porSO[p.so] = (porSO[p.so] || 0) + 1
  porDisp[p.disp] = (porDisp[p.disp] || 0) + 1
  porIP[rotuloIP(l.ip)] = (porIP[rotuloIP(l.ip)] || 0) + 1

  if (!porUsuarioEmail[l.email]) porUsuarioEmail[l.email] = { total: 0, sucesso: 0, falha: 0, primeira: null, ultima: null, horas: {}, dias: [] }
  const pu = porUsuarioEmail[l.email]
  pu.total++
  pu[l.sucesso ? 'sucesso' : 'falha']++
  if (!pu.primeira) pu.primeira = l.criado_em
  pu.ultima = l.criado_em
  pu.horas[hora] = (pu.horas[hora] || 0) + 1
  if (!pu.dias.includes(dia)) pu.dias.push(dia)
}

const porTipo = {}
for (const u of usuarios) porTipo[u.tipo] = (porTipo[u.tipo] || 0) + 1

const primeiraData = logs.length ? logs[0].criado_em : null
const ultimaData = logs.length ? logs[logs.length - 1].criado_em : null
const primeiraDataDate = primeiraData ? new Date(primeiraData.slice(0, 10) + 'T12:00:00') : null
const ultimaDataDate = ultimaData ? new Date(ultimaData.slice(0, 10) + 'T12:00:00') : null
const diasPeriodo = primeiraDataDate && ultimaDataDate
  ? Math.max(1, Math.round((ultimaDataDate - primeiraDataDate) / 86400000)) : 0
const diasAtivos = Object.keys(porDia).length
const mediaDiaAtivo = diasAtivos ? +(totalRegistrosLogin / diasAtivos).toFixed(1) : 0
const taxaSucesso = totalRegistrosLogin ? +((sucessos.length / totalRegistrosLogin) * 100).toFixed(1) : 0
const diasAtivosPct = diasPeriodo ? Math.round(diasAtivos / diasPeriodo * 100) : 0

const sequenciaDias = []
if (primeiraDataDate && ultimaDataDate) {
  const d = new Date(primeiraDataDate)
  while (d <= ultimaDataDate) {
    const iso = d.toISOString().slice(0, 10)
    sequenciaDias.push({ iso, ativo: !!porDia[iso], total: porDia[iso] ? porDia[iso].total : 0, ds: DIAS_SEMANA[d.getDay()] })
    d.setDate(d.getDate() + 1)
  }
}

const gaps = []
for (let i = 1; i < sequenciaDias.length; i++) {
  if (sequenciaDias[i].ativo && !sequenciaDias[i - 1].ativo) {
    let g = 0
    for (let j = i - 1; j >= 0 && !sequenciaDias[j].ativo; j--) g++
    gaps.push({ dia: sequenciaDias[i].iso, diasInativos: g })
  } else if (sequenciaDias[i].ativo) {
    gaps.push({ dia: sequenciaDias[i].iso, diasInativos: 0 })
  }
}
const gapsMedios = gaps.length ? +(gaps.reduce((a, g) => a + g.diasInativos, 0) / gaps.length).toFixed(1) : 0
const maxGap = gaps.length ? Math.max(...gaps.map(g => g.diasInativos)) : 0

const sessoes = []
for (const l of logs) {
  if (!l.sucesso) continue
  const anteriores = logs.filter(x => x.usuario_id === l.usuario_id && x.sucesso && x.criado_em < l.criado_em)
  if (anteriores.length) {
    const anterior = anteriores[anteriores.length - 1]
    const difMin = Math.round((new Date(l.criado_em.replace(' ', 'T')) - new Date(anterior.criado_em.replace(' ', 'T'))) / 60000)
    sessoes.push({ usuario: l.email, de: anterior.criado_em, para: l.criado_em, minutos: difMin, dias: +(difMin / 1440).toFixed(1) })
  }
}
const intervalosMedios = {}
for (const s of sessoes) {
  intervalosMedios[s.usuario] = intervalosMedios[s.usuario] || []
  intervalosMedios[s.usuario].push(s.minutos)
}
const resumoIntervalos = Object.entries(intervalosMedios).map(([u, arr]) => ({
  usuario: u,
  mediaMin: Math.round(arr.reduce((a, b) => a + b, 0) / arr.length),
  min: Math.min.apply(null, arr), max: Math.max.apply(null, arr), n: arr.length
}))

const retries = []
for (const f of falhas) {
  const logoDepois = logs.find(l => l.usuario_id === f.usuario_id && l.sucesso &&
    (new Date(l.criado_em.replace(' ', 'T')) - new Date(f.criado_em.replace(' ', 'T'))) <= 10 * 60000)
  if (logoDepois) {
    retries.push({
      email: f.email, falhaEm: f.criado_em, sucessoEm: logoDepois.criado_em,
      segundos: Math.round((new Date(logoDepois.criado_em.replace(' ', 'T')) - new Date(f.criado_em.replace(' ', 'T'))) / 1000)
    })
  }
}

const latenciaCadastro = usuarios.map(u => {
  const primeiro = logs.find(l => l.email === u.email && l.sucesso)
  if (!primeiro) return { nome: u.nome_completo, minutos: null }
  const min = Math.round((new Date(primeiro.criado_em.replace(' ', 'T')) - new Date(u.criado_em.replace(' ', 'T'))) / 60000)
  return { nome: u.nome_completo, minutos: min }
})

const camposPerfil = [
  { campo: 'Nome completo', teste: u => !!u.nome_completo },
  { campo: 'E-mail', teste: u => !!u.email },
  { campo: 'CPF', teste: u => !!u.cpf },
  { campo: 'Data de nascimento', teste: u => !!u.data_nascimento },
  { campo: 'Especialidade', teste: u => !!u.especialidade },
  { campo: 'Status ativo', teste: u => !!u.ativo }
]
const completude = camposPerfil.map(c => ({
  campo: c.campo, preenchidos: usuarios.filter(c.teste).length, total: usuarios.length
}))

const serieLinha = sequenciaDias.map(d => ({ label: d.iso.slice(8) + '/' + d.iso.slice(5, 7), valor: d.total }))
let acum = 0
const serieAcumulada = serieLinha.map(p => { acum += p.valor; return { label: p.label, valor: acum } })

const usoPorUsuario = usuarios.map(u => ({
  nome: u.nome_completo,
  logins: porUsuarioEmail[u.email] ? porUsuarioEmail[u.email].total : 0,
  conteudo: tabelasConteudo
    .filter(t => (colunasPorTabela[t] || []).some(c => c.name === 'usuario_id'))
    .reduce((acc, t) => acc + db.prepare(`SELECT COUNT(*) c FROM "${t}" WHERE usuario_id = ?`).get(u.id).c, 0)
}))

const hora07 = porHora['07'] || 0
const hora08 = porHora['08'] || 0
const pct07 = totalRegistrosLogin ? Math.round(hora07 / totalRegistrosLogin * 100) : 0
const pct08 = totalRegistrosLogin ? Math.round(hora08 / totalRegistrosLogin * 100) : 0

const falhasPorEmail = {}
for (const f of falhas) falhasPorEmail[f.email] = (falhasPorEmail[f.email] || 0) + 1
const maxFalhasMesmoEmail = Math.max.apply(null, [0].concat(Object.values(falhasPorEmail)))

const geradoEm = new Date().toLocaleString('pt-BR', { timeZone: 'America/Campo_Grande' })

const metricas = {
  gerado_em: geradoEm,
  usuarios: { total: usuarios.length, por_tipo: porTipo, ativos: usuarios.filter(u => u.ativo).length },
  logins: {
    total: totalRegistrosLogin, sucesso: sucessos.length, falha: falhas.length,
    taxa_sucesso_pct: taxaSucesso, periodo: { inicio: primeiraData, fim: ultimaData, dias: diasPeriodo },
    dias_ativos: diasAtivos, dias_ativos_pct: diasAtivosPct, media_por_dia_ativo: mediaDiaAtivo,
    por_dia: porDia, por_hora: porHora, por_dia_semana: porDiaSemana,
    por_usuario: porUsuarioEmail, por_ip: porIP, por_navegador: porNav, por_so: porSO, por_dispositivo: porDisp
  },
  conteudo: contagens,
  banco: dbInfo, indices: indices.length,
  codigo: { loc_total: locTotal, arquivos: arquivosCodigo, por_area: locPorArea },
  git: { commits: commits.length, por_mes: commitsPorMes },
  api: { endpoints: endpoints.length, por_metodo: endpointsPorMetodo }
}

// ===========================================================================
// 5. HELPERS SVG
// ===========================================================================
const PALETA = ['#6366F1', '#818CF8', '#16A34A', '#F59E0B', '#DC2626', '#0EA5E9', '#A855F7', '#64748B', '#F472B6', '#14B8A6']
const C = {
  primary: '#6366F1', secondary: '#818CF8', accent: '#16A34A', destructive: '#DC2626',
  amber: '#F59E0B', sky: '#0EA5E9', muted: '#475569', border: '#C7D2FE',
  text: '#312E81', bg: '#EEF2FF', card: '#FFFFFF', mutedBg: '#EBEFF9'
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function svgWrap(w, h, inner) {
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="auto" role="img" xmlns="http://www.w3.org/2000/svg" font-family="Work Sans, system-ui, sans-serif">' + inner + '</svg>'
}

function tituloSVG(x, y, txt) {
  return '<text x="' + x + '" y="' + y + '" font-family="Outfit, sans-serif" font-size="15" font-weight="600" fill="' + C.text + '">' + esc(txt) + '</text>'
}

function svgBarras(data, opts) {
  opts = opts || {}
  const w = opts.w || 640, h = opts.h || 300, titulo = opts.titulo || '',
    cor = opts.cor || C.primary, empilhado = !!opts.empilhado, subtitulo = opts.subtitulo || ''
  const padL = 46, padR = 16, padT = 46, padB = 54
  const iw = w - padL - padR, ih = h - padT - padB
  let max = empilhado
    ? Math.max.apply(null, [1].concat(data.map(d => (d.sucesso || 0) + (d.falha || 0))))
    : Math.max.apply(null, [1].concat(data.map(d => d.valor || 0)))
  const passoTopo = Math.ceil(max / 4) * 4 || 4
  const n = Math.max(1, data.length)
  const slot = iw / n
  const barW = Math.min(46, slot * 0.55)
  let g = tituloSVG(Math.max(10, padL - 36), 24, titulo)
  if (subtitulo) g += '<text x="' + (w - padR) + '" y="24" text-anchor="end" font-size="11" fill="' + C.muted + '">' + esc(subtitulo) + '</text>'
  for (let i = 0; i <= 4; i++) {
    const v = passoTopo * i / 4
    const y = padT + ih - (v / passoTopo) * ih
    g += '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="' + C.border + '" stroke-width="1" stroke-dasharray="' + (i ? '4 4' : '0') + '"/>'
    g += '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="' + C.muted + '">' + (v % 1 ? v.toFixed(1) : v) + '</text>'
  }
  data.forEach(function (d, i) {
    const cx = padL + slot * i + slot / 2
    if (empilhado) {
      const vS = d.sucesso || 0, vF = d.falha || 0, vT = vS + vF
      const hS = (vS / passoTopo) * ih, hF = (vF / passoTopo) * ih
      const yS = padT + ih - hS
      const yF = yS - hF
      if (vS) g += '<rect x="' + (cx - barW / 2) + '" y="' + yS + '" width="' + barW + '" height="' + hS + '" rx="4" fill="' + C.accent + '"><title>' + esc(d.label) + ': ' + vS + ' sucesso</title></rect>'
      if (vF) g += '<rect x="' + (cx - barW / 2) + '" y="' + yF + '" width="' + barW + '" height="' + hF + '" rx="4" fill="' + C.destructive + '"><title>' + esc(d.label) + ': ' + vF + ' falha</title></rect>'
      if (vT) g += '<text x="' + cx + '" y="' + (yF - 6) + '" text-anchor="middle" font-size="11" font-weight="600" fill="' + C.text + '">' + vT + '</text>'
    } else {
      const v = d.valor || 0
      const bh = (v / passoTopo) * ih
      const y = padT + ih - bh
      const corBarra = d.cor || cor
      if (v > 0) g += '<rect x="' + (cx - barW / 2) + '" y="' + y + '" width="' + barW + '" height="' + bh + '" rx="4" fill="' + corBarra + '"><title>' + esc(d.label) + ': ' + v + '</title></rect>'
      else g += '<rect x="' + (cx - barW / 2) + '" y="' + (padT + ih - 3) + '" width="' + barW + '" height="3" rx="2" fill="' + C.border + '"><title>' + esc(d.label) + ': 0</title></rect>'
      if (v > 0) g += '<text x="' + cx + '" y="' + (y - 6) + '" text-anchor="middle" font-size="11" font-weight="600" fill="' + C.text + '">' + v + '</text>'
      else g += '<text x="' + cx + '" y="' + (padT + ih - 9) + '" text-anchor="middle" font-size="10" fill="' + C.muted + '">0</text>'
    }
    const rotulo = String(d.label).length > 11 ? String(d.label).slice(0, 10) + '…' : d.label
    g += '<text x="' + cx + '" y="' + (padT + ih + 18) + '" text-anchor="middle" font-size="10" fill="' + C.muted + '">' + esc(rotulo) + '</text>'
    if (d.sub) g += '<text x="' + cx + '" y="' + (padT + ih + 32) + '" text-anchor="middle" font-size="9" fill="#94A3B8">' + esc(d.sub) + '</text>'
  })
  g += '<line x1="' + padL + '" y1="' + (padT + ih) + '" x2="' + (w - padR) + '" y2="' + (padT + ih) + '" stroke="' + C.muted + '" stroke-width="1.2"/>'
  if (empilhado) {
    g += '<g font-size="11" fill="' + C.muted + '">' +
      '<rect x="' + (w - 150) + '" y="32" width="10" height="10" rx="2" fill="' + C.accent + '"/><text x="' + (w - 134) + '" y="41">Sucesso</text>' +
      '<rect x="' + (w - 80) + '" y="32" width="10" height="10" rx="2" fill="' + C.destructive + '"/><text x="' + (w - 64) + '" y="41">Falha</text></g>'
  }
  return svgWrap(w, h, g)
}

function svgBarrasH(data, opts) {
  opts = opts || {}
  const w = opts.w || 660, titulo = opts.titulo || '', cor = opts.cor || C.primary
  const padL = 200, padR = 60, padT = 42, rowH = 34, padB = 12
  const h = padT + Math.max(1, data.length) * rowH + padB
  const iw = w - padL - padR
  const max = Math.max.apply(null, [1].concat(data.map(d => d.valor || 0)))
  let g = tituloSVG(0, 24, titulo)
  data.forEach(function (d, i) {
    const y = padT + i * rowH
    const bw = ((d.valor || 0) / max) * iw
    const rot = String(d.label).length > 30 ? String(d.label).slice(0, 29) + '…' : d.label
    g += '<text x="' + (padL - 10) + '" y="' + (y + 17) + '" text-anchor="end" font-size="12" fill="' + C.text + '">' + esc(rot) + '</text>'
    g += '<rect x="' + padL + '" y="' + (y + 4) + '" width="' + iw + '" height="20" rx="6" fill="' + C.mutedBg + '"/>'
    if (bw > 0) g += '<rect x="' + padL + '" y="' + (y + 4) + '" width="' + bw + '" height="20" rx="6" fill="' + (d.cor || cor) + '"><title>' + esc(d.label) + ': ' + d.valor + '</title></rect>'
    else g += '<rect x="' + padL + '" y="' + (y + 4) + '" width="3" height="20" rx="2" fill="' + C.border + '"><title>' + esc(d.label) + ': 0</title></rect>'
    g += '<text x="' + (padL + Math.max(bw, 6) + 8) + '" y="' + (y + 18) + '" font-size="12" font-weight="600" fill="' + C.text + '">' + (d.valor || 0) + (d.sufixo || '') + '</text>'
  })
  return svgWrap(w, h, g)
}

function svgDonut(data, opts) {
  opts = opts || {}
  const w = opts.w || 370, h = opts.h || 280, titulo = opts.titulo || '',
    centro = opts.centro || '', subCentro = opts.subCentro || ''
  const total = data.reduce((a, b) => a + b.valor, 0)
  const cx = 118, cy = h / 2 + 10, r = 76, esp = 26
  let g = tituloSVG(0, 22, titulo)
  if (total === 0) {
    g += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + C.border + '" stroke-width="' + esp + '"/>'
  } else {
    let ang = -Math.PI / 2
    data.forEach(function (d, i) {
      if (!d.valor) return
      const frac = d.valor / total
      const a2 = ang + frac * Math.PI * 2
      const grande = frac > 0.5 ? 1 : 0
      const x1 = cx + r * Math.cos(ang), y1 = cy + r * Math.sin(ang)
      const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2)
      g += '<path d="M ' + x1 + ' ' + y1 + ' A ' + r + ' ' + r + ' 0 ' + grande + ' 1 ' + x2 + ' ' + y2 + '" fill="none" stroke="' + PALETA[i % PALETA.length] + '" stroke-width="' + esp + '"><title>' + esc(d.label) + ': ' + d.valor + ' (' + Math.round(frac * 100) + '%)</title></path>'
      ang = a2
    })
  }
  g += '<text x="' + cx + '" y="' + cy + '" text-anchor="middle" font-family="Outfit, sans-serif" font-size="26" font-weight="700" fill="' + C.text + '">' + esc(centro) + '</text>'
  g += '<text x="' + cx + '" y="' + (cy + 20) + '" text-anchor="middle" font-size="11" fill="' + C.muted + '">' + esc(subCentro) + '</text>'
  data.forEach(function (d, i) {
    const y = 54 + i * 27
    const cor = PALETA[i % PALETA.length]
    const pct = total ? Math.round((d.valor / total) * 100) : 0
    g += '<rect x="230" y="' + (y - 10) + '" width="12" height="12" rx="3" fill="' + cor + '"/>'
    g += '<text x="248" y="' + y + '" font-size="12" fill="' + C.text + '">' + esc(d.label) + '</text>'
    g += '<text x="248" y="' + (y + 14) + '" font-size="10.5" fill="' + C.muted + '">' + d.valor + ' (' + pct + '%)</text>'
  })
  return svgWrap(w, h, g)
}

function svgLinha(data, opts) {
  opts = opts || {}
  const w = opts.w || 660, h = opts.h || 280, titulo = opts.titulo || '',
    cor = opts.cor || C.primary, sub = opts.sub || '', rotuloCada = opts.rotuloCada || 1
  const padL = 46, padR = 20, padT = 46, padB = 52
  const iw = w - padL - padR, ih = h - padT - padB
  const max = Math.max.apply(null, [1].concat(data.map(d => d.valor)))
  const passoTopo = Math.ceil(max / 4) * 4 || 4
  const n = Math.max(1, data.length - 1)
  const px = i => padL + (iw * i) / n
  const py = v => padT + ih - (v / passoTopo) * ih
  let g = tituloSVG(Math.max(10, padL - 34), 26, titulo)
  if (sub) g += '<text x="' + (w - padR) + '" y="26" text-anchor="end" font-size="11" fill="' + C.muted + '">' + esc(sub) + '</text>'
  for (let i = 0; i <= 4; i++) {
    const v = passoTopo * i / 4, y = py(v)
    g += '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="' + C.border + '" stroke-dasharray="' + (i ? '4 4' : '0') + '"/>'
    g += '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" fill="' + C.muted + '">' + (v % 1 ? v.toFixed(1) : v) + '</text>'
  }
  if (data.length) {
    const pts = data.map((d, i) => px(i) + ',' + py(d.valor))
    const area = 'M ' + px(0) + ',' + (padT + ih) + ' L ' + pts.join(' L ') + ' L ' + px(data.length - 1) + ',' + (padT + ih) + ' Z'
    g += '<path d="' + area + '" fill="' + cor + '" opacity="0.14"/>'
    g += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + cor + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>'
    data.forEach(function (d, i) {
      g += '<circle cx="' + px(i) + '" cy="' + py(d.valor) + '" r="4" fill="#fff" stroke="' + cor + '" stroke-width="2.5"><title>' + esc(d.label) + ': ' + d.valor + '</title></circle>'
      if (d.valor > 0) g += '<text x="' + px(i) + '" y="' + (py(d.valor) - 11) + '" text-anchor="middle" font-size="10.5" font-weight="600" fill="' + C.text + '">' + d.valor + '</text>'
      if (i % rotuloCada === 0 || d.valor > 0) {
        g += '<text x="' + px(i) + '" y="' + (padT + ih + 18) + '" text-anchor="middle" font-size="9.5" fill="' + C.muted + '">' + esc(d.label) + '</text>'
      }
    })
  }
  g += '<line x1="' + padL + '" y1="' + (padT + ih) + '" x2="' + (w - padR) + '" y2="' + (padT + ih) + '" stroke="' + C.muted + '" stroke-width="1.2"/>'
  return svgWrap(w, h, g)
}

function svgGauge(pct, opts) {
  opts = opts || {}
  const w = opts.w || 310, h = opts.h || 185, titulo = opts.titulo || '',
    rotulo = opts.rotulo || '', cor = opts.cor || C.accent
  const cx = w / 2, cy = h - 46, r = 92, esp = 18
  const ang0 = Math.PI, ang1 = 0
  const clamp = Math.max(0, Math.min(100, pct))
  const angM = ang0 + (clamp / 100) * (ang1 - ang0)
  const x0 = cx + r * Math.cos(ang0), y0 = cy + r * Math.sin(ang0)
  const x1 = cx + r * Math.cos(ang1), y1 = cy + r * Math.sin(ang1)
  const xm = cx + r * Math.cos(angM), ym = cy + r * Math.sin(angM)
  let g = tituloSVG(10, 24, titulo)
  g += '<path d="M ' + x0 + ' ' + y0 + ' A ' + r + ' ' + r + ' 0 0 1 ' + x1 + ' ' + y1 + '" fill="none" stroke="' + C.mutedBg + '" stroke-width="' + esp + '" stroke-linecap="round"/>'
  const grande = clamp > 50 ? 1 : 0
  g += '<path d="M ' + x0 + ' ' + y0 + ' A ' + r + ' ' + r + ' 0 ' + grande + ' 1 ' + xm + ' ' + ym + '" fill="none" stroke="' + cor + '" stroke-width="' + esp + '" stroke-linecap="round"/>'
  const pr = r - 26
  g += '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + pr * Math.cos(angM)) + '" y2="' + (cy + pr * Math.sin(angM)) + '" stroke="' + C.text + '" stroke-width="3" stroke-linecap="round"/>'
  g += '<circle cx="' + cx + '" cy="' + cy + '" r="6" fill="' + C.text + '"/>'
  g += '<text x="' + cx + '" y="' + (cy - 16) + '" text-anchor="middle" font-family="Outfit, sans-serif" font-size="30" font-weight="700" fill="' + C.text + '">' + clamp + '%</text>'
  g += '<text x="' + cx + '" y="' + (cy + 18) + '" text-anchor="middle" font-size="11" fill="' + C.muted + '">' + esc(rotulo) + '</text>'
  g += '<text x="' + (cx - r) + '" y="' + (cy + 16) + '" text-anchor="middle" font-size="10" fill="' + C.muted + '">0</text>'
  g += '<text x="' + (cx + r) + '" y="' + (cy + 16) + '" text-anchor="middle" font-size="10" fill="' + C.muted + '">100</text>'
  return svgWrap(w, h, g)
}

function svgWaffle(dias, opts) {
  opts = opts || {}
  const w = opts.w || 720, titulo = opts.titulo || '', colunas = opts.colunas || 7,
    celula = opts.celula || 46, gap = opts.gap || 8
  const n = dias.length
  const linhas = Math.ceil(n / colunas) || 1
  const padT = 48
  const h = padT + linhas * (celula + gap) + 50
  const larguraTotal = colunas * celula + (colunas - 1) * gap
  const x0 = Math.max(30, (w - larguraTotal) / 2)
  let g = tituloSVG(10, 24, titulo)
  let ativos = 0
  dias.forEach(function (d, i) {
    const c = i % colunas, l = Math.floor(i / colunas)
    const x = x0 + c * (celula + gap)
    const y = padT + l * (celula + gap)
    const cor = d.ativo ? (d.total > 3 ? C.accent : d.total > 1 ? C.primary : C.secondary) : '#E2E8F0'
    if (d.ativo) ativos++
    const info = d.ativo ? d.iso + ' — ' + d.total + ' login(s)' : d.iso + ' — sem acesso'
    g += '<rect x="' + x + '" y="' + y + '" width="' + celula + '" height="' + celula + '" rx="8" fill="' + cor + '"><title>' + esc(info) + '</title></rect>'
    g += '<text x="' + (x + celula / 2) + '" y="' + (y + celula / 2 + 4) + '" text-anchor="middle" font-size="11" font-weight="600" fill="' + (d.ativo ? '#fff' : '#94A3B8') + '">' + d.iso.slice(8) + '</text>'
    if (c === 0) g += '<text x="' + (x - 8) + '" y="' + (y + celula / 2 + 4) + '" text-anchor="end" font-size="9.5" fill="' + C.muted + '">' + d.ds + '</text>'
  })
  const yLeg = padT + linhas * (celula + gap) + 24
  g += '<g font-size="11" fill="' + C.muted + '">' +
    '<rect x="' + x0 + '" y="' + (yLeg - 10) + '" width="12" height="12" rx="3" fill="' + C.accent + '"/><text x="' + (x0 + 18) + '" y="' + yLeg + '">3+ logins</text>' +
    '<rect x="' + (x0 + 92) + '" y="' + (yLeg - 10) + '" width="12" height="12" rx="3" fill="' + C.primary + '"/><text x="' + (x0 + 110) + '" y="' + yLeg + '">2</text>' +
    '<rect x="' + (x0 + 136) + '" y="' + (yLeg - 10) + '" width="12" height="12" rx="3" fill="' + C.secondary + '"/><text x="' + (x0 + 154) + '" y="' + yLeg + '">1</text>' +
    '<rect x="' + (x0 + 176) + '" y="' + (yLeg - 10) + '" width="12" height="12" rx="3" fill="#E2E8F0"/><text x="' + (x0 + 194) + '" y="' + yLeg + '">inativo (' + (n - ativos) + ')</text></g>'
  return svgWrap(w, h, g)
}

function interpCor(t) {
  const c1 = [241, 245, 249], c2 = [99, 102, 241], c3 = [67, 56, 202]
  let a, b, f
  if (t < 0.5) { a = c1; b = c2; f = t * 2 } else { a = c2; b = c3; f = (t - 0.5) * 2 }
  const rgb = a.map((v, i) => Math.round(v + (b[i] - v) * f))
  return 'rgb(' + rgb.join(',') + ')'
}

function svgHeatmap(dias, horas, valores, opts) {
  opts = opts || {}
  const titulo = opts.titulo || '', celula = opts.celula || 30
  const padL = 110, padT = 56, gap = 3
  const cw = celula + gap
  const h = padT + Math.max(1, dias.length) * cw + 44
  const W = Math.max(opts.w || 940, padL + horas.length * cw + 30)
  const maxV = Math.max.apply(null, [1].concat(Object.keys(valores).map(k => valores[k])))
  let g = tituloSVG(0, 24, titulo)
  g += '<g font-size="10" fill="' + C.muted + '">' +
    '<text x="' + (W - 230) + '" y="24">menos</text>' +
    [0, 0.25, 0.5, 0.75, 1].map(function (t, i) {
      const cor = t === 0 ? '#F1F5F9' : interpCor(t)
      return '<rect x="' + (W - 195 + i * 22) + '" y="14" width="18" height="14" rx="3" fill="' + cor + '"/>'
    }).join('') +
    '<text x="' + (W - 70) + '" y="24">mais</text></g>'
  horas.forEach(function (hora, i) {
    const x = padL + i * cw + cw / 2
    g += '<text x="' + x + '" y="' + (padT - 8) + '" text-anchor="middle" font-size="9" fill="' + C.muted + '">' + hora + '</text>'
  })
  dias.forEach(function (dia, r) {
    const y = padT + r * cw
    g += '<text x="' + (padL - 8) + '" y="' + (y + cw / 2 + 3) + '" text-anchor="end" font-size="9.5" fill="' + C.muted + '">' + dia.iso.slice(8) + '/' + dia.iso.slice(5, 7) + ' ' + dia.ds + '</text>'
    horas.forEach(function (hora, c) {
      const v = valores[dia.iso + '|' + hora] || 0
      const t = v / maxV
      const cor = v === 0 ? '#F1F5F9' : interpCor(t)
      const x = padL + c * cw
      g += '<rect x="' + x + '" y="' + y + '" width="' + celula + '" height="' + celula + '" rx="4" fill="' + cor + '"><title>' + dia.iso + ' ' + hora + 'h: ' + v + ' tentativa(s)</title></rect>'
      if (v > 0) g += '<text x="' + (x + celula / 2) + '" y="' + (y + celula / 2 + 4) + '" text-anchor="middle" font-size="11" font-weight="700" fill="' + (t > 0.55 ? '#fff' : C.text) + '">' + v + '</text>'
    })
  })
  return svgWrap(W, h, g)
}

function svgTimeline(eventos, opts) {
  opts = opts || {}
  const w = opts.w || 1000, titulo = opts.titulo || ''
  const padL = 34, padR = 34, y = 80
  const h = 148
  const iw = w - padL - padR
  let g = tituloSVG(0, 24, titulo)
  g += '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="' + C.border + '" stroke-width="4" stroke-linecap="round"/>'
  const n = Math.max(1, eventos.length - 1)
  eventos.forEach(function (e, i) {
    const x = padL + (iw * i) / n
    const cima = i % 2 === 0
    const ly = cima ? y - 26 : y + 28
    g += '<circle cx="' + x + '" cy="' + y + '" r="8" fill="' + (e.cor || C.primary) + '" stroke="#fff" stroke-width="3"><title>' + esc(e.titulo) + ' — ' + esc(e.data) + '</title></circle>'
    const rot = e.titulo.length > 24 ? e.titulo.slice(0, 23) + '…' : e.titulo
    g += '<text x="' + x + '" y="' + ly + '" text-anchor="middle" font-size="10.5" font-weight="600" fill="' + C.text + '">' + esc(rot) + '</text>'
    g += '<text x="' + x + '" y="' + (ly + (cima ? -13 : 13)) + '" text-anchor="middle" font-size="9" fill="' + C.muted + '">' + esc(e.data.slice(5)) + '</text>'
  })
  return svgWrap(w, h, g)
}

function svgBarrasDivergentes(data, opts) {
  opts = opts || {}
  const w = opts.w || 960, titulo = opts.titulo || ''
  const padL = 74, padR = 30, padT = 48, rowH = 40, padB = 16
  const h = padT + Math.max(1, data.length) * rowH + padB
  const iw = w - padL - padR
  const meio = padL + iw * 0.58
  const maxPos = Math.max.apply(null, [1].concat(data.map(d => d.add)))
  const maxNeg = Math.max.apply(null, [1].concat(data.map(d => d.rem)))
  const escPos = (iw * 0.24) / maxPos
  const escNeg = (iw * 0.40) / maxNeg
  let g = tituloSVG(0, 24, titulo)
  g += '<line x1="' + meio + '" y1="' + (padT - 8) + '" x2="' + meio + '" y2="' + (h - padB) + '" stroke="' + C.muted + '" stroke-width="1"/>'
  g += '<text x="' + (meio + 6) + '" y="' + (padT - 12) + '" font-size="10" fill="' + C.accent + '">+ adições</text>'
  g += '<text x="' + (meio - 6) + '" y="' + (padT - 12) + '" text-anchor="end" font-size="10" fill="' + C.destructive + '">remoções −</text>'
  data.forEach(function (d, i) {
    const y = padT + i * rowH
    const rot = d.mensagem.length > 26 ? d.mensagem.slice(0, 25) + '…' : d.mensagem
    g += '<text x="' + (padL - 6) + '" y="' + (y + 18) + '" text-anchor="end" font-size="10" fill="' + C.muted + '">' + d.data.slice(5) + '</text>'
    const wAdd = d.add * escPos
    const wRem = d.rem * escNeg
    if (wAdd > 0) g += '<rect x="' + meio + '" y="' + (y + 4) + '" width="' + wAdd + '" height="22" rx="4" fill="' + C.accent + '"><title>+' + d.add + ' — ' + esc(d.mensagem) + '</title></rect>'
    if (wRem > 0) g += '<rect x="' + (meio - wRem) + '" y="' + (y + 4) + '" width="' + wRem + '" height="22" rx="4" fill="' + C.destructive + '"><title>−' + d.rem + ' — ' + esc(d.mensagem) + '</title></rect>'
    g += '<text x="' + (meio + wAdd + 7) + '" y="' + (y + 19) + '" font-size="10.5" font-weight="600" fill="' + C.text + '">+' + d.add + '</text>'
    if (d.rem) g += '<text x="' + (meio - wRem - 7) + '" y="' + (y + 19) + '" text-anchor="end" font-size="10.5" font-weight="600" fill="' + C.destructive + '">−' + d.rem + '</text>'
    g += '<text x="' + (meio + Math.max(wAdd, 40) + 56) + '" y="' + (y + 19) + '" font-size="10" fill="' + C.muted + '">' + esc(rot) + '</text>'
  })
  return svgWrap(w, h, g)
}

function matrizUsoHTML() {
  const funcs = ['exames', 'receitas', 'consultas', 'medicamentos', 'sintomas', 'compromissos', 'lembretes', 'notificacoes']
  let html = '<div class="tabela-env"><table><thead><tr><th>Usuário</th>' +
    funcs.map(f => '<th>' + esc(NOMES_TABELAS[f][0]) + '</th>').join('') + '<th>Logins</th></tr></thead><tbody>'
  for (const u of usuarios) {
    html += '<tr><td><strong>' + esc(u.nome_completo) + '</strong></td>'
    for (const f of funcs) {
      const n = db.prepare('SELECT COUNT(*) c FROM "' + f + '" WHERE usuario_id = ?').get(u.id).c
      html += '<td style="text-align:center">' + (n === 0 ? '<span class="badge zero">0</span>' : '<span class="badge ok">' + n + '</span>') + '</td>'
    }
    const lg = porUsuarioEmail[u.email] ? porUsuarioEmail[u.email].total : 0
    html += '<td style="text-align:center"><span class="badge info">' + lg + '</span></td></tr>'
  }
  html += '</tbody></table></div>'
  return html
}

function tabelaHTML(colunas, linhas) {
  const th = colunas.map(c => '<th>' + esc(c) + '</th>').join('')
  const tb = linhas.map(l => '<tr>' + l.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('')
  return '<div class="tabela-env"><table><thead><tr>' + th + '</tr></thead><tbody>' + tb + '</tbody></table></div>'
}

// ===========================================================================
// 6. SÉRIES
// ===========================================================================
const serieDias = Object.keys(porDia).sort().map(function (dia) {
  const v = porDia[dia]
  return { label: dia.slice(8) + '/' + dia.slice(5, 7), sub: dia.slice(0, 4), valor: v.total, sucesso: v.sucesso, falha: v.falha }
})
const serieHoras = []
for (let hh = 0; hh < 24; hh++) {
  const chave = String(hh).padStart(2, '0')
  serieHoras.push({ label: chave, valor: porHora[chave] || 0, cor: porHora[chave] ? C.primary : '#E2E8F0' })
}
const serieHorasAtivas = serieHoras.filter(h => h.valor > 0)
const serieDiaSemana = DIAS_SEMANA.map(ds => ({ label: ds, valor: porDiaSemana[ds] || 0, cor: (porDiaSemana[ds] || 0) > 0 ? C.primary : '#E2E8F0' }))
const serieUsuarios = usuarios.map(u => ({
  label: u.nome_completo + ' (' + u.tipo + ')',
  valor: porUsuarioEmail[u.email] ? porUsuarioEmail[u.email].total : 0,
  cor: u.tipo === 'admin' ? C.primary : C.accent
}))
const serieNav = Object.keys(porNav).sort((a, b) => porNav[b] - porNav[a]).map((k, i) => ({ label: k, valor: porNav[k], cor: PALETA[i % PALETA.length] }))
const serieSO = Object.keys(porSO).sort((a, b) => porSO[b] - porSO[a]).map((k, i) => ({ label: k, valor: porSO[k], cor: PALETA[i % PALETA.length] }))
const serieDisp = Object.keys(porDisp).sort((a, b) => porDisp[b] - porDisp[a]).map(k => ({ label: k, valor: porDisp[k], cor: C.sky }))
const serieIP = Object.keys(porIP).sort((a, b) => porIP[b] - porIP[a]).map((k, i) => ({ label: k, valor: porIP[k], cor: PALETA[i % PALETA.length] }))
const serieTipos = ['paciente', 'medico', 'cuidador', 'admin'].map(t => ({ label: t.charAt(0).toUpperCase() + t.slice(1), valor: porTipo[t] || 0 }))
const serieSucessoFalha = [{ label: 'Sucesso', valor: sucessos.length, cor: C.accent }, { label: 'Falha', valor: falhas.length, cor: C.destructive }]
const serieFunc = tabelasConteudo.map(t => ({ label: NOMES_TABELAS[t][0], valor: contagens[t], cor: contagens[t] ? C.accent : '#E2E8F0' }))
const serieCommitsMes = Object.keys(commitsPorMes).sort().map(m => ({ label: m.slice(5) + '/' + m.slice(2, 4), valor: commitsPorMes[m], cor: C.secondary }))
const serieCadastros = Object.keys(usuarios.reduce(function (acc, u) { const m = u.criado_em.slice(0, 7); acc[m] = (acc[m] || 0) + 1; return acc }, {})).sort()
  .map(m => ({ label: m.slice(5) + '/' + m.slice(2, 4), valor: usuarios.reduce(function (acc, u) { return acc + (u.criado_em.slice(0, 7) === m ? 1 : 0) }, 0), cor: C.accent }))
const serieTopArquivos = locDetalhes.slice(0, 15).map((f, i) => ({ label: f.arquivo.replace(/^(frontend|api)\//, ''), valor: f.linhas, cor: PALETA[i % PALETA.length] }))
const serieLocArea = Object.keys(locPorArea).sort((a, b) => locPorArea[b] - locPorArea[a]).map(k => ({ label: k, valor: locPorArea[k] }))
const serieEndpointsArq = Object.keys(endpointsPorArquivo).sort((a, b) => endpointsPorArquivo[b] - endpointsPorArquivo[a])
  .map(k => ({ label: k.replace('Rotas.js', '').replace('.js', ''), valor: endpointsPorArquivo[k], cor: C.primary }))
const serieEndpointsMetodo = Object.keys(endpointsPorMetodo).sort((a, b) => endpointsPorMetodo[b] - endpointsPorMetodo[a])
  .map((k, i) => ({ label: k, valor: endpointsPorMetodo[k], cor: PALETA[i % PALETA.length] }))
const serieCompletude = completude.map(c => ({
  label: c.campo, valor: c.preenchidos, sufixo: '/' + c.total,
  cor: c.preenchidos === c.total ? C.accent : c.preenchidos === 0 ? C.border : C.amber
}))
const serieCommitsStats = commits.map(c => ({ label: c.mensagem.slice(0, 20), data: c.data, add: c.add, rem: c.rem, mensagem: c.mensagem }))
const serieDiasDesdeInicio = sequenciaDias.filter(d => d.ativo).map(d => ({
  label: d.iso.slice(8) + '/' + d.iso.slice(5, 7),
  valor: Math.round((new Date(d.iso + 'T12:00:00') - primeiraDataDate) / 86400000),
  cor: C.secondary, sub: 'dias'
}))
const serieGaps = gaps.map(g => ({ label: g.dia.slice(5), valor: g.diasInativos, cor: g.diasInativos > 7 ? C.destructive : g.diasInativos > 0 ? C.amber : C.accent }))
const serieUsoUsuario = usoPorUsuario.map(u => ({ label: u.nome, valor: u.logins, cor: C.primary }))

const eventos = []
for (const u of usuarios) eventos.push({ titulo: 'Cadastro: ' + u.nome_completo, data: u.criado_em.slice(0, 10), cor: C.accent })
for (const dia of Object.keys(porDia).sort()) {
  const v = porDia[dia]
  eventos.push({ titulo: v.total + ' login' + (v.total > 1 ? 's' : '') + (v.falha ? ' (' + v.falha + ' falha)' : ''), data: dia, cor: v.falha ? C.amber : C.primary })
}
for (const c of commits) eventos.push({ titulo: 'Git: ' + c.mensagem.slice(0, 20), data: c.data, cor: C.secondary })
eventos.sort((a, b) => a.data.localeCompare(b.data))

// ===========================================================================
// 7. KPIs
// ===========================================================================
const kpis = [
  { rotulo: 'Usuários cadastrados', valor: usuarios.length, nota: usuarios.filter(u => u.ativo).length + ' ativos (100%)' },
  { rotulo: 'Tentativas de login', valor: totalRegistrosLogin, nota: sucessos.length + ' sucesso · ' + falhas.length + ' falha' },
  { rotulo: 'Taxa de sucesso', valor: taxaSucesso + '%', nota: sucessos.length + '/' + totalRegistrosLogin + ' autenticações' },
  { rotulo: 'Período observado', valor: diasPeriodo + ' dias', nota: (primeiraData || '').slice(0, 10) + ' → ' + (ultimaData || '').slice(0, 10) },
  { rotulo: 'Dias com atividade', valor: diasAtivos + '/' + diasPeriodo, nota: diasAtivosPct + '% do período · média ' + mediaDiaAtivo + '/dia ativo' },
  { rotulo: 'Maior inatividade', valor: maxGap + ' dias', nota: 'gaps médios de ' + gapsMedios + ' dias' },
  { rotulo: 'Registros clínicos', valor: totalConteudo(), nota: 'exames+receitas+sintomas+…' },
  { rotulo: 'Acessos externos', valor: '0', nota: '100% localhost (127.0.0.1 / ::1)' },
  { rotulo: 'Commits no Git', valor: commits.length, nota: locTotal.toLocaleString('pt-BR') + ' linhas · ' + arquivosCodigo + ' arquivos' },
  { rotulo: 'Endpoints de API', valor: endpoints.length, nota: Object.keys(endpointsPorArquivo).length + ' grupos de rotas' },
  { rotulo: 'Tabelas no banco', valor: Object.keys(NOMES_TABELAS).length, nota: indices.length + ' índices · WAL · FK on' },
  { rotulo: 'Horário de pico', valor: '07h–08h', nota: (pct07 + pct08) + '% dos acessos no bloco matinal' }
]

// ===========================================================================
// 8. HTML
// ===========================================================================
const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Relatório de Uso de Usuários — SAFEMED (edição ampliada)</title>
<style>
  :root {
    --primary:#6366F1; --secondary:#818CF8; --accent:#16A34A; --destructive:#DC2626;
    --amber:#F59E0B; --sky:#0EA5E9; --bg:#EEF2FF; --text:#312E81; --muted:#475569;
    --card:#FFF; --border:#C7D2FE; --muted-bg:#EBEFF9;
  }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:"Work Sans",system-ui,sans-serif; background:var(--bg); color:var(--text); line-height:1.55; padding:24px 14px 70px; }
  .container { max-width:1120px; margin:0 auto; }
  header.capa { background:linear-gradient(135deg,#312E81 0%,#4F46E5 40%,#6366F1 70%,#818CF8 100%); color:#fff; border-radius:18px; padding:36px 38px; margin-bottom:22px; box-shadow:0 12px 34px rgba(49,46,129,.3); }
  .capa h1 { font-family:Outfit,sans-serif; font-size:2.1rem; letter-spacing:-.5px; margin-bottom:8px; }
  .capa p.sub { opacity:.93; font-size:.98rem; max-width:78ch; }
  .capa .meta { display:flex; flex-wrap:wrap; gap:9px; margin-top:18px; }
  .capa .meta span { background:rgba(255,255,255,.15); border:1px solid rgba(255,255,255,.3); padding:5px 12px; border-radius:999px; font-size:.78rem; }
  .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(196px,1fr)); gap:12px; margin-bottom:24px; }
  .kpi { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:14px 16px; }
  .kpi .rot { font-size:.7rem; text-transform:uppercase; letter-spacing:.55px; color:var(--muted); font-weight:700; }
  .kpi .val { font-family:Outfit,sans-serif; font-size:1.7rem; font-weight:700; color:var(--primary); line-height:1.25; }
  .kpi .nota { font-size:.76rem; color:var(--muted); margin-top:2px; }
  nav.sumario { background:var(--card); border:1px solid var(--border); border-radius:16px; padding:20px 26px; margin-bottom:22px; }
  nav.sumario h2 { font-family:Outfit,sans-serif; font-size:1.05rem; margin-bottom:10px; }
  nav.sumario ol { margin-left:1.2rem; columns:2; column-gap:36px; font-size:.88rem; }
  nav.sumario li { margin-bottom:5px; break-inside:avoid; }
  nav.sumario a { color:var(--primary); text-decoration:none; }
  nav.sumario a:hover { text-decoration:underline; }
  section { background:var(--card); border:1px solid var(--border); border-radius:16px; padding:26px 28px; margin-bottom:22px; }
  section h2 { font-family:Outfit,sans-serif; font-size:1.3rem; color:var(--text); display:flex; align-items:center; gap:10px; margin-bottom:4px; scroll-margin-top:16px; }
  section h2 .num { background:var(--primary); color:#fff; min-width:28px; height:28px; border-radius:8px; display:inline-flex; align-items:center; justify-content:center; font-size:.85rem; flex:none; padding:0 6px; }
  section h3 { font-family:Outfit,sans-serif; font-size:1.02rem; margin:22px 0 8px; color:var(--text); }
  section h4 { font-size:.92rem; margin:16px 0 6px; color:var(--muted); text-transform:uppercase; letter-spacing:.4px; }
  section p.desc { color:var(--muted); font-size:.92rem; margin-bottom:14px; max-width:92ch; }
  .grid2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(330px,1fr)); gap:18px; }
  .grid3 { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:16px; }
  .chart-card { background:#FBFCFF; border:1px solid var(--border); border-radius:12px; padding:14px 16px 8px; }
  .chart-card .legenda { font-size:.76rem; color:var(--muted); text-align:center; padding-bottom:8px; }
  .badge { display:inline-block; padding:2px 9px; border-radius:999px; font-size:.72rem; font-weight:700; }
  .badge.ok { background:#DCFCE7; color:#15803D; }
  .badge.err { background:#FEE2E2; color:#B91C1C; }
  .badge.info { background:#E0E7FF; color:#4338CA; }
  .badge.warn { background:#FEF3C7; color:#B45309; }
  .badge.zero { background:var(--muted-bg); color:var(--muted); }
  table { width:100%; border-collapse:collapse; font-size:.85rem; }
  th, td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--border); vertical-align:top; }
  th { background:var(--muted-bg); font-size:.72rem; text-transform:uppercase; letter-spacing:.5px; color:var(--muted); position:sticky; top:0; z-index:1; }
  tbody tr:hover { background:#F5F7FF; }
  .tabela-env { overflow:auto; border:1px solid var(--border); border-radius:10px; max-height:440px; }
  .mono { font-family:ui-monospace,Menlo,Consolas,monospace; font-size:.8rem; }
  ul.checks { list-style:none; }
  ul.checks li { padding:7px 0 7px 26px; position:relative; font-size:.9rem; border-bottom:1px dashed var(--border); }
  ul.checks li:last-child { border-bottom:none; }
  ul.checks li::before { content:"\\2713"; position:absolute; left:4px; color:var(--accent); font-weight:700; }
  ul.checks li.alerta::before { content:"!"; color:var(--amber); }
  ul.checks li.nao::before { content:"\\00D7"; color:var(--destructive); }
  .insight { border-left:4px solid var(--primary); background:#F5F7FF; padding:12px 16px; border-radius:0 10px 10px 0; margin:10px 0; font-size:.9rem; }
  .insight.pos { border-color:var(--accent); background:#F0FDF4; }
  .insight.neg { border-color:var(--destructive); background:#FEF2F2; }
  .insight.warn { border-color:var(--amber); background:#FFFBEB; }
  .destaque { background:linear-gradient(135deg,#EEF2FF,#E0E7FF); border:1px solid var(--border); border-radius:14px; padding:18px 20px; margin:14px 0; }
  .destaque strong { color:var(--primary); }
  .tag-h { display:inline-block; background:var(--muted-bg); border:1px solid var(--border); border-radius:6px; padding:2px 8px; font-size:.76rem; margin:2px 2px; }
  .score { display:flex; gap:10px; flex-wrap:wrap; margin:10px 0; }
  .score .item { flex:1; min-width:150px; background:#FBFCFF; border:1px solid var(--border); border-radius:10px; padding:12px; text-align:center; }
  .score .item .n { font-family:Outfit,sans-serif; font-size:1.5rem; font-weight:700; }
  .score .item .l { font-size:.75rem; color:var(--muted); }
  pre.sql { background:#0F172A;color:#E2E8F0;padding:12px 14px;border-radius:8px;overflow:auto;font-size:.75rem;font-family:ui-monospace,Menlo,Consolas,monospace }
  footer { text-align:center; font-size:.78rem; color:var(--muted); margin-top:30px; }
  @media print {
    body { background:#fff; padding:0; }
    section, .kpi, header.capa, nav.sumario { break-inside:avoid; box-shadow:none; }
    .tabela-env { max-height:none; overflow:visible; }
    nav.sumario ol { columns:3; }
  }
  @media (max-width:640px) { nav.sumario ol { columns:1; } .capa h1 { font-size:1.5rem; } }
</style>
</head>
<body>
<div class="container">

<header class="capa">
  <h1>Relatório de Uso de Usuários — SAFEMED</h1>
  <p class="sub">Edição ampliada: análise completa da base de usuários, autenticação, comportamento temporal, engajamento, segurança, inventário técnico (banco, API, frontend), desenvolvimento e recomendações — derivado de dados reais do projeto.</p>
  <div class="meta">
    <span>Gerado em: ${geradoEm}</span>
    <span>Fonte: SQLite + Git + fontes</span>
    <span>Período: ${(primeiraData || '—').slice(0, 16)} → ${(ultimaData || '—').slice(0, 16)}</span>
    <span>${totalRegistrosLogin} logins · ${usuarios.length} usuários · ${commits.length} commits</span>
    <span>${locTotal.toLocaleString('pt-BR')} LOC · ${endpoints.length} endpoints</span>
  </div>
</header>

<div class="kpis">
${kpis.map(k => '  <div class="kpi"><div class="rot">' + k.rotulo + '</div><div class="val">' + k.valor + '</div><div class="nota">' + k.nota + '</div></div>').join('\n')}
</div>

<nav class="sumario">
  <h2>Sumário</h2>
  <ol>
    <li><a href="#s1">Resumo executivo</a></li>
    <li><a href="#s2">Painel visual de indicadores</a></li>
    <li><a href="#s3">Base de usuários</a></li>
    <li><a href="#s4">Autenticação e acessos</a></li>
    <li><a href="#s5">Dispositivos e ambiente</a></li>
    <li><a href="#s6">Sessões, gaps e retenção</a></li>
    <li><a href="#s7">Uso de funcionalidades</a></li>
    <li><a href="#s8">Segurança</a></li>
    <li><a href="#s9">Desenvolvimento (Git)</a></li>
    <li><a href="#s10">Banco de dados</a></li>
    <li><a href="#s11">API REST</a></li>
    <li><a href="#s12">Frontend (SPA)</a></li>
    <li><a href="#s13">Requisitos × uso real</a></li>
    <li><a href="#s14">Personas × comportamento</a></li>
    <li><a href="#s15">Metas sugeridas (KPIs alvo)</a></li>
    <li><a href="#s16">Insights e plano de ação</a></li>
    <li><a href="#s17">Anexos: dados e método</a></li>
  </ol>
</nav>

<section id="s1">
  <h2><span class="num">1</span> Resumo executivo</h2>
  <p class="desc">Leitura consolidada do uso do SAFEMED no período completo de observação.</p>

  <div class="destaque">
    <strong>Veredito em uma frase:</strong> o SAFEMED é um sistema tecnicamente maduro (autenticação funcionando, ${endpoints.length} endpoints, ${locTotal.toLocaleString('pt-BR')} linhas de código, banco íntegro) mas ainda em <strong>estágio de demonstração</strong>: ${totalRegistrosLogin} logins de 2 contas em localhost, <strong>0 registros clínicos</strong> e nenhum acesso externo ou mobile.
  </div>

  <div class="insight">A base tem <strong>${usuarios.length} usuários</strong> (${porTipo.paciente || 0} paciente, ${porTipo.admin || 0} admin, ${porTipo.medico || 0} médico, ${porTipo.cuidador || 0} cuidador) e registrou <strong>${totalRegistrosLogin} tentativas de login</strong> entre ${primeiraData} e ${ultimaData} — <strong>${diasPeriodo} dias</strong> de histórico, dos quais <strong>${diasAtivos} (${diasAtivosPct}%)</strong> tiveram acesso.</div>
  <div class="insight pos">Autenticação saudável: <strong>${taxaSucesso}% de sucesso</strong> (${sucessos.length}/${totalRegistrosLogin}). A única falha foi senha incorreta da conta "luana" em 10/11 07:42:50, corrigida pelo próprio usuário <strong>${retries[0] ? retries[0].segundos : 6} segundos</strong> depois — sem indício de ataque.</div>
  <div class="insight warn">Engajamento com conteúdo: <strong>0%</strong>. Exames, receitas, consultas, medicamentos, sintomas, compromissos, lembretes e notificações têm <strong>0 registros</strong>. O sistema foi usado para entrar e administrar, não para registrar saúde.</div>
  <div class="insight neg">Origem do tráfego: <strong>100% localhost</strong> (127.0.0.1 e ::1) — <strong>0 acessos externos</strong>, <strong>0 mobile</strong>. O produto nunca saiu da máquina de desenvolvimento.</div>
  <div class="insight">Ritmo de uso: pico entre <strong>07h–08h (${pct07 + pct08}% dos acessos)</strong>, apenas <strong>dias de semana</strong> (Seg ${porDiaSemana.Seg || 0} · Ter ${porDiaSemana.Ter || 0}; sem acessos em qua–dom), padrão compatível com rotina acadêmica/laboral matinal.</div>

  <h3>Métricas-chave consolidadas</h3>
  ${tabelaHTML(
    ['Dimensão', 'Métrica', 'Valor', 'Referência/leitura'],
    [
      ['Aquisição', 'Contas criadas', String(usuarios.length), '1 admin (seed) + 1 paciente (manual)'],
      ['Aquisição', '1º acesso após cadastro', latenciaCadastro.map(l => esc(l.nome) + ': ' + (l.minutos === null ? 'nunca' : l.minutos + ' min')).join(' · '), 'tempo cadastro → login'],
      ['Ativação', 'Taxa de sucesso no login', taxaSucesso + '%', 'meta ≥ 95%'],
      ['Ativação', 'Dias ativos / período', diasAtivos + '/' + diasPeriodo + ' (' + diasAtivosPct + '%)', 'frequência de retorno'],
      ['Ativação', 'Média de logins por dia ativo', String(mediaDiaAtivo), 'cadência nas visitas'],
      ['Retenção', 'Maior gap sem acesso', maxGap + ' dias', 'risco de abandono'],
      ['Retenção', 'Gap médio entre sessões', gapsMedios + ' dias', 'regularidade'],
      ['Engajamento', 'Registros clínicos criados', String(totalConteudo()), '0 = só login'],
      ['Engajamento', 'Funcionalidades com uso', '0 de ' + tabelasConteudo.length, '0% de cobertura'],
      ['Alcance', 'IPs distintos', String(Object.keys(porIP).length), 'todos localhost'],
      ['Alcance', 'Dispositivos distintos', String(Object.keys(porDisp).length), 'só desktop'],
      ['Qualidade', 'Integridade do banco', String(dbInfo.integrity), 'ok = saudável'],
      ['Qualidade', 'Testes automatizados', String(temTestes), '0 = sem rede de segurança'],
      ['Código', 'Linhas de código', locTotal.toLocaleString('pt-BR'), 'em ' + arquivosCodigo + ' arquivos'],
      ['Código', 'Commits', String(commits.length), (commits.length ? commits[0].data : '?') + ' → ' + (commits.length ? commits[commits.length - 1].data : '?')]
    ]
  )}
</section>

<section id="s2">
  <h2><span class="num">2</span> Painel visual de indicadores</h2>
  <p class="desc">Os gráficos que mais resumem o uso do site.</p>
  <div class="grid2">
    <div class="chart-card">
      ${svgGauge(taxaSucesso, { titulo: 'Taxa de sucesso na autenticação', rotulo: sucessos.length + ' de ' + totalRegistrosLogin + ' tentativas' })}
      <div class="legenda">Proporção de logins bem-sucedidos</div>
    </div>
    <div class="chart-card">
      ${svgDonut(serieTipos, { titulo: 'Usuários por tipo de perfil', centro: String(usuarios.length), subCentro: 'contas' })}
      <div class="legenda">Composição da base de contas</div>
    </div>
    <div class="chart-card" style="grid-column:1/-1">
      ${svgWaffle(sequenciaDias, { titulo: 'Mapa de dias ativos — ' + diasAtivos + ' de ' + diasPeriodo + ' dias com login', w: 740 })}
      <div class="legenda">Cada célula é um dia do período (número = dia do mês); passar o mouse mostra a data e o total</div>
    </div>
    <div class="chart-card">
      ${svgBarras(serieDias, { titulo: 'Logins por dia ativo (sucesso × falha)', empilhado: true, h: 290 })}
      <div class="legenda">Apenas dias com ao menos 1 tentativa</div>
    </div>
    <div class="chart-card">
      ${svgLinha(serieAcumulada, { titulo: 'Logins acumulados no período', sub: 'total ' + totalRegistrosLogin, h: 290, rotuloCada: 3 })}
      <div class="legenda">Curva de adoção do acesso (inclui dias sem login)</div>
    </div>
  </div>
</section>

<section id="s3">
  <h2><span class="num">3</span> Base de usuários</h2>
  <p class="desc">Carteira de contas, completude dos perfis, evolução de cadastros e relação cadastro → primeiro acesso.</p>
  <div class="grid2">
    <div class="chart-card">
      ${svgDonut(serieTipos, { titulo: 'Distribuição por perfil', centro: String(usuarios.length), subCentro: 'usuários' })}
      <div class="legenda">Papéis previstos: paciente, médico, cuidador, admin</div>
    </div>
    <div class="chart-card">
      ${svgBarras(serieCadastros, { titulo: 'Novos cadastros por mês', cor: C.accent, h: 260 })}
      <div class="legenda">Data de criação das contas (criado_em)</div>
    </div>
    <div class="chart-card">
      ${svgBarrasH(serieCompletude, { titulo: 'Completude dos campos de perfil', cor: C.primary })}
      <div class="legenda">Campos preenchidos × total de usuários</div>
    </div>
    <div class="chart-card">
      ${svgBarrasH(serieUsoUsuario, { titulo: 'Logins por conta', cor: C.primary })}
      <div class="legenda">Participação de cada conta nas tentativas</div>
    </div>
  </div>

  <h3>Cadastro detalhado</h3>
  ${tabelaHTML(
    ['ID', 'Nome', 'E-mail', 'Tipo', 'Especialidade', 'CPF', 'Nascimento', 'Criado em', 'Logins', 'Conteúdo', 'Status'],
    usuarios.map(u => {
      const d = porUsuarioEmail[u.email] || { total: 0 }
      const conteudo = usoPorUsuario.find(x => x.nome === u.nome_completo)
      return [
        String(u.id), esc(u.nome_completo), '<span class="mono">' + esc(u.email) + '</span>',
        '<span class="badge ' + (u.tipo === 'admin' ? 'info' : 'ok') + '">' + esc(u.tipo) + '</span>',
        u.especialidade ? esc(u.especialidade) : '—',
        u.cpf ? esc(u.cpf) : '<span class="badge zero">vazio</span>',
        u.data_nascimento ? esc(u.data_nascimento) : '<span class="badge zero">vazio</span>',
        '<span class="mono">' + u.criado_em + '</span>',
        '<span class="badge info">' + d.total + '</span>',
        '<span class="badge ' + (conteudo && conteudo.conteudo ? 'ok' : 'zero') + '">' + (conteudo ? conteudo.conteudo : 0) + '</span>',
        u.ativo ? '<span class="badge ok">ativo</span>' : '<span class="badge err">inativo</span>'
      ]
    })
  )}

  <h3>Cadastro → primeiro acesso</h3>
  ${tabelaHTML(
    ['Usuário', 'Criado em', '1º login com sucesso', 'Latência'],
    usuarios.map(u => {
      const p = logs.find(l => l.email === u.email && l.sucesso)
      const min = p ? Math.round((new Date(p.criado_em.replace(' ', 'T')) - new Date(u.criado_em.replace(' ', 'T'))) / 60000) : null
      return [
        esc(u.nome_completo),
        '<span class="mono">' + u.criado_em + '</span>',
        p ? '<span class="mono">' + p.criado_em + '</span>' : 'nunca logou com sucesso',
        min === null ? '—' : (min < 60 ? '<span class="badge ok">' + min + ' min</span>' : '<span class="badge warn">' + (min / 1440).toFixed(1) + ' dia(s)</span>')
      ]
    })
  )}
  <div class="insight warn">Completude: <strong>CPF 0%</strong>, <strong>data de nascimento 0%</strong>, especialidade só no admin. Médicos e cuidadores: <strong>0 contas</strong> — os perfis das personas (Dr. Arnaldo, Ricardo) ainda não existem no sistema.</div>
</section>

<section id="s4">
  <h2><span class="num">4</span> Autenticação e acessos</h2>
  <p class="desc">Série completa de tentativas de login (<span class="mono">registros_login</span>): volume, resultado, sazonalidade e origem.</p>

  <div class="grid2">
    <div class="chart-card">
      ${svgBarras(serieDias, { titulo: 'Logins por dia (empilhado)', empilhado: true, h: 300 })}
      <div class="legenda">Verde = sucesso · Vermelho = falha</div>
    </div>
    <div class="chart-card">
      ${svgDonut(serieSucessoFalha, { titulo: 'Resultado das tentativas', centro: taxaSucesso + '%', subCentro: 'sucesso' })}
      <div class="legenda">${sucessos.length} sucessos × ${falhas.length} falha(s)</div>
    </div>
    <div class="chart-card">
      ${svgLinha(serieAcumulada, { titulo: 'Acumulado de logins', sub: diasPeriodo + ' dias', h: 260, rotuloCada: 3 })}
      <div class="legenda">Progressão do total de autenticações</div>
    </div>
    <div class="chart-card">
      ${svgBarras(serieHoras, { titulo: 'Tentativas por hora do dia (00–23)', h: 260 })}
      <div class="legenda">Fuso local America/Campo_Grande</div>
    </div>
  </div>

  <h3>Mapa de calor — dia × hora</h3>
  <div class="chart-card">
    ${svgHeatmap(sequenciaDias, Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')), porDiaSemanaHora, { titulo: 'Intensidade de acessos por dia e hora' })}
    <div class="legenda">Cada célula = 1 dia × 1 hora; número = tentativas naquele intervalo</div>
  </div>

  <div class="grid2">
    <div class="chart-card">
      ${svgBarras(serieDiaSemana, { titulo: 'Tentativas por dia da semana', h: 270 })}
      <div class="legenda">Seg–Dom · apenas dias úteis com uso</div>
    </div>
    <div class="chart-card">
      ${svgBarras(serieHorasAtivas, { titulo: 'Somente horas com atividade', h: 270, cor: C.primary })}
      <div class="legenda">Blocos 07h (${hora07} = ${pct07}%) e 08h (${hora08} = ${pct08}%)</div>
    </div>
    <div class="chart-card">
      ${svgBarrasH(serieUsuarios, { titulo: 'Logins por usuário' })}
      <div class="legenda">admin domina o volume de acessos</div>
    </div>
    <div class="chart-card">
      ${svgBarrasH(serieIP.map(x => Object.assign({}, x, { sufixo: ' (' + Math.round(x.valor / totalRegistrosLogin * 100) + '%)' })), { titulo: 'Origem (IP) das conexões', cor: C.sky })}
      <div class="legenda">Dois endereços localhost (IPv4 e IPv6)</div>
    </div>
  </div>

  <h3>Resumo por usuário</h3>
  ${tabelaHTML(
    ['Usuário', 'Tentativas', 'Sucesso', 'Falha', 'Taxa', 'Dias únicos', '1º acesso', 'Último acesso'],
    usuarios.map(u => {
      const d = porUsuarioEmail[u.email] || { total: 0, sucesso: 0, falha: 0, dias: [] }
      const tx = d.total ? Math.round(d.sucesso / d.total * 100) : 0
      return [
        '<strong>' + esc(u.nome_completo) + '</strong><br><span class="mono">' + esc(u.email) + '</span>',
        String(d.total), String(d.sucesso), String(d.falha),
        '<span class="badge ' + (tx === 100 ? 'ok' : 'warn') + '">' + tx + '%</span>',
        String(d.dias ? d.dias.length : 0),
        '<span class="mono">' + (d.primeira || '—') + '</span>',
        '<span class="mono">' + (d.ultima || '—') + '</span>'
      ]
    })
  )}

  <h3>Log por dia</h3>
  ${tabelaHTML(
    ['Data', 'Dia', 'Total', 'Sucesso', 'Falha', 'Taxa', 'Horários', 'Observação'],
    Object.keys(porDia).sort().map(dia => {
      const v = porDia[dia]
      const horas = logs.filter(l => l.criado_em.startsWith(dia)).map(l => l.criado_em.slice(11, 16))
      const ds = DIAS_SEMANA[new Date(dia + 'T12:00:00').getDay()]
      return [
        '<span class="mono">' + dia + '</span>', ds, String(v.total), String(v.sucesso), String(v.falha),
        '<span class="badge ' + (v.falha ? 'warn' : 'ok') + '">' + Math.round(v.sucesso / v.total * 100) + '%</span>',
        '<span class="mono">' + Array.from(new Set(horas)).join(', ') + '</span>',
        v.falha ? 'inclui tentativa com senha incorreta' : 'todos os acessos ok'
      ]
    })
  )}

  <h3>Registros brutos (todos os ${totalRegistrosLogin})</h3>
  ${tabelaHTML(
    ['#', 'Data/hora', 'Dia', 'E-mail', 'Resultado', 'IP', 'Cliente', 'User-Agent (completo)'],
    logs.map(l => {
      const p = parseUA(l.user_agent)
      const ds = DIAS_SEMANA[new Date(l.criado_em.replace(' ', 'T')).getDay()]
      return [
        String(l.id),
        '<span class="mono">' + l.criado_em + '</span>',
        ds,
        '<span class="mono">' + esc(l.email) + '</span>',
        l.sucesso ? '<span class="badge ok">sucesso</span>' : '<span class="badge err">falha</span>',
        '<span class="mono">' + esc(l.ip || '—') + '</span>',
        esc(p.nav) + (p.ver ? ' ' + p.ver.split('.')[0] : '') + ' · ' + esc(p.so),
        '<span class="mono" style="font-size:.7rem">' + esc(l.user_agent || '—') + '</span>'
      ]
    })
  )}
</section>

<section id="s5">
  <h2><span class="num">5</span> Dispositivos e ambiente</h2>
  <p class="desc">Análise do <span class="mono">user_agent</span>: cliente, motor, sistema operacional e tipo de dispositivo.</p>
  <div class="grid2">
    <div class="chart-card">
      ${svgBarrasH(serieNav, { titulo: 'Navegador / cliente', cor: C.primary })}
      <div class="legenda">Cliente HTTP identificado no acesso</div>
    </div>
    <div class="chart-card">
      ${svgBarrasH(serieSO, { titulo: 'Sistema operacional', cor: C.secondary })}
      <div class="legenda">SO do dispositivo</div>
    </div>
    <div class="chart-card">
      ${svgBarrasH(serieDisp, { titulo: 'Tipo de dispositivo', cor: C.sky })}
      <div class="legenda">Desktop × mobile × Electron</div>
    </div>
    <div class="chart-card">
      ${svgDonut(serieNav, { titulo: 'Participação por cliente', centro: String(totalRegistrosLogin), subCentro: 'acessos' })}
      <div class="legenda">Proporção de cada navegador</div>
    </div>
  </div>

  <h3>User-Agents distintos</h3>
  ${tabelaHTML(
    ['Cliente', 'Versão', 'Motor', 'SO', 'Dispositivo', 'Acessos', 'User-Agent'],
    Array.from(new Set(logs.map(l => l.user_agent))).map(ua => {
      const p = parseUA(ua)
      const n = logs.filter(l => l.user_agent === ua).length
      return [
        '<strong>' + esc(p.nav) + '</strong>', esc(p.ver || '—'), esc(p.motor), esc(p.so), esc(p.disp),
        '<span class="badge info">' + n + '</span>',
        '<span class="mono" style="font-size:.7rem">' + esc(ua) + '</span>'
      ]
    })
  )}
  <div class="insight">Ambiente: <strong>100% desktop Linux</strong> — Firefox 156 em Ubuntu (${porNav['Firefox 156'] || 0} acessos) e VS Code/Electron (${(Object.keys(porNav).find(k => k.indexOf('VS Code') >= 0) || []).length ? porNav[Object.keys(porNav).find(k => k.indexOf('VS Code') >= 0)] : 0} acessos). <strong>Nenhum acesso mobile</strong>, apesar do layout responsivo existir no frontend.</div>
</section>

<section id="s6">
  <h2><span class="num">6</span> Sessões, gaps e retenção</h2>
  <p class="desc">Intervalos entre autenticações, dias de inatividade, retries de senha e linha do tempo de eventos.</p>

  <div class="grid3">
    <div class="chart-card">
      ${svgGauge(diasAtivosPct, { titulo: 'Cobertura de dias ativos', rotulo: diasAtivos + ' de ' + diasPeriodo + ' dias', cor: C.primary, w: 290, h: 175 })}
      <div class="legenda">Proporção de dias com algum login</div>
    </div>
    <div class="chart-card">
      ${svgBarras(serieGaps, { titulo: 'Dias inativos antes de cada retorno', h: 235, w: 330 })}
      <div class="legenda">0 = dia seguinte · maior gap: ' + maxGap + ' dias</div>
    </div>
    <div class="chart-card">
      ${svgBarras(serieDiasDesdeInicio, { titulo: 'Dias desde o 1º acesso', h: 235, w: 330, cor: C.secondary })}
      <div class="legenda">Distância de cada dia ativo ao início</div>
    </div>
  </div>

  ${sessoes.length ? `
  <h3>Intervalos entre logins (mesmo usuário)</h3>
  ${tabelaHTML(
    ['Usuário', 'De', 'Para', 'Intervalo', 'Classificação'],
    sessoes.map(s => [
      '<span class="mono">' + esc(s.usuario) + '</span>',
      '<span class="mono">' + s.de + '</span>',
      '<span class="mono">' + s.para + '</span>',
      s.minutos < 60 ? '<strong>' + s.minutos + ' min</strong>' : '<strong>' + s.dias + ' dia(s)</strong> (' + Math.round(s.minutos / 60) + ' h)',
      s.minutos < 60 ? '<span class="badge info">mesma sessão</span>' : s.minutos < 1440 * 7 ? '<span class="badge ok">retorno semanal</span>' : '<span class="badge warn">retorno distante</span>'
    ])
  )}
  ${resumoIntervalos.length ? '<div class="insight">Tempo médio entre sessões: ' + resumoIntervalos.map(r => '<strong>' + esc(r.usuario) + '</strong> ' + (r.mediaMin / 60).toFixed(1) + ' h (mín ' + Math.round(r.min / 60) + ' h · máx ' + Math.round(r.max / 60) + ' h em ' + r.n + ' intervalo(s))').join(' · ') + '.</div>' : ''}
  ` : '<p class="desc">Sem intervalos suficientes para cálculo.</p>'}

  ${retries.length ? `
  <h3>Falhas seguidas de sucesso (retry de senha)</h3>
  ${tabelaHTML(
    ['E-mail', 'Falha em', 'Sucesso em', 'Delta', 'Leitura'],
    retries.map(r => [
      '<span class="mono">' + esc(r.email) + '</span>',
      '<span class="mono">' + r.falhaEm + '</span>',
      '<span class="mono">' + r.sucessoEm + '</span>',
      '<span class="badge warn">' + r.segundos + ' s</span>',
      'digitação incorreta, reautenticação imediata'
    ])
  )}` : ''}

  <h3>Linha do tempo completa (cadastros, logins e commits)</h3>
  <div class="chart-card">
    ${svgTimeline(eventos, { titulo: 'Eventos do projeto no período', w: 1000 })}
    <div class="legenda">Verde = cadastro · Azul = dia com login · Roxo = commit git</div>
  </div>

  <h3>Matriz de inatividade</h3>
  ${tabelaHTML(
    ['Trecho', 'De', 'Para', 'Dias sem acesso', 'Risco'],
    (() => {
      const linhas = []
      for (let i = 1; i < sequenciaDias.length; i++) {
        if (sequenciaDias[i].ativo && !sequenciaDias[i - 1].ativo) {
          let j = i - 1
          for (; j >= 0 && !sequenciaDias[j].ativo; j--);
          const g = Math.max(0, i - j - 1)
          linhas.push([
            'Após ' + (sequenciaDias[j] ? sequenciaDias[j].iso : sequenciaDias[0].iso),
            sequenciaDias[j] ? sequenciaDias[j].iso : sequenciaDias[0].iso,
            sequenciaDias[i].iso, String(g),
            g >= 10 ? '<span class="badge err">alto</span>' : g >= 5 ? '<span class="badge warn">médio</span>' : '<span class="badge ok">baixo</span>'
          ])
        }
      }
      return linhas.length ? linhas : [['—', '—', '—', '0', '—']]
    })()
  )}
</section>

<section id="s7">
  <h2><span class="num">7</span> Uso de funcionalidades (engajamento)</h2>
  <p class="desc">Registros em cada módulo funcional — quanto as telas foram usadas para armazenar dados de saúde.</p>

  <div class="grid2">
    <div class="chart-card">
      ${svgBarrasH(serieFunc, { titulo: 'Registros por funcionalidade', cor: C.accent })}
      <div class="legenda">Todas as tabelas de conteúdo clínico/organizacional</div>
    </div>
    <div class="chart-card">
      ${svgDonut(tabelasConteudo.map(t => ({ label: NOMES_TABELAS[t][0], valor: contagens[t] })), { titulo: 'Participação no conteúdo total', centro: String(totalConteudo()), subCentro: 'registros' })}
      <div class="legenda">Distribuição dos dados criados pelos usuários</div>
    </div>
  </div>

  <h3>Matriz usuário × funcionalidade</h3>
  ${matrizUsoHTML()}

  <h3>Inventário de uso por tabela</h3>
  ${tabelaHTML(
    ['Funcionalidade', 'Tabela', 'Registros', 'Uso', 'Módulo frontend', 'Endpoint principal'],
    [
      ['Exames', 'exames', contagens.exames, 'prontuario.js', 'GET/POST /api/exames'],
      ['Receitas', 'receitas', contagens.receitas, 'prontuario.js', 'GET/POST /api/receitas'],
      ['Consultas', 'consultas', contagens.consultas, 'prontuario.js', 'GET/POST /api/consultas'],
      ['Medicamentos', 'medicamentos', contagens.medicamentos, 'medicamentos.js', 'GET/POST /api/medicamentos'],
      ['Horários de medicação', 'horarios_medicamento', contagens.horarios_medicamento, 'medicamentos.js', 'POST /api/medicamentos/:id/horarios'],
      ['Sintomas (diário)', 'sintomas', contagens.sintomas, 'sintomas.js', 'GET/POST /api/sintomas'],
      ['Notificações', 'notificacoes', contagens.notificacoes, 'dashboard.js', 'GET /api/notificacoes'],
      ['Compromissos', 'compromissos', contagens.compromissos, 'agenda.js', 'GET/POST /api/compromissos'],
      ['Lembretes', 'lembretes', contagens.lembretes, 'agenda.js', 'GET/POST /api/lembretes']
    ].map(row => [
      esc(row[0]), '<span class="mono">' + row[1] + '</span>', String(row[2]),
      row[2] ? '<span class="badge ok">em uso</span>' : '<span class="badge zero">0%</span>',
      '<span class="mono">' + row[3] + '</span>', '<span class="mono">' + row[4] + '</span>'
    ])
  )}

  <div class="insight neg">Cobertura de engajamento: <strong>0 de ${tabelasConteudo.length} funcionalidades</strong> com dados. Os ${totalRegistrosLogin} acessos não geraram nenhum registro clínico. Não há histórico de exclusão no banco — a hipótese mais provável é que as telas <strong>não foram usadas para cadastro</strong>.</div>
  <div class="insight warn">Impacto: relatórios, dashboard e gráficos de evolução de sintomas ficam <strong>sem material para exibir</strong> — a geração de relatórios não pode ser validada sem dados.</div>
</section>

<section id="s8">
  <h2><span class="num">8</span> Segurança</h2>
  <p class="desc">Postura de segurança no código e evidências de uso (tentativas falhas, origem do tráfego).</p>

  <div class="score">
    <div class="item"><div class="n" style="color:var(--accent)">✓</div><div class="l">Senha com bcrypt (hash)</div></div>
    <div class="item"><div class="n" style="color:var(--accent)">✓</div><div class="l">Token JWT para sessão</div></div>
    <div class="item"><div class="n" style="color:var(--accent)">✓</div><div class="l">Helmet (headers HTTP)</div></div>
    <div class="item"><div class="n" style="color:var(--accent)">✓</div><div class="l">CORS restrito (.env)</div></div>
    <div class="item"><div class="n" style="color:var(--accent)">✓</div><div class="l">Validação de entrada</div></div>
    <div class="item"><div class="n" style="color:var(--accent)">✓</div><div class="l">Prepared statements (SQLi)</div></div>
    <div class="item"><div class="n" style="color:var(--amber)">!</div><div class="l">Sem rate-limit no login</div></div>
    <div class="item"><div class="n" style="color:var(--amber)">!</div><div class="l">Sem 2FA</div></div>
    <div class="item"><div class="n" style="color:var(--destructive)">×</div><div class="l">Sem testes automatizados</div></div>
    <div class="item"><div class="n" style="color:var(--destructive)">×</div><div class="l">Sem HTTPS/domínio (deploy)</div></div>
  </div>

  <h3>Evidências de uso relacionadas à segurança</h3>
  ${tabelaHTML(
    ['Indicador', 'Valor', 'Leitura'],
    [
      ['Tentativas falhas totais', String(falhas.length), 'uma única falha no período'],
      ['Máx. falhas seguidas (mesmo e-mail)', String(maxFalhasMesmoEmail), 'abaixo do limiar típico de força bruta'],
      ['IPs distintos', String(Object.keys(porIP).length), 'nenhum IP externo — sem superfície remota'],
      ['Horário das falhas', falhas.map(f => f.criado_em).join(', ') || '—', 'dentro da janela matinal habitual'],
      ['Chaves no .env', envChaves.length + ' chaves', envChaves.slice(0, 8).join(', ') + (envChaves.length > 8 ? '…' : '')],
      ['Exposição no relatório', 'e-mail + IP', 'tratar como dado sensível (LGPD) com usuários reais']
    ]
  )}

  <h3>Configuração de segurança (chaves do <span class="mono">.env</span>, sem valores)</h3>
  <p>${envChaves.map(c => '<span class="tag-h mono">' + esc(c) + '</span>').join('')}</p>

  <div class="insight pos">Pontos fortes: hash bcrypt + JWT, Helmet ativo, CORS com origem configurável, consultas parametrizadas e auditoria de login com IP/user-agent — base sólida para projeto acadêmico.</div>
  <div class="insight warn">Lacunas antes de exposição real: <strong>rate-limit/lockout no login</strong>, <strong>HTTPS com certificado</strong>, <strong>registro de logout</strong>, <strong>testes de segurança</strong> e revisão da expiração do JWT.</div>
</section>

<section id="s9">
  <h2><span class="num">9</span> Desenvolvimento (Git)</h2>
  <p class="desc">Evolução do código-fonte: commits, volume de mudanças e concentração de código.</p>

  <div class="grid2">
    <div class="chart-card">
      ${svgBarras(serieCommitsMes, { titulo: 'Commits por mês', cor: C.secondary, h: 260 })}
      <div class="legenda">${commits.length} commits no total</div>
    </div>
    <div class="chart-card">
      ${svgBarrasH(serieLocArea, { titulo: 'Linhas de código por área', cor: C.primary })}
      <div class="legenda">Soma de LOC de cada diretório-fonte</div>
    </div>
  </div>

  <h3>Volume de mudanças por commit (adições × remoções)</h3>
  <div class="chart-card">
    ${svgBarrasDivergentes(serieCommitsStats, { titulo: 'Impacto de cada commit no código' })}
    <div class="legenda">Verde = linhas adicionadas · Vermelho = linhas removidas</div>
  </div>

  <h3>Top 15 arquivos por tamanho</h3>
  <div class="chart-card">
    ${svgBarrasH(serieTopArquivos, { titulo: 'LOC por arquivo (maiores primeiro)', cor: C.secondary })}
    <div class="legenda">${locTotal.toLocaleString('pt-BR')} linhas em ${arquivosCodigo} arquivos no total</div>
  </div>

  <h3>Histórico de commits</h3>
  ${tabelaHTML(
    ['Data', 'Hash', 'Mensagem', '+Linhas', '−Linhas', 'Arquivos'],
    commits.map(c => [
      '<span class="mono">' + c.data + '</span>',
      '<span class="mono">' + esc(c.hash) + '</span>',
      esc(c.mensagem),
      '<span style="color:var(--accent);font-weight:700">+' + c.add.toLocaleString('pt-BR') + '</span>',
      c.rem ? '<span style="color:var(--destructive);font-weight:700">−' + c.rem.toLocaleString('pt-BR') + '</span>' : '0',
      String(c.arquivos)
    ])
  )}

  <h3>Inventário de arquivos-fonte</h3>
  ${tabelaHTML(
    ['Arquivo', 'Linhas', 'Bytes', '% do total'],
    locDetalhes.map(f => [
      '<span class="mono">' + esc(f.arquivo) + '</span>',
      f.linhas.toLocaleString('pt-BR'),
      f.bytes.toLocaleString('pt-BR'),
      (f.linhas / locTotal * 100).toFixed(1) + '%'
    ])
  )}
  <div class="insight">Maturidade de processo: <strong>${commits.length} commits</strong> entre ${commits.length ? commits[0].data : '?'} e ${commits.length ? commits[commits.length - 1].data : '?'}; sem testes (${temTestes}), sem CI/CD (${temCI ? 'sim' : 'não'}) e sem licença (${temLicense ? 'sim' : 'não'}). Maior salto: criação inicial (+11.942 linhas em 03/11); último: design system mobile/EN (+1.314 em 23/11).</div>
</section>

<section id="s10">
  <h2><span class="num">10</span> Banco de dados</h2>
  <p class="desc">Inventário das tabelas, integridade e configuração do SQLite (<span class="mono">api/db/safemed.db</span>).</p>

  <div class="score">
    <div class="item"><div class="n">${Object.keys(NOMES_TABELAS).length}</div><div class="l">tabelas</div></div>
    <div class="item"><div class="n">${indices.length}</div><div class="l">índices</div></div>
    <div class="item"><div class="n">${(dbInfo.tamanho_bytes / 1024).toFixed(0)} KB</div><div class="l">tamanho do arquivo</div></div>
    <div class="item"><div class="n">${dbInfo.page_count}</div><div class="l">páginas × ${dbInfo.page_size} B</div></div>
    <div class="item"><div class="n" style="color:var(--accent)">${dbInfo.integrity}</div><div class="l">integrity_check</div></div>
    <div class="item"><div class="n">${dbInfo.journal}</div><div class="l">journal mode</div></div>
    <div class="item"><div class="n">${dbInfo.foreign_keys ? 'ON' : 'OFF'}</div><div class="l">foreign keys</div></div>
    <div class="item"><div class="n">${totalRegistrosLogin + usuarios.length}</div><div class="l">linhas de uso</div></div>
  </div>

  <h3>Tabelas e volumes</h3>
  ${tabelaHTML(
    ['Tabela', 'Função', 'Registros', 'Colunas', 'Índices', 'Estado'],
    Object.keys(NOMES_TABELAS).map(t => [
      '<span class="mono">' + t + '</span>',
      esc(NOMES_TABELAS[t][1]),
      String(contagens[t]),
      String((colunasPorTabela[t] || []).length),
      String(indices.filter(i => i.tbl_name === t).length),
      contagens[t] === 0 ? '<span class="badge zero">vazia</span>'
        : (t === 'registros_login' || t === 'usuarios') ? '<span class="badge info">em uso</span>'
          : '<span class="badge ok">com dados</span>'
    ])
  )}

  <h3>Índices criados</h3>
  ${tabelaHTML(
    ['Índice', 'Tabela', 'Objetivo'],
    indices.map(i => [
      '<span class="mono">' + esc(i.name) + '</span>',
      '<span class="mono">' + esc(i.tbl_name) + '</span>',
      i.name.indexOf('data') >= 0 ? 'consulta por data (agenda/log)'
        : i.name.indexOf('email') >= 0 ? 'busca por e-mail (login)'
          : 'ligação por usuário (joins)'
    ])
  )}

  <h3>Esquema (SQL das tabelas)</h3>
  ${Object.keys(NOMES_TABELAS).map(t =>
    '<h4>' + esc(NOMES_TABELAS[t][0]) + ' — <span class="mono">' + t + '</span> (' + contagens[t] + ' registros)</h4>' +
    '<pre class="sql">' + esc(schemas[t]) + '</pre>'
  ).join('')}

  <div class="insight">Banco saudável: <strong>integrity_check = ok</strong>, WAL habilitado, foreign keys ON e ${indices.length} índices criados para consultas por usuário/data — pronto para crescer quando os usuários inserirem dados clínicos.</div>
</section>

<section id="s11">
  <h2><span class="num">11</span> API REST</h2>
  <p class="desc">Inventário completo dos endpoints e da stack do servidor.</p>

  <div class="grid2">
    <div class="chart-card">
      ${svgBarrasH(serieEndpointsArq, { titulo: 'Endpoints por grupo de rotas', cor: C.primary })}
      <div class="legenda">${endpoints.length} endpoints em ${Object.keys(endpointsPorArquivo).length} arquivos</div>
    </div>
    <div class="chart-card">
      ${svgDonut(serieEndpointsMetodo, { titulo: 'Endpoints por método HTTP', centro: String(endpoints.length), subCentro: 'rotas' })}
      <div class="legenda">Distribuição GET/POST/PUT/DELETE</div>
    </div>
  </div>

  <h3>Stack do backend</h3>
  ${tabelaHTML(
    ['Dependência', 'Versão', 'Papel'],
    [
      ['express', pkg.dependencies.express, 'servidor HTTP e rotas'],
      ['better-sqlite3', pkg.dependencies['better-sqlite3'], 'banco SQLite síncrono'],
      ['bcryptjs', pkg.dependencies.bcryptjs, 'hash de senhas'],
      ['jsonwebtoken', pkg.dependencies.jsonwebtoken, 'tokens de sessão (JWT)'],
      ['helmet', pkg.dependencies.helmet, 'headers de segurança HTTP'],
      ['cors', pkg.dependencies.cors, 'política de origem (CORS)'],
      ['validator', pkg.dependencies.validator, 'validação de strings'],
      ['dotenv', pkg.dependencies.dotenv, 'configuração via .env']
    ]
  )}

  <h3>Endpoints completos</h3>
  ${tabelaHTML(
    ['Método', 'Rota (prefixo /api)', 'Arquivo de rotas', 'Autenticação'],
    endpoints.slice().sort((a, b) => a.rota.localeCompare(b.rota) || a.metodo.localeCompare(b.metodo)).map(e => [
      '<span class="badge ' + (e.metodo === 'GET' ? 'info' : e.metodo === 'POST' ? 'ok' : e.metodo === 'DELETE' ? 'err' : 'warn') + '">' + e.metodo + '</span>',
      '<span class="mono">' + esc(e.rota) + '</span>',
      '<span class="mono">' + esc(e.arquivo) + '</span>',
      e.rota.indexOf('login') >= 0 || e.rota.indexOf('registro') >= 0 || e.rota.indexOf('traducao') >= 0
        ? 'pública'
        : e.arquivo === 'adminRotas.js' ? 'admin (controller)' : 'JWT (autenticar)'
    ])
  )}

  <h3>Scripts disponíveis (<span class="mono">package.json</span>)</h3>
  <p>${Object.keys(pkg.scripts || {}).map(k => '<span class="tag-h mono">npm run ' + esc(k) + '</span> → ' + esc(pkg.scripts[k])).join('<br>')}</p>
  <div class="insight">A API expõe <strong>${endpoints.length} endpoints</strong> com CRUD completo de prontuário, medicamentos, sintomas e agenda, mais estatísticas/auditoria administrativas (<span class="mono">/api/admin/*</span>). A tradução é a única chamada externa (dicionário cacheado).</div>
</section>

<section id="s12">
  <h2><span class="num">12</span> Frontend (SPA)</h2>
  <p class="desc">Rotas, módulos e tamanho da aplicação cliente.</p>

  <h3>Rotas da SPA (hash router)</h3>
  ${tabelaHTML(
    ['Rota', 'Tela', 'Protegida', 'Admin', 'Módulo JS', 'Uso observado'],
    [
      ['#/login', 'Login', 'não', 'não', 'login.js', '<span class="badge ok">em uso</span>'],
      ['#/cadastro', 'Cadastro', 'não', 'não', 'cadastro.js', '<span class="badge ok">em uso (1 conta)</span>'],
      ['#/dashboard', 'Dashboard', 'sim', 'não', 'dashboard.js', '<span class="badge zero">sem conteúdo</span>'],
      ['#/prontuario', 'Prontuário', 'sim', 'não', 'prontuario.js', '<span class="badge zero">0 registros</span>'],
      ['#/medicamentos', 'Medicamentos', 'sim', 'não', 'medicamentos.js', '<span class="badge zero">0 registros</span>'],
      ['#/sintomas', 'Sintomas', 'sim', 'não', 'sintomas.js', '<span class="badge zero">0 registros</span>'],
      ['#/agenda', 'Agenda', 'sim', 'não', 'agenda.js', '<span class="badge zero">0 registros</span>'],
      ['#/relatorios', 'Relatórios', 'sim', 'não', 'relatorios.js', '<span class="badge zero">sem dados</span>'],
      ['#/admin', 'Administração', 'sim', 'sim', 'admin.js', '<span class="badge ok">painel estatísticas</span>'],
      ['#/admin/usuarios', 'Gestão de usuários', 'sim', 'sim', 'adminUsuarios.js', '<span class="badge ok">2 contas</span>']
    ]
  )}

  <h3>Arquivos do frontend por tamanho</h3>
  ${tabelaHTML(
    ['Arquivo', 'Linhas', 'Estado de uso'],
    locDetalhes.filter(f => f.arquivo.indexOf('frontend') >= 0).map(f => {
      const nome = f.arquivo.split('/').pop()
      const uso = /login|cadastro|app\.js|api\.js/.test(nome) ? '<span class="badge ok">em uso</span>'
        : /admin/.test(nome) ? '<span class="badge info">admin ativo</span>'
          : /i18n/.test(nome) ? '<span class="badge info">i18n ativo</span>'
            : '<span class="badge zero">sem dados</span>'
      return ['<span class="mono">' + nome + '</span>', f.linhas.toLocaleString('pt-BR'), uso]
    })
  )}

  <div class="destaque">
    <strong>Cobertura funcional do produto:</strong> 10 rotas · 10 módulos JS · ${locPorArea['frontend/js'] || 0} LOC no JS do cliente · i18n PT/ES/EN com dicionário de ${locDetalhes.find(f => f.arquivo.indexOf('i18n-dicionario') >= 0) ? locDetalhes.find(f => f.arquivo.indexOf('i18n-dicionario') >= 0).linhas : 0} linhas · design system com tokens de cor/tipografia.
  </div>
</section>

<section id="s13">
  <h2><span class="num">13</span> Requisitos × uso real</h2>
  <p class="desc">Cruzamento dos requisitos do projeto com a evidência de dados observada.</p>

  <h3>Requisitos funcionais (RF)</h3>
  ${tabelaHTML(
    ['RF', 'Descrição', 'Status no README', 'Evidência de uso', 'Veredito'],
    [
      ['RF1', 'Cadastro e login seguro (bcrypt + JWT)', '✅ Implementado', totalRegistrosLogin + ' logins, ' + taxaSucesso + '% sucesso', '<span class="badge ok">validado</span>'],
      ['RF2', 'Gerenciar exames, receitas e consultas', '✅ Implementado', (contagens.exames + contagens.receitas + contagens.consultas) + ' registros', '<span class="badge warn">pronto, sem uso</span>'],
      ['RF3', 'Controle de medicamentos com horários', '✅ Implementado', (contagens.medicamentos + contagens.horarios_medicamento) + ' registros', '<span class="badge warn">pronto, sem uso</span>'],
      ['RF4', 'Diário de sintomas com escala 1–10', '✅ Implementado', contagens.sintomas + ' registros', '<span class="badge warn">pronto, sem uso</span>'],
      ['RF5', 'Integração com laboratórios/planos', '🔮 Futuro', 'não implementado', '<span class="badge zero">pendente</span>'],
      ['RF6', 'Backup automático em nuvem', '🔮 Futuro', 'não implementado', '<span class="badge zero">pendente</span>'],
      ['RF+', 'Relatórios, dashboard, agenda, admin, i18n', '✅ Implementado', 'admin e login ativos; resto sem dados', '<span class="badge warn">parcial</span>']
    ]
  )}

  <h3>Requisitos não funcionais (RNF)</h3>
  ${tabelaHTML(
    ['RNF', 'Área', 'Status', 'Evidência técnica', 'Veredito'],
    [
      ['RNF1', 'Usabilidade', '✅', 'SPA responsiva, sidebar drawer mobile, validação, tokens de design', '<span class="badge ok">ativo</span>'],
      ['RNF2', 'Desempenho', '✅', 'SQLite local + better-sqlite3 síncrono; sem medição de latência', '<span class="badge info">plausível</span>'],
      ['RNF3', 'Segurança', '✅', 'bcrypt, JWT, Helmet, CORS, prepared statements, auditoria', '<span class="badge ok">ativo</span>'],
      ['RNF4', 'Confiabilidade', '✅', 'WAL, foreign keys ON, integrity_check ok', '<span class="badge ok">ativo</span>'],
      ['RNF5', 'Portabilidade mobile', '🔮', 'nenhum acesso mobile registrado no período', '<span class="badge zero">não testado</span>'],
      ['RNF6', 'Manutenibilidade', '✅', commits.length + ' commits, ' + arquivosCodigo + ' arquivos, docs em /doc, sem testes', '<span class="badge warn">sem testes</span>']
    ]
  )}
  <div class="insight warn">Leitura: <strong>todos os RFs implementados tecnicamente</strong>, mas apenas o RF1 tem <strong>validação por uso real</strong>. Os RFs 2–4 exigem um ciclo de demonstração com dados para aceitação.</div>
</section>

<section id="s14">
  <h2><span class="num">14</span> Personas × comportamento</h2>
  <p class="desc">As personas do README confrontadas com o comportamento observado no banco.</p>
  ${tabelaHTML(
    ['Persona', 'Perfil', 'Necessidade', 'Conta no sistema', 'Comportamento observado', 'Gap'],
    [
      ['Valéria', '35–45a, contadora, mãe', 'Organizar exames/consultas da família', 'não criada', '—', '<span class="badge err">sem conta</span>'],
      ['Ricardo', '40–50a, cuidador do pai', 'Acompanhar saúde do pai idoso', 'não criada', '—', '<span class="badge err">sem conta</span>'],
      ['Dr. Arnaldo', '55a, cardiologista', 'Ver histórico de pacientes', 'não criada', '—', '<span class="badge err">sem conta</span>'],
      ['Sr. Alfredo', '72a, aposentado', 'Interface simples, letras grandes', 'não criada', '—', '<span class="badge err">sem conta</span>'],
      ['"luana" (real)', 'paciente (cadastro manual)', 'não declarada', 'sim (10/11)', '1 falha + 1 login; nenhum dado clínico', '<span class="badge warn">só acessou</span>'],
      ['Admin (seed)', 'administrador do sistema', 'gestão e auditoria', 'sim (26/10)', (porUsuarioEmail['admin@safemed.com'] ? porUsuarioEmail['admin@safemed.com'].total : 0) + ' logins; criou a 2ª conta', '<span class="badge ok">ativo</span>']
    ]
  )}
  <div class="insight neg"><strong>0 de 4 personas</strong> possuem conta no sistema. O uso real está concentrado em administrador + um paciente pontual — não há como avaliar usabilidade para médicos, cuidadores ou idosos sem esses perfis.</div>
</section>

<section id="s15">
  <h2><span class="num">15</span> Metas sugeridas (KPIs alvo)</h2>
  <p class="desc">Referências internas (não são benchmarks de mercado) para orientar o próximo ciclo de avaliação.</p>
  ${tabelaHTML(
    ['KPI', 'Atual', 'Meta curto prazo (piloto)', 'Meta médio prazo', 'Como medir'],
    [
      ['Contas cadastradas', String(usuarios.length), '≥ 10 (4 personas + 6 reais)', '≥ 50', 'COUNT(*) FROM usuarios'],
      ['Taxa de sucesso no login', taxaSucesso + '%', '≥ 95%', '≥ 98%', 'registros_login.sucesso'],
      ['Dias ativos no mês', diasAtivos + ' em ' + diasPeriodo, '≥ 15 dias/mês', '≥ 20 dias/mês', 'dias distintos com login'],
      ['Registros clínicos', String(totalConteudo()), '≥ 50 (dem. completa)', '≥ 500', 'soma das tabelas de conteúdo'],
      ['Funcionalidades com uso', '0/' + tabelasConteudo.length, '≥ 7/' + tabelasConteudo.length, tabelasConteudo.length + '/' + tabelasConteudo.length, 'tabelas com COUNT > 0'],
      ['Acessos externos', '0', '≥ 1 (deploy HTTPS)', '≥ 30% dos logins', 'IP ≠ localhost'],
      ['Acessos mobile', '0', '≥ 1', '≥ 20% dos logins', 'user_agent mobile'],
      ['Médico/cuidador ativos', '0', '≥ 1 de cada', '≥ 5', 'usuarios.tipo'],
      ['Testes automatizados', '0', '≥ 10 testes de API', '≥ 40 + cobertura', 'arquivos *.test.js'],
      ['Retorno em ≤ 7 dias', gapsMedios + ' dias (gap médio)', 'gap médio ≤ 5 dias', '≤ 3 dias', 'intervalos entre logins']
    ]
  )}
</section>

<section id="s16">
  <h2><span class="num">16</span> Insights e plano de ação</h2>
  <p class="desc">O que os dados dizem e o que fazer a seguir.</p>

  <h3>Insights</h3>
  ${[
    ['pos', 'Autenticação confiável', taxaSucesso + '% de sucesso; a única falha (senha incorreta, 10/11 07:42:50) teve relogin em 6 segundos — digitação, não ataque.'],
    ['pos', 'Banco e API bem construídos', 'integrity_check ok, ' + indices.length + ' índices, WAL, FK ON, ' + endpoints.length + ' endpoints e auditoria de login com IP/user-agent.'],
    ['warn', 'Retenção fraca', 'apenas ' + diasAtivosPct + '% dos dias com atividade; gaps de até ' + maxGap + ' dias. Risco de abandono sem gatilhos (notificações/lembretes vazios).'],
    ['neg', 'Engajamento zero nas funções clínicas', '0 de ' + tabelasConteudo.length + ' funcionalidades com dados; ' + totalConteudo() + ' registros clínicos.'],
    ['neg', 'Personas ausentes', '0 das 4 personas do README têm conta; nenhum médico ou cuidador — impede testes multiusuário.'],
    ['warn', 'Ambiente fechado', '100% localhost e 100% desktop; nenhum teste em Chrome/Edge real, mobile ou rede externa.'],
    ['', 'Concentração horária', (pct07 + pct08) + '% dos acessos entre 07h e 08h, só dias úteis. Manutenção fora dessa janela.'],
    ['', 'Processo enxuto', commits.length + ' commits sem testes nem CI; último commit ' + (commits.length ? commits[commits.length - 1].data : '?') + '.'],
    ['pos', 'Instrumentação de uso pronta', 'a tabela registros_login já grava e-mail, sucesso, IP e user_agent — métricas prontas para o painel admin.']
  ].map(x => '  <div class="insight ' + x[0] + '"><strong>' + x[1] + '.</strong> ' + x[2] + '</div>').join('\n')}

  <h3>Plano de ação priorizado</h3>
  ${tabelaHTML(
    ['#', 'Ação', 'Por quê (evidência)', 'Prazo', 'Esforço'],
    [
      ['1', 'Popular dados de demonstração nas 7 telas', '0 registros clínicos impede validação de RF2–RF4', '1 semana', 'baixo'],
      ['2', 'Criar contas das 4 personas e testar fluxos', '0 personas no sistema; sem teste multiusuário', '1 semana', 'baixo'],
      ['3', 'Publicar em homologação com HTTPS', '100% localhost; nunca houve acesso externo', '1–2 semanas', 'médio'],
      ['4', 'Adicionar rate-limit no login', 'única lacuna de segurança ativa em /login', '1 semana', 'baixo'],
      ['5', 'Escrever testes de API (login + CRUD)', '0 testes; regressões invisíveis', '2 semanas', 'médio'],
      ['6', 'Configurar CI (GitHub Actions)', 'sem CI; commits manuais sem verificação', '1 semana', 'baixo'],
      ['7', 'Registrar páginas visitadas (analytics)', 'só há métrica de login, não de navegação', '1–2 semanas', 'médio'],
      ['8', 'Testar em mobile e navegadores reais', '0 acessos mobile; RNF5 não testado', '1 semana', 'baixo'],
      ['9', 'Ligar notificações/lembretes ao uso', 'gaps de até ' + maxGap + ' dias sem retorno', '2 semanas', 'médio'],
      ['10', 'Completar perfis (CPF, nascimento) e LGPD', 'completude 0% em dados pessoais', 'contínuo', 'baixo']
    ]
  )}
</section>

<section id="s17">
  <h2><span class="num">17</span> Anexos: dados, método e glossário</h2>

  <h3>Arquivos gerados</h3>
  ${tabelaHTML(
    ['Arquivo', 'Conteúdo'],
    [
      ['<span class="mono">relatorios/relatorio-uso-usuarios.html</span>', 'este relatório (HTML autocontido com gráficos SVG)'],
      ['<span class="mono">relatorios/dados-registros-login.csv</span>', 'base bruta dos ' + totalRegistrosLogin + ' logins (separador ";")'],
      ['<span class="mono">relatorios/metricas-extraidas.json</span>', 'todas as métricas em JSON para reuso'],
      ['<span class="mono">relatorios/gerar-relatorio.js</span>', 'script regenerador (node relatorios/gerar-relatorio.js)']
    ]
  )}

  <h3>Método</h3>
  <ul class="checks">
    <li><strong>Fonte primária:</strong> SQLite <span class="mono">api/db/safemed.db</span> — tabelas usuarios, registros_login e todas as de conteúdo.</li>
    <li><strong>Fonte secundária:</strong> histórico Git (commits + numstat), arquivos-fonte de api/src e frontend/, package.json, .env (só chaves) e README.</li>
    <li><strong>Login:</strong> evento gravado em POST /api/usuarios/login com sucesso=1/0, IP e user_agent.</li>
    <li><strong>Taxa de sucesso</strong> = sucessos ÷ tentativas × 100.</li>
    <li><strong>Dia ativo</strong> = data com ao menos 1 tentativa de login.</li>
    <li><strong>Gap</strong> = dias inativos consecutivos antes de um retorno.</li>
    <li><strong>Navegador/SO</strong> derivados por análise do user_agent.</li>
    <li><strong>LOC</strong> = contagem de linhas dos arquivos .js/.css/.html de api/src e frontend/.</li>
    <li><strong>Limitações:</strong> não há log de páginas visitadas, duração de sessão (logout não é registrado) nem métricas de servidor (HTTP a assets) — "uso" = autenticação + conteúdo persistido.</li>
    <li><strong>Privacidade:</strong> e-mails e IPs de teste; com usuários reais tratar como dado sensível (LGPD).</li>
  </ul>

  <h3>Glossário</h3>
  ${tabelaHTML(
    ['Termo', 'Significado'],
    [
      ['SAFEMED', 'prontuário digital de saúde do projeto acadêmico IFMT 2026'],
      ['JWT', 'JSON Web Token — token assinado usado na sessão autenticada'],
      ['bcrypt', 'algoritmo de hash lento usado para proteger senhas'],
      ['WAL', 'Write-Ahead Logging — modo de journal do SQLite para leituras concorrentes'],
      ['LOC', 'Lines of Code — linhas de código'],
      ['SPA', 'Single Page Application — SPA com hash router'],
      ['CORS', 'política de quais origens podem chamar a API'],
      ['Helmet', 'middleware que força headers de segurança HTTP'],
      ['Persona', 'perfil fictício de usuário-alvo definido no README'],
      ['RF/RNF', 'requisito funcional / requisito não funcional']
    ]
  )}

  <h3>Resumo numérico final</h3>
  <div class="score">
    <div class="item"><div class="n">${usuarios.length}</div><div class="l">usuários</div></div>
    <div class="item"><div class="n">${totalRegistrosLogin}</div><div class="l">logins</div></div>
    <div class="item"><div class="n">${taxaSucesso}%</div><div class="l">sucesso</div></div>
    <div class="item"><div class="n">${diasAtivos}/${diasPeriodo}</div><div class="l">dias ativos</div></div>
    <div class="item"><div class="n">${totalConteudo()}</div><div class="l">registros clínicos</div></div>
    <div class="item"><div class="n">${Object.keys(NOMES_TABELAS).length}</div><div class="l">tabelas</div></div>
    <div class="item"><div class="n">${endpoints.length}</div><div class="l">endpoints</div></div>
    <div class="item"><div class="n">${locTotal.toLocaleString('pt-BR')}</div><div class="l">LOC</div></div>
    <div class="item"><div class="n">${commits.length}</div><div class="l">commits</div></div>
    <div class="item"><div class="n">${indices.length}</div><div class="l">índices</div></div>
  </div>
</section>

<footer>
  SAFEMED — Prontuário Digital de Saúde · IFMT Campus Barra do Garças · Projeto Integrador 2026<br>
  Relatório gerado automaticamente por <span class="mono">relatorios/gerar-relatorio.js</span> em ${geradoEm}
</footer>

</div>
</body>
</html>
`

// ===========================================================================
// 9. SAÍDAS
// ===========================================================================
function csvEscape(v) {
  const s = String(v === null || v === undefined ? '' : v)
  return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
const csv = [
  ['id', 'data_hora', 'email', 'usuario_id', 'resultado', 'ip', 'navegador', 'sistema', 'user_agent'].join(';'),
  ...logs.map(l => {
    const p = parseUA(l.user_agent)
    return [l.id, l.criado_em, l.email, l.usuario_id, l.sucesso ? 'sucesso' : 'falha', l.ip, p.nav, p.so, l.user_agent].map(csvEscape).join(';')
  })
].join('\n')

fs.writeFileSync(SaidaHTML, html, 'utf8')
fs.writeFileSync(SaidaCSV, csv, 'utf8')
fs.writeFileSync(SaidaJSON, JSON.stringify(metricas, null, 2), 'utf8')

console.log('✔ Relatório HTML: ', SaidaHTML)
console.log('✔ CSV de logins:  ', SaidaCSV)
console.log('✔ Métricas JSON:  ', SaidaJSON)
console.log('  Usuários: ' + usuarios.length + ' · Logins: ' + totalRegistrosLogin +
  ' · Sucesso: ' + taxaSucesso + '% · Período: ' + diasPeriodo + ' dias · Ativos: ' + diasAtivos +
  ' · Conteúdo: ' + totalConteudo() + ' · LOC: ' + locTotal + ' · Endpoints: ' + endpoints.length)
db.close()
