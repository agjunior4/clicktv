# Click TV para computador (macOS / Windows)

App Electron com a mesma identidade do Click TV Android (lime #E5FA00 / preto #090909).

- Login Xtream Codes (servidor, usuário, senha ou link M3U)
- Início com destaque, Continuar assistindo, lançamentos, séries, Minha Lista
- Ao vivo com prévia, favoritos, recentes e programação; Guia de TV em grade (6 h)
- Filmes e séries com categorias, filtro, ordenação, detalhes, temporadas
- Player: MPEG-TS (mpegts.js) com reserva em HLS (hls.js); filmes no player nativo
- Menu do player: áudio, legendas, tamanho da legenda, formato da tela (Original,
  Preencher, Esticar, 16:9, 4:3), qualidade (HLS) e velocidade

## Comandos

    npm install            # instala e copia hls.js / mpegts.js para src/vendor
    npm start              # roda o app
    npm run dist:mac       # gera dist/ClickTV-<versão>-mac-arm64.zip e -x64.zip
    xvfb-run -a node test/run-tests.js   # testes de ponta a ponta (servidor fake)

Servidor de demonstração: `node test/fake-server.js 8090` (usuário demo / senha demo).

## Assinatura no Mac

Gerado no Linux, o app sai sem assinatura de pacote. Em um Mac, para assinar ad-hoc:

    codesign --force --deep -s - "dist/mac-arm64/Click TV.app"

Para abrir sem nenhum aviso é preciso a conta Apple Developer (US$ 99/ano),
assinatura "Developer ID" e notarização (`electron-builder --mac` num Mac com o certificado).

## Versão TV LG (webOS)

Usa o mesmo código de `src/` (a TV liga a navegação por controle remoto: `src/js/tv-nav.js`).
Arquivos só da TV em `webos/` (camada da plataforma, recursos para navegadores antigos e o serviço
que faz os pedidos à API com a identificação do app Android).

    node scripts/build-webos.js            # gera entrega/ClickTV-<versão>-LG-webOS.ipk
    node scripts/build-webos.js --no-ipk   # só a pasta dist-webos/app
    node test/run-webos-tests.js           # testes só com teclas do controle (1280x720)
