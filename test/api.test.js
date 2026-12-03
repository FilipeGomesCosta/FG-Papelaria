// Testes de integração da API. Precisam de um MySQL acessível com o banco já criado:
//   DB_NAME=fg_papelaria_teste npm run db:setup && DB_NAME=fg_papelaria_teste npm test
// ATENÇÃO: os testes criam e apagam dados; não rode contra o banco de produção.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

const EMAIL = 'teste-api@exemplo.test';
const SENHA = 'senha-de-teste-123';
// O login único vem do ambiente; os testes usam uma credencial própria.
process.env.ADMIN_EMAIL = EMAIL;
process.env.ADMIN_SENHA_HASH = bcrypt.hashSync(SENHA, 4);
process.env.SITE_URL = 'https://fg.exemplo.test';
process.env.UPLOAD_MAX_MB = '1';
const { criarApp } = await import('../server/app.js');
const { pool, query } = await import('../server/db.js');
// PNG 1x1 válido
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let servidor, base, cookie = '';

async function req(caminho, { method = 'GET', json, body, autenticado = true, cookie: cookieExtra, origin } = {}) {
  const headers = {};
  if (origin) headers.origin = origin;
  if (autenticado && cookie) headers.cookie = cookie;
  if (cookieExtra) headers.cookie = cookieExtra;
  if (json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(base + caminho, { method, headers, body });
  const texto = await r.text();
  let dado = null;
  try { dado = texto ? JSON.parse(texto) : null; } catch { dado = texto; }
  return { status: r.status, dado, headers: r.headers };
}

function formulario(campos, foto) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  if (foto) fd.append('foto', new Blob([foto.dados], { type: foto.tipo }), foto.nome);
  return fd;
}

