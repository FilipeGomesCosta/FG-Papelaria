// Todas as chaves secretas vêm do ambiente do servidor (.env, fora do git).
// Nada aqui é enviado ao navegador.
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import fs from 'node:fs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const producao = process.env.NODE_ENV === 'production';

function obrigatorio(nome, { min = 1 } = {}) {
  const v = process.env[nome];
  if (!v) throw new Error(`Variável de ambiente ${nome} não definida (veja .env.example).`);
  if (v.length < min) throw new Error(`${nome} precisa ter pelo menos ${min} caracteres.`);
  return v;
}

// Conexão segura com o MySQL:
// - DB_SSL_CA definido: TLS verificando o certificado do servidor com essa CA;
// - mesma máquina (localhost) ou rede privada do Railway (*.railway.internal, já criptografada
//   por túnel WireGuard): sem TLS, a chave RSA do servidor pode ser lida com segurança;
// - qualquer outro banco remoto: TLS verificando o certificado pelas CAs do sistema.
const dbHost = process.env.DB_HOST || 'localhost';
export const dbLocal = ['localhost', '127.0.0.1', '::1'].includes(dbHost);
const dbRedePrivada = dbLocal || dbHost.endsWith('.railway.internal');
const dbSeguranca = process.env.DB_SSL_CA
  ? { ssl: { ca: fs.readFileSync(process.env.DB_SSL_CA, 'utf8'), rejectUnauthorized: true } }
  : dbRedePrivada ? { allowPublicKeyRetrieval: true } : { ssl: { rejectUnauthorized: true } };

// No Railway, as fotos ficam no volume persistente (senão somem a cada atualização).
const pastaUploads = process.env.UPLOAD_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || 'uploads';
// Endereço público: SITE_URL ou, no Railway, o domínio gerado para o serviço.
const siteUrl = process.env.SITE_URL
  || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '')
  || `http://localhost:${process.env.PORT || 3000}`;

export const config = {
  producao,
  porta: Number(process.env.PORT || 3000),
  raiz,
  pastaUploads: path.resolve(raiz, pastaUploads),
  tamanhoMaxFotoMB: Math.min(Number(process.env.UPLOAD_MAX_MB || 8), 20),
  // Usuário do app: só os privilégios mínimos em cada tabela (criado pelo `npm run db:setup`).
  db: {
    host: dbHost,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'fg_app',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'fg_papelaria',
    connectionLimit: Number(process.env.DB_POOL || 10),
    ...dbSeguranca
  },
  jwt: {
    get segredo() { return obrigatorio('JWT_SECRET', { min: 32 }); },
    expiraEm: process.env.JWT_EXPIRES_IN || '8h'
  },
  cookieNome: 'fg_sessao',
  admin: {
    email: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
    senhaHash: process.env.ADMIN_SENHA_HASH || ''
  },
  siteUrl: siteUrl.replace(/\/+$/, ''),
  googleVerificacao: process.env.GOOGLE_SITE_VERIFICATION || ''
};

/** Confere na partida do servidor que os segredos estão configurados. */
export function validarSegredos() {
  config.jwt.segredo; // lança erro se faltar ou for curto
  if (!config.admin.email || !/^\$2[aby]\$\d{2}\$.{53}$/.test(config.admin.senhaHash))
    throw new Error('ADMIN_EMAIL e ADMIN_SENHA_HASH (hash bcrypt) precisam estar no .env. Gere o hash com `npm run senha:hash -- "senha"`.');
  if (!config.db.password && config.producao) throw new Error('DB_PASSWORD não definida.');
}
