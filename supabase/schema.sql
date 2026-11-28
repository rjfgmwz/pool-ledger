-- 額度池記賬：Supabase 建表腳本
-- 用法：Supabase 控制台 → SQL Editor → 貼上全文 → Run。可重複執行，不會刪資料。
-- 金額一律以「分」為單位的整數保存，避免小數誤差。

-- ============ 表 ============
create table if not exists public.pools (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id      text not null,
  name    text not null,
  sort    int  not null,
  primary key (user_id, id)
);
-- 2026-11-27 起卡片可以自訂：color 是前端調色盤的鍵；archived 表示已從首頁刪除（流水還在，所以只做標記，不真的刪行）
alter table public.pools add column if not exists color    text    not null default '';
alter table public.pools add column if not exists archived boolean not null default false;
update public.pools set color = case id when 'food' then 'green' when 'ai' then 'indigo' when 'team' then 'wine' when 'misc' then 'graphite' when 'save' then 'gold' else 'graphite' end
  where color = '';

create table if not exists public.entries (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  kind       text not null check (kind in ('income','expense','transfer')),
  at         timestamptz not null default now(),
  note       text not null default '',
  tag        text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists entries_user_at on public.entries (user_id, at desc);

create table if not exists public.entry_lines (
  entry_id bigint not null references public.entries on delete cascade,
  user_id  uuid   not null default auth.uid(),
  pool_id  text   not null,
  amount   bigint not null check (amount <> 0),          -- 正數流入，負數流出
  foreign key (user_id, pool_id) references public.pools (user_id, id)
);
create index if not exists entry_lines_entry on public.entry_lines (entry_id);
create index if not exists entry_lines_user_pool on public.entry_lines (user_id, pool_id);

create table if not exists public.tags (
  id      bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pool_id text not null,
  name    text not null check (length(name) between 1 and 12),
  sort    int  not null default 0,
  unique (user_id, pool_id, name),
  foreign key (user_id, pool_id) references public.pools (user_id, id)
);

-- 各池餘額（只讀視圖，跟隨呼叫者的權限）
create or replace view public.balances with (security_invoker = true) as
  select p.id as pool_id, p.name, p.sort, coalesce(sum(l.amount), 0)::bigint as balance
  from public.pools p
  left join public.entry_lines l on l.user_id = p.user_id and l.pool_id = p.id
  where p.user_id = auth.uid()
  group by p.id, p.name, p.sort;

-- ============ 權限：只看得到、改得到自己的資料 ============
alter table public.pools       enable row level security;
alter table public.entries     enable row level security;
alter table public.entry_lines enable row level security;
alter table public.tags        enable row level security;

drop policy if exists own on public.pools;
drop policy if exists own on public.entries;
drop policy if exists own on public.entry_lines;
drop policy if exists own on public.tags;
create policy own on public.pools       for select using (user_id = auth.uid());
create policy own on public.entries     for select using (user_id = auth.uid());
create policy own on public.entry_lines for select using (user_id = auth.uid());
create policy own on public.tags        for all    using (user_id = auth.uid()) with check (user_id = auth.uid());
-- 流水與池子只能經由下面的函數寫入，確保「不准為負」一定被檢查。

-- 新版 Supabase 建表後不會自動授權給登入用戶，必須寫明（行級權限仍然只放行本人的資料）
revoke all on public.pools, public.entries, public.entry_lines, public.tags, public.balances from anon;
grant select on public.pools, public.entries, public.entry_lines, public.balances to authenticated;
grant select, insert, update, delete on public.tags to authenticated;

-- ============ 函數 ============
-- 登入時呼叫：第一次（一張卡都沒有）建立預設的五張卡與標籤。之後卡片由用戶自己增刪改名，這裡不再覆蓋；
-- 只修復被編碼弄壞（只剩問號）的預設卡名與標籤。
create or replace function public.ensure_pools() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  if not exists (select 1 from pools where user_id = uid) then
    insert into pools (user_id, id, name, sort, color) values
      (uid,'food','吃飯池',1,'green'),(uid,'ai','ai池',2,'indigo'),(uid,'team','團建池',3,'wine'),(uid,'misc','雜項池',4,'graphite'),(uid,'save','存款池',5,'gold');
  end if;
  update pools p set name = d.name
    from (values ('food','吃飯池'),('ai','ai池'),('team','團建池'),('misc','雜項池'),('save','存款池')) as d(id, name)
    where p.user_id = uid and p.id = d.id and p.name ~ '^[?？�]+$';
  delete from tags where user_id = uid and name ~ '^[?？�]+$';
  if not exists (select 1 from tags where user_id = uid) then
    insert into tags (user_id, pool_id, name, sort)
      select uid, d.pool_id, d.name, d.sort
      from (values ('food','正餐',1),('food','零食',2),('food','水',3),('ai','訂閱',1),('ai','API',2),
                   ('team','團建',1),('team','請客',2),('misc','日用',1),('misc','文具',2)) as d(pool_id, name, sort)
      where exists (select 1 from pools p where p.user_id = uid and p.id = d.pool_id and not p.archived);
  end if;
end $$;

-- ============ 卡片（池）的增、改、刪 ============
-- 名稱 1～8 個字，未刪除的卡之間不能重名；最多 12 張。
create or replace function public._check_pool_name(uid uuid, p_name text, p_except text) returns text
language plpgsql security definer set search_path = public as $$
declare nm text := btrim(coalesce(p_name, ''));
begin
  if char_length(nm) < 1 or char_length(nm) > 8 then raise exception 'BAD_NAME'; end if;
  if exists (select 1 from pools where user_id = uid and not archived and name = nm and id is distinct from p_except) then raise exception 'NAME_TAKEN'; end if;
  return nm;
end $$;

create or replace function public.add_pool(p_name text, p_color text default '') returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); nm text; pid text;
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  nm := _check_pool_name(uid, p_name, null);
  if (select count(*) from pools where user_id = uid and not archived) >= 12 then raise exception 'TOO_MANY'; end if;
  loop
    pid := 'p' || substr(md5(random()::text || clock_timestamp()::text), 1, 9);
    exit when not exists (select 1 from pools where user_id = uid and id = pid);
  end loop;
  insert into pools (user_id, id, name, sort, color)
    values (uid, pid, nm, coalesce((select max(sort) from pools where user_id = uid), 0) + 1, coalesce(p_color, ''));
  return pid;
