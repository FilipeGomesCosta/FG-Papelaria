import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { invalido, ErroHttp } from '../erros.js';
import { gerarToken, opcoesCookie, sessaoValida, usuarioAdmin } from '../middleware/auth.js';

export const rotasAuth = Router();

// Usado quando o e-mail não confere, para o tempo de resposta não revelar se o e-mail está certo.
const HASH_FALSO = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12);

// No máximo 5 tentativas de login por minuto por IP (certas ou erradas).
export const LIMITE_LOGIN = { janelaMs: 60 * 1000, tentativas: 5 };
const limiteLogin = rateLimit({
  windowMs: LIMITE_LOGIN.janelaMs,
  limit: LIMITE_LOGIN.tentativas,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ erro: 'Muitas tentativas de login. Espere 1 minuto e tente de novo.' })
});

rotasAuth.post('/login', limiteLogin, async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const senha = String(req.body?.senha ?? '');
  if (!email || !senha) throw invalido('Preencha o e-mail e a senha para entrar.');
  if (!config.admin.email || !config.admin.senhaHash)
    throw new ErroHttp(503, 'O acesso do lojista ainda não foi configurado no servidor.');

  const emailOk = crypto.timingSafeEqual(
    crypto.createHash('sha256').update(email).digest(),
    crypto.createHash('sha256').update(config.admin.email).digest()
  );
  const senhaOk = await bcrypt.compare(senha, emailOk ? config.admin.senhaHash : HASH_FALSO);
  if (!emailOk || !senhaOk) throw new ErroHttp(401, 'E-mail ou senha incorretos.');

  res.cookie(config.cookieNome, gerarToken(), opcoesCookie());
  res.json({ usuario: usuarioAdmin() });
});

rotasAuth.post('/logout', (_req, res) => {
  res.clearCookie(config.cookieNome, opcoesCookie());
  res.status(204).end();
});

// Responde sempre 200 para a página saber se há sessão sem gerar erro no console.
rotasAuth.get('/me', (req, res) => {
  res.json({ usuario: sessaoValida(req) ? usuarioAdmin() : null });
});
