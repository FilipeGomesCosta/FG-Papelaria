# FG Papelaria

Site vitrine + área do lojista da FG Papelaria. Frontend em `Main.dc.html`
(mockup exportado da ferramenta de design) servido por um backend
**Node.js + Express** com banco **MySQL**.

## Requisitos

- Node.js 20+
- MySQL 8+

## Como rodar

```powershell
npm install
Copy-Item .env.example .env
```

Edite o `.env`: preencha `DB_ADMIN_PASSWORD` (senha do `root` do MySQL, usada
só na instalação), `DB_PASSWORD` (senha forte para o usuário `fg_app`, que o
setup cria), `SITE_URL` e gere um `JWT_SECRET` (mínimo 32 caracteres). O
servidor não sobe se faltar algum segredo.

### Acesso à área do lojista

Há **um único acesso**: `ADMIN_EMAIL` + `ADMIN_SENHA_HASH` no `.env`. A senha
nunca é guardada em texto puro, só o hash bcrypt. Para trocar a senha:

```powershell
npm run senha:hash -- "nova-senha"
```

Cole a linha gerada no `.env` e reinicie o servidor (as sessões abertas são
encerradas).

```powershell
npm run db:setup
```

```powershell
npm run dev
```

Abra http://localhost:3000. A área do lojista fica no rodapé.

`npm run db:setup` cria o banco, as tabelas, as categorias, o horário de
funcionamento e 12 produtos de exemplo (só se a tabela estiver vazia). Pode
ser rodado de novo sem perder dados.

No painel, preencha **Dados da loja** (razão social, CNPJ e, se tiver os
números reais, nota e total de avaliações do Google). A nota só aparece no
site quando preenchida.

## Estrutura

```
database/schema.sql      Esquema MySQL + dados iniciais
scripts/db-setup.js      Cria/atualiza o banco
scripts/senha-hash.js    Gera o hash da senha do lojista
server/
  index.js               Sobe o servidor
  app.js                 Express: API, arquivos estáticos e tratamento de erros
  config.js              Lê o .env
  db.js                  Pool mysql2
  upload.js              Upload de fotos (multer + checagem de assinatura)
  site.js                Página principal com metadados, privacidade, termos,
                         404, robots.txt, sitemap.xml, llms.txt
  middleware/auth.js     Sessão JWT em cookie httpOnly
  routes/publico.js      Rotas públicas
  routes/auth.js         Login / logout / sessão / troca de senha
  routes/admin.js        CRUD de produtos e dados da loja
paginas/                 Privacidade, termos e 404 (modelos HTML)
uploads/                 Fotos dos produtos (não versionado)
test/api.test.js         Testes de integração
```

## Banco de dados

| Tabela          | Conteúdo |
|-----------------|----------|
| `categorias`    | Nome, slug, rótulo curto e cores do card |
| `produtos`      | Nome, descrição, categoria, foto; `excluido_em` para exclusão lógica |
| `horarios`      | Abertura/fechamento por dia da semana, em minutos (NULL = fechado) |
| `configuracoes` | Chave/valor: `whatsapp`, `instagram`, `razao_social`, `cnpj`, `google_nota`, `google_avaliacoes` |

## API

Todas as respostas são JSON. Erros vêm como `{ "erro": "mensagem" }`.

### Pública

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/saude` | Verifica servidor e banco |
| GET | `/api/loja` | WhatsApp, Instagram e horários |
| GET | `/api/categorias` | Categorias com total de produtos |
| GET | `/api/produtos?categoria=slug&busca=texto` | Produtos da vitrine |
| GET | `/api/produtos/:id` | Um produto |

### Autenticação

| Método | Rota | Corpo |
|---|---|---|
| POST | `/api/auth/login` | `{ email, senha }` → cookie `fg_sessao` (httpOnly) |
| POST | `/api/auth/logout` | — |
| GET | `/api/auth/me` | — (`{ usuario: null }` sem sessão) |

O login é limitado a **5 tentativas por minuto** por IP.

### Lojista (exige login)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/admin/produtos?excluidos=1` | Lista (ou a lixeira) |
| POST | `/api/admin/produtos` | `multipart/form-data`: `nome`, `categoria` (nome ou slug) ou `categoriaId`, `descricao`, `foto` |
| PUT | `/api/admin/produtos/:id` | Mesmos campos; `removerFoto=1` tira a foto |
| DELETE | `/api/admin/produtos/:id` | Exclusão lógica (tira da vitrine) |
| POST | `/api/admin/produtos/:id/restaurar` | Desfaz a exclusão |
| DELETE | `/api/admin/produtos/:id/definitivo` | Apaga de vez (só itens já excluídos) |
| PUT | `/api/admin/loja` | `{ whatsapp?, instagram?, razaoSocial?, cnpj?, googleNota?, googleAvaliacoes?, horarios?: [{ dia, abre, fecha }] }` |

