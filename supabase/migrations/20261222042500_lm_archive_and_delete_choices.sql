-- Archive preserves stock, receipts and purchase history. No row is removed by applying this migration.
create or replace function public.lm_archive_model(p_branch_id uuid,p_ids uuid[])
returns integer language plpgsql security invoker set search_path=''
as $$
declare id_to_archive uuid; n integer:=0; d public.inventory%rowtype; p public.products%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles pr where pr.id=auth.uid() and pr.branch_id=p_branch_id) then raise exception 'Sucursal no autorizada'; end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 30 then raise exception 'Indica variantes válidas'; end if;
 foreach id_to_archive in array p_ids loop
  select * into strict p from public.products where id=id_to_archive;
  if not public.lm_catalog_right(true,p.created_by) then raise exception 'Sin permiso'; end if;
  select * into strict d from public.inventory where product_id=id_to_archive and branch_id=p_branch_id and not lm_archived for update;
  update public.inventory set lm_archived=true,catalog_included=false,updated_at=now() where product_id=id_to_archive and branch_id=p_branch_id;
  n:=n+1;
 end loop;
 return n;
end
$$;
revoke all on function public.lm_archive_model(uuid,uuid[]) from public,anon;
grant execute on function public.lm_archive_model(uuid,uuid[]) to authenticated;
-- Prevent stale carts from moving quantities of an archived item.
create function public.lm_guard_archived_inventory() returns trigger language plpgsql security invoker set search_path=''
as $$begin
 if old.lm_archived and new.lm_archived and old.stock is distinct from new.stock then raise exception 'La ficha está archivada. Restáurala antes de mover su stock.'; end if;
 return new;
end$$;
create trigger lm_guard_archived_inventory before update of stock on public.inventory for each row execute function public.lm_guard_archived_inventory();
-- The definer is narrowly scoped because ordinary branch RLS hides inventory in other branches.
-- Historic references and independent branch inventories must be checked globally before a permanent removal.
create function public.lm_delete_model_permanently(p_branch_id uuid,p_ids uuid[])
returns integer language plpgsql security definer set search_path=''
as $$
declare v_actor uuid:=auth.uid(); pid uuid; p public.products%rowtype; n integer:=0;
begin
 if v_actor is null or not exists(select 1 from public.profiles pr where pr.id=v_actor and pr.branch_id=p_branch_id and pr.role in ('admin','manager')) then raise exception 'Sucursal o usuario no autorizado'; end if;
 if coalesce(cardinality(p_ids),0) not between 1 and 30 or (select count(distinct x) from unnest(p_ids) x)<>cardinality(p_ids) then raise exception 'Selecciona variantes válidas'; end if;
 -- Validate all affected products and block new dependent references while validating.
 foreach pid in array p_ids loop
  select * into strict p from public.products where id=pid for update;
  if p.created_by is distinct from v_actor then raise exception 'Solo el propietario puede borrar esta ficha definitivamente'; end if;
  perform 1 from public.inventory i where i.product_id=pid and i.branch_id=p_branch_id for update;
  if not found then raise exception 'Esta ficha no pertenece a tu inventario'; end if;
  if exists(select 1 from public.inventory i where i.product_id=pid and i.branch_id<>p_branch_id) then raise exception 'Otra sucursal utiliza esta ficha. Archívala en tu sucursal.'; end if;
  if exists(select 1 from public.sale_items where product_id=pid) or exists(select 1 from public.inventory_movements where product_id=pid) or exists(select 1 from public.stock_requests where product_id=pid) or exists(select 1 from public.import_batch_items where product_id=pid) or exists(select 1 from public.import_items where product_id=pid) or exists(select 1 from public.lm_lot_stock where product_id=pid) then raise exception 'La ficha tiene historial. Archívala para conservarlo.'; end if;
 end loop;
 foreach pid in array p_ids loop
  delete from public.products where id=pid; n:=n+1;
 end loop;
 return n;
end
$$;
revoke all on function public.lm_delete_model_permanently(uuid,uuid[]) from public,anon;
grant execute on function public.lm_delete_model_permanently(uuid,uuid[]) to authenticated;
