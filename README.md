# Panel de Trabajos

Panel para registrar trabajos (reels de Instagram con fotos antes/después) por cliente, con roles de admin y vendedor, links de invitado de solo lectura y una bandeja que trae mails de Gmail.

## Estructura

- `web/` — la app (HTML + JS, sin compilación). Es la carpeta que se publica en Netlify.
- `supabase/schema.sql` — tablas, permisos (RLS), vista de invitado y almacenamiento de fotos.
- `supabase/functions/admin-users` — crea y edita vendedores (solo admin).
- `supabase/functions/ingest-mail` — recibe los mails que manda el script de Gmail de cada vendedor.
- `netlify.toml` — le indica a Netlify que publique la carpeta `web`.

## Puesta en marcha

1. **Supabase**: el proyecto "Panel Trabajos" ya tiene aplicado `schema.sql` y las dos funciones. Para otro proyecto, correr `schema.sql` en el SQL Editor, desplegar las funciones (`ingest-mail` sin verificación de JWT) y cambiar `SB_URL` y `SB_KEY` al principio de `web/app.js`.
2. **Primer usuario = admin**: en Supabase → Authentication → Users → Add user (con *Auto Confirm User*). Los vendedores se crean después desde la app.
3. **Netlify**: conectar este repositorio. `netlify.toml` ya indica publicar `web/` sin comando de build.
4. **Gmail**: cada vendedor, en *Bandeja de mails*, carga sus remitentes destacados, copia el script, lo pega en script.google.com y ejecuta `instalar` una vez. Revisa el Gmail cada 12 horas.

La clave que está en `web/app.js` es la clave **pública** de Supabase: puede estar en el repositorio. Nunca subas la `service_role` key.
