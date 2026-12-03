import path from 'node:path';
import express from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { config } from './config.js';
import { pool } from './db.js';
import { ErroHttp } from './erros.js';
import { rotasPublicas } from './routes/publico.js';
import { rotasAuth } from './routes/auth.js';
import { rotasAdmin } from './routes/admin.js';
import { rotasSite, pagina404 } from './site.js';

// O runtime da página (support.js) compila o template no navegador, por isso precisa de 'unsafe-eval'
// e de estilos inline. Todo o resto fica restrito ao próprio site + Google Fonts.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(config.producao ? ['upgrade-insecure-requests'] : [])
].join('; ');

export function criarApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Em produção, força HTTPS (atrás de proxy que envia X-Forwarded-Proto).
  if (config.producao) {
    app.use((req, res, next) => {
      // /api/saude fica liberada para a verificação de saúde da hospedagem (feita por HTTP interno).
      if (req.secure || req.hostname === 'localhost' || req.path === '/api/saude') return next();
      res.redirect(308, 'https://' + req.get('host') + req.originalUrl);
    });
  }

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      ...(config.producao ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {})
    });
    next();
  });

  app.use(compression());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());

  // ---------- API ----------
  const api = express.Router();

  // Pedidos que alteram dados só são aceitos vindos do próprio site (proteção extra contra CSRF,
  // além do cookie SameSite=Strict).
  api.use((req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origem = req.get('origin') || req.get('referer');
    if (!origem) return next(); // clientes sem navegador (testes, curl) não enviam Origin
    let host;
    try { host = new URL(origem).host; } catch { host = null; }
    if (host !== req.get('host')) return next(new ErroHttp(403, 'Origem não permitida.'));
    next();
  });

  api.get('/saude', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });
  api.use('/auth', rotasAuth);
  api.use('/admin', rotasAdmin);
  api.use(rotasPublicas);
  api.use((_req, _res, next) => next(new ErroHttp(404, 'Rota não encontrada.')));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, api);

  // ---------- Arquivos estáticos ----------
  const estatico = (pasta, maxAge) => express.static(path.join(config.raiz, pasta), { maxAge, fallthrough: true, index: false });
  app.use('/uploads', express.static(config.pastaUploads, { maxAge: '365d', immutable: true, index: false }));
  app.use('/assets', estatico('assets', '30d'));
  app.use('/vendor', estatico('vendor', '30d'));
  app.get('/support.js', (_req, res) => res.sendFile(path.join(config.raiz, 'support.js'), { maxAge: '1d' }));
  app.get('/favicon.ico', (_req, res) => res.sendFile(path.join(config.raiz, 'assets', 'favicon-32.png'), { maxAge: '30d' }));

  // ---------- Páginas, SEO ----------
  app.use(rotasSite);
  app.use(pagina404);

  // ---------- Erros ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    let status = err.status || err.statusCode || 500;
    let erro = err.message;
    if (err instanceof multer.MulterError) {
      status = 400;
      erro = err.code === 'LIMIT_FILE_SIZE'
        ? `A foto é muito grande. O limite é ${config.tamanhoMaxFotoMB} MB.`
        : 'Não foi possível receber a foto.';
    } else if (err.type === 'entity.parse.failed') {
      erro = 'Corpo da requisição inválido.';
    } else if (!(err instanceof ErroHttp) && status >= 500) {
      console.error(`[${req.method} ${req.originalUrl}]`, err);
      erro = 'Erro interno. Tente de novo em instantes.';
    }
    if (!req.originalUrl.startsWith('/api')) {
      if (status === 404) return pagina404(req, res);
      return res.status(status).type('text/plain').send(status >= 500 ? 'Erro interno. Tente de novo em instantes.' : erro);
    }
    res.status(status).json({ erro, ...(err.detalhes ? { detalhes: err.detalhes } : {}) });
  });

  return app;
}
