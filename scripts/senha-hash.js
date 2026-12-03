// Gera o hash bcrypt de uma nova senha para colocar em ADMIN_SENHA_HASH no .env.
// Uso: npm run senha:hash -- "nova-senha"
// Trocar o hash encerra as sessões abertas no painel.
import bcrypt from 'bcryptjs';

const senha = process.argv[2];
if (!senha || senha.length < 8) {
  console.error('Uso: npm run senha:hash -- "nova-senha"   (mínimo de 8 caracteres)');
  process.exit(1);
}
const hash = await bcrypt.hash(senha, 12);
console.log(`ADMIN_SENHA_HASH='${hash}'`);
