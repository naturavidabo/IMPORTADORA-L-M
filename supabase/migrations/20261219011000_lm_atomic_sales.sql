-- Candidata: aplicar junto con el nuevo frontend en un entorno aislado.
begin;
alter table public.sales add column if not exists lm_order jsonb;
alter table public.sale_items add column if not exists lm_product_label text;

-- Solo un administrador del proyecto aprovisiona el perfil y su sucursal.
drop policy if exists profiles_self_insert on public.profiles;
drop policy if exists profiles_self_update on public.profiles;
drop policy if exists sales_own_insert on public.sales;
drop policy if exists sale_items_own_insert on public.sale_items;

alter table public.inventory
 add column if not exists lm_specs text not null default '' check (char_length(lm_specs)<=360),
 add column if not exists lm_contents text not null default '' check (char_length(lm_contents)<=240),
 add column if not exists lm_differences text not null default '' check (char_length(lm_differences)<=240),
 add column if not exists lm_sell_expense numeric(12,2) not null default 0 check (lm_sell_expense>=0),
 add column if not exists lm_wholesale_min integer not null default 1 check (lm_wholesale_min between 1 and 999999);
create table if not exists public.lm_join_requests(
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null check(char_length(display_name) between 1 and 120),
 branch_id uuid not null references public.branches(id),
 created_at timestamptz not null default now()
);
alter table public.lm_join_requests enable row level security;
revoke all on public.lm_join_requests from public,anon,authenticated;
create or replace function public.lm_request_access(p_name text,p_branch uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not exists(select 1 from auth.users u where u.id=v_user and u.email_confirmed_at is not null)
 or exists(select 1 from public.profiles p where p.id=v_user)
 or not exists(select 1 from public.branches b where b.id=p_branch and b.active)
 or p_name is null or char_length(btrim(p_name)) not between 1 and 120
 then raise exception 'Verifica tu correo y revisa nombre y sucursal.'; end if;
 insert into public.lm_join_requests(user_id,display_name,branch_id) values(v_user,btrim(p_name),p_branch)
 on conflict(user_id) do update set display_name=excluded.display_name,branch_id=excluded.branch_id;
 return true;
end; $$;
create or replace function public.lm_pending_access() returns table(user_id uuid,display_name text,branch_id uuid,branch_name text,email text)
language sql stable security definer set search_path='' as $$
 select r.user_id,r.display_name,r.branch_id,b.name,u.email::text from public.lm_join_requests r
 join public.branches b on b.id=r.branch_id join auth.users u on u.id=r.user_id and u.email_confirmed_at is not null
 where exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and not p.must_change_password)
 and not exists(select 1 from public.profiles p where p.id=r.user_id)
 order by r.created_at
$$;
create or replace function public.lm_approve_access(p_user uuid,p_branch uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_request public.lm_join_requests%rowtype;
begin
 if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and not p.must_change_password)
 or not exists(select 1 from public.branches b where b.id=p_branch and b.active)
 then raise exception 'Solo administración puede asignar la sucursal.'; end if;
 select * into v_request from public.lm_join_requests where user_id=p_user for update;
 if not found or not exists(select 1 from auth.users u where u.id=p_user and u.email_confirmed_at is not null)
 then raise exception 'No hay una solicitud verificada.'; end if;
 insert into public.profiles(id,display_name,branch_id,role,must_change_password)
 values(p_user,v_request.display_name,p_branch,'manager',false);
 delete from public.lm_join_requests where user_id=p_user;
 return true;
end; $$;
revoke all on function public.lm_request_access(text,uuid),public.lm_pending_access(),public.lm_approve_access(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lm_request_access(text,uuid),public.lm_pending_access(),public.lm_approve_access(uuid,uuid) to authenticated;
-- La ficha compartida puede contener el producto, no la fila comercial de otra sucursal.
drop policy if exists inventory_read on public.inventory;
create policy inventory_read on public.inventory for select to authenticated
 using (branch_id=(select p.branch_id from public.profiles p where p.id=(select auth.uid())));
-- Solo cuentas aprobadas gestionan fichas y fotos. El catálogo se puede leer entre miembros aprobados.
create or replace function public.lm_catalog_right(p_manage boolean default false,p_owner uuid default null)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p join public.branches b on b.id=p.branch_id and b.active
  where p.id=auth.uid() and not p.must_change_password and
   (not p_manage or (p.role in ('admin','manager') and (p_owner is null or p_owner=p.id or p.role='admin'))))
