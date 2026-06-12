# JFK · Consulta de Artículos SAP B1

Web que consulta stock, precios y costos de artículos directamente desde
la base de datos SQL Server de SAP Business One.

---

## Estructura del proyecto

```
sap-consulta/
├── netlify.toml                    ← configuración de Netlify
├── package.json                    ← dependencia: mssql
├── public/
│   └── index.html                  ← la web
└── netlify/
    └── functions/
        └── sap-item.js             ← función que conecta a SQL Server
```

---

## Despliegue en Netlify (paso a paso)

### 1. Subir a GitHub
```bash
git init
git add .
git commit -m "SAP articulos consulta"
git remote add origin https://github.com/TU_USUARIO/sap-consulta.git
git push -u origin main
```

### 2. Conectar en Netlify
- Entra a https://app.netlify.com → **Add new site → Import from Git**
- Selecciona tu repositorio
- Build command: (dejar vacío)
- Publish directory: `public`
- Functions directory: `netlify/functions`
- Clic en **Deploy site**

### 3. Variables de entorno (RECOMENDADO)
En Netlify → **Site settings → Environment variables**, agrega:

| Variable            | Valor                          |
|---------------------|-------------------------------|
| `SAP_SQL_SERVER`    | IP pública de tu SQL Server   |
| `SAP_SQL_PORT`      | 1433 (o el que uses)          |
| `SAP_SQL_DATABASE`  | Nombre de la BD SAP (ej: SBO_JFKINTL) |
| `SAP_SQL_USER`      | Usuario SQL Server            |
| `SAP_SQL_PASSWORD`  | Contraseña                    |

Si configuras las variables de entorno, el panel de configuración
en la web puede quedar vacío — la función las toma automáticamente.

### 4. Redeploy
Después de agregar las variables, haz un redeploy desde Netlify.

---

## Seguridad

- Las credenciales viajan de la web → función Netlify por HTTPS.
- La función corre en los servidores de Netlify (no en el browser).
- Asegúrate de que el puerto 1433 de tu SQL Server solo acepte
  conexiones desde las IPs de Netlify (opcional pero recomendado):
  https://docs.netlify.com/edge-network/edge-locations/

---

## Tablas SAP B1 que consulta

| Tabla  | Contenido                        |
|--------|----------------------------------|
| OITM   | Maestro de artículos             |
| OITB   | Grupos de artículos              |
| ITM1   | Listas de precios (usa lista 26) |
| OITW   | Stock por almacén                |
| OWHS   | Maestro de almacenes             |

Para cambiar la lista de precios Kennedy (actualmente #26),
edita la línea en `sap-item.js`:
```js
AND T2.PriceList = 26
```

---

## Campos adicionales (FOB/CIF)

Si tu SAP tiene campos de usuario U_FOB y U_CIF en OITM, aparecerán
automáticamente. Si no los tienes, puedes eliminar esas líneas del query
en `sap-item.js` sin problema.
