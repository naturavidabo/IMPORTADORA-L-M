# Lotes y archivos en Importadora L&M

Cada sucursal puede crear una compra local o una importación. Se puede reutilizar una ficha de producto, pero el stock, compras y precios corresponden a la sucursal. Las cantidades son enteras: para telas, usar piezas o rollos hasta incorporar una unidad fraccionaria.

La recepción fija el costo por lote y suma los productos en una sola transacción. Las ventas salen del stock previo sin lote primero y, luego, de los lotes trazados más antiguos. No se atribuyen compras anteriores retroactivamente. La ficha conserva el costo recibido, ventas, costo vendido, unidades y ganancia bruta, sin estimar gastos comerciales no registrados.

Cuando quedan cero unidades, el lote se muestra como Finalizado. Archivar es manual y lo mueve a Historial sin borrarlo. Se bloquea el cambio directo de stock de productos con saldo trazado. Quedan pendientes las devoluciones y los traslados entre sucursales con traspaso de costo.

Validar frontend y migración juntos en una base aislada antes de publicar. El comparador de precios sugerido no se añadió en este cambio.