$$;
revoke all on function public.lm_catalog_right(boolean,uuid) from public,anon,authenticated;
grant execute on function public.lm_catalog_right(boolean,uuid) to authenticated;

drop policy if exists products_read on public.products;
drop policy if exists products_insert on public.products;
drop policy if exists products_team_update on public.products;
drop policy if exists products_update_admin on public.products;
drop policy if exists products_delete_admin on public.products;
create policy products_read on public.products for select to authenticated using (active and (select public.lm_catalog_right()));
create policy products_insert on public.products for insert to authenticated with check (created_by=(select auth.uid()) and (select public.lm_catalog_right(true)));
create policy products_own_update on public.products for update to authenticated
 using (public.lm_catalog_right(true,coalesce(created_by,'00000000-0000-0000-0000-000000000000'::uuid)))
 with check (public.lm_catalog_right(true,coalesce(created_by,'00000000-0000-0000-0000-000000000000'::uuid)));
-- Sin borrado desde la aplicación; se conserva historia de lotes/ventas.

drop policy if exists product_images_admin_manage on public.product_images;
drop policy if exists product_images_read on public.product_images;
drop policy if exists product_images_team_insert on public.product_images;
drop policy if exists product_images_team_update on public.product_images;
drop policy if exists product_images_team_delete on public.product_images;
create policy product_images_read on public.product_images for select to authenticated using ((select public.lm_catalog_right()));
create policy product_images_own_insert on public.product_images for insert to authenticated
 with check (created_by=(select auth.uid()) and exists(select 1 from public.products p where p.id=product_id and public.lm_catalog_right(true,p.created_by)));
create policy product_images_own_update on public.product_images for update to authenticated
 using (public.lm_catalog_right(true,created_by))
 with check (public.lm_catalog_right(true,created_by) and exists(select 1 from public.products p where p.id=product_id and public.lm_catalog_right(true,p.created_by)));

drop policy if exists product_images_storage_insert on storage.objects;
drop policy if exists product_images_storage_update on storage.objects;
drop policy if exists product_images_storage_delete on storage.objects;
create policy product_images_storage_insert on storage.objects for insert to authenticated
 with check (bucket_id='product-images' and split_part(name,'/',1)=(select auth.uid())::text and (select public.lm_catalog_right(true)));
create policy product_images_storage_delete on storage.objects for delete to authenticated
 using (bucket_id='product-images' and split_part(name,'/',1)=(select auth.uid())::text and (select public.lm_catalog_right(true)));
-- Las fotos comerciales conservan su lectura pública. No se suben documentos privados.
-- Lotes trazables. El stock previo sin lote no se atribuye a compras nuevas.
alter table public.import_batches add column if not exists lm_source text not null default 'import' check (lm_source in ('import','local'));
alter table public.import_batches add column if not exists lm_archived_at timestamptz;
create table if not exists public.lm_lot_stock (
  item_id uuid primary key references public.import_batch_items(id),
  batch_id uuid not null references public.import_batches(id),
  branch_id uuid not null references public.branches(id),
  product_id uuid not null references public.products(id),
  label text not null,
  received integer not null check(received > 0),
  remaining integer not null check(remaining between 0 and received),
  unit_cost numeric not null check(unit_cost >= 0),
  received_at timestamptz not null default now()
);
create index if not exists lm_lot_stock_pick on public.lm_lot_stock(branch_id, product_id, received_at, item_id) where remaining>0;
create index if not exists lm_lot_stock_batch on public.lm_lot_stock(batch_id);
create table if not exists public.lm_lot_sales (
  lot_item_id uuid not null references public.lm_lot_stock(item_id),
  sale_item_id uuid not null references public.sale_items(id),
  quantity integer not null check(quantity>0),
  unit_cost numeric not null check(unit_cost>=0),
  unit_price numeric not null check(unit_price>0),
  primary key(lot_item_id,sale_item_id)
);
alter table public.lm_lot_stock enable row level security;
alter table public.lm_lot_sales enable row level security;
revoke all on public.lm_lot_stock,public.lm_lot_sales from public,anon,authenticated;

