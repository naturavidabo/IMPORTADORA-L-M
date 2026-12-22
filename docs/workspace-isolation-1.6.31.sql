begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
-- El modelo actual usa branch_id como frontera de un espacio con un único propietario.
do $$
begin
 if exists(select 1 from public.profiles group by branch_id having count(*)>1)
 or exists(select 1 from public.profiles where branch_id is null)
 or exists(select 1 from public.products p left join public.profiles pr on pr.id=p.created_by where pr.id is null)
 or exists(select 1 from public.inventory i join public.products p on p.id=i.product_id join public.profiles pr on pr.id=p.created_by where pr.branch_id<>i.branch_id)
 or exists(select 1 from public.stock_sharing)
 or exists(select 1 from public.stock_requests)
 then raise exception 'Hay relaciones compartidas o sin propietario; se necesita reconciliación antes de aislar.'; end if;
end $$;
alter table public.branches add column lm_workspace_label text;
create unique index lm_single_owner_workspace on public.profiles(branch_id);
alter table public.products alter column created_by set not null;
alter table public.products drop constraint products_code_key;
alter table public.products add constraint lm_owner_code_unique unique(created_by,code);

create or replace function public.lm_create_workspace(p_name text,p_workspace text)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); workspace uuid;
begin
 if u is null or not exists(select 1 from auth.users where id=u and email_confirmed_at is not null)
 then raise exception 'Confirma tu correo antes de abrir tu espacio.'; end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 120
 or p_workspace is null or char_length(btrim(p_workspace)) not between 1 and 100
 then raise exception 'Revisa tu nombre y el nombre del negocio.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text, 0));
 select branch_id into workspace from public.profiles where id=u;
 if found then
  if workspace is null then raise exception 'La cuenta existente necesita revisión.'; end if;
  return workspace;
 end if;
 workspace:=pg_catalog.gen_random_uuid();
 insert into public.branches(id,name,active,lm_workspace_label)
 values(workspace,'LM-'||workspace::text,true,btrim(p_workspace));
 insert into public.profiles(id,display_name,branch_id,role,must_change_password)
 values(u,btrim(p_name),workspace,'manager',false);
 delete from public.lm_join_requests where user_id=u;
 return workspace;
end $$;
revoke all on function public.lm_create_workspace(text,text) from public,anon,authenticated;
grant execute on function public.lm_create_workspace(text,text) to authenticated;

create or replace function public.lm_workspace_id()
returns uuid language sql stable security definer set search_path='' as $$
 select p.branch_id from public.profiles p join public.branches b on b.id=p.branch_id
 where p.id=auth.uid() and b.active and not p.must_change_password
$$;
revoke all on function public.lm_workspace_id() from public,anon,authenticated;
grant execute on function public.lm_workspace_id() to authenticated;

create or replace function public.lm_catalog_right(p_manage boolean default false,p_owner uuid default null)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p join public.branches b on b.id=p.branch_id and b.active
 where p.id=auth.uid() and not p.must_change_password
 and (not p_manage or p.role in ('admin','manager'))
 and (p_owner is null or p_owner=p.id))
$$;
revoke all on function public.lm_catalog_right(boolean,uuid) from public,anon,authenticated;
grant execute on function public.lm_catalog_right(boolean,uuid) to authenticated;

create or replace function public.lm_product_in_workspace(p_product uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.products p where p.id=p_product and p.created_by=auth.uid()
 and public.lm_workspace_id() is not null)
$$;
revoke all on function public.lm_product_in_workspace(uuid) from public,anon,authenticated;
grant execute on function public.lm_product_in_workspace(uuid) to authenticated;

drop policy branches_public_active_read on public.branches;
drop policy branches_read on public.branches;
create policy lm_workspace_branch_read on public.branches for select to authenticated
using (id=public.lm_workspace_id());

create policy lm_products_workspace_guard on public.products as restrictive for all to authenticated
using (created_by=auth.uid() and public.lm_workspace_id() is not null)
with check (created_by=auth.uid() and public.lm_workspace_id() is not null);
create policy lm_images_workspace_guard on public.product_images as restrictive for all to authenticated
using (created_by=auth.uid() and public.lm_product_in_workspace(product_id))
with check (created_by=auth.uid() and public.lm_product_in_workspace(product_id));
create policy lm_inventory_workspace_guard on public.inventory as restrictive for all to authenticated
using (branch_id=public.lm_workspace_id() and public.lm_product_in_workspace(product_id))
with check (branch_id=public.lm_workspace_id() and public.lm_product_in_workspace(product_id)
and (lm_merged_into is null or public.lm_product_in_workspace(lm_merged_into)));
create policy lm_movements_workspace_guard on public.inventory_movements as restrictive for all to authenticated
using (branch_id=public.lm_workspace_id() and public.lm_product_in_workspace(product_id))
with check (branch_id=public.lm_workspace_id() and public.lm_product_in_workspace(product_id));
create policy lm_sales_workspace_guard on public.sales as restrictive for all to authenticated
using (branch_id=public.lm_workspace_id()) with check (branch_id=public.lm_workspace_id());
create policy lm_sale_items_workspace_guard on public.sale_items as restrictive for all to authenticated
using (public.lm_workspace_id() is not null and exists(select 1 from public.sales s where s.id=sale_id and s.branch_id=public.lm_workspace_id()))
with check (public.lm_product_in_workspace(product_id) and exists(select 1 from public.sales s where s.id=sale_id and s.branch_id=public.lm_workspace_id()));
create policy lm_import_batches_workspace_guard on public.import_batches as restrictive for all to authenticated
using (branch_id=public.lm_workspace_id()) with check (branch_id=public.lm_workspace_id());
create policy lm_import_batch_items_workspace_guard on public.import_batch_items as restrictive for all to authenticated
using (public.lm_product_in_workspace(product_id) and exists(select 1 from public.import_batches b where b.id=batch_id and b.branch_id=public.lm_workspace_id()))
with check (public.lm_product_in_workspace(product_id) and exists(select 1 from public.import_batches b where b.id=batch_id and b.branch_id=public.lm_workspace_id()));
create policy lm_import_items_workspace_guard on public.import_items as restrictive for all to authenticated
using (public.lm_product_in_workspace(product_id) and exists(select 1 from public.import_batches b where b.id=import_batch_id and b.branch_id=public.lm_workspace_id()))
with check (public.lm_product_in_workspace(product_id) and exists(select 1 from public.import_batches b where b.id=import_batch_id and b.branch_id=public.lm_workspace_id()));

-- Redes y aprobación antigua no se combinan con espacios independientes.
create policy lm_no_cross_workspace_requests on public.stock_requests as restrictive for all to authenticated using(false) with check(false);
create policy lm_no_cross_workspace_sharing on public.stock_sharing as restrictive for all to authenticated using(false) with check(false);
revoke execute on function public.accept_stock_request(uuid),public.reject_stock_request(uuid),public.receive_stock_request(uuid),public.lm_request_access(text,uuid),public.lm_approve_access(uuid,uuid),public.lm_pending_access() from public,anon,authenticated;

-- Storage: el bucket debe hacerse PRIVADO usando la API/panel de Storage.
-- Una política RLS no protege una URL pública. No se eliminan objetos ni se reescriben rutas.
drop policy product_images_storage_read on storage.objects;
create policy lm_private_product_image_read on storage.objects for select to authenticated
using (bucket_id='product-images' and split_part(name,'/',1)=auth.uid()::text and public.lm_workspace_id() is not null);
-- Las políticas existentes de insert/delete ya comprueban el prefijo del usuario.


-- Defense in depth: prevent cross-owner product references even when a legitimate
-- SECURITY DEFINER RPC performs an insert/update, bypassing RLS.
do $lm$
begin
 if exists(select 1 from public.import_batch_items x join public.import_batches b on b.id=x.batch_id join public.products p on p.id=x.product_id left join public.profiles o on o.id=p.created_by where o.branch_id is distinct from b.branch_id)
 or exists(select 1 from public.import_items x join public.import_batches b on b.id=x.import_batch_id join public.products p on p.id=x.product_id left join public.profiles o on o.id=p.created_by where o.branch_id is distinct from b.branch_id)
 or exists(select 1 from public.sale_items x join public.sales s on s.id=x.sale_id join public.products p on p.id=x.product_id left join public.profiles o on o.id=p.created_by where o.branch_id is distinct from s.branch_id)
 or exists(select 1 from public.inventory_movements x join public.products p on p.id=x.product_id left join public.profiles o on o.id=p.created_by where o.branch_id is distinct from x.branch_id)
 then raise exception 'Hay referencias cruzadas históricas. Reconciliar en staging primero.'; end if;
