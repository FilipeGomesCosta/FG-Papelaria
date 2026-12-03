import { urlFoto } from './upload.js';

export const SQL_PRODUTO = `
  SELECT p.id, p.nome, p.descricao, p.foto, p.criado_em, p.atualizado_em, p.excluido_em,
         c.id AS categoria_id, c.nome AS categoria_nome, c.slug AS categoria_slug
    FROM produtos p
    JOIN categorias c ON c.id = p.categoria_id`;

export function serializarProduto(p) {
  return {
    id: p.id,
    nome: p.nome,
    descricao: p.descricao,
    foto: urlFoto(p.foto),
    categoria: { id: p.categoria_id, nome: p.categoria_nome, slug: p.categoria_slug },
    criadoEm: p.criado_em,
    atualizadoEm: p.atualizado_em,
    ...(p.excluido_em ? { excluidoEm: p.excluido_em } : {})
  };
}
