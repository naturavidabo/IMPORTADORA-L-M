-- Staging only. Requires at least two verified, active profiles and seeded
-- products/images in each workspace. No actual inventory or sales writes.
begin;
create temporary table lm_test_accounts as
 select row_number() over(order by p.id) n,p.id,p.branch_id
 from public.profiles p join public.branches b on b.id=p.branch_id and b.active
 where not p.must_change_password
 order by p.id limit 2;
do $$
begin
 if (select count(*) from lm_test_accounts)<>2 then raise exception 'Faltan dos cuentas de prueba'; end if;
 if exists(select 1 from lm_test_accounts a where not exists(select 1 from public.products p where p.created_by=a.id and p.active))
 then raise exception 'Carga un producto activo en cada cuenta antes de probar'; end if;
 if exists(select 1 from storage.buckets where id='product-images' and public) then raise exception 'Bucket todavía público'; end if;
 if has_function_privilege('anon','public.lm_create_workspace(text,text)','execute') then raise exception 'RPC accesible sin autenticar'; end if;
 if has_function_privilege('authenticated','public.lm_approve_access(uuid,uuid)','execute') or has_function_privilege('authenticated','public.accept_stock_request(uuid)','execute') then raise exception 'RPC legado aún habilitado'; end if;
end $$;
grant select on lm_test_accounts to authenticated;
set local role authenticated;
do $$
declare a record; own uuid;
begin
 for a in select * from lm_test_accounts loop
  perform set_config('request.jwt.claim.sub',a.id::text,true);
  if auth.uid() is distinct from a.id then raise exception 'No se pudo simular JWT'; end if;
  own:=public.lm_workspace_id();
  if own is distinct from a.branch_id then raise exception 'Workspace incorrecto'; end if;
  if not exists(select 1 from public.products where created_by=a.id) then raise exception 'No se ven productos propios'; end if;
  if exists(select 1 from public.products where created_by is distinct from a.id) then raise exception 'Catálogo cruzado'; end if;
  if exists(select 1 from public.product_images where created_by is distinct from a.id) then raise exception 'Imágenes cruzadas'; end if;
  if exists(select 1 from public.inventory where branch_id is distinct from own) then raise exception 'Stock cruzado'; end if;
  if exists(select 1 from public.sales where branch_id is distinct from own) then raise exception 'Ventas cruzadas'; end if;
  if exists(select 1 from public.import_batches where branch_id is distinct from own) then raise exception 'Compras cruzadas'; end if;
  if exists(select 1 from public.branches where id is distinct from own) then raise exception 'Directorio cruzado'; end if;
  if exists(select 1 from public.profiles where id is distinct from a.id) then raise exception 'Perfil cruzado'; end if;
  if exists(select 1 from storage.objects where bucket_id='product-images' and split_part(name,'/',1)<>a.id::text) then raise exception 'Objetos de otra cuenta'; end if;
 end loop;
 raise notice 'PASS: lectura aislada para dos cuentas';
end $$;
reset role;
rollback;
-- Pendiente adicional: pruebas negativas de UPDATE/INSERT y RPC con cuentas
-- reales, verificación Auth y Storage HTTP, no sólo impersonación SQL.
