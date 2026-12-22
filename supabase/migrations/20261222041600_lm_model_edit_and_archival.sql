-- Branch-local hiding preserves sales and unrelated branches.
alter table public.inventory add column if not exists lm_archived boolean not null default false;
-- Remove a photo reference only when both owner checks already used for writes pass.
grant delete on public.product_images to authenticated;
create policy product_images_own_delete on public.product_images for delete to authenticated
using (public.lm_catalog_right(true,created_by) and exists (
  select 1 from public.products p where p.id=product_images.product_id and public.lm_catalog_right(true,p.created_by)
));
create function public.lm_edit_model_variants(p_anchor uuid,p_branch_id uuid,p_rows jsonb,p_changes jsonb)
returns void
language plpgsql security invoker set search_path=''
as $$
declare anchor public.products%rowtype; anchor_inv public.inventory%rowtype;
 r jsonb; existing public.products%rowtype; d public.inventory%rowtype;
 variant_color text; q integer; new_id uuid; target_id uuid; changed boolean;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.branch_id=p_branch_id) then raise exception 'Sucursal no autorizada'; end if;
 select * into strict anchor from public.products where id=p_anchor;
 if not public.lm_catalog_right(true,anchor.created_by) then raise exception 'Sin permiso de edición'; end if;
 select * into strict anchor_inv from public.inventory where product_id=p_anchor and branch_id=p_branch_id and not lm_archived;
 if jsonb_typeof(p_changes) is distinct from 'object' then raise exception 'Cambios inválidos'; end if;
 if coalesce((p_changes->>'cost')::numeric,0)<0 or coalesce((p_changes->>'price')::numeric,0)<0 or coalesce((p_changes->>'wholesale_price')::numeric,0)<0 or (p_changes?'name' and coalesce(trim(p_changes->>'name'),'')='') then raise exception 'Revisa nombre o precios'; end if;
 if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 30 then raise exception 'Revisa los colores'; end if;
 if (select count(*) from jsonb_array_elements(p_rows) x where nullif(x->>'id','') is not null)<>(select count(distinct x->>'id') from jsonb_array_elements(p_rows) x where nullif(x->>'id','') is not null) then raise exception 'Variantes repetidas'; end if;
 if (select count(distinct lower(trim(coalesce(x->>'color','')))) from jsonb_array_elements(p_rows) x)<>jsonb_array_length(p_rows) then raise exception 'Color repetido'; end if;
 if not exists(select 1 from jsonb_array_elements(p_rows) x where x->>'id'=p_anchor::text) then raise exception 'Falta la ficha original'; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  variant_color := nullif(trim(r->>'color'),'');q:=(r->>'stock')::integer;
  if q is null or q<0 or q>999999 or (jsonb_array_length(p_rows)>1 and variant_color is null) or length(variant_color)>45 then raise exception 'Revisa color y cantidad'; end if;
  target_id:=nullif(r->>'id','')::uuid;
  if target_id is null then
   if anchor.created_by is distinct from auth.uid() then raise exception 'Solo el propietario puede agregar colores a esta ficha'; end if;
   insert into public.products(name,variant,code,category,brand,model,description,created_by,active)
   values(coalesce(p_changes->>'name',anchor.name),variant_color,'LM-'||replace(gen_random_uuid()::text,'-',''),coalesce(p_changes->>'category',anchor.category),case when p_changes?'brand' then nullif(p_changes->>'brand','') else anchor.brand end,case when p_changes?'model' then nullif(p_changes->>'model','') else anchor.model end,anchor.description,auth.uid(),true) returning id into new_id;
   insert into public.inventory(branch_id,product_id,stock,cost,cost_origin,logistics_cost,duty_cost,other_cost,price,wholesale_price,lm_specs,lm_contents,lm_differences,catalog_included)
   values(p_branch_id,new_id,q,coalesce((p_changes->>'cost')::numeric,anchor_inv.cost),case when p_changes?'cost' then (p_changes->>'cost')::numeric else anchor_inv.cost_origin end,case when p_changes?'cost' then 0 else anchor_inv.logistics_cost end,case when p_changes?'cost' then 0 else anchor_inv.duty_cost end,case when p_changes?'cost' then 0 else anchor_inv.other_cost end,coalesce((p_changes->>'price')::numeric,anchor_inv.price),coalesce((p_changes->>'wholesale_price')::numeric,anchor_inv.wholesale_price),anchor_inv.lm_specs,coalesce(p_changes->>'contents',anchor_inv.lm_contents),anchor_inv.lm_differences,coalesce((p_changes->>'catalog')::boolean,anchor_inv.catalog_included));
  else
   select * into strict existing from public.products where id=target_id for update;
   if existing.created_by is distinct from anchor.created_by or existing.name is distinct from anchor.name or existing.model is distinct from anchor.model or existing.category is distinct from anchor.category or existing.brand is distinct from anchor.brand then raise exception 'Las variantes no pertenecen a la misma ficha'; end if;
   if existing.variant is distinct from nullif(r->>'expected_color','') then raise exception 'El color cambió. Recarga la ficha.'; end if;
   select * into strict d from public.inventory where branch_id=p_branch_id and product_id=target_id and not lm_archived for update;
   changed:= q is distinct from (r->>'expected_stock')::integer;
   if changed and d.stock is distinct from (r->>'expected_stock')::integer then raise exception 'El stock cambió. Recarga la ficha antes de editarlo.'; end if;
   if p_changes<>'{}'::jsonb and d.updated_at is distinct from (r->>'expected_updated_at')::timestamptz then raise exception 'La ficha cambió. Recarga antes de guardar.'; end if;
   if existing.variant is distinct from variant_color or p_changes ?| array['name','category','brand','model'] then
    update public.products set variant=variant_color,name=coalesce(p_changes->>'name',name),category=coalesce(p_changes->>'category',category),brand=case when p_changes?'brand' then nullif(p_changes->>'brand','') else brand end,model=case when p_changes?'model' then nullif(p_changes->>'model','') else model end where id=target_id;
   end if;
   if changed then update public.inventory set stock=q,updated_at=now() where branch_id=p_branch_id and product_id=target_id; end if;
   if p_changes<>'{}'::jsonb then
    update public.inventory set cost=coalesce((p_changes->>'cost')::numeric,cost),cost_origin=case when p_changes?'cost' then (p_changes->>'cost')::numeric else cost_origin end,logistics_cost=case when p_changes?'cost' then 0 else logistics_cost end,duty_cost=case when p_changes?'cost' then 0 else duty_cost end,other_cost=case when p_changes?'cost' then 0 else other_cost end,price=coalesce((p_changes->>'price')::numeric,price),wholesale_price=coalesce((p_changes->>'wholesale_price')::numeric,wholesale_price),lm_contents=coalesce(p_changes->>'contents',lm_contents),catalog_included=coalesce((p_changes->>'catalog')::boolean,catalog_included),updated_at=now()
    where branch_id=p_branch_id and product_id=target_id;
   end if;
  end if;
 end loop;
end
$$;
revoke all on function public.lm_edit_model_variants(uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.lm_edit_model_variants(uuid,uuid,jsonb,jsonb) to authenticated;

create function public.lm_archive_model(p_branch_id uuid,p_ids uuid[])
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
  if d.stock<>0 then raise exception 'La ficha tiene existencias'; end if;
  update public.inventory set lm_archived=true,catalog_included=false,updated_at=now() where product_id=id_to_archive and branch_id=p_branch_id;
  n:=n+1;
 end loop;
 return n;
end
$$;
revoke all on function public.lm_archive_model(uuid,uuid[]) from public,anon;
grant execute on function public.lm_archive_model(uuid,uuid[]) to authenticated;
