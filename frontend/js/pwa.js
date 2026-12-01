/*
 * SAFEMED PWA — menu suspenso de instalação (Home)
 * - Android/Chrome/Desktop: intercepta beforeinstallprompt → botão "Instalar Agora"
 * - iOS (Safari): não há beforeinstallprompt → instruções visuais
 * - Modo standalone (app instalado): menu ocultado automaticamente
 */
;(function () {
  const PWA = {
    eventoInstalacao: null,
    jaInstalado: false,
    _eventosVinculados: false,

    estaStandalone() {
      return (
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        window.navigator.standalone === true
      )
    },

    ehIOS() {
      const ua = navigator.userAgent || ''
      if (/iPhone|iPad|iPod/i.test(ua)) return true
      // iPadOS 13+ se identifica como Mac, mas possui touch
      return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
    },

    ocultar() {
      const raiz = document.getElementById('menuInstalacao')
      if (raiz) raiz.hidden = true
    },

    montarMenu() {
      const raiz = document.getElementById('menuInstalacao')
      if (!raiz) return

      if (this.estaStandalone() || this.jaInstalado) {
        this.ocultar()
        return
      }

      raiz.hidden = false
      this.vincularEventos()
      this.renderizarConteudo()
    },

    vincularEventos() {
      if (this._eventosVinculados) return
      this._eventosVinculados = true

      const raiz = document.getElementById('menuInstalacao')
      const botao = document.getElementById('btnInstalarApp')
      const painel = document.getElementById('painelInstalacao')

      botao?.addEventListener('click', () => this.alternarPainel())

      document.addEventListener('click', (evento) => {
        if (!raiz || raiz.hidden || painel?.hidden) return
        if (!raiz.contains(evento.target)) this.fecharPainel()
      })

      document.addEventListener('keydown', (evento) => {
        if (evento.key === 'Escape') this.fecharPainel()
      })
    },

    alternarPainel() {
      const painel = document.getElementById('painelInstalacao')
      const botao = document.getElementById('btnInstalarApp')
      if (!painel || !botao) return

      const abrir = painel.hidden
      painel.hidden = !abrir
      botao.setAttribute('aria-expanded', String(abrir))
      if (abrir) this.renderizarConteudo()
    },

    fecharPainel() {
      const painel = document.getElementById('painelInstalacao')
      const botao = document.getElementById('btnInstalarApp')
      if (painel) painel.hidden = true
      if (botao) botao.setAttribute('aria-expanded', 'false')
    },

    renderizarConteudo() {
      const alvo = document.getElementById('conteudoInstalacao')
      if (!alvo) return

      if (this.ehIOS()) {
        alvo.innerHTML = `
          <p class="menu-instalacao-texto">No iPhone ou iPad, abra este site no <strong>Safari</strong> e:</p>
          <ol class="menu-instalacao-passos">
            <li>Toque no ícone de <strong>Compartilhar</strong> <span class="menu-instalacao-icone-inline" aria-hidden="true">&#x2191;&#xFE0E; &#x1F5B3;&#xFE0E;</span></li>
            <li>Selecione <strong>&ldquo;Adicionar à Tela de Início&rdquo;</strong></li>
            <li>Confirme tocando em <strong>&ldquo;Adicionar&rdquo;</strong></li>
          </ol>
        `
        return
      }

      if (this.eventoInstalacao) {
        alvo.innerHTML = `
          <p class="menu-instalacao-texto">Instale o SAFEMED no seu dispositivo e acesse mesmo sem internet.</p>
          <button type="button" id="btnInstalarAgora" class="menu-instalacao-acao">Instalar Agora</button>
        `
        document.getElementById('btnInstalarAgora')?.addEventListener('click', async () => {
          const evento = this.eventoInstalacao
          if (!evento) return
          this.eventoInstalacao = null
          this.fecharPainel()
          evento.prompt()
          try {
            const { outcome } = await evento.userChoice
            if (outcome === 'accepted') this.ocultar()
          } catch (_) { /* usuário dispensou */ }
          this.renderizarConteudo()
        })
        return
      }

      alvo.innerHTML = `
        <p class="menu-instalacao-texto">O menu de instalação nativo ainda não foi oferecido pelo navegador. Para instalar:</p>
        <ol class="menu-instalacao-passos">
          <li>No Chrome (Android/desktop), toque em <strong>&hellip;</strong> e escolha <strong>&ldquo;Instalar app&rdquo;</strong></li>
          <li>No iPhone/iPad, use o <strong>Safari</strong> e o botão de Compartilhar</li>
        </ol>
      `
    }
  }

  // Capturar o prompt nativo de instalação (Chromium / Android / desktop)
  window.addEventListener('beforeinstallprompt', (evento) => {
    evento.preventDefault()
    PWA.eventoInstalacao = evento
    if (!PWA.estaStandalone() && !PWA.jaInstalado) {
      const raiz = document.getElementById('menuInstalacao')
      if (raiz && !raiz.hidden) PWA.renderizarConteudo()
    }
  })

  // App já instalado → ocultar o menu
  window.addEventListener('appinstalled', () => {
    PWA.jaInstalado = true
    PWA.eventoInstalacao = null
    PWA.ocultar()
  })

  window.PWA = PWA
})()
