-- Link consolidated historical variants to the model that keeps the shared photo gallery.
alter table public.inventory add column if not exists lm_merged_into uuid references public.products(id);
-- Definer is narrow: we must check all branches before changing shared product variant.
create function public.lm_convert_model_to_single(p_anchor uuid,p_branch_id uuid,p_rows jsonb,p_stock integer,p_changes jsonb)
returns void language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); anchor public.products%rowtype; v public.products%rowtype; d public.inventory%rowtype; r jsonb; pid uuid;
begin
 if u is null or not exists(select 1 from public.profiles pr where pr.id=u and pr.branch_id=p_branch_id and pr.role in ('admin','manager')) then raise exception 'Sucursal no autorizada'; end if;
 if p_stock is null or p_stock<0 or p_stock>999999 or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)<2 or jsonb_array_length(p_rows)>30 or jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'Revisa el stock y sus colores'; end if;
 if coalesce((p_changes->>'cost')::numeric,0)<0 or coalesce((p_changes->>'price')::numeric,0)<0 or coalesce((p_changes->>'wholesale_price')::numeric,0)<0 or (p_changes?'name' and coalesce(trim(p_changes->>'name'),'')='') then raise exception 'Revisa nombre y precios'; end if;
 select * into strict anchor from public.products where id=p_anchor for update;
 if anchor.created_by is distinct from u or not public.lm_catalog_right(true,anchor.created_by) then raise exception 'Solo el propietario puede unificar el stock'; end if;
 if (select count(distinct r0->>'id') from jsonb_array_elements(p_rows) r0) <> jsonb_array_length(p_rows) or not exists(select 1 from jsonb_array_elements(p_rows) r0 where r0->>'id'=p_anchor::text) then raise exception 'Variantes duplicadas o incompletas'; end if;
 if (select count(*) from public.products g join public.inventory i on i.product_id=g.id where i.branch_id=p_branch_id and not i.lm_archived and g.created_by=anchor.created_by and g.name=anchor.name and g.model is not distinct from anchor.model and g.category=anchor.category and g.brand is not distinct from anchor.brand and g.variant is not null)<>jsonb_array_length(p_rows) then raise exception 'Falta una variante. Recarga la ficha.'; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  pid:=(r->>'id')::uuid;
  select * into strict v from public.products where id=pid for update;
  if v.created_by is distinct from u or v.name is distinct from anchor.name or v.model is distinct from anchor.model or v.category is distinct from anchor.category or v.brand is distinct from anchor.brand or v.variant is distinct from nullif(r->>'color','') then raise exception 'Las variantes cambiaron. Recarga la ficha.'; end if;
  select * into strict d from public.inventory where branch_id=p_branch_id and product_id=pid and not lm_archived for update;
  if d.stock is distinct from (r->>'stock')::integer or d.updated_at is distinct from (r->>'updated_at')::timestamptz then raise exception 'El stock cambió. Recarga antes de unificar.'; end if;
  if exists(select 1 from public.inventory i where i.product_id=pid and i.branch_id<>p_branch_id) then raise exception 'Otra sucursal usa estos colores. No se puede unificar.'; end if;
 end loop;
 -- Preserve every original product and photo row, archive only old color inventories with zero stock.
 for r in select value from jsonb_array_elements(p_rows) loop
  pid:=(r->>'id')::uuid;
  if pid<>p_anchor then
   update public.inventory set stock=0,lm_archived=true,lm_merged_into=p_anchor,catalog_included=false,updated_at=now() where branch_id=p_branch_id and product_id=pid;
   update public.inventory set lm_merged_into=p_anchor where branch_id=p_branch_id and lm_merged_into=pid;
  end if;
 end loop;
 update public.products set variant=null,name=coalesce(p_changes->>'name',name),category=coalesce(p_changes->>'category',category),brand=case when p_changes?'brand' then nullif(p_changes->>'brand','') else brand end,model=case when p_changes?'model' then nullif(p_changes->>'model','') else model end where id=p_anchor;
 update public.inventory set stock=p_stock,cost=coalesce((p_changes->>'cost')::numeric,cost),cost_origin=case when p_changes?'cost' then (p_changes->>'cost')::numeric else cost_origin end,logistics_cost=case when p_changes?'cost' then 0 else logistics_cost end,duty_cost=case when p_changes?'cost' then 0 else duty_cost end,other_cost=case when p_changes?'cost' then 0 else other_cost end,price=coalesce((p_changes->>'price')::numeric,price),wholesale_price=coalesce((p_changes->>'wholesale_price')::numeric,wholesale_price),lm_contents=coalesce(p_changes->>'contents',lm_contents),catalog_included=coalesce((p_changes->>'catalog')::boolean,catalog_included),updated_at=now() where branch_id=p_branch_id and product_id=p_anchor;
end
$$;
revoke all on function public.lm_convert_model_to_single(uuid,uuid,jsonb,integer,jsonb) from public,anon;
grant execute on function public.lm_convert_model_to_single(uuid,uuid,jsonb,integer,jsonb) to authenticated;
