# Candidata L&M 1.6

Verificado en PostgreSQL aislado con estructura de tablas obtenida del proyecto real: recepción y reintento, costeo de los cuatro productos y 66 unidades del lote facilitado, venta y reintento, historial, cierre y una segunda sucursal sin acceso a esa ficha; además, correo sin confirmar rechazado, solicitud sin acceso y asignación por administrador. No se registraron ventas ni usuarios en producción.

Se generó un PDF de catálogo en local y se comprobó el texto: ficha técnica, contenido y diferencias, precio mayorista y mínimo; no incluía costo interno ni stock exacto. El ejemplo PDF no verifica el flujo de cargar una fotografía ni de compartir en Android.

La venta muestra comprobante opcional desde la pantalla de ventas. En esta candidata se conserva disponible durante la sesión, no como impresión desde el historial. Los enlaces de correo se deben comprobar con el sitio publicado antes del alta de usuarios. El caché queda restringido al nombre y ruta de Importadora L&M. El acceso a las filas privadas de inventario se restringe a la propia sucursal; la red entre sucursales debe revisarse antes de abrir ventas entre negocios.

Pendiente antes de publicar: prueba real de acceso por correo, subida de una imagen y uso móvil; coordinar código y migración porque la versión anterior escribe ventas directamente. No aplicar la migración por separado sobre la aplicación anterior.
