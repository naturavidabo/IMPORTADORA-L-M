# Importadora L&M: reglas de salida a ventas

## Sucursales y accesos
Una ficha de producto se puede reutilizar. Los costos, cantidades, ventas y precios son de cada sucursal; cada encargado fija sus precios de detalle y por mayor. Nada de eso se comparte por defecto: antes de activar las cuentas, hay que sustituir los permisos previos de compartición de stock por permisos expresos y verificar la privacidad de costos.

No es necesario recabar correos por anticipado: cada persona usa su propio correo para registrarse, verifica el buzón y crea su contraseña. La cuenta queda sin perfil operativo hasta que un administrador verifica la solicitud y asigna la sucursal. El candidato bloquea el autoaprovisionamiento de roles en la base, pero todavía no incluye pantalla administrativa de aprobación ni un envío de invitaciones. Para aprovisionar una cuenta verificada en pruebas, el propietario del proyecto asigna su perfil desde Supabase; no almacena contraseñas en profiles.

## Costeo y venta
Los gastos comunes se dividen por el total de unidades y se agregan al FOB convertido a BOB. Los gastos de comercialización se separan del costo puesto en Bolivia; los precios de detalle y mayorista se definen por sucursal.

El candidato guarda cada venta, detalle, descuento de stock y movimiento en una sola transacción. El precio se vuelve a verificar en el servidor. El recibo PDF solo usa la respuesta de una venta confirmada y no incluye costos ni márgenes. Es un recibo comercial, no una factura fiscal. Quedan pendientes cobros parciales y recibos históricos.

## Antes de publicar
- Aplicar la migración solo en un entorno aislado, junto con el frontend; la app publicada anterior usa un flujo incompatible.
- Probar las cuentas y el alcance por sucursal con perfiles autorizados, el reintento de venta y la descarga del PDF en Android. La sesión de prueba debe tener la contraseña ya activada.
- Migrar también la recepción de importaciones a una transacción y verificar la no duplicación antes de cargar mercadería real.
- Verificar caché de PWA y separar ajustes comerciales por sucursal. No habilitar servicios de pago.
