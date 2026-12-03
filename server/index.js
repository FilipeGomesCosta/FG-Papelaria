import { criarApp } from './app.js';
import { config, validarSegredos } from './config.js';
import { pool } from './db.js';

try {
  validarSegredos();
} catch (e) {
  console.error('Configuração inválida:', e.message);
  process.exit(1);
}

const app = criarApp();

try {
  await pool.query('SELECT 1');
} catch (e) {
  console.error('Não foi possível conectar ao MySQL:', e.message);
  console.error('Confira DB_HOST/DB_USER/DB_PASSWORD no .env e rode `npm run db:setup`.');
  process.exit(1);
}

const servidor = app.listen(config.porta, () => {
  console.log(`FG Papelaria rodando em http://localhost:${config.porta}`);
});

function encerrar() {
  servidor.close(() => pool.end().finally(() => process.exit(0)));
}
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
