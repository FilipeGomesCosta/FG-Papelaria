import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { naoAutorizado } from '../erros.js';

// Impressão digital do hash atual: se a senha for trocada no .env, os tokens antigos deixam de valer.
const versaoSenha = () => crypto.createHash('sha256').update(config.admin.senhaHash).digest('hex').slice(0, 16);

export const usuarioAdmin = () => ({ email: config.admin.email });

export function gerarToken() {
  return jwt.sign({ sub: 'admin', v: versaoSenha() }, config.jwt.segredo, { expiresIn: config.jwt.expiraEm });
}

export function opcoesCookie() {
  return { httpOnly: true, sameSite: 'strict', secure: config.producao, path: '/' };
}

/** Devolve true se a requisição traz uma sessão válida do lojista. */
export function sessaoValida(req) {
  const token = req.cookies?.[config.cookieNome];
  if (!token || !config.admin.senhaHash) return false;
  try {
    const p = jwt.verify(token, config.jwt.segredo);
    return p.sub === 'admin' && p.v === versaoSenha();
  } catch {
    return false;
  }
}

/** Exige o lojista autenticado. */
export function exigirLogin(req, _res, next) {
  if (!sessaoValida(req)) throw naoAutorizado(req.cookies?.[config.cookieNome] ? 'Sua sessão expirou. Entre de novo.' : undefined);
  req.usuario = usuarioAdmin();
  next();
}
