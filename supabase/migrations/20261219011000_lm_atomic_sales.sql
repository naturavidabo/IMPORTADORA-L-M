-- Candidata: aplicar junto con el nuevo frontend en un entorno aislado.
begin;
alter table public.sales add column if not exists lm_order jsonb;
alter table public.sale_items add column if not exists lm_product_label text;

-- Solo un administrador del proyecto aprovisiona el perfil y su sucursal.
drop policy if exists profiles_self_insert on public.profiles;
drop policy if exists profiles_self_update on public.profiles;
drop policy if exists sales_own_insert on public.sales;
drop policy if exists sale_items_own_insert on public.sale_items;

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
      if v_price<>v_item.expected_price then raise exception 'El precio cambió. Actualiza el inventario y revisa la venta.'; end if;
      v_total:=v_total+v_price*v_item.qty;
      v_rows:=v_rows||jsonb_build_array(jsonb_build_object('id',v_item.id,'qty',v_item.qty,'price',v_price,'cost',v_inventory.cost));
    end loop;
    insert into public.sales(id,branch_id,seller_id,customer_name,payment_method,subtotal,discount,total,lm_order)
      values(p_request_id,v_branch,v_user,nullif(btrim(p_customer),''),p_method,v_total,0,v_total,v_order)
      returning * into v_existing;
    for v_item in select * from jsonb_to_recordset(v_rows) as x(id uuid,qty int,price numeric,cost numeric) loop
      insert into public.sale_items(sale_id,product_id,quantity,unit_price,unit_cost,lm_product_label)
        select p_request_id,p.id,v_item.qty,v_item.price,v_item.cost,concat_ws(' · ',p.name,nullif(p.variant,'')) from public.products p where p.id=v_item.id;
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
