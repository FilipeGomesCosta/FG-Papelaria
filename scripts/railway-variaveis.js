// Mostra as variáveis para colar no Railway (aba Variables > Raw Editor do serviço do site).
// Uso: npm run railway:variaveis
// Copia o login da loja do .env local e gera segredos NOVOS para produção.
// O resultado tem senhas: cole direto no Railway e não compartilhe.
import 'dotenv/config';
import crypto from 'node:crypto';

const email = process.env.ADMIN_EMAIL;
const hash = process.env.ADMIN_SENHA_HASH;
if (!email || !hash) {
  console.error('Defina ADMIN_EMAIL e ADMIN_SENHA_HASH no .env antes (npm run senha:hash -- "senha").');
  process.exit(1);
}

const linhas = [
  'NODE_ENV=production',
  `ADMIN_EMAIL=${email}`,
  `ADMIN_SENHA_HASH=${hash}`,
  `JWT_SECRET=${crypto.randomBytes(48).toString('hex')}`,
  // O nome do serviço do banco no Railway precisa ser "MySQL" (padrão do template).
  'DB_HOST=${{MySQL.MYSQLHOST}}',
  'DB_PORT=${{MySQL.MYSQLPORT}}',
  'DB_ADMIN_USER=${{MySQL.MYSQLUSER}}',
  'DB_ADMIN_PASSWORD=${{MySQL.MYSQLPASSWORD}}',
  'DB_NAME=fg_papelaria',
  'DB_USER=fg_app',
  `DB_PASSWORD=${crypto.randomBytes(24).toString('base64url')}`
];

console.log('\n----- copie daqui -----');
console.log(linhas.join('\n'));
console.log('----- até aqui -----\n');
