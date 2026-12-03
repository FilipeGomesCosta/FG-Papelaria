// Páginas e arquivos para buscadores: HTML principal com metadados, páginas legais,
// 404, robots.txt, sitemap.xml e llms.txt.
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { config } from './config.js';
import { query } from './db.js';
import { carregarLoja, carregarCategorias } from './routes/publico.js';

export const rotasSite = Router();

const ENDERECO = {
  rua: 'R. Cariré, 416',
  bairro: 'Novo Aleixo',
  cidade: 'Manaus',
  uf: 'AM',
  cep: '69098-000'
};
const DIAS_SCHEMA = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DIAS_PT = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ATUALIZADO_EM = '3 de dezembro de 2026';

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const fmtHora = (m) => Math.floor(m / 60) + 'h' + (m % 60 ? String(m % 60).padStart(2, '0') : '');
const fmtFone = (n) => (n.length >= 12 ? `(${n.slice(2, 4)}) ${n.slice(4, n.length - 4)}-${n.slice(-4)}` : n);

const cacheArquivos = new Map();
async function lerArquivo(rel) {
  if (config.producao && cacheArquivos.has(rel)) return cacheArquivos.get(rel);
  const txt = await fs.readFile(path.join(config.raiz, rel), 'utf8');
  cacheArquivos.set(rel, txt);
  return txt;
}

/** Troca %%CHAVE%% pelos valores. Valores já devem vir escapados quando forem HTML. */
const preencher = (tpl, vals) => tpl.replace(/%%([A-Z_]+)%%/g, (_m, k) => (k in vals ? vals[k] : ''));

async function dadosEmpresa() {
  const loja = await carregarLoja();
  const nome = loja.razaoSocial || 'FG Papelaria';
  const idEmpresa = loja.razaoSocial
    ? `${escHtml(loja.razaoSocial)}${loja.cnpj ? ', CNPJ ' + escHtml(loja.cnpj) : ''}`
    : `FG Papelaria${loja.cnpj ? ', CNPJ ' + escHtml(loja.cnpj) : ''}`;
  return {
    loja,
    vals: {
      SITE_URL: escHtml(config.siteUrl),
      EMPRESA: idEmpresa,
      NOME_EMPRESA: escHtml(nome),
      ENDERECO: escHtml(`${ENDERECO.rua} – ${ENDERECO.bairro}, ${ENDERECO.cidade} – ${ENDERECO.uf}, ${ENDERECO.cep}`),
      WHATSAPP_URL: escHtml('https://wa.me/' + loja.whatsapp),
      WHATSAPP: escHtml(fmtFone(loja.whatsapp)),
      INSTAGRAM: escHtml(loja.instagram),
      ATUALIZADO_EM
    }
  };
}

function jsonLd(loja) {
  const dados = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: 'FG Papelaria',
    ...(loja.razaoSocial ? { legalName: loja.razaoSocial } : {}),
    ...(loja.cnpj ? { taxID: loja.cnpj } : {}),
    url: config.siteUrl + '/',
    image: config.siteUrl + '/assets/og-image.jpg',
    logo: config.siteUrl + '/assets/apple-touch-icon.png',
    description: 'Papelaria, informática, brinquedos, material de expediente, descartáveis, xerox, impressão, plastificação e encadernação no Novo Aleixo, Manaus.',
    telephone: '+' + loja.whatsapp,
    address: {
      '@type': 'PostalAddress',
      streetAddress: ENDERECO.rua,
      addressLocality: ENDERECO.cidade,
      addressRegion: ENDERECO.uf,
      postalCode: ENDERECO.cep,
      addressCountry: 'BR'
    },
    openingHoursSpecification: loja.horarios
      .filter((h) => h.abre !== null)
      .map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: DIAS_SCHEMA[h.dia], opens: hhmm(h.abre), closes: hhmm(h.fecha) })),
    paymentAccepted: 'Cartão de crédito, cartão de débito, pagamento por aproximação',
    sameAs: loja.instagram ? ['https://www.instagram.com/' + loja.instagram + '/'] : []
  };
  // Impede que um "</script>" dentro dos dados feche a tag.
  return JSON.stringify(dados).replace(/</g, '\\u003c');
}

async function paginaPrincipal(_req, res) {
  const [tpl, { loja, vals }] = await Promise.all([lerArquivo('Main.dc.html'), dadosEmpresa()]);
  const verificacao = config.googleVerificacao
    ? `<meta name="google-site-verification" content="${escHtml(config.googleVerificacao)}">`
    : '';
  const html = preencher(tpl, { ...vals, JSON_LD: jsonLd(loja) }).replace('<!--GOOGLE_VERIFICACAO-->', verificacao);
  res.type('html').set('Cache-Control', 'no-cache').send(html);
}

