# Confirmación de registro — Importadora L&M

La configuración de Authentication → Email Templates no forma parte del código de GitHub. Este archivo es una propuesta para el proyecto kdjinqejuqpapgekhxkd, no un cambio aplicado.

Plantilla **Confirm signup** (no modificar Reset password):

Asunto: Confirma tu correo en Importadora L&M

```html
<h2>Confirma tu correo</h2>
<p>Ingresa este código en Importadora L&amp;M:</p>
<p style="font-size:24px;font-weight:bold">{{ .Token }}</p>
<p>Si prefieres confirmar mediante enlace:</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar correo</a></p>
<p>Si no solicitaste crear esta cuenta, ignora este mensaje.</p>
```

El nuevo formulario acepta código de 6 u 8 dígitos o confirmación mediante el enlace. El proveedor SMTP y la plantilla activa deben comprobarse en Supabase. No desactivar confirmación de correo ni modificar manualmente auth.users. El SMTP predeterminado tiene restricciones de destinatarios y entrega; configurar un proveedor propio para usuarios externos cuando corresponda.

Configuración: https://supabase.com/dashboard/project/kdjinqejuqpapgekhxkd/auth/templates
SMTP: https://supabase.com/dashboard/project/kdjinqejuqpapgekhxkd/auth/smtp
