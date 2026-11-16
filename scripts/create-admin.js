const bcrypt = require('bcryptjs');
const { migrate } = require('../src/db/migrate');
const { query, closePool } = require('../src/db/pool');

async function main() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !email.includes('@')) throw new Error('Defina ADMIN_EMAIL com um e-mail válido somente para este comando.');
  if (password.length < 12) throw new Error('Defina ADMIN_PASSWORD com pelo menos 12 caracteres somente para este comando.');
  await migrate();
  const hash = await bcrypt.hash(password, 12);
  await query(`INSERT INTO admin_users(email,password_hash) VALUES($1,$2)
    ON CONFLICT(email) DO UPDATE SET password_hash=EXCLUDED.password_hash, updated_at=now()`, [email, hash]);
  console.log(`Administrador criado/atualizado: ${email}. A senha não foi registrada.`);
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(closePool);