async function paginaLegal(arquivo, req, res) {
  const [tpl, { vals }] = await Promise.all([lerArquivo('paginas/' + arquivo), dadosEmpresa()]);
  res.type('html').set('Cache-Control', 'no-cache').send(preencher(tpl, vals));
}

export async function pagina404(_req, res) {
  const tpl = await lerArquivo('paginas/404.html');
  res.status(404).type('html').send(preencher(tpl, { SITE_URL: escHtml(config.siteUrl) }));
}

rotasSite.get(['/', '/index.html', '/Main.dc.html'], paginaPrincipal);
rotasSite.get('/privacidade', (req, res) => paginaLegal('privacidade.html', req, res));
rotasSite.get('/termos', (req, res) => paginaLegal('termos.html', req, res));

rotasSite.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(
    ['User-agent: *', 'Allow: /', 'Disallow: /api/', '', `Sitemap: ${config.siteUrl}/sitemap.xml`, ''].join('\n')
  );
});

rotasSite.get('/sitemap.xml', async (_req, res) => {
  const [ult] = await query('SELECT MAX(atualizado_em) AS d FROM produtos WHERE excluido_em IS NULL');
  const hoje = (ult?.d ? new Date(ult.d) : new Date()).toISOString().slice(0, 10);
  const urls = [
    { loc: '/', mod: hoje, freq: 'weekly', pri: '1.0' },
    { loc: '/privacidade', freq: 'yearly', pri: '0.2' },
    { loc: '/termos', freq: 'yearly', pri: '0.2' }
  ];
  res.type('application/xml').send(
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls.map((u) => `  <url><loc>${escHtml(config.siteUrl + u.loc)}</loc>${u.mod ? `<lastmod>${u.mod}</lastmod>` : ''}<changefreq>${u.freq}</changefreq><priority>${u.pri}</priority></url>`).join('\n') +
      '\n</urlset>\n'
  );
});

// llms.txt: resumo em Markdown para assistentes de IA entenderem a loja.
rotasSite.get('/llms.txt', async (_req, res) => {
  const [loja, categorias, produtos] = await Promise.all([
    carregarLoja(),
    carregarCategorias(),
    query(`SELECT p.nome, p.descricao, c.nome AS categoria FROM produtos p JOIN categorias c ON c.id = p.categoria_id
            WHERE p.excluido_em IS NULL ORDER BY c.ordem, p.nome`)
  ]);
  const horarios = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const h = loja.horarios.find((x) => x.dia === d);
    return `- ${DIAS_PT[d]}: ${h && h.abre !== null ? fmtHora(h.abre) + ' às ' + fmtHora(h.fecha) : 'fechado'}`;
  });
  const porCat = categorias.map((c) => {
    const itens = produtos.filter((p) => p.categoria === c.nome);
    return itens.length ? `### ${c.nome}\n` + itens.map((p) => `- ${p.nome}${p.descricao ? ': ' + p.descricao : ''}`).join('\n') : '';
  }).filter(Boolean);
  const texto = [
    '# FG Papelaria',
    '',
    '> Papelaria de bairro no Novo Aleixo, em Manaus (AM). Vende papelaria, informática, brinquedos, material de expediente e descartáveis, e faz xerox, impressão, plastificação e encadernação. O site é uma vitrine: preço e disponibilidade são confirmados pelo WhatsApp e a retirada é na loja.',
    '',
    '## Contato e localização',
    `- Endereço: ${ENDERECO.rua} – ${ENDERECO.bairro}, ${ENDERECO.cidade} – ${ENDERECO.uf}, ${ENDERECO.cep}`,
    `- WhatsApp: ${fmtFone(loja.whatsapp)} (https://wa.me/${loja.whatsapp})`,
    loja.instagram ? `- Instagram: https://www.instagram.com/${loja.instagram}/` : '',
    '- Pagamento: cartão de crédito, débito e aproximação',
    '- Acessibilidade: entrada acessível para cadeirantes',
    '',
    '## Horário (horário de Manaus)',
    ...horarios,
    '',
    '## Serviços',
    '- Xerox (preto e branco ou colorida)',
    '- Impressão de arquivos enviados pelo WhatsApp',
    '- Plastificação de documentos e carteirinhas',
    '- Encadernação de trabalhos, TCCs e apostilas',
    '',
    '## Produtos na vitrine',
    ...porCat,
    '',
    '## Páginas',
    `- [Início](${config.siteUrl}/)`,
    `- [Política de privacidade](${config.siteUrl}/privacidade)`,
    `- [Termos de uso](${config.siteUrl}/termos)`,
    ''
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
  res.type('text/markdown').set('Cache-Control', 'public, max-age=3600').send(texto);
});
