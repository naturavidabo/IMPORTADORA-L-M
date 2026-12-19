# Importadora L&M: reglas de salida a ventas

## Costeo interno
Los gastos comunes se dividen por el total de unidades y se agregan al FOB convertido a BOB. Guardar el detalle del lote sin redondear cada unidad antes de sumar; mostrar dos decimales. Los gastos de comercialización (empaque, comisión, entrega) se separan del costo puesto en Bolivia; los precios al detalle y mayorista se definen aparte.

## Perfiles propuestos
- Administrador general: asigna roles y sucursales, ve inventario y costos de todas las sucursales.
- Encargado de sucursal: puede recibir lotes, ver costos y fijar precios solo en su sucursal.
- Vendedor: registra ventas y emite recibos en la sucursal asignada; no cambia costos, inventario manual ni permisos.

Usar una cuenta individual por persona. El servidor asigna rol y sucursal previa aprobación; el registro público no debe conceder acceso. Antes de activar este flujo, inspeccionar los permisos existentes, integrar invitaciones y probar las restricciones de base de datos con cada rol. No insertar perfiles automáticamente.

## Antes de publicar
- Migrar venta y recepción a operaciones de base de datos indivisibles y resistentes a reintentos.
- Generar el recibo a partir de la venta confirmada, no de los datos temporales del carrito; excluir costos y márgenes. Distinguir un recibo de una factura.
- Confirmar la política de acceso por sucursal y verificar desde el celular antes de publicar.