end $$;

create or replace function public.update_pool(p_id text, p_name text, p_color text default null) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); nm text;
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  if not exists (select 1 from pools where user_id = uid and id = p_id and not archived) then raise exception 'BAD_POOL'; end if;
  nm := _check_pool_name(uid, p_name, p_id);
  update pools set name = nm, color = coalesce(p_color, color) where user_id = uid and id = p_id;
end $$;

-- 刪除一張卡：餘額必須是 0（錢要先劃轉走）。流水還要靠它顯示名稱，所以只標記成 archived。
create or replace function public.delete_pool(p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); bal bigint;
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  if not exists (select 1 from pools where user_id = uid and id = p_id and not archived) then raise exception 'BAD_POOL'; end if;
  select coalesce(sum(amount), 0) into bal from entry_lines where user_id = uid and pool_id = p_id;
  if bal <> 0 then raise exception 'POOL_NOT_EMPTY:%:%', p_id, bal; end if;
  update pools set archived = true where user_id = uid and id = p_id;
end $$;

-- 把刪掉的卡放回首頁（「撤銷」用）
create or replace function public.restore_pool(p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); nm text;
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select name into nm from pools where user_id = uid and id = p_id and archived;
  if nm is null then raise exception 'BAD_POOL'; end if;
  perform _check_pool_name(uid, nm, p_id);
  if (select count(*) from pools where user_id = uid and not archived) >= 12 then raise exception 'TOO_MANY'; end if;
  update pools set archived = false where user_id = uid and id = p_id;
end $$;

-- 內部：檢查指定的池有沒有變成負數
create or replace function public._assert_non_negative(uid uuid, pool_ids text[]) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select p.id, p.name, coalesce(sum(l.amount),0) as bal
    from pools p left join entry_lines l on l.user_id = p.user_id and l.pool_id = p.id
    where p.user_id = uid and p.id = any(pool_ids)
    group by p.id, p.name
  loop
    if r.bal < 0 then
      raise exception 'INSUFFICIENT:%:%', r.id, r.bal + 0 using hint = r.name || ' 餘額不足';
    end if;
  end loop;