Fotos: JPG, PNG, WEBP ou GIF, até `UPLOAD_MAX_MB` (8 MB). O servidor converte
para WEBP com no máximo 1200px e remove os metadados (inclusive GPS).

## Segurança

- **Segredos só no servidor:** `JWT_SECRET`, hash da senha e senhas do banco
  ficam no `.env` (fora do git). Nada disso chega ao navegador.
- **Regras de acesso no banco:** o app usa o usuário `fg_app`, sem permissão de
  estrutura (CREATE/ALTER/DROP/GRANT) nem acesso a outros bancos:

  | Tabela          | Permissões do `fg_app` |
  |-----------------|------------------------|
  | `categorias`    | SELECT |
  | `produtos`      | SELECT, INSERT, UPDATE, DELETE |
  | `horarios`      | SELECT, INSERT, UPDATE |
  | `configuracoes` | SELECT, INSERT, UPDATE |

- **Rotas:** todas as rotas `/api/admin/*` exigem a sessão do lojista
  (verificada em cada requisição; um teste percorre todas). Pedidos que alteram
  dados vindos de outro site são recusados (403), além do cookie `SameSite=Strict`.
- **Uploads:** tipo real conferido pelos bytes do arquivo e pela decodificação
  (JPG, PNG, WEBP, GIF; SVG e arquivos disfarçados são recusados), até
  `UPLOAD_MAX_MB` e 8000×8000 px.
- **Banco remoto:** conexão TLS com certificado verificado (`DB_SSL_CA`
  opcional).

## SEO e legal

- `/privacidade` e `/termos` (LGPD, Marco Civil, CDC), com razão social e CNPJ
  preenchidos a partir de **Dados da loja**. Revise os textos com a contabilidade
  ou um advogado antes de publicar.
- Aviso de cookies: o site não usa cookies de rastreamento; o único cookie é o
  de sessão do lojista.
- `<title>`, meta description, canonical, Open Graph (`assets/og-image.jpg`),
  favicon, dados estruturados (schema.org `Store`), `robots.txt`,
  `sitemap.xml`, `llms.txt` e página 404 própria.
- Google Search Console: coloque o código de verificação em
  `GOOGLE_SITE_VERIFICATION` e envie `SITE_URL/sitemap.xml`.
- Cabeçalhos de segurança (CSP, X-Frame-Options, Permissions-Policy), gzip e,
  em produção, HTTPS obrigatório + HSTS.

## Testes

Use um banco separado: os testes criam e apagam dados.

```powershell
$env:DB_NAME="fg_papelaria_teste"; npm run db:setup; npm test
```

## Hospedar no Railway (pelo navegador)

1. Crie uma conta em https://railway.com usando **Login com GitHub**.
2. **New Project → Deploy from GitHub repo →** escolha `FG-Papelaria`.
   A primeira tentativa vai falhar por falta de variáveis; é normal.
3. No projeto: **+ Create → Database → MySQL**. Deixe o serviço com o nome
   **MySQL** (as variáveis abaixo usam esse nome).
4. No seu PC, rode `npm run railway:variaveis`. No serviço do site, abra
   **Variables → Raw Editor**, cole o bloco gerado e salve.
5. No serviço do site, em **Settings**:
   - **Pre-deploy Command:** `npm run db:setup`
   - **Healthcheck Path:** `/api/saude`
   - **Networking → Generate Domain** (gera `algo.up.railway.app`)
6. Clique com o botão direito no serviço do site → **Attach Volume** → mount
   path `/data`. As fotos dos produtos ficam nele; sem o volume, elas somem a
   cada atualização.
7. **Deploy**. Quando ficar verde, abra o domínio gerado.

Depois:
- **Domínio próprio:** Settings → Networking → Custom Domain, e crie no
  Registro.br o registro CNAME que o Railway mostrar. Depois adicione a
  variável `SITE_URL=https://seudominio.com.br`.
- **Atualizar o site:** basta enviar para a `main` no GitHub; o Railway
  publica sozinho.
- **Backup:** o serviço MySQL do Railway tem a aba Backups. As fotos ficam no
  volume.

O app reconhece o Railway sozinho: usa o domínio público gerado, grava as fotos
no volume (`RAILWAY_VOLUME_MOUNT_PATH`) e conecta ao MySQL pela rede privada
(`*.railway.internal`, criptografada). O usuário `fg_app` continua só com as
permissões mínimas.

## Produção

- `NODE_ENV=production` (o cookie de sessão passa a exigir HTTPS e o
  `JWT_SECRET` vira obrigatório).
- Rode atrás de um proxy com HTTPS (Nginx, Caddy etc.).
- Faça backup do banco **e** da pasta `uploads/`.
