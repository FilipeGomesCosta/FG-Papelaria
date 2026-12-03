import mysql from 'mysql2/promise';
import { config } from './config.js';

export const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  charset: 'utf8mb4',
  timezone: 'Z',
  dateStrings: false
});

/** Executa uma consulta parametrizada e devolve as linhas. */
export async function query(sql, params = []) {
  const [linhas] = await pool.execute(sql, params);
  return linhas;
}

/** Executa `fn` dentro de uma transação. */
export async function transacao(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const r = await fn(conn);
    await conn.commit();
    return r;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
