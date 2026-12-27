const path = require('path');
const sql = require('mssql');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const port = process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 1433;
const encrypt = String(process.env.DB_ENCRYPT || 'true').toLowerCase() === 'true';
const trustServerCertificate = String(process.env.DB_TRUST_SERVER_CERTIFICATE || 'true').toLowerCase() === 'true';

const dbConfig = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server: process.env.DB_SERVER,
  port,
  database: process.env.DB_DATABASE,
  options: {
    encrypt,
    trustServerCertificate
  },
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 }
};

let poolPromise = null;

function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(dbConfig)
      .connect()
      .then((pool) => {
        console.log('[SQL Server] Ket noi thanh cong SmartStoreIoT_V2 (user: sa)');
        return pool;
      })
      .catch((err) => {
        console.error('[SQL Server] Loi ket noi:', err.message);
        poolPromise = null;
        throw err;
      });
  }
  return poolPromise;
}

module.exports = { sql, getPool };