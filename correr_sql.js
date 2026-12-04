// Corre un archivo .sql recibido por stdin contra la BD que usa el backend (mismas credenciales de config/config.json).
// Uso desde la Mac:
//   ssh -i ~/.ssh/hospital_deploy root@137.184.112.49 'cd /var/www/backend-hospital-nuevo && node correr_sql.js' < archivo.sql
const fs = require('fs')
const { execSync } = require('child_process')
const mysql = require('mysql2/promise')

// Mismo entorno que el proceso de pm2 (Back-end); si no se puede leer, el mismo default que models/index.js.
let env = process.env.NODE_ENV || 'development'
try {
  const p = JSON.parse(execSync('pm2 jlist', { stdio: ['ignore', 'pipe', 'ignore'] })).find(x => x.name === 'Back-end')
  if (p && p.pm2_env.NODE_ENV) env = p.pm2_env.NODE_ENV
} catch (e) {}
const c = require('./config/config.json')[env]

;(async () => {
  const sql = fs.readFileSync(0, 'utf8')
  const db = await mysql.createConnection({ host: c.host, user: c.username, password: c.password, database: c.database, multipleStatements: true })
  try {
    const [res] = await db.query(sql)
    const lista = Array.isArray(res) && res.some(r => Array.isArray(r) || (r && r.affectedRows !== undefined)) ? res : [res]
    lista.forEach((r, i) => Array.isArray(r) ? console.table(r) : console.log(`#${i + 1} OK, filas afectadas: ${r.affectedRows}`))
  } catch (e) {
    console.error('ERROR:', e.message)
    process.exitCode = 1
  } finally {
    await db.end()
  }
})()
