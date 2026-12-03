import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import sharp from 'sharp';
import { config } from './config.js';
import { invalido } from './erros.js';

fs.mkdirSync(config.pastaUploads, { recursive: true });

const LADO_MAX_SAIDA = 1200;   // a foto salva tem no máximo 1200px
const LADO_MAX_ENTRADA = 8000; // fotos maiores que isso são recusadas
const MIMES_ACEITOS = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/** Identifica o tipo REAL pelos primeiros bytes do arquivo (não confia no nome nem no navegador). */
export function tipoReal(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6))) return 'gif';
  return null;
}

/** Recebe a foto em memória (o arquivo original nunca é gravado em disco). */
export const uploadFoto = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.tamanhoMaxFotoMB * 1024 * 1024,
    files: 1,
    fields: 10,
    fieldSize: 4 * 1024,
    parts: 12,
    headerPairs: 50
  },
  fileFilter: (_req, arq, cb) => {
    if (arq.fieldname === 'foto' && MIMES_ACEITOS.has(arq.mimetype)) cb(null, true);
    else cb(invalido('Esse arquivo não é uma imagem. Escolha uma foto JPG, PNG ou WEBP.'));
  }
}).single('foto');

/**
 * Valida e salva a foto:
 * 1. o tipo real (bytes iniciais) precisa ser JPG, PNG, WEBP ou GIF;
 * 2. o conteúdo é decodificado e o formato decodificado precisa bater com o tipo real;
 * 3. tamanho em pixels limitado;
 * 4. é regravada como WEBP de até 1200px, girada pelo EXIF e sem metadados (sem GPS).
 * Devolve o nome do arquivo salvo.
 */
export async function salvarFoto(buffer) {
  const tipo = tipoReal(buffer);
  if (!tipo) throw invalido('O conteúdo do arquivo não é uma imagem JPG, PNG, WEBP ou GIF.');

  let meta;
  try {
    meta = await sharp(buffer, { limitInputPixels: LADO_MAX_ENTRADA * LADO_MAX_ENTRADA }).metadata();
  } catch {
    throw invalido('Esse arquivo não é uma imagem válida. Escolha uma foto JPG, PNG ou WEBP.');
  }
  if (meta.format !== tipo) throw invalido('O conteúdo do arquivo não confere com uma imagem válida.');
  if (!meta.width || !meta.height || meta.width > LADO_MAX_ENTRADA || meta.height > LADO_MAX_ENTRADA)
    throw invalido(`A foto é grande demais (máximo ${LADO_MAX_ENTRADA}×${LADO_MAX_ENTRADA} pixels).`);

  const nome = crypto.randomUUID() + '.webp';
  try {
    await sharp(buffer, { limitInputPixels: LADO_MAX_ENTRADA * LADO_MAX_ENTRADA, animated: false })
      .rotate()
      .resize({ width: LADO_MAX_SAIDA, height: LADO_MAX_SAIDA, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(path.join(config.pastaUploads, nome));
  } catch {
    await apagarFoto(nome);
    throw invalido('Não foi possível processar essa foto. Tente outra.');
  }
  return nome;
}

export async function apagarFoto(nome) {
  if (!nome) return;
  // basename impede caminhos como "../../arquivo"
  await fsp.rm(path.join(config.pastaUploads, path.basename(nome)), { force: true });
}

export const urlFoto = (nome) => (nome ? '/uploads/' + encodeURIComponent(nome) : '');
