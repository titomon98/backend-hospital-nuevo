// Reconstruye como INSERT las filas BORRADAS de una tabla, a partir del binlog de MySQL (formato ROW, imagen FULL).
// Solo imprime SQL; no toca la base. Revisar la salida y luego correrla con correr_sql.js.
// Uso (en el servidor):
//   mysqlbinlog -v --base64-output=DECODE-ROWS /var/lib/mysql/binlog.0015{40,41} | node recuperar_borrados.js examenes_realizados > /tmp/recuperar.sql
const mysql = require('mysql2')
const tabla = process.argv[2]
if (!tabla) { console.error('Uso: ... | node recuperar_borrados.js <tabla>'); process.exit(1) }

const valor = (v) => {
  if (v.startsWith("'")) { // segun version, mysqlbinlog escapa como \xNN o como \n \' \\ ...
    const esc = { n: '\n', r: '\r', t: '\t', 0: '\0', b: '\b', Z: '\x1a' }
    return mysql.escape(v.slice(1, v.lastIndexOf("'")).replace(/\\(x[0-9a-fA-F]{2}|[\s\S])/g,
      (_, s) => s.length === 3 ? String.fromCharCode(parseInt(s.slice(1), 16)) : (esc[s] || s)))
  }
  v = v.replace(/\s*\/\*.*\*\/\s*$/, '').trim()
  const sinSigno = v.match(/^-?\d+ \((\d+)\)$/) // unsigned mostrado como "-1 (4294967295)"
  return sinSigno ? sinSigno[1] : v // numeros y NULL tal cual
}

const lineas = require('fs').readFileSync(0, 'utf8').split('\n')
const salida = []
let hora = '', fila = null
const cerrar = () => {
  if (fila && fila.length) salida.push(`-- borrado ${hora}\nINSERT INTO \`${tabla}\` VALUES (${fila.join(', ')});`)
  fila = null
}
for (const l of lineas) {
  const h = l.match(/^#(\d{6}\s+\d+:\d+:\d+)/)
  if (h) hora = h[1]
  const at = l.match(/^###\s+@\d+=(.*)$/)
  if (at && fila) { fila.push(valor(at[1])); continue }
  if (l.startsWith('###') && /^###\s+WHERE\s*$/.test(l)) continue
  cerrar()
  if (new RegExp('^### DELETE FROM `[^`]+`\\.`' + tabla + '`\\s*$').test(l)) fila = []
}
cerrar()
console.log(`-- ${salida.length} fila(s) borrada(s) de ${tabla}`)
console.log(salida.join('\n'))