create or replace function public.lm_guard_tracked_inventory() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (tg_op='DELETE' or old.stock is distinct from new.stock)
    and current_setting('lm.stock_transaction',true) is distinct from 'on'
    and exists(select 1 from public.lm_lot_stock x where x.branch_id=old.branch_id and x.product_id=old.product_id and x.remaining>0)
  then raise exception 'El stock está vinculado a un lote. Usa el flujo autorizado de venta o recepción.'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end; $$;
revoke all on function public.lm_guard_tracked_inventory() from public,anon,authenticated;
drop trigger if exists lm_guard_tracked_inventory on public.inventory;
create trigger lm_guard_tracked_inventory before update of stock or delete on public.inventory
for each row execute function public.lm_guard_tracked_inventory();

create or replace function public.lm_guard_closed_purchase() returns trigger
language plpgsql security definer set search_path='' as $$
declare target uuid; prior text;
begin
  if tg_table_name='import_batches' then
    if tg_op='DELETE' then
      if old.status='received' then raise exception 'No se elimina un lote recibido.'; end if;
      return old;
    end if;
    if (new.status='received' or (tg_op='UPDATE' and old.status='received') or new.lm_archived_at is not null)
      and current_setting('lm.purchase_transaction',true) is distinct from 'on' then
      raise exception 'Usa la recepción o el archivo de lotes para este cambio.';
    end if;
    return new;
  end if;
  if tg_op='UPDATE' and new.batch_id is distinct from old.batch_id then raise exception 'El producto pertenece a otro lote.'; end if;
  target:=case when tg_op='DELETE' then old.batch_id else new.batch_id end;
  select status into prior from public.import_batches where id=target for update;
  if prior='received' then raise exception 'El costo de un lote recibido queda fijado.'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end; $$;
revoke all on function public.lm_guard_closed_purchase() from public,anon,authenticated;
drop trigger if exists lm_guard_batch on public.import_batches;
create trigger lm_guard_batch before insert or update or delete on public.import_batches
for each row execute function public.lm_guard_closed_purchase();
drop trigger if exists lm_guard_purchase_items on public.import_batch_items;
create trigger lm_guard_purchase_items before insert or update or delete on public.import_batch_items
for each row execute function public.lm_guard_closed_purchase();

