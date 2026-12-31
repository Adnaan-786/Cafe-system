'use strict';

const { openPostgres } = require('../dist/gateway/src/postgres.js');
const { hashAdminPassword } = require('../dist/gateway/src/admin-auth.js');
const { StringDecoder } = require('node:string_decoder');

function hiddenPrompt(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stdin.setRawMode) {
      reject(new Error('Run this command in an interactive terminal.'));
      return;
    }
    let value = '';
    const decoder = new StringDecoder('utf8');
    process.stdout.write(label);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const finish = (error) => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const char of decoder.write(chunk)) {
        const code = char.codePointAt(0);
        if (code === 3) return finish(new Error('Cancelled'));
        if (code === 13 || code === 10) return finish();
        if (code === 127 || code === 8) { value = Array.from(value).slice(0, -1).join(''); continue; }
        if (code >= 32 && value.length < 256) value += char;
      }
    };
    process.stdin.on('data', onData);
  });
}

async function main() {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new Error('Provide a valid admin email address.');
  const url = process.env.GATEWAY_DATABASE_URL;
  if (!url) throw new Error('Set GATEWAY_DATABASE_URL to the Neon connection URL first.');
  const password = await hiddenPrompt('New admin password (12+ characters): ');
  const confirmation = await hiddenPrompt('Confirm password: ');
  if (password !== confirmation) throw new Error('Passwords did not match.');
  const hash = await hashAdminPassword(password);
  const { pool } = await openPostgres(url);
  try {
    const result = await pool.query(
      'INSERT INTO dawn_admin_users (email, password_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING email',
      [email, hash],
    );
    if (!result.rowCount) throw new Error('That admin email already exists.');
    process.stdout.write(`Created admin user: ${email}\n`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
