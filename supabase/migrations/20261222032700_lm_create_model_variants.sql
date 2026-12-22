-- Candidate only. Review policies and test on an isolated database before deployment.
-- Each row stays an independent SKU; the model and its quantities are created in one transaction.
create function public.lm_create_model_variants(
 p_branch_id uuid, p_product jsonb, p_inventory jsonb, p_colors jsonb
) returns table(product_id uuid)
language plpgsql security invoker set search_path = ''
as $$
declare
 c jsonb; color text; q integer; new_id uuid; base_code text;
begin
 if auth.uid() is null or not public.lm_catalog_right(true) then
   raise exception 'Sin permisos para crear productos';
 end if;
 if jsonb_typeof(p_colors) <> 'array' or jsonb_array_length(p_colors) not between 1 and 30 then
   raise exception 'Indica de uno a treinta colores';
 end if;
 if (select count(distinct lower(trim(value->>'color'))) from jsonb_array_elements(p_colors)) <> jsonb_array_length(p_colors) then
   raise exception 'No repitas colores';
 end if;
 base_code := trim(p_product->>'code');
 if coalesce(base_code,'')='' or coalesce(trim(p_product->>'name'),'')='' then
   raise exception 'Nombre y código requeridos';
 end if;
 if (p_inventory->>'cost')::numeric < 0 or (p_inventory->>'price')::numeric <= 0 or (p_inventory->>'wholesale_price')::numeric < 0 then raise exception 'Precios inválidos'; end if;
 for c in select value from jsonb_array_elements(p_colors) loop
   color := trim(c->>'color'); q := (c->>'quantity')::integer;
   if coalesce(color,'')='' or length(color)>45 or q is null or q<0 or q>999999 then raise exception 'Color o cantidad inválida'; end if;
   -- deterministic codes: re-submitting the same model fails the unique constraint and cannot double stock.
   insert into public.products(name,variant,code,category,brand,model,description,created_by,active)
   values(trim(p_product->>'name'),color,base_code||'-'||upper(substr(md5(lower(color)),1,8)),coalesce(nullif(p_product->>'category',''),'General'),nullif(p_product->>'brand',''),nullif(p_product->>'model',''),nullif(p_product->>'description',''),auth.uid(),true)
   returning id into new_id;
   insert into public.inventory(branch_id,product_id,stock,cost,cost_origin,price,wholesale_price,lm_specs,lm_contents,lm_differences,catalog_included)
   values(p_branch_id,new_id,q,(p_inventory->>'cost')::numeric,(p_inventory->>'cost')::numeric,(p_inventory->>'price')::numeric,(p_inventory->>'wholesale_price')::numeric,coalesce(p_inventory->>'lm_specs',''),coalesce(p_inventory->>'lm_contents',''),coalesce(p_inventory->>'lm_differences',''),coalesce((p_inventory->>'catalog_included')::boolean,false));
   product_id:=new_id; return next;
 end loop;
end
$$;
revoke all on function public.lm_create_model_variants(uuid,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.lm_create_model_variants(uuid,jsonb,jsonb,jsonb) to authenticated;
