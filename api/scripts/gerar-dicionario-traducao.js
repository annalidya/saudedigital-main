const fs = require('fs')
const path = require('path')

const { extrairTextos, traduzirTextos } = require('../src/servicos/traducao')

async function gerarDicionario(destino, nomeVariavel) {
  console.log(`Traduzindo para ${destino === 'es' ? 'espanhol' : 'inglês'} com a lib tradutor/node-google-translate...`)

  const textos = extrairTextos()
  const traducoes = await traduzirTextos(textos, 'pt', destino)

  const mapa = {}

  textos.forEach((texto, indice) => {
    const traduzido = traducoes[indice]

    if (traduzido && traduzido !== texto) {
      mapa[texto] = traduzido
    }
  })

  console.log(`Dicionário ${destino.toUpperCase()} com ${Object.keys(mapa).length} traduções.`)
  return { mapa, nomeVariavel }
}

async function gerar() {
  const textos = extrairTextos()
  console.log(`Extraídos ${textos.length} textos de interface.`)

  const es = await gerarDicionario('es', 'I18N_DICIONARIO_ES')
  const en = await gerarDicionario('en', 'I18N_DICIONARIO_EN')

  const destino = path.resolve(__dirname, '../../frontend/js/i18n-dicionario.js')

  const conteudo = [
    '// Arquivo gerado automaticamente por api/scripts/gerar-dicionario-traducao.js',
    '// Traduções produzidas pela lib tradutor/node-google-translate (pt -> es / pt -> en).',
    `window.I18N_DICIONARIO_ES = ${JSON.stringify(es.mapa, null, 2)}`,
    `window.I18N_DICIONARIO_EN = ${JSON.stringify(en.mapa, null, 2)}`,
    ''
  ].join('\n')

  fs.writeFileSync(destino, conteudo, 'utf8')

  console.log(`Dicionários salvos em ${destino}`)
}

gerar().catch((erro) => {
  console.error('Falha ao gerar o dicionário:', erro)
  process.exit(1)
})
