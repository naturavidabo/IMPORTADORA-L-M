begin;
create or replace function public.lm_rename_workspace(p_name text)
returns void language plpgsql security definer set search_path='' as $rename$
declare v_space uuid;
begin
 if auth.uid() is null or p_name is null or char_length(btrim(p_name)) not between 1 and 100 then raise exception 'Nombre no válido'; end if;
 select branch_id into v_space from public.profiles where id=auth.uid() and role in ('admin','manager') and not must_change_password;
 if v_space is null or v_space is distinct from public.lm_workspace_id() then raise exception 'Acceso no autorizado'; end if;
 update public.branches set lm_workspace_label=btrim(p_name) where id=v_space and active;
 if not found then raise exception 'Espacio no disponible'; end if;
end $rename$;
revoke all on function public.lm_rename_workspace(text) from public,anon,authenticated;
grant execute on function public.lm_rename_workspace(text) to authenticated;
commit;