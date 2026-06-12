const sql = require('mssql');

// Cache de pools por cadena de conexión para no reconectar en cada request
const pools = {};

async function getPool(config) {
  const key = `${config.server}:${config.port}:${config.database}:${config.user}`;
  if (pools[key] && pools[key].connected) return pools[key];
  const pool = new sql.ConnectionPool({
    server: config.server,
    port: parseInt(config.port) || 1433,
    database: config.database,
    user: config.user,
    password: config.password,
    options: {
      encrypt: false,
      trustServerCertificate: true,
      connectTimeout: 10000,
      requestTimeout: 15000,
    },
    pool: {
      max: 5,
      min: 0,
      idleTimeoutMillis: 30000,
    },
  });
  await pool.connect();
  pools[key] = pool;
  return pool;
}

exports.handler = async (event) => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Método no permitido' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'JSON inválido' }) };
  }

  // Si no vienen credenciales en el body, usar variables de entorno de Netlify
  const config = {
    server:   body.server   || process.env.SAP_SQL_SERVER,
    port:     body.port     || process.env.SAP_SQL_PORT || '1433',
    database: body.database || process.env.SAP_SQL_DATABASE,
    user:     body.user     || process.env.SAP_SQL_USER,
    password: body.password || process.env.SAP_SQL_PASSWORD,
  };

  const itemCode = (body.itemCode || '').trim().toUpperCase();

  if (!config.server || !config.database || !config.user || !itemCode) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ error: 'Faltan parámetros: server, database, user, itemCode' }),
    };
  }

  try {
    const pool = await getPool(config);
    const db = config.database;

    // ── Query principal: datos del artículo ──────────────────────────────────
    const mainQuery = `
      SELECT
        T0.ItemCode,
        T0.ItemName,
        T0.ItmsGrpCod,
        T1.ItmsGrpNam,
        T0.InvntItem,
        T0.SellItem,
        T0.PrchseItem,
        T0.OnHand        AS stock_total,
        T0.IsCommited    AS comprometido,
        T0.OnOrder       AS en_pedido,
        (T0.OnHand - T0.IsCommited) AS disponible,
        T0.LastPurPrc    AS ultimo_costo_compra,
        T0.AvgPrice      AS precio_promedio,
        T0.StdPrice      AS precio_estandar,
        T2.Price         AS precio_kennedy,
        T0.SWeight1      AS peso_kg,
        T0.SVolume       AS volumen,
        T0.BuyUnitMsr    AS um_compra,
        T0.SalUnitMsr    AS um_venta,
        T0.Canceled,
        T0.U_CIF         AS cif_cost,
        T0.U_FOB         AS fob_cost
      FROM [${db}].[dbo].[OITM] T0
      LEFT JOIN [${db}].[dbo].[OITB] T1
        ON T0.ItmsGrpCod = T1.ItmsGrpCod
      LEFT JOIN [${db}].[dbo].[ITM1] T2
        ON T0.ItemCode = T2.ItemCode AND T2.PriceList = 26
      WHERE T0.ItemCode = @itemCode
    `;

    // ── Query stock por almacén ───────────────────────────────────────────────
    const whsQuery = `
      SELECT
        I.WhsCode,
        W.WhsName,
        I.OnHand,
        I.IsCommited     AS comprometido,
        I.OnOrder        AS en_pedido,
        (I.OnHand - I.IsCommited) AS disponible
      FROM [${db}].[dbo].[OITW] I
      JOIN [${db}].[dbo].[OWHS] W
        ON I.WhsCode = W.WhsCode
      WHERE I.ItemCode = @itemCode
        AND I.OnHand <> 0
      ORDER BY I.OnHand DESC
    `;

    // ── Ejecutar ambas queries en paralelo ────────────────────────────────────
    const [mainRes, whsRes] = await Promise.all([
      pool.request().input('itemCode', sql.VarChar(50), itemCode).query(mainQuery),
      pool.request().input('itemCode', sql.VarChar(50), itemCode).query(whsQuery),
    ]);

    if (!mainRes.recordset || mainRes.recordset.length === 0) {
      return {
        statusCode: 404,
        headers,
        body: JSON.stringify({ error: `Artículo "${itemCode}" no encontrado en la base de datos` }),
      };
    }

    const item = mainRes.recordset[0];
    item.warehouses = whsRes.recordset || [];

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify(item),
    };
  } catch (err) {
    console.error('SAP SQL Error:', err);

    // Mensajes de error amigables
    let mensaje = err.message || 'Error desconocido';
    if (mensaje.includes('ECONNREFUSED') || mensaje.includes('connect'))
      mensaje = `No se pudo conectar al servidor ${config.server}:${config.port}. Verifica IP, puerto y que SQL Server esté accesible.`;
    else if (mensaje.includes('Login failed'))
      mensaje = 'Credenciales incorrectas (usuario/contraseña SQL Server).';
    else if (mensaje.includes('Cannot open database'))
      mensaje = `Base de datos "${config.database}" no encontrada o sin acceso.`;

    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: mensaje }),
    };
  }
};
