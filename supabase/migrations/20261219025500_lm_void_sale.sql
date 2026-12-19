begin;

alter table public.sales
  add column if not exists lm_voided_at timestamptz,
  add column if not exists lm_voided_by uuid,
  add column if not exists lm_void_reason text;

create or replace function public.lm_void_sale(p_sale uuid,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_user uuid := auth.uid();
  v_branch uuid;
  v_sale public.sales%rowtype;
  v_item record;
  v_lot record;
  v_batch uuid;
  v_stock integer;
  v_reason text := btrim(coalesce(p_reason,''));
  v_time timestamptz;
begin
  select p.branch_id into v_branch from public.profiles p
  join public.branches b on b.id=p.branch_id and b.active
  where p.id=v_user and p.role in ('admin','manager') and not p.must_change_password;
  if v_branch is null then raise exception 'Solo administración puede anular ventas.'; end if;
  if p_sale is null then raise exception 'Selecciona la venta que quieres anular.'; end if;
  select * into v_sale from public.sales where id=p_sale and branch_id=v_branch for update;
  if not found then raise exception 'No se encontró una venta de tu sucursal.'; end if;
  if v_sale.lm_voided_at is not null then
    return jsonb_build_object('id',p_sale,'already_voided',true,'voided_at',v_sale.lm_voided_at);
  end if;
  if char_length(v_reason) not between 4 and 240 then raise exception 'Escribe un motivo de 4 a 240 caracteres.'; end if;
  if v_sale.lm_order is null then raise exception 'Esta venta antigua no tiene movimientos verificables. No se modificó el stock.'; end if;
  if not exists(select from public.sale_items where sale_id=p_sale) then raise exception 'La venta no tiene productos.'; end if;
  if exists (
    select 1 from public.sale_items si
    join public.lm_lot_sales ls on ls.sale_item_id=si.id
    join public.lm_lot_stock l on l.item_id=ls.lot_item_id
    where si.sale_id=p_sale and (l.branch_id<>v_branch or l.product_id<>si.product_id)
  ) then raise exception 'La asignación a lotes no coincide con la venta.'; end if;

  -- Orden de bloqueo coherente con recepción (lote antes del inventario).
  for v_batch in
    select distinct l.batch_id from public.sale_items si
      join public.lm_lot_sales ls on ls.sale_item_id=si.id
      join public.lm_lot_stock l on l.item_id=ls.lot_item_id
      where si.sale_id=p_sale order by l.batch_id
  loop
    perform 1 from public.import_batches where id=v_batch and branch_id=v_branch for update;
    if not found then raise exception 'No se encontró el lote original de la venta.'; end if;
  end loop;

  perform set_config('lm.stock_transaction','on',true);
  perform set_config('lm.purchase_transaction','on',true);

  for v_item in
    select product_id,sum(quantity)::integer as qty from public.sale_items
    where sale_id=p_sale group by product_id order by product_id
  loop
    select stock into v_stock from public.inventory
      where branch_id=v_branch and product_id=v_item.product_id for update;
    if not found or v_stock is null or v_stock<0 or v_item.qty is null or v_item.qty<=0 then
      raise exception 'El inventario de un producto no está disponible. No se anuló la venta.';
    end if;
    if (select coalesce(sum(m.quantity),0) from public.inventory_movements m
        where m.reference_id=p_sale and m.branch_id=v_branch and m.product_id=v_item.product_id
        and m.movement_type='sale') <> -v_item.qty then
      raise exception 'Los movimientos originales no coinciden. No se anuló la venta.';
    end if;
    if (select coalesce(sum(ls.quantity),0) from public.lm_lot_sales ls
        join public.sale_items si on si.id=ls.sale_item_id
        where si.sale_id=p_sale and si.product_id=v_item.product_id) > v_item.qty then
      raise exception 'Las cantidades por lote no coinciden.';
    end if;
    for v_lot in
      select l.item_id,l.batch_id,sum(ls.quantity)::integer as qty
      from public.sale_items si join public.lm_lot_sales ls on ls.sale_item_id=si.id
      join public.lm_lot_stock l on l.item_id=ls.lot_item_id
      where si.sale_id=p_sale and si.product_id=v_item.product_id
      group by l.item_id,l.batch_id order by l.item_id
    loop
      update public.lm_lot_stock set remaining=remaining+v_lot.qty
        where item_id=v_lot.item_id and remaining+v_lot.qty<=received;
      if not found then raise exception 'No se pudo devolver stock al lote original.'; end if;
      update public.import_batches set lm_archived_at=null where id=v_lot.batch_id and lm_archived_at is not null;
    end loop;

    update public.inventory set stock=stock+v_item.qty,updated_at=now()
      where branch_id=v_branch and product_id=v_item.product_id;
    insert into public.inventory_movements(branch_id,product_id,user_id,movement_type,quantity,reference_id,note)
      values(v_branch,v_item.product_id,v_user,'entry',v_item.qty,p_sale,'Anulación de venta');
  end loop;

  v_time:=now();
  update public.sales set lm_voided_at=v_time,lm_voided_by=v_user,lm_void_reason=v_reason where id=p_sale;
  return jsonb_build_object('id',p_sale,'already_voided',false,'voided_at',v_time);
end; $$;
revoke all on function public.lm_void_sale(uuid,text) from public,anon,authenticated;
grant execute on function public.lm_void_sale(uuid,text) to authenticated;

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
    from public.lm_lot_sales s join public.sale_items si on si.id=s.sale_item_id
    join public.sales sold on sold.id=si.sale_id and sold.lm_voided_at is null
    where s.lot_item_id=l.item_id
  ) a where l.batch_id=p_batch;
  return jsonb_build_object('reference',v_batch.reference,'source',v_batch.lm_source,'archived_at',v_batch.lm_archived_at,'received_date',v_batch.received_date,
    'finalized',v_lines is not null and not exists(select 1 from public.lm_lot_stock where batch_id=p_batch and remaining>0),'items',coalesce(v_lines,'[]'::jsonb));
end; $$;
revoke all on function public.lm_purchase_report(uuid) from public,anon,authenticated;
grant execute on function public.lm_purchase_report(uuid) to authenticated;


commit;
