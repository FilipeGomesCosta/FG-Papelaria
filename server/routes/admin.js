import { Router } from 'express';
import { query, transacao } from '../db.js';
import { invalido, naoEncontrado } from '../erros.js';
import { exigirLogin } from '../middleware/auth.js';
import { uploadFoto, salvarFoto, apagarFoto } from '../upload.js';
import { serializarProduto, SQL_PRODUTO } from '../produtos.js';
import { carregarLoja } from './publico.js';

export const rotasAdmin = Router();
rotasAdmin.use(exigirLogin);

/** Roda o multer como promessa. */
function receberFoto(req, res) {
  return new Promise((ok, falha) => uploadFoto(req, res, (e) => (e ? falha(e) : ok())));
}

async function resolverCategoria(corpo) {
  const id = Number(corpo.categoriaId);
  const nome = typeof corpo.categoria === 'string' ? corpo.categoria.trim() : '';
  if (!id && !nome) throw invalido('Escolha a categoria do produto.');
  const [c] = id
    ? await query('SELECT id FROM categorias WHERE id = ?', [id])
    : await query('SELECT id FROM categorias WHERE nome = ? OR slug = ?', [nome, nome]);
  if (!c) throw invalido('Categoria inválida.');
  return c.id;
}

async function validarProduto(corpo) {
  const nome = String(corpo.nome ?? '').trim();
  const descricao = String(corpo.descricao ?? corpo.desc ?? '').trim();
  if (!nome) throw invalido('Dê um nome ao produto.');
  if (nome.length > 160) throw invalido('O nome pode ter no máximo 160 caracteres.');
  if (descricao.length > 600) throw invalido('A descrição pode ter no máximo 600 caracteres.');
  return { nome, descricao, categoriaId: await resolverCategoria(corpo) };
}

async function buscarProduto(id, { incluirExcluidos = false } = {}) {
  const [p] = await query(
    `${SQL_PRODUTO} WHERE p.id = ?${incluirExcluidos ? '' : ' AND p.excluido_em IS NULL'}`,
    [Number(id) || 0]
  );
  if (!p) throw naoEncontrado('Produto não encontrado.');
  return p;
}

/** Garante que a foto recém-enviada seja apagada se algo falhar depois do upload. */
async function comFoto(req, res, fn) {
  await receberFoto(req, res);
  const foto = req.file ? await salvarFoto(req.file.buffer) : null;
  try {
    return await fn(foto);
  } catch (e) {
    await apagarFoto(foto);
    throw e;
  }
}

// ---------- Produtos ----------

rotasAdmin.get('/produtos', async (req, res) => {
  const lixeira = req.query.excluidos === '1';
  const linhas = await query(
    `${SQL_PRODUTO} WHERE p.excluido_em IS ${lixeira ? 'NOT NULL' : 'NULL'} ORDER BY p.id DESC`
  );
  res.json(linhas.map(serializarProduto));
});

rotasAdmin.post('/produtos', async (req, res) => {
  const criado = await comFoto(req, res, async (foto) => {
    const d = await validarProduto(req.body ?? {});
    const r = await query(
      'INSERT INTO produtos (categoria_id, nome, descricao, foto) VALUES (?, ?, ?, ?)',
      [d.categoriaId, d.nome, d.descricao, foto]
    );
    return buscarProduto(r.insertId);
  });
  res.status(201).location(`/api/produtos/${criado.id}`).json(serializarProduto(criado));
});

rotasAdmin.put('/produtos/:id', async (req, res) => {
  let fotoAntiga = null;
  const atualizado = await comFoto(req, res, async (fotoNova) => {
    const atual = await buscarProduto(req.params.id);
    const d = await validarProduto(req.body ?? {});
    const remover = ['1', 'true'].includes(String(req.body?.removerFoto));
    let foto = atual.foto;
    if (fotoNova) foto = fotoNova;
    else if (remover) foto = null;
    if (foto !== atual.foto) fotoAntiga = atual.foto;

    await query('UPDATE produtos SET categoria_id = ?, nome = ?, descricao = ?, foto = ? WHERE id = ?',
      [d.categoriaId, d.nome, d.descricao, foto, atual.id]);
    return buscarProduto(atual.id);
  });
  if (fotoAntiga) await apagarFoto(fotoAntiga);
  res.json(serializarProduto(atualizado));
});

// Exclusão lógica: o produto some da vitrine, mas pode ser restaurado ("Desfazer").
rotasAdmin.delete('/produtos/:id', async (req, res) => {
  const p = await buscarProduto(req.params.id);
  await query('UPDATE produtos SET excluido_em = UTC_TIMESTAMP() WHERE id = ?', [p.id]);
  res.status(204).end();
});