before(async () => {
  assert.ok(!/^fg_papelaria$/.test(process.env.DB_NAME || 'fg_papelaria'), 'Use um DB_NAME de teste (ex.: fg_papelaria_teste).');
  servidor = criarApp().listen(0);
  await new Promise((ok) => servidor.once('listening', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await query("DELETE FROM produtos WHERE nome LIKE 'TESTE %'");
  servidor.close();
  await pool.end();
});

test('rotas públicas: saúde, loja, categorias e produtos', async () => {
  assert.equal((await req('/api/saude')).status, 200);

  const loja = await req('/api/loja');
  assert.equal(loja.status, 200);
  assert.match(loja.dado.whatsapp, /^\d+$/);
  assert.equal(loja.dado.horarios.length, 7);

  const cats = await req('/api/categorias');
  assert.equal(cats.status, 200);
  assert.ok(cats.dado.some((c) => c.nome === 'Papelaria' && c.slug === 'papelaria'));

  const prods = await req('/api/produtos?categoria=papelaria');
  assert.equal(prods.status, 200);
  assert.ok(prods.dado.every((p) => p.categoria.slug === 'papelaria'));

  assert.equal((await req('/api/produtos/999999')).status, 404);
  assert.equal((await req('/api/nao-existe')).status, 404);
});

test('admin exige login', async () => {
  assert.equal((await req('/api/admin/produtos', { autenticado: false })).status, 401);
  const me = await req('/api/auth/me', { autenticado: false });
  assert.equal(me.status, 200);
  assert.equal(me.dado.usuario, null);
  assert.equal((await req('/api/auth/me', { autenticado: false, cookie: 'fg_sessao=forjado' })).dado.usuario, null);
});

test('login: senha errada é recusada, certa cria sessão', async () => {
  const errado = await req('/api/auth/login', { method: 'POST', json: { email: EMAIL, senha: 'errada' }, autenticado: false });
  assert.equal(errado.status, 401);
  assert.equal(errado.dado.erro, 'E-mail ou senha incorretos.');

  const outroEmail = await req('/api/auth/login', { method: 'POST', json: { email: 'outro@exemplo.test', senha: SENHA }, autenticado: false });
  assert.equal(outroEmail.status, 401);

  const vazio = await req('/api/auth/login', { method: 'POST', json: {}, autenticado: false });
  assert.equal(vazio.status, 400);

  const ok = await req('/api/auth/login', { method: 'POST', json: { email: EMAIL.toUpperCase(), senha: SENHA }, autenticado: false });
  assert.equal(ok.status, 200);
  const setCookie = ok.headers.get('set-cookie');
  assert.match(setCookie, /fg_sessao=.+HttpOnly/i);
  cookie = setCookie.split(';')[0];

  const me = await req('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.dado.usuario.email, EMAIL);
});

test('CRUD de produto com foto, exclusão e restauração', async () => {
  // validação
  const semNome = await req('/api/admin/produtos', { method: 'POST', body: formulario({ nome: ' ', categoria: 'Papelaria' }) });
  assert.equal(semNome.status, 400);
  const catRuim = await req('/api/admin/produtos', { method: 'POST', body: formulario({ nome: 'TESTE x', categoria: 'Nada' }) });
  assert.equal(catRuim.status, 400);
  const falsaImagem = await req('/api/admin/produtos', {
    method: 'POST', body: formulario({ nome: 'TESTE falso', categoria: 'Papelaria' }, { dados: Buffer.from('não sou png'), tipo: 'image/png', nome: 'x.png' })
  });
  assert.equal(falsaImagem.status, 400);

  // criar com foto
  const criado = await req('/api/admin/produtos', {
    method: 'POST', body: formulario({ nome: 'TESTE Caneta azul', categoria: 'Papelaria', descricao: 'Ponta fina.' }, { dados: PNG, tipo: 'image/png', nome: 'c.png' })
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.dado));
  const id = criado.dado.id;
  assert.equal(criado.dado.categoria.nome, 'Papelaria');
  assert.match(criado.dado.foto, /^\/uploads\/.+\.webp$/, 'foto convertida para webp');
  const foto = await fetch(base + criado.dado.foto);
  assert.equal(foto.status, 200);

  // aparece na vitrine
  assert.ok((await req('/api/produtos')).dado.some((p) => p.id === id));

  // editar: troca categoria e remove a foto
  const editado = await req(`/api/admin/produtos/${id}`, {
    method: 'PUT', body: formulario({ nome: 'TESTE Caneta preta', categoria: 'Material de expediente', descricao: '', removerFoto: '1' })
  });
  assert.equal(editado.status, 200);
  assert.equal(editado.dado.nome, 'TESTE Caneta preta');
  assert.equal(editado.dado.categoria.slug, 'material-de-expediente');
  assert.equal(editado.dado.foto, '');
  assert.equal((await fetch(base + criado.dado.foto)).status, 404, 'foto antiga deve ser apagada');

  // excluir (lógico) e desfazer
  assert.equal((await req(`/api/admin/produtos/${id}`, { method: 'DELETE' })).status, 204);
  assert.ok(!(await req('/api/produtos')).dado.some((p) => p.id === id));
  assert.ok((await req('/api/admin/produtos?excluidos=1')).dado.some((p) => p.id === id));
  const restaurado = await req(`/api/admin/produtos/${id}/restaurar`, { method: 'POST' });
  assert.equal(restaurado.status, 200);
  assert.ok((await req('/api/produtos')).dado.some((p) => p.id === id));

  // definitivo só depois de excluir
  assert.equal((await req(`/api/admin/produtos/${id}/definitivo`, { method: 'DELETE' })).status, 400);
  await req(`/api/admin/produtos/${id}`, { method: 'DELETE' });
  assert.equal((await req(`/api/admin/produtos/${id}/definitivo`, { method: 'DELETE' })).status, 204);
  assert.equal((await req(`/api/admin/produtos/${id}/restaurar`, { method: 'POST' })).status, 404);
});

test('dados da loja: whatsapp e horários', async () => {
  const antes = (await req('/api/loja')).dado;
  const ruim = await req('/api/admin/loja', { method: 'PUT', json: { horarios: [{ dia: 1, abre: 600, fecha: 500 }] } });
  assert.equal(ruim.status, 400);

  const ok = await req('/api/admin/loja', { method: 'PUT', json: { whatsapp: '+55 (92) 99999-0000', horarios: [{ dia: 0, abre: 480, fecha: 720 }] } });
  assert.equal(ok.status, 200);
  assert.equal(ok.dado.whatsapp, '5592999990000');
  assert.deepEqual(ok.dado.horarios.find((h) => h.dia === 0), { dia: 0, abre: 480, fecha: 720 });

  // restaura
  const dom = antes.horarios.find((h) => h.dia === 0);
  await req('/api/admin/loja', { method: 'PUT', json: { whatsapp: antes.whatsapp, horarios: [dom] } });
});

test('logout encerra a sessão no navegador', async () => {
  const r = await req('/api/auth/logout', { method: 'POST' });
  assert.equal(r.status, 204);
  assert.match(r.headers.get('set-cookie'), /fg_sessao=;/);
});

test('SEO e páginas: metadados, robots, sitemap, llms.txt, legais e 404', async () => {
  const home = await req('/', { autenticado: false });
  assert.equal(home.status, 200);
  assert.match(home.dado, /<meta name="viewport"/);
  assert.match(home.dado, /<link rel="canonical" href="https:\/\/fg\.exemplo\.test\/">/);
  assert.match(home.dado, /og:image" content="https:\/\/fg\.exemplo\.test\/assets\/og-image\.jpg"/);
  assert.ok(!home.dado.includes('%%'), 'nenhum marcador sem preencher');
  const ld = JSON.parse(home.dado.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(ld['@type'], 'Store');
  assert.ok(ld.openingHoursSpecification.length >= 6);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);

  const robots = await req('/robots.txt', { autenticado: false });
  assert.match(robots.dado, /Sitemap: https:\/\/fg\.exemplo\.test\/sitemap\.xml/);
  assert.match(robots.dado, /Disallow: \/api\//);

  const sitemap = await req('/sitemap.xml', { autenticado: false });
  assert.match(sitemap.headers.get('content-type'), /xml/);
  assert.match(sitemap.dado, /<loc>https:\/\/fg\.exemplo\.test\/privacidade<\/loc>/);

  const llms = await req('/llms.txt', { autenticado: false });
  assert.match(llms.dado, /^# FG Papelaria/);
  assert.match(llms.dado, /## Produtos na vitrine/);

  for (const pag of ['/privacidade', '/termos']) {
    const r = await req(pag, { autenticado: false });
    assert.equal(r.status, 200);
    assert.ok(!r.dado.includes('%%'));
  }
  const nf = await req('/nao-existe', { autenticado: false });
  assert.equal(nf.status, 404);
  assert.match(nf.dado, /Página não encontrada/);
  assert.equal((await req('/uploads/nao-existe.webp', { autenticado: false })).status, 404);
});

test('dados da empresa: CNPJ validado e nota do Google só com os dois campos', async () => {
  const login = await req('/api/auth/login', { method: 'POST', json: { email: EMAIL, senha: SENHA }, autenticado: false });
  cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await req('/api/admin/loja', { method: 'PUT', json: { cnpj: '11.222.333/0001-82' } })).status, 400);
  assert.equal((await req('/api/admin/loja', { method: 'PUT', json: { googleNota: '4,5', googleAvaliacoes: '' } })).status, 400);
  assert.equal((await req('/api/admin/loja', { method: 'PUT', json: { googleNota: '7', googleAvaliacoes: '3' } })).status, 400);
  const ok = await req('/api/admin/loja', { method: 'PUT', json: { razaoSocial: 'Empresa Teste LTDA', cnpj: '11222333000181', googleNota: '4.5', googleAvaliacoes: '40' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.dado.cnpj, '11.222.333/0001-81');
  assert.equal(ok.dado.googleNota, '4,5');
  const priv = await req('/privacidade', { autenticado: false });
  assert.match(priv.dado, /Empresa Teste LTDA, CNPJ 11\.222\.333\/0001-81/);
  await req('/api/admin/loja', { method: 'PUT', json: { razaoSocial: '', cnpj: '', googleNota: '', googleAvaliacoes: '' } });
});

test('toda rota do painel exige login (sem exceção)', async () => {
  const { rotasAdmin } = await import('../server/routes/admin.js');
  const rotas = rotasAdmin.stack.filter((l) => l.route).flatMap((l) =>
    Object.keys(l.route.methods).map((m) => [m.toUpperCase(), l.route.path.replace(':id', '1')]));
  assert.ok(rotas.length >= 7, 'rotas encontradas: ' + rotas.length);
  for (const [method, caminho] of rotas) {
    const r = await req('/api/admin' + caminho, { method, autenticado: false });
    assert.equal(r.status, 401, `${method} ${caminho} deveria exigir login`);
    const forjado = await req('/api/admin' + caminho, { method, autenticado: false, cookie: 'fg_sessao=eyJhbGciOiJub25lIn0.eyJzdWIiOiJhZG1pbiJ9.' });
    assert.equal(forjado.status, 401, `${method} ${caminho} aceitou token forjado`);
  }
});

test('alterações vindas de outro site são bloqueadas', async () => {
  const r = await req('/api/admin/loja', { method: 'PUT', json: { whatsapp: '5592000000000' }, origin: 'https://site-malicioso.test' });
  assert.equal(r.status, 403);
});

test('upload: tipo real do arquivo e tamanho', async () => {
  // usa a sessão do teste anterior (o limite de login é de 5 por minuto)
  const enviar = (dados, tipo, nome) => req('/api/admin/produtos', {
    method: 'POST', body: formulario({ nome: 'TESTE upload', categoria: 'Papelaria' }, { dados, tipo, nome })
  });
  // assinatura de PNG seguida de lixo
  const pngFalso = Buffer.concat([PNG.subarray(0, 16), Buffer.alloc(200, 7)]);
  assert.equal((await enviar(pngFalso, 'image/png', 'a.png')).status, 400);
  // script disfarçado de .jpg
  assert.equal((await enviar(Buffer.from('<script>alert(1)</script>'.repeat(5)), 'image/jpeg', 'a.jpg')).status, 400);
  // SVG (pode conter script) não é aceito
  assert.equal((await enviar(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml', 'a.svg')).status, 400);
  // acima do limite (1 MB neste teste)
  const grande = await enviar(Buffer.concat([PNG, Buffer.alloc(1.2 * 1024 * 1024)]), 'image/png', 'g.png');
  assert.equal(grande.status, 400);
  assert.match(grande.dado.erro, /muito grande/);
  // imagem real com extensão/tipo trocados é aceita pelo conteúdo e salva como webp
  const ok = await enviar(PNG, 'image/jpeg', 'na-verdade-png.jpg');
  assert.equal(ok.status, 201);
  assert.match(ok.dado.foto, /\.webp$/);
});

test('login: no máximo 5 tentativas por minuto', async () => {
  const respostas = [];
  for (let i = 0; i < 7; i++)
    respostas.push((await req('/api/auth/login', { method: 'POST', json: { email: EMAIL, senha: 'errada-' + i }, autenticado: false })).status);
  assert.ok(respostas.filter((s) => s !== 429).length <= 5, respostas.join(','));
  assert.equal(respostas.at(-1), 429);
  // mesmo com a senha certa, fica bloqueado até passar o minuto
  assert.equal((await req('/api/auth/login', { method: 'POST', json: { email: EMAIL, senha: SENHA }, autenticado: false })).status, 429);
});
