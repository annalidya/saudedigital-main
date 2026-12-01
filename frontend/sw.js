/*
 * Service Worker do SAFEMED (PWA)
 * Estratégias:
 *  - Cache First  → assets estáticos (CSS, JS, imagens, fontes, CDN)
 *  - Network First → navegação/HTML (fallback: cache → página offline)
 *  - API (/api/*) → sempre rede (nunca servir dados de saúde desatualizados do cache)
 *
 * ATENÇÃO: ao alterar arquivos estáticos publicados, incremente a versão
 * do cache abaixo para forçar a atualização nos clientes.
 */
const NOME_CACHE = 'safemed-v1'

const URLS_PRECACHE = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.json',
  '/css/estilo.css',
  '/js/app.js',
  '/js/api.js',
  '/js/i18n.js',
  '/js/i18n-dicionario.js',
  '/js/icones.js',
  '/js/mascaras.js',
  '/js/pwa.js',
  '/js/modulos/login.js',
  '/js/modulos/cadastro.js',
  '/js/modulos/dashboard.js',
  '/js/modulos/prontuario.js',
  '/js/modulos/medicamentos.js',
  '/js/modulos/sintomas.js',
  '/js/modulos/agenda.js',
  '/js/modulos/relatorios.js',
  '/js/modulos/admin.js',
  '/js/modulos/adminUsuarios.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png'
]

// Instalação: pré-cache dos arquivos essenciais
self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(NOME_CACHE)
      .then((cache) => cache.addAll(URLS_PRECACHE))
      .then(() => self.skipWaiting())
  )
})

// Ativação: remove caches de versões anteriores
self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((chaves) => Promise.all(
        chaves
          .filter((chave) => chave !== NOME_CACHE)
          .map((chave) => caches.delete(chave))
      ))
      .then(() => self.clients.claim())
  )
})

// Cache First — estáticos (CSS, JS, imagens, fontes, CDN)
async function cachePrimeiro(requisicao) {
  const emCache = await caches.match(requisicao)
  if (emCache) return emCache

  try {
    const resposta = await fetch(requisicao)
    if (resposta && resposta.ok && (resposta.type === 'basic' || resposta.type === 'cors')) {
      const cache = await caches.open(NOME_CACHE)
      cache.put(requisicao, resposta.clone())
    }
    return resposta
  } catch (erro) {
    const fallback = await caches.match('/index.html')
    return fallback || new Response('Recurso indisponível offline.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    })
  }
}

// Network First — navegação/HTML (fallback: cache → offline)
async function redePrimeiro(requisicao) {
  try {
    const resposta = await fetch(requisicao)
    if (resposta && resposta.ok) {
      const cache = await caches.open(NOME_CACHE)
      cache.put('/index.html', resposta.clone())
      if (requisicao.mode === 'navigate') {
        cache.put(requisicao, resposta.clone())
      }
    }
    return resposta
  } catch (erro) {
    const emCache = (await caches.match(requisicao)) || (await caches.match('/index.html'))
    if (emCache) return emCache
    const offline = await caches.match('/offline.html')
    if (offline) return offline
    return new Response('Você está offline.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    })
  }
}

self.addEventListener('fetch', (evento) => {
  const { requisicao } = evento
  if (requisicao.method !== 'GET') return

  const url = new URL(requisicao.url)

  // API: sempre rede (nunca cache de dados de saúde)
  if (url.pathname.startsWith('/api/')) {
    evento.respondWith(
      fetch(requisicao).catch(() => new Response(
        JSON.stringify({ sucesso: false, mensagem: 'Sem conexão com o servidor.' }),
        { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      ))
    )
    return
  }

  // Navegação (HTML): network first
  if (requisicao.mode === 'navigate' || requisicao.destination === 'document') {
    evento.respondWith(redePrimeiro(requisicao))
    return
  }

  // Assets estáticos (mesma origem e CDNs): cache first
  evento.respondWith(cachePrimeiro(requisicao))
})
