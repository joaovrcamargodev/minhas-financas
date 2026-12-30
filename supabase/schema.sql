-- Minhas Finanças: esquema. Todas as tabelas têm RLS: cada usuário só enxerga as próprias linhas.
create table public.fin_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  type text not null default 'corrente' check (type in ('corrente','poupanca','carteira','cartao','outro')),
  initial_balance numeric(14,2) not null default 0,
  closing_day int check (closing_day between 1 and 31),
  due_day int check (due_day between 1 and 31),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.fin_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('receita','despesa')),
  name text not null check (length(name) between 1 and 60),
  color text not null default '#4fae84' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);

create table public.fin_debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  creditor text,
  total_amount numeric(14,2) not null check (total_amount > 0),
  start_date date not null default current_date,
  notes text,
  created_at timestamptz not null default now()
);

create table public.fin_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('receita','despesa')),
  description text not null check (length(description) between 1 and 160),
  amount numeric(14,2) not null check (amount > 0),
  due_date date not null,
  paid_date date,
  nature text not null default 'variavel' check (nature in ('recorrente','variavel')),
  modality text not null default 'unica' check (modality in ('unica','parcelada','recorrente')),
  series_id uuid,
  installment_no int not null default 1,
  installment_total int not null default 1,
  source text,
  notes text,
  category_id uuid references public.fin_categories(id) on delete set null,
  account_id uuid references public.fin_accounts(id) on delete set null,
  debt_id uuid references public.fin_debts(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.fin_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  target_amount numeric(14,2) not null check (target_amount > 0),
  current_amount numeric(14,2) not null default 0 check (current_amount >= 0),
  target_date date,
  created_at timestamptz not null default now()
);

create table public.fin_investments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  type text,
  institution text,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

-- aporte/resgate: amount = valor movimentado. atualizacao: amount = valor total do investimento naquele dia.
create table public.fin_investment_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  investment_id uuid not null references public.fin_investments(id) on delete cascade,
  kind text not null check (kind in ('aporte','resgate','atualizacao')),
  amount numeric(14,2) not null check (amount >= 0),
  entry_date date not null default current_date,
  created_at timestamptz not null default now()
);

create index fin_accounts_user on public.fin_accounts(user_id);
create index fin_categories_user on public.fin_categories(user_id);
create index fin_debts_user on public.fin_debts(user_id);
create index fin_transactions_user_due on public.fin_transactions(user_id, due_date);
create index fin_transactions_series on public.fin_transactions(series_id);
create index fin_transactions_category on public.fin_transactions(category_id);
create index fin_transactions_account on public.fin_transactions(account_id);
create index fin_transactions_debt on public.fin_transactions(debt_id);
create index fin_goals_user on public.fin_goals(user_id);
create index fin_investments_user on public.fin_investments(user_id);
create index fin_inv_entries_user on public.fin_investment_entries(user_id);
create index fin_inv_entries_inv on public.fin_investment_entries(investment_id, entry_date);

do $$
declare t text;
begin
  foreach t in array array['fin_accounts','fin_categories','fin_debts','fin_transactions','fin_goals','fin_investments','fin_investment_entries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_owner', t);
  end loop;
end $$;

-- Depois da primeira versão: banco e cartão na conta; transferência entre contas (account_id = origem, to_account_id = destino).
alter table public.fin_accounts add column bank text check (bank ~ '^[a-z0-9-]{1,20}$');
alter table public.fin_accounts add column card_mode text check (card_mode in ('debito','credito','multi'));
alter table public.fin_transactions drop constraint fin_transactions_kind_check;
alter table public.fin_transactions add constraint fin_transactions_kind_check check (kind in ('receita','despesa','transferencia'));
alter table public.fin_transactions add column to_account_id uuid references public.fin_accounts(id) on delete set null;
create index fin_transactions_to_account on public.fin_transactions(to_account_id);
-- Saldo que sobrou de fatura paga em parte: fica em aberto no cartão, mas não conta de novo como despesa.
alter table public.fin_transactions add column carryover boolean not null default false;

-- Metas e investimentos ligados ao dinheiro: o investimento pode pertencer a uma meta, e cada aporte/resgate
-- gera uma transferência na conta de origem/destino (entry_id), apagada junto com o lançamento do investimento.
alter table public.fin_investments
  add column bank text check (bank ~ '^[a-z0-9-]{1,20}$'),
  add column goal_id uuid references public.fin_goals(id) on delete set null,
  add column yield_type text check (yield_type in ('fixo','variavel')),
  add column rate text check (length(rate) <= 40),
  add column maturity_date date;
alter table public.fin_transactions
  add column entry_id uuid references public.fin_investment_entries(id) on delete cascade;
create index fin_investments_goal on public.fin_investments(goal_id);
create index fin_transactions_entry on public.fin_transactions(entry_id);

-- Consulta mínima, sem dado nenhum, usada pela rotina que evita a pausa do projeto grátis (.github/workflows/keepalive.yml).
create function public.fin_ping() returns int language sql stable security invoker set search_path = '' as 'select 1';
revoke all on function public.fin_ping() from public;
grant execute on function public.fin_ping() to anon;

-- Despesa dividida: quanto (%) da categoria é meu. Relatórios contam só essa parte; fatura e saldo usam o valor cheio.
alter table public.fin_categories add column my_share numeric(5,2) not null default 100 check (my_share between 0 and 100);
