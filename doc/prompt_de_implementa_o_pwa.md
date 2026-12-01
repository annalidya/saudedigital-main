# Tarefa: Transformação da Aplicação Web Node.js em Progressive Web App (PWA)

Atue como um Engenheiro e Arquiteto Sênior de Aplicações Web especializado em PWA. Sua missão é transformar esta aplicação Node.js existente em um Progressive Web App completo, funcional, instalável e testado.

## 1. Requisitos Arquiteturais e Funcionais

1. **Manifesto Web (`manifest.json`):**
   - Crie o arquivo `manifest.json` na pasta de arquivos estáticos públicos (ex: `public/manifest.json`).
   - Configure `name`, `short_name`, `start_url` (`/`), `display` (`standalone`), `background_color`, `theme_color` e o array `icons` (192x192 e 512x512).
   - Se os ícones não existirem na pasta pública, gere ícones placeholders válidos em PNG nas dimensões exigidas para garantir que os critérios de instalabilidade do navegador sejam atendidos.
   - Vincule o manifesto e adicione as meta tags necessárias para suporte a iOS (`apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-touch-icon`) no `<head>` do template principal (HTML/EJS/Handlebars/etc.).

2. **Service Worker (`sw.js`):**
   - Crie o arquivo `sw.js` na raiz da pasta pública para que seu escopo cubra toda a aplicação (`/`).
   - Implemente estratégias de cache inteligentes:
     - **Cache First** para assets estáticos (CSS, JS, imagens, fontes).
     - **Network First** (com fallback para cache ou página offline) para rotas dinâmicas e HTML.
   - Adicione o script de registro do Service Worker no frontend da aplicação.
   - Garanta no servidor Node.js (Express ou similar) que o arquivo `sw.js` seja servido com o header `Cache-Control: no-cache` para evitar problemas de atualização.

3. **Interface de Instalação na Home (Menu Suspenso Android & iOS):**
   - Na página inicial (`Home`), adicione um botão com um **menu suspenso (dropdown)** discreto e responsivo (ex: "📱 Instalar App").
   - O menu deve informar explicitamente que o aplicativo está **"Disponível para Android e iOS"**.
   - **Comportamento no Android / Desktop (Chromium):** Intercepte o evento `beforeinstallprompt`. Dentro do menu suspenso, exiba um botão de ação ("Instalar Agora") que dispara o prompt nativo de instalação.
   - **Comportamento no iOS (Safari):** Como o iOS não suporta `beforeinstallprompt`, detecte o User-Agent de dispositivos Apple (`iPhone`, `iPad`, `iPod`) e exiba dentro do menu suspenso instruções visuais claras de como instalar ("Toque no ícone de Compartilhar e selecione 'Adicionar à Tela de Início'").
   - **Modo Standalone:** Se o usuário já estiver acessando o app instalado (`display-mode: standalone`), oculte automaticamente o menu suspenso de instalação.

## 2. Etapas de Execução, Testes e Entrega

1. **Análise:** Inspecione a estrutura de pastas atual do projeto Node.js para identificar onde ficam os arquivos públicos estáticos e o arquivo/template da página inicial.
2. **Implementação:** Crie e modifique os arquivos necessários seguindo as boas práticas de código limpo e arquitetura escalável.
3. **Execução e Testes:**
   - Inicie o servidor Node.js em ambiente de desenvolvimento/teste.
   - Verifique via linha de comando (`curl`) ou headless browser (se disponível) se `/manifest.json` e `/sw.js` estão acessíveis com status `200 OK` e os `Content-Type` corretos.
   - Valide se não há erros de sintaxe ou console no carregamento da Home.
4. **Relatório Final:**
   - Após concluir os testes e confirmar que o servidor está rodando sem erros, apresente um resumo das alterações feitas.
   - Forneça o **link de acesso local/rede (ex: `http://localhost:PORTA`)** ativo para que eu possa testar a instalação imediatamente no navegador.