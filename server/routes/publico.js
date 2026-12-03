import { Router } from 'express';
import { query } from '../db.js';
import { naoEncontrado } from '../erros.js';
import { serializarProduto, SQL_PRODUTO } from '../produtos.js';

export const rotasPublicas = Router();

export async function carregarLoja() {
  const [configs, horarios] = await Promise.all([
    query('SELECT chave, valor FROM configuracoes'),
    query('SELECT dia_semana, abre_min, fecha_min FROM horarios ORDER BY dia_semana')
  ]);
  const cfg = Object.fromEntries(configs.map((c) => [c.chave, c.valor]));
  return {
    whatsapp: cfg.whatsapp || '',
    instagram: cfg.instagram || '',
    razaoSocial: cfg.razao_social || '',
    cnpj: cfg.cnpj || '',
    // Só exibidos quando preenchidos pelo lojista (nota real do Google, nada inventado).
    googleNota: cfg.google_nota || '',
    googleAvaliacoes: cfg.google_avaliacoes || '',
    fusoHorario: 'America/Manaus',
    horarios: horarios.map((h) => ({ dia: h.dia_semana, abre: h.abre_min, fecha: h.fecha_min }))
  };
}

export async function carregarCategorias() {
  const linhas = await query(
    `SELECT c.id, c.nome, c.slug, c.rotulo, c.cor_fundo, c.cor_texto,
            (SELECT COUNT(*) FROM produtos p WHERE p.categoria_id = c.id AND p.excluido_em IS NULL) AS total
       FROM categorias c ORDER BY c.ordem, c.nome`
  );
  return linhas.map((c) => ({
    id: c.id, nome: c.nome, slug: c.slug, rotulo: c.rotulo || c.nome,
    corFundo: c.cor_fundo, corTexto: c.cor_texto, total: Number(c.total)
  }));
}

rotasPublicas.get('/loja', async (_req, res) => {
  res.json(await carregarLoja());
});

rotasPublicas.get('/categorias', async (_req, res) => {
  res.json(await carregarCategorias());
});

rotasPublicas.get('/produtos', async (req, res) => {
  const params = [];
  let filtro = '';
  if (typeof req.query.categoria === 'string' && req.query.categoria) {
    filtro += ' AND c.slug = ?';
    params.push(req.query.categoria);
  }
  if (typeof req.query.busca === 'string' && req.query.busca.trim()) {
    filtro += ' AND (p.nome LIKE ? OR p.descricao LIKE ?)';
    const termo = '%' + req.query.busca.trim().replace(/[\\%_]/g, '\\$&') + '%';
    params.push(termo, termo);
  }
  const linhas = await query(`${SQL_PRODUTO} WHERE p.excluido_em IS NULL${filtro} ORDER BY p.id`, params);
  res.json(linhas.map(serializarProduto));
});

rotasPublicas.get('/produtos/:id', async (req, res) => {
  const [p] = await query(`${SQL_PRODUTO} WHERE p.id = ? AND p.excluido_em IS NULL`, [Number(req.params.id) || 0]);
  if (!p) throw naoEncontrado('Produto não encontrado.');
  res.json(serializarProduto(p));
});
