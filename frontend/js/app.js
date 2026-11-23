// Ícones SVG da sidebar (sem emoji — conforme design system)
const ICONES = {
  dashboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect></svg>`,
  prontuario: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>`,
  medicamentos: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 20.5a5 5 0 0 1-7-7l9-9a5 5 0 0 1 7 7z"></path><line x1="8.5" y1="8.5" x2="15.5" y2="15.5"></line></svg>`,
  sintomas: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 17 9 11 13 15 21 7"></polyline><line x1="3" y1="21" x2="21" y2="21"></line><line x1="3" y1="3" x2="3" y2="21"></line></svg>`,
  agenda: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`,
  relatorios: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="12" y1="18" x2="12" y2="12"></line></svg>`,
  admin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="1"></circle><circle cx="6" cy="21" r="1"></circle><circle cx="18" cy="21" r="1"></circle></svg>`,
  usuarios: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>`,
  logout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>`,
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>`,
  fechar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`
}

function rotuloRota(rota) {
  const map = {
    '/dashboard': 'Dashboard',
    '/prontuario': 'Prontuário',
    '/medicamentos': 'Medicamentos',
    '/sintomas': 'Sintomas',
    '/agenda': 'Agenda',
    '/relatorios': 'Relatórios',
    '/admin': 'Administração',
    '/admin/usuarios': 'Usuários'
  }
  return map[rota] || rota
}

// Orquestrador principal da SPA - SAFEMED
const App = {
  // Roteador de rotas
  rotas: {
    '/login': { titulo: 'Login', carregar: () => App.carregarTela('login') },
    '/cadastro': { titulo: 'Cadastro', carregar: () => App.carregarTela('cadastro') },
    '/dashboard': { titulo: 'Dashboard', carregar: () => App.carregarTela('dashboard'), protegida: true },
    '/prontuario': { titulo: 'Prontuário', carregar: () => App.carregarTela('prontuario'), protegida: true },
    '/medicamentos': { titulo: 'Medicamentos', carregar: () => App.carregarTela('medicamentos'), protegida: true },
    '/sintomas': { titulo: 'Sintomas', carregar: () => App.carregarTela('sintomas'), protegida: true },
    '/agenda': { titulo: 'Agenda', carregar: () => App.carregarTela('agenda'), protegida: true },
    '/relatorios': { titulo: 'Relatórios', carregar: () => App.carregarTela('relatorios'), protegida: true },
    '/admin': { titulo: 'Administração', carregar: () => App.carregarTela('admin'), protegida: true, admin: true },
    '/admin/usuarios': { titulo: 'Gestão de Usuários', carregar: () => App.carregarTela('adminUsuarios'), protegida: true, admin: true }
  },

  // Inicializar aplicação
  init() {
    window.addEventListener('hashchange', () => App.navegar())
    App.navegar()
  },

  // Navegar para a rota atual
  navegar() {
    const hash = window.location.hash || '#/login'
    const rota = hash.replace('#', '')
    const config = App.rotas[rota]

    if (!config) {
      window.location.hash = '#/login'
      return
    }

    // Verificar se rota é protegida
    if (config.protegida && !auth.estaLogado()) {
      window.location.hash = '#/login'
      return
    }

    // Verificar se rota é restrita ao administrador
    if (config.admin) {
      const usuario = auth.obterUsuario()
      if (!usuario || usuario.tipo !== 'admin') {
        window.location.hash = '#/dashboard'
        return
      }
    }

    // Se logado e tentando acessar login/cadastro, redirecionar para dashboard
    if (auth.estaLogado() && (rota === '/login' || rota === '/cadastro')) {
      window.location.hash = '#/dashboard'
      return
    }

    document.title = `${config.titulo} - SAFEMED`
    config.carregar()
  },

  // Carregar tela
  async carregarTela(nome) {
    const container = document.getElementById('app')
    const usuario = auth.obterUsuario()

    // Carregar módulo da tela
    let modulo
    try {
      modulo = await import(`./modulos/${nome}.js`)
    } catch (erro) {
      console.error(`Erro ao carregar módulo "${nome}":`, erro)
      container.innerHTML = '<div class="min-h-screen flex items-center justify-center"><p class="text-red-500">Erro ao carregar a página.</p></div>'
      return
    }
    const conteudo = modulo.default(usuario)

    // Se usuário está logado, mostrar sidebar (drawer no mobile)
    if (auth.estaLogado()) {
      container.innerHTML = `
        <div class="app-layout">
          <header class="mobile-header no-print">
            <button type="button" id="btnMenu" class="menu-toggle" aria-label="Abrir menu" aria-expanded="false" aria-controls="sidebarPrincipal">
              ${ICONES.menu}
            </button>
            <span class="mobile-brand">SAFEMED</span>
          </header>
          <div id="overlayMenu" class="menu-overlay no-print" aria-hidden="true"></div>
          ${App.renderSidebar(usuario)}
          <main class="conteudo-principal">
            <div class="conteudo-inner">
              ${conteudo}
            </div>
          </main>
        </div>
      `
      App.eventosSidebar()
    } else {
      container.innerHTML = conteudo
    }

    // Inicializar eventos da tela
    if (modulo.inicializar) {
      modulo.inicializar(usuario)
    }

    // Aplicar/reatualizar o idioma selecionado na tela renderizada
    if (window.I18n) {
      window.I18n.aplicar()
    }
  },

  // Renderizar sidebar
  renderSidebar(usuario) {
    const itens = [
      { chave: 'dashboard', rota: '/dashboard' },
      { chave: 'prontuario', rota: '/prontuario' },
      { chave: 'medicamentos', rota: '/medicamentos' },
      { chave: 'sintomas', rota: '/sintomas' },
      { chave: 'agenda', rota: '/agenda' },
      { chave: 'relatorios', rota: '/relatorios' }
    ]

    const itensAdmin = [
      { chave: 'admin', rota: '/admin' },
      { chave: 'usuarios', rota: '/admin/usuarios' }
    ]

    const itensSidebar = usuario?.tipo === 'admin'
      ? [...itens, { separador: true }, ...itensAdmin]
      : itens

    return `
      <aside class="sidebar" id="sidebarPrincipal" aria-label="Menu principal">
        <div class="sidebar-header">
          <h1 class="sidebar-brand">SAFEMED</h1>
          <p class="sidebar-user">${usuario?.nome_completo || 'Usuário'}</p>
          <button type="button" id="btnFecharMenu" class="sidebar-close" aria-label="Fechar menu">
            ${ICONES.fechar}
          </button>
        </div>
        <nav class="sidebar-nav" id="sidebarNav">
          ${itensSidebar.map(item => {
            if (item.separador) {
              return `<div class="sidebar-section-label">Área administrativa</div>`
            }
            return `
            <a href="#${item.rota}" class="sidebar-item ${window.location.hash.replace('#', '') === item.rota ? 'active' : ''}" data-rota="${item.rota}">
              ${ICONES[item.chave]}
              <span>${rotuloRota(item.rota)}</span>
            </a>
          `
          }).join('')}
        </nav>
        <div class="sidebar-footer">
          <button type="button" onclick="auth.logout()" class="sidebar-logout" aria-label="Sair do sistema">
            <span class="sidebar-logout-icono">${ICONES.logout}</span>
            <span class="sidebar-logout-texto">Sair</span>
          </button>
        </div>
      </aside>
    `
  },

  // Eventos da sidebar
  eventosSidebar() {
    const hash = window.location.hash.replace('#', '')
    document.querySelectorAll('.sidebar-item').forEach(item => {
      if (item.dataset.rota === hash) {
        item.classList.add('active')
        item.setAttribute('aria-current', 'page')
      } else {
        item.classList.remove('active')
        item.removeAttribute('aria-current')
      }
    })

    const btnAbrir = document.getElementById('btnMenu')
    const btnFechar = document.getElementById('btnFecharMenu')
    const sidebar = document.getElementById('sidebarPrincipal')
    const overlay = document.getElementById('overlayMenu')

    const abrirMenu = () => {
      sidebar?.classList.add('aberta')
      overlay?.classList.add('visivel')
      btnAbrir?.setAttribute('aria-expanded', 'true')
      document.body.classList.add('menu-aberto')
      const primeiroItem = sidebar?.querySelector('.sidebar-item.active, .sidebar-item')
      primeiroItem?.focus()
    }

    const fecharMenu = (devolverFoco = true) => {
      sidebar?.classList.remove('aberta')
      overlay?.classList.remove('visivel')
      btnAbrir?.setAttribute('aria-expanded', 'false')
      document.body.classList.remove('menu-aberto')
      if (devolverFoco) btnAbrir?.focus()
    }

    btnAbrir?.addEventListener('click', abrirMenu)
    btnFechar?.addEventListener('click', () => fecharMenu())
    overlay?.addEventListener('click', () => fecharMenu())

    sidebar?.querySelectorAll('.sidebar-item').forEach(item => {
      item.addEventListener('click', () => {
        if (window.matchMedia('(max-width: 767px)').matches) fecharMenu(false)
      })
    })

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar?.classList.contains('aberta')) fecharMenu()
    })

    window.addEventListener('resize', () => {
      if (window.matchMedia('(min-width: 768px)').matches && sidebar?.classList.contains('aberta')) {
        fecharMenu(false)
      }
    })
  },

  // Toast de notificação
  toast(mensagem, tipo = 'sucesso') {
    const toast = document.createElement('div')
    toast.className = `fixed bottom-6 right-6 px-6 py-3 rounded-lg shadow-lg text-white font-semibold z-50 transition-all duration-300 ${tipo === 'sucesso' ? 'bg-green-600' : 'bg-red-600'}`
    toast.textContent = window.I18n ? window.I18n.t(mensagem) : mensagem
    document.body.appendChild(toast)

    setTimeout(() => {
      toast.style.opacity = '0'
      setTimeout(() => toast.remove(), 300)
    }, 3000)
  }
}

// Inicializar quando o DOM estiver pronto
document.addEventListener('DOMContentLoaded', () => App.init())

window.App = App
