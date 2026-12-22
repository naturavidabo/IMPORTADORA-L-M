begin;
set local lock_timeout='5s';
create table public.lm_business_expenses (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id) on delete restrict,
 created_by uuid not null references public.profiles(id) on delete restrict,
 expense_date date not null check (expense_date >= date '2000-01-01'),
 label text not null check (char_length(btrim(label)) between 1 and 120),
 amount numeric(12,2) not null check (amount>0 and amount<=99999999),
 created_at timestamptz not null default now()
);
alter table public.lm_business_expenses enable row level security;
revoke all on public.lm_business_expenses from public,anon,authenticated;
grant select,insert,delete on public.lm_business_expenses to authenticated;
create policy lm_expense_read on public.lm_business_expenses for select to authenticated using (branch_id=public.lm_workspace_id() and created_by=(select auth.uid()));
create policy lm_expense_insert on public.lm_business_expenses for insert to authenticated with check (branch_id=public.lm_workspace_id() and created_by=(select auth.uid()) and expense_date<=(now() at time zone 'America/La_Paz')::date);
create policy lm_expense_delete on public.lm_business_expenses for delete to authenticated using (branch_id=public.lm_workspace_id() and created_by=(select auth.uid()));
create index lm_expense_branch_date on public.lm_business_expenses(branch_id,expense_date,id);
commit;