end $lm$;
create or replace function public.lm_guard_workspace_product_reference()
returns trigger language plpgsql security definer set search_path='' as $lm$
declare target uuid; owner_space uuid; merged_space uuid;
begin
 if tg_table_name='inventory' or tg_table_name='inventory_movements' or tg_table_name='lm_lot_stock' then
  target:=new.branch_id;
 elsif tg_table_name='import_batch_items' then
  select branch_id into target from public.import_batches where id=new.batch_id;
 elsif tg_table_name='import_items' then
  select branch_id into target from public.import_batches where id=new.import_batch_id;
 elsif tg_table_name='sale_items' then
  select branch_id into target from public.sales where id=new.sale_id;
 else raise exception 'Tabla no contemplada en el aislamiento';
 end if;
 select o.branch_id into owner_space from public.products p join public.profiles o on o.id=p.created_by where p.id=new.product_id;
 if target is null or owner_space is distinct from target then raise exception 'Producto fuera de tu espacio'; end if;
 if tg_table_name='inventory' then
  if new.lm_merged_into is not null then
   select o.branch_id into merged_space from public.products p join public.profiles o on o.id=p.created_by where p.id=new.lm_merged_into;
   if merged_space is distinct from target then raise exception 'Modelo fuera de tu espacio'; end if;
  end if;
 end if;
 return new;
end $lm$;
revoke all on function public.lm_guard_workspace_product_reference() from public,anon,authenticated;
create trigger lm_workspace_product_reference before insert or update of branch_id,product_id,lm_merged_into on public.inventory for each row execute function public.lm_guard_workspace_product_reference();
create trigger lm_workspace_product_reference before insert or update of branch_id,product_id on public.inventory_movements for each row execute function public.lm_guard_workspace_product_reference();
create trigger lm_workspace_product_reference before insert or update of branch_id,product_id on public.lm_lot_stock for each row execute function public.lm_guard_workspace_product_reference();
create trigger lm_workspace_product_reference before insert or update of batch_id,product_id on public.import_batch_items for each row execute function public.lm_guard_workspace_product_reference();
create trigger lm_workspace_product_reference before insert or update of import_batch_id,product_id on public.import_items for each row execute function public.lm_guard_workspace_product_reference();
create trigger lm_workspace_product_reference before insert or update of sale_id,product_id on public.sale_items for each row execute function public.lm_guard_workspace_product_reference();


-- Official Storage advisor documents changing the public flag. Object paths/data remain intact.
update storage.buckets set public=false where id='product-images';
-- Check the security change against both existing accounts before commit.
create temp table lm_release_check on commit drop as
 select p.id, p.branch_id, (select count(*) from public.products x where x.created_by=p.id and x.active) expected_products,
 (select count(*) from public.product_images x where x.created_by=p.id) expected_images
 from public.profiles p where not p.must_change_password;
grant select on lm_release_check to authenticated;
set local role authenticated;
do $verify$
declare a record;
begin
 for a in select * from lm_release_check loop
  perform set_config('request.jwt.claim.sub',a.id::text,true);
  if auth.uid() is distinct from a.id or public.lm_workspace_id() is distinct from a.branch_id then raise exception 'Workspace check failed'; end if;
  if (select count(*) from public.products)<>a.expected_products or exists(select 1 from public.products where created_by is distinct from a.id) then raise exception 'Product isolation failed'; end if;
  if (select count(*) from public.product_images)<>a.expected_images or exists(select 1 from public.product_images where created_by is distinct from a.id) then raise exception 'Image isolation failed'; end if;
  if exists(select 1 from public.inventory where branch_id is distinct from a.branch_id) or exists(select 1 from public.sales where branch_id is distinct from a.branch_id) or exists(select 1 from public.import_batches where branch_id is distinct from a.branch_id) then raise exception 'Business isolation failed'; end if;
  if exists(select 1 from storage.objects where bucket_id='product-images' and split_part(name,'/',1)<>a.id::text) then raise exception 'Storage isolation failed'; end if;
 end loop;
end $verify$;
reset role;
do $verify$
begin
 if exists(select 1 from storage.buckets where id='product-images' and public) then raise exception 'Storage still public'; end if;
 if has_function_privilege('anon','public.lm_create_workspace(text,text)','execute') then raise exception 'Anonymous creation allowed'; end if;
end $verify$;
commit;