end $$;

-- 記一筆流水。lines 例：[{"pool":"food","amount":-1850}]
--   income   ：一行或多行，金額皆為正
--   expense  ：一行，金額為負
--   transfer ：兩行，一負一正，總和為零，且池子不同
create or replace function public.post_entry(kind text, lines jsonb, note text default '', tag text default '', at timestamptz default now())
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  eid bigint;
  n int := jsonb_array_length(lines);
  total bigint;
  pools_touched text[];
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));     -- 同一個人的寫入排隊，手機電腦同時記也不會透支

  select coalesce(sum((x->>'amount')::bigint),0), array_agg(distinct x->>'pool')
    into total, pools_touched from jsonb_array_elements(lines) x;

  if exists (select 1 from jsonb_array_elements(lines) x where (x->>'amount')::bigint = 0) then
    raise exception 'BAD_AMOUNT'; end if;
  if exists (select 1 from jsonb_array_elements(lines) x
             where not exists (select 1 from pools where user_id = uid and id = x->>'pool' and not archived)) then
    raise exception 'BAD_POOL'; end if;

  if kind = 'income' then
    if n < 1 or exists (select 1 from jsonb_array_elements(lines) x where (x->>'amount')::bigint < 0) then raise exception 'BAD_LINES'; end if;
  elsif kind = 'expense' then
    if n <> 1 or total >= 0 then raise exception 'BAD_LINES'; end if;
  elsif kind = 'transfer' then
    if n <> 2 or total <> 0 or array_length(pools_touched,1) <> 2 then raise exception 'BAD_LINES'; end if;
  else
    raise exception 'BAD_KIND';
  end if;

  insert into entries (user_id, kind, at, note, tag) values (uid, kind, coalesce(at, now()), coalesce(note,''), coalesce(tag,''))
    returning id into eid;
  insert into entry_lines (entry_id, user_id, pool_id, amount)
    select eid, uid, x->>'pool', (x->>'amount')::bigint from jsonb_array_elements(lines) x;

  perform _assert_non_negative(uid, pools_touched);
  return eid;
end $$;

-- 刪除一筆流水；若刪除後會讓某個池變成負數（例如刪掉已經花掉的收入），整筆拒絕；牽涉已刪除的卡的流水也不能刪
create or replace function public.delete_entry(entry bigint) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); touched text[];
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select array_agg(distinct pool_id) into touched from entry_lines where entry_id = entry and user_id = uid;
  if touched is null then raise exception 'NOT_FOUND'; end if;
  if exists (select 1 from pools where user_id = uid and id = any(touched) and archived) then raise exception 'POOL_ARCHIVED'; end if;   -- 否則錢會回到一張看不見的卡裡
  delete from entries where id = entry and user_id = uid;
  perform _assert_non_negative(uid, touched);
end $$;

revoke all on function public._assert_non_negative(uuid, text[]) from public, anon, authenticated;
revoke all on function public._check_pool_name(uuid, text, text) from public, anon, authenticated;
revoke all on function public.restore_pool(text) from public, anon;
grant execute on function public.restore_pool(text) to authenticated;
revoke all on function public.ensure_pools() from public, anon;
revoke all on function public.add_pool(text, text) from public, anon;
revoke all on function public.update_pool(text, text, text) from public, anon;
revoke all on function public.delete_pool(text) from public, anon;
revoke all on function public.post_entry(text, jsonb, text, text, timestamptz) from public, anon;
revoke all on function public.delete_entry(bigint) from public, anon;
grant execute on function public.ensure_pools() to authenticated;
grant execute on function public.add_pool(text, text) to authenticated;
grant execute on function public.update_pool(text, text, text) to authenticated;
grant execute on function public.delete_pool(text) to authenticated;
grant execute on function public.post_entry(text, jsonb, text, text, timestamptz) to authenticated;
grant execute on function public.delete_entry(bigint) to authenticated;

-- 讓 PostgREST 立刻看到新的欄位與函數
notify pgrst, 'reload schema';