rotasAdmin.post('/produtos/:id/restaurar', async (req, res) => {
  const p = await buscarProduto(req.params.id, { incluirExcluidos: true });
  await query('UPDATE produtos SET excluido_em = NULL WHERE id = ?', [p.id]);
  res.json(serializarProduto(await buscarProduto(p.id)));
});

// Exclusão definitiva (apaga também a foto). Só para itens que já estão na lixeira.
rotasAdmin.delete('/produtos/:id/definitivo', async (req, res) => {
  const p = await buscarProduto(req.params.id, { incluirExcluidos: true });
  if (!p.excluido_em) throw invalido('Exclua o produto antes de apagá-lo definitivamente.');
  await query('DELETE FROM produtos WHERE id = ?', [p.id]);
  await apagarFoto(p.foto);
  res.status(204).end();
});

// ---------- Dados da loja ----------

function cnpjValido(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)+$/.test(c)) return false;
  const dv = (base) => {
    let soma = 0, peso = base.length - 7;
    for (const n of base) { soma += Number(n) * peso--; if (peso < 2) peso = 9; }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(c.slice(0, 12));
  return d1 === Number(c[12]) && dv(c.slice(0, 12) + d1) === Number(c[13]);
}

rotasAdmin.put('/loja', async (req, res) => {
  const corpo = req.body ?? {};
  const mudancas = [];
  if (corpo.whatsapp !== undefined) {
    const num = String(corpo.whatsapp).replace(/\D/g, '');
    if (num.length < 10 || num.length > 15) throw invalido('Número de WhatsApp inválido. Use DDI + DDD + número.');
    mudancas.push(['whatsapp', num]);
  }
  if (corpo.instagram !== undefined) {
    const ig = String(corpo.instagram).trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9._]{1,30}$/.test(ig)) throw invalido('Usuário do Instagram inválido.');
    mudancas.push(['instagram', ig]);
  }
  if (corpo.razaoSocial !== undefined) {
    const r = String(corpo.razaoSocial).trim();
    if (r.length > 160) throw invalido('Razão social muito longa.');
    mudancas.push(['razao_social', r]);
  }
  if (corpo.cnpj !== undefined) {
    const d = String(corpo.cnpj).replace(/\D/g, '');
    if (d && !cnpjValido(d)) throw invalido('CNPJ inválido. Confira os números.');
    mudancas.push(['cnpj', d ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '']);
  }
  if (corpo.googleNota !== undefined || corpo.googleAvaliacoes !== undefined) {
    const nota = String(corpo.googleNota ?? '').trim().replace('.', ',');
    const total = String(corpo.googleAvaliacoes ?? '').replace(/\D/g, '');
    if (nota && !/^[1-5](,\d)?$/.test(nota)) throw invalido('A nota do Google deve ficar entre 1 e 5 (ex.: 4,5).');
    if (Boolean(nota) !== Boolean(total)) throw invalido('Preencha a nota e o número de avaliações, ou deixe os dois em branco.');
    mudancas.push(['google_nota', nota], ['google_avaliacoes', total]);
  }

  let horarios = null;
  if (corpo.horarios !== undefined) {
    if (!Array.isArray(corpo.horarios)) throw invalido('Horários inválidos.');
    horarios = corpo.horarios.map((h) => {
      const dia = Number(h.dia);
      const fechado = h.abre === null || h.abre === undefined;
      const abre = fechado ? null : Number(h.abre);
      const fecha = fechado ? null : Number(h.fecha);
      if (!Number.isInteger(dia) || dia < 0 || dia > 6) throw invalido('Dia da semana inválido.');
      if (!fechado && !(Number.isInteger(abre) && Number.isInteger(fecha) && abre >= 0 && abre < fecha && fecha <= 1440))
        throw invalido('Horário inválido: a abertura precisa ser antes do fechamento.');
      return [dia, abre, fecha];
    });
  }

  await transacao(async (conn) => {
    for (const [chave, valor] of mudancas)
      await conn.execute('INSERT INTO configuracoes (chave, valor) VALUES (?, ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)', [chave, valor]);
    for (const [dia, abre, fecha] of horarios ?? [])
      await conn.execute(
        'INSERT INTO horarios (dia_semana, abre_min, fecha_min) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE abre_min = VALUES(abre_min), fecha_min = VALUES(fecha_min)',
        [dia, abre, fecha]
      );
  });
  res.json(await carregarLoja());
});
