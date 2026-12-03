// Cria o banco, as tabelas e os dados iniciais. Pode ser executado várias vezes.
// Uso: npm run db:setup
import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { config, dbLocal } from '../server/config.js';

const nomeBanco = config.db.database;
if (!/^[A-Za-z0-9_]+$/.test(nomeBanco)) throw new Error('DB_NAME só pode ter letras, números e _.');

const PRODUTOS_INICIAIS = [
  ['Caderno universitário 10 matérias', 'Papelaria', 'Várias capas e estampas.'],
  ['Canetas, lápis e marca-texto', 'Papelaria', 'Para a escola e o trabalho.'],
  ['Cartolinas e papéis coloridos', 'Papelaria', 'Para trabalhos escolares.'],
  ['Mouse e teclado', 'Informática', 'Com fio e sem fio.'],
  ['Pen drive, cabos e carregadores', 'Informática', 'Acessórios para o dia a dia.'],
  ['Massinha e brinquedos educativos', 'Brinquedos', 'Diversão para as crianças.'],
  ['Jogos e quebra-cabeças', 'Brinquedos', 'Para presentear ou brincar em família.'],
  ['Papel A4 (resma)', 'Material de expediente', 'Para escritório e escola.'],
  ['Grampeador, clipes e pastas', 'Material de expediente', 'Tudo para organizar o escritório.'],
  ['Envelopes e etiquetas', 'Material de expediente', 'Vários tamanhos.'],
  ['Copos e pratos descartáveis', 'Descartáveis', 'Para festas e eventos.'],
  ['Embalagens e sacolas', 'Descartáveis', 'Vários tamanhos.']
];

// O setup usa uma conta administrativa (root) só durante a instalação.
// O servidor usa o usuário do app (DB_USER), que recebe apenas as permissões abaixo.
const ADMIN_USER = process.env.DB_ADMIN_USER || 'root';
const ADMIN_PASSWORD = process.env.DB_ADMIN_PASSWORD ?? '';
// Banco na mesma máquina: o app só entra por localhost. Banco em outro servidor (Railway): de qualquer host,
// sempre com a senha forte do app e só com as permissões abaixo.
const APP_HOST = process.env.DB_APP_HOST || (dbLocal ? 'localhost' : '%');
const APP_USER = config.db.user;

// Regras de acesso por tabela para o usuário do app (princípio do menor privilégio).
// Nenhuma permissão de estrutura (CREATE, ALTER, DROP, GRANT) nem acesso a outros bancos.
const PERMISSOES = {
  categorias: ['SELECT'],                              // só leitura: categorias mudam pelo schema
  produtos: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],  // CRUD do painel
  horarios: ['SELECT', 'INSERT', 'UPDATE'],            // sem DELETE: os 7 dias sempre existem
  configuracoes: ['SELECT', 'INSERT', 'UPDATE']        // sem DELETE
};

if (!/^[A-Za-z0-9_]{1,32}$/.test(APP_USER)) throw new Error('DB_USER inválido.');
const usaRoot = APP_USER === ADMIN_USER || APP_USER === 'root';
if (!usaRoot && config.db.password.length < 16)
  throw new Error('DB_PASSWORD (senha do usuário do app) precisa ter pelo menos 16 caracteres.');

const conn = await mysql.createConnection({
  host: config.db.host, port: config.db.port, user: ADMIN_USER, password: ADMIN_PASSWORD,
  ...(config.db.ssl ? { ssl: config.db.ssl } : {}), allowPublicKeyRetrieval: !!config.db.allowPublicKeyRetrieval,
  multipleStatements: true, charset: 'utf8mb4'
});

try {
  const sql = (await fs.readFile(path.join(config.raiz, 'database', 'schema.sql'), 'utf8'))
    .replaceAll('fg_papelaria', nomeBanco);
  await conn.query(sql);
  console.log(`✔ Banco "${nomeBanco}" e tabelas prontos.`);

  const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM produtos');
  if (total === 0 && !process.argv.includes('--sem-produtos')) {
    for (const [nome, cat, desc] of PRODUTOS_INICIAIS) {
      await conn.execute(
        'INSERT INTO produtos (categoria_id, nome, descricao) SELECT id, ?, ? FROM categorias WHERE nome = ?',
        [nome, desc, cat]
      );
    }
    console.log(`✔ ${PRODUTOS_INICIAIS.length} produtos de exemplo cadastrados.`);
  }

  if (usaRoot) {
    console.log('⚠ DB_USER é o administrador do MySQL; as regras de acesso por tabela não foram aplicadas. Use um usuário próprio (ex.: fg_app).');
  } else {
    await conn.query('CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?', [APP_USER, APP_HOST, config.db.password]);
    await conn.query('ALTER USER ?@? IDENTIFIED BY ?', [APP_USER, APP_HOST, config.db.password]);
    await conn.query('REVOKE ALL PRIVILEGES, GRANT OPTION FROM ?@?', [APP_USER, APP_HOST]);
    for (const [tabela, privs] of Object.entries(PERMISSOES))
      await conn.query(`GRANT ${privs.join(', ')} ON \`${nomeBanco}\`.\`${tabela}\` TO ?@?`, [APP_USER, APP_HOST]);
    console.log(`✔ Usuário "${APP_USER}" com acesso restrito por tabela:`);
    for (const [tabela, privs] of Object.entries(PERMISSOES)) console.log(`    ${tabela}: ${privs.join(', ')}`);
  }

  if (!config.admin.email || !config.admin.senhaHash)
    console.log('• Defina ADMIN_EMAIL e ADMIN_SENHA_HASH no .env para entrar na área do lojista.');
} finally {
  await conn.end();
}
