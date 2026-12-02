# HAWK Desktop (Electron)

Camada desktop do sistema **HAWK — Monitoramento e Gestão de Ativos**, construída com **Electron** reaproveitando as telas do pacote `../web` (Next.js) e iniciando automaticamente a API local `../back` (NestJS + Prisma) quando ela ainda não estiver rodando.

## Arquitetura

- **`src/main.js`**: Processo principal do Electron, registro do protocolo seguro `app://hawk` (compatível com o CORS já configurado em `back/src/main.ts`), menu/atalhos nativos, bandeja do sistema (`Tray`) e interceptação de links externos (`mailto:`).
- **`src/backend-runner.js`**: Gerenciador da API local (`http://localhost:3001`). Verifica se o backend já está ativo; caso não esteja, carrega o `.env` da raiz do projeto (com fallback para `back/.env` e `%APPDATA%/HAWK/.env` no executável instalado), inicia o NestJS em segundo plano sem abrir terminal extra e finaliza o processo ao sair do aplicativo.
- **`src/preload.js`**: Ponte segura (`window.hawkDesktop`) com `contextIsolation: true` e sincronização automática do tema claro/escuro do HAWK com a moldura nativa do Windows.
- **`src/splash.html`**: Tela nativa de inicialização e diagnóstico (exibe status de boot e instruções claras caso o `.env` na raiz ainda não esteja configurado).
- **`scripts/build-assets.mjs`**: Compila o `back` (`nest build`) e gera o export estático do `web` (`NEXT_OUTPUT_MODE=export`) copiando os arquivos para `desktop/renderer/`.

## Pré-requisitos

1. Manter o arquivo `.env` na raiz do projeto com `DATABASE_URL` e `JWT_SECRET`.
2. Instalar dependências na raiz do repositório:
   ```bash
   npm run install:all
   ```

## Como executar

### 1. Modo Desenvolvimento (com Hot Reload)
Na raiz do projeto:
```bash
npm run dev:desktop
```
Sobe `back`, `web` e abre a janela do Electron automaticamente assim que os serviços responderem.

### 2. Modo Produção Local (protocolo `app://hawk` + `back` iniciado pelo Electron)
Na raiz do projeto:
```bash
npm run build:desktop
npm run start:desktop
```

### 3. Gerar Instalador / Executável Windows (`.exe`)
Na raiz do projeto:
```bash
npm run dist:desktop
```
Os executáveis (instalador NSIS e versão portátil) serão gerados em `desktop/release/`.