create or replace function public.lm_receive_purchase(p_batch uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_user uuid:=auth.uid();
  v_batch public.import_batches%rowtype;
  v_item record;
  v_total bigint;
  v_freight numeric;
  v_duty numeric;
  v_other numeric;
  v_origin numeric;
  v_cost numeric;
begin
  select b.* into v_batch from public.import_batches b
  join public.profiles p on p.id=v_user and p.branch_id=b.branch_id
  join public.branches br on br.id=b.branch_id and br.active
  where b.id=p_batch and p.role in ('admin','manager') and not p.must_change_password
  for update of b;
  if not found then raise exception 'No tienes permiso para recibir este lote.'; end if;
  if v_batch.status='received' then
    if not exists(select 1 from public.lm_lot_stock where batch_id=p_batch) then
      raise exception 'Lote anterior: no tiene trazabilidad por unidad.';
    end if;
    return jsonb_build_object('id',p_batch,'already_received',true);
  end if;
  select sum(quantity) into v_total from public.import_batch_items where batch_id=p_batch;
  if v_total is null or v_total<=0 then raise exception 'Agrega productos antes de recibir el lote.'; end if;
  if v_batch.exchange_rate<=0 then raise exception 'El tipo de cambio no es válido.'; end if;
  v_freight:=(v_batch.freight_total_bs+v_batch.internal_logistics_bs)/v_total;
  v_duty:=v_batch.duty_total_bs/v_total;
  v_other:=v_batch.other_total_bs/v_total;
  perform set_config('lm.stock_transaction','on',true);
  perform set_config('lm.purchase_transaction','on',true);
  for v_item in select q.*,concat_ws(' · ',p.name,nullif(p.variant,'')) as product_label,p.active
      from public.import_batch_items q join public.products p on p.id=q.product_id
      where q.batch_id=p_batch order by q.product_id,q.id loop
    if not v_item.active or v_item.quantity<=0 or v_item.unit_cost_foreign<=0 then raise exception 'Revisa producto, cantidad y costo del lote.'; end if;
    v_origin:=v_item.unit_cost_foreign*v_batch.exchange_rate;
    v_cost:=v_origin+v_freight+v_duty+v_other;
    insert into public.lm_lot_stock(item_id,batch_id,branch_id,product_id,label,received,remaining,unit_cost)
      values(v_item.id,p_batch,v_batch.branch_id,v_item.product_id,v_item.product_label,v_item.quantity,v_item.quantity,v_cost);
    insert into public.inventory as inv(branch_id,product_id,stock,cost,cost_origin,logistics_cost,duty_cost,other_cost,price)
      values(v_batch.branch_id,v_item.product_id,v_item.quantity,v_cost,v_origin,v_freight,v_duty,v_other,0)
      on conflict(branch_id,product_id) do update set stock=inv.stock+excluded.stock,
        cost=(inv.cost*inv.stock+v_cost*excluded.stock)/(inv.stock+excluded.stock),
        cost_origin=(inv.cost_origin*inv.stock+v_origin*excluded.stock)/(inv.stock+excluded.stock),
        logistics_cost=(inv.logistics_cost*inv.stock+v_freight*excluded.stock)/(inv.stock+excluded.stock),
        duty_cost=(inv.duty_cost*inv.stock+v_duty*excluded.stock)/(inv.stock+excluded.stock),
        other_cost=(inv.other_cost*inv.stock+v_other*excluded.stock)/(inv.stock+excluded.stock), updated_at=now();
    update public.import_batch_items set unit_origin_bs=v_origin,allocated_freight_bs=v_freight,
      allocated_duty_bs=v_duty,allocated_other_bs=v_other,landed_unit_cost_bs=v_cost where id=v_item.id;
    insert into public.inventory_movements(branch_id,product_id,user_id,movement_type,quantity,reference_id,note)
      values(v_batch.branch_id,v_item.product_id,v_user,'entry',v_item.quantity,p_batch,'Recepción de lote');
  end loop;
  update public.import_batches set status='received',received_date=(now() at time zone 'America/La_Paz')::date where id=p_batch;
  return jsonb_build_object('id',p_batch,'already_received',false);
end; $$;
revoke all on function public.lm_receive_purchase(uuid) from public,anon,authenticated;
grant execute on function public.lm_receive_purchase(uuid) to authenticated;

create or replace function public.lm_purchase_report(p_batch uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_batch public.import_batches%rowtype; v_lines jsonb;
begin
  select b.* into v_batch from public.import_batches b join public.profiles p
    on p.id=auth.uid() and p.branch_id=b.branch_id and p.role in ('admin','manager') and not p.must_change_password
    where b.id=p_batch;
  if not found then raise exception 'No puedes ver los costos de ese lote.'; end if;
  select jsonb_agg(jsonb_build_object('label',l.label,'received',l.received,'remaining',l.remaining,
    'unit_cost',l.unit_cost,'revenue',a.revenue,'sold_cost',a.sold_cost) order by l.label,l.item_id) into v_lines
  from public.lm_lot_stock l cross join lateral (
    select coalesce(sum(s.quantity*s.unit_price),0) as revenue,coalesce(sum(s.quantity*s.unit_cost),0) as sold_cost
    from public.lm_lot_sales s where s.lot_item_id=l.item_id
  ) a where l.batch_id=p_batch;
  return jsonb_build_object('reference',v_batch.reference,'source',v_batch.lm_source,'archived_at',v_batch.lm_archived_at,'received_date',v_batch.received_date,
    'finalized',v_lines is not null and not exists(select 1 from public.lm_lot_stock where batch_id=p_batch and remaining>0),'items',coalesce(v_lines,'[]'::jsonb));
end; $$;
revoke all on function public.lm_purchase_report(uuid) from public,anon,authenticated;
grant execute on function public.lm_purchase_report(uuid) to authenticated;

create or replace function public.lm_purchase_states()
returns table(batch_id uuid,remaining bigint) language sql stable security definer set search_path='' as $$
 select l.batch_id,sum(l.remaining) from public.lm_lot_stock l join public.profiles p on p.id=auth.uid() and p.branch_id=l.branch_id
 where p.role in ('admin','manager') and not p.must_change_password group by l.batch_id
$$;
revoke all on function public.lm_purchase_states() from public,anon,authenticated;
grant execute on function public.lm_purchase_states() to authenticated;
create or replace function public.lm_archive_purchase(p_batch uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_batch public.import_batches%rowtype;
begin
  select b.* into v_batch from public.import_batches b join public.profiles p
    on p.id=auth.uid() and p.branch_id=b.branch_id and p.role in ('admin','manager') and not p.must_change_password
    where b.id=p_batch and b.status='received' for update of b;
  if not found then raise exception 'No puedes archivar ese lote.'; end if;
  if not exists(select 1 from public.lm_lot_stock where batch_id=p_batch)
    or exists(select 1 from public.lm_lot_stock where batch_id=p_batch and remaining>0) then
    raise exception 'Archiva únicamente lotes trazables y agotados.';
  end if;
  perform set_config('lm.purchase_transaction','on',true);
  update public.import_batches set lm_archived_at=coalesce(lm_archived_at,now()) where id=p_batch;
  return true;
end; $$;
revoke all on function public.lm_archive_purchase(uuid) from public,anon,authenticated;
grant execute on function public.lm_archive_purchase(uuid) to authenticated;

create or replace function public.lm_record_sale(
  p_request_id uuid, p_items jsonb, p_customer text, p_method text, p_price_type text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_branch uuid;
  v_order jsonb;
  v_existing public.sales%rowtype;
  v_item record;
  v_inventory public.inventory%rowtype;
  v_price numeric;
  v_total numeric := 0;
  v_rows jsonb := '[]'::jsonb;
  v_layer public.lm_lot_stock%rowtype;
  v_line_id uuid;
  v_tracked integer;
  v_left integer;
  v_take integer;
  v_actual_cost numeric;
begin
  select p.branch_id into v_branch from public.profiles p
  join public.branches b on b.id=p.branch_id and b.active
  where p.id=v_user and p.role in ('admin','manager','seller') and not p.must_change_password;
  if v_branch is null then raise exception 'No tienes acceso autorizado a una sucursal.'; end if;
  if p_request_id is null or p_method is null or p_method not in ('cash','qr','transfer','other')
     or p_price_type is null or p_price_type not in ('retail','wholesale')
     or char_length(coalesce(p_customer,''))>120
     or p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Revisa los datos de la venta.';
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Revisa los productos.'; end if;
  if exists(select 1 from jsonb_array_elements(p_items) j
     where jsonb_typeof(j) is distinct from 'object'
       or coalesce(j->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(j->>'quantity','') !~ '^[1-9][0-9]{0,5}$'
       or coalesce(j->>'expected_price','') !~ '^[0-9]{1,10}[.][0-9]{2}$') then raise exception 'Hay cantidades o productos inválidos.'; end if;
  if (select count(distinct (j->>'product_id')::uuid) from jsonb_array_elements(p_items) j) <> jsonb_array_length(p_items)
    then raise exception 'No repitas productos en la misma orden.'; end if;
  select jsonb_build_object('type',p_price_type,'items',jsonb_agg(jsonb_build_object('id',(j->>'product_id')::uuid,'qty',(j->>'quantity')::int,'price',(j->>'expected_price')::numeric) order by (j->>'product_id')::uuid))
    into v_order from jsonb_array_elements(p_items) j;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
  select * into v_existing from public.sales where id=p_request_id;
  if found then
    if v_existing.seller_id<>v_user or v_existing.branch_id<>v_branch
       or v_existing.lm_order is distinct from v_order or v_existing.payment_method<>p_method
       or v_existing.customer_name is distinct from nullif(btrim(p_customer),'') then raise exception 'Esa solicitud ya se utilizó.'; end if;
  else
    -- Mismo orden de bloqueo para ventas simultáneas.
    for v_item in select (x->>'id')::uuid as id,(x->>'qty')::int as qty,(x->>'price')::numeric as expected_price
       from jsonb_array_elements(v_order->'items') x order by (x->>'id')::uuid loop
      select i.* into v_inventory from public.inventory i join public.products p on p.id=i.product_id and p.active
        where i.branch_id=v_branch and i.product_id=v_item.id for update of i;
      if not found or v_inventory.stock<v_item.qty then raise exception 'Stock insuficiente en tu sucursal.'; end if;
      v_price:=round(case when p_price_type='wholesale' then v_inventory.wholesale_price else v_inventory.price end,2);
      if v_price is null or v_price<=0 then raise exception 'Configura primero el precio de esta modalidad.'; end if;
      if p_price_type='wholesale' and v_item.qty<v_inventory.lm_wholesale_min then raise exception 'La cantidad no alcanza el mínimo mayorista del producto.'; end if;
      if v_price<>v_item.expected_price then raise exception 'El precio cambió. Actualiza el inventario y revisa la venta.'; end if;
      v_total:=v_total+v_price*v_item.qty;
      v_rows:=v_rows||jsonb_build_array(jsonb_build_object('id',v_item.id,'qty',v_item.qty,'price',v_price,'cost',v_inventory.cost));
    end loop;
    insert into public.sales(id,branch_id,seller_id,customer_name,payment_method,subtotal,discount,total,lm_order)
      values(p_request_id,v_branch,v_user,nullif(btrim(p_customer),''),p_method,v_total,0,v_total,v_order)
      returning * into v_existing;
    perform set_config('lm.stock_transaction','on',true);
    for v_item in select * from jsonb_to_recordset(v_rows) as x(id uuid,qty int,price numeric,cost numeric) loop
      insert into public.sale_items(sale_id,product_id,quantity,unit_price,unit_cost,lm_product_label)
        select p_request_id,p.id,v_item.qty,v_item.price,v_item.cost,concat_ws(' · ',p.name,nullif(p.variant,'')) from public.products p where p.id=v_item.id
        returning id into v_line_id;
      select coalesce(sum(l.remaining),0) into v_tracked from public.lm_lot_stock l where l.branch_id=v_branch and l.product_id=v_item.id;
      select * into v_inventory from public.inventory where branch_id=v_branch and product_id=v_item.id;
      if v_tracked>v_inventory.stock then raise exception 'Inventario y lotes no cuadran; revisa el producto.'; end if;
      -- Agotar stock anterior sin lote antes de atribuir unidades a compras nuevas.
      v_left:=greatest(v_item.qty-(v_inventory.stock-v_tracked),0);
      v_actual_cost:=(v_item.qty-v_left)*v_item.cost;
      for v_layer in select * from public.lm_lot_stock
        where branch_id=v_branch and product_id=v_item.id and remaining>0 order by received_at,item_id for update loop
        exit when v_left=0;
        v_take:=least(v_left,v_layer.remaining);
        update public.lm_lot_stock set remaining=remaining-v_take where item_id=v_layer.item_id;
        insert into public.lm_lot_sales(lot_item_id,sale_item_id,quantity,unit_cost,unit_price)
          values(v_layer.item_id,v_line_id,v_take,v_layer.unit_cost,v_item.price);
        v_left:=v_left-v_take;
        v_actual_cost:=v_actual_cost+v_take*v_layer.unit_cost;
      end loop;
      if v_left<>0 then raise exception 'No fue posible atribuir todas las unidades.'; end if;
      update public.sale_items set unit_cost=round(v_actual_cost/v_item.qty,2) where id=v_line_id;
      update public.inventory set stock=stock-v_item.qty,updated_at=now() where branch_id=v_branch and product_id=v_item.id;
      insert into public.inventory_movements(branch_id,product_id,user_id,movement_type,quantity,reference_id,note)
        values(v_branch,v_item.id,v_user,'sale',-v_item.qty,p_request_id,'Venta confirmada');
    end loop;
  end if;
  return jsonb_build_object('id',v_existing.id,'created_at',v_existing.created_at,'customer',v_existing.customer_name,
    'branch',(select name from public.branches where id=v_branch),'payment',v_existing.payment_method,
    'price_type',p_price_type,'total',v_existing.total,'discount',v_existing.discount,
    'items',(select jsonb_agg(jsonb_build_object('label',i.lm_product_label,'quantity',i.quantity,'price',i.unit_price) order by i.id)
      from public.sale_items i where i.sale_id=v_existing.id));
end;
$$;
revoke all on function public.lm_record_sale(uuid,jsonb,text,text,text) from public, anon, authenticated;
grant execute on function public.lm_record_sale(uuid,jsonb,text,text,text) to authenticated;
commit;
