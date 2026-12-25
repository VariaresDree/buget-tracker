-- One encrypted vault per user. `ciphertext` is AES-GCM output made on the user's
-- device; `kdf` holds the non-secret PBKDF2 parameters. The server can read neither
-- the data nor the passphrase.
create table if not exists public.vaults (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  ciphertext text not null,
  kdf        jsonb not null,
  version    integer not null default 1, -- an upload must name the version it replaces
  device_id  text,
  updated_at timestamptz not null default now()
);

alter table public.vaults enable row level security;

create policy vaults_select_own on public.vaults
  for select using (auth.uid() = user_id);
create policy vaults_insert_own on public.vaults
  for insert with check (auth.uid() = user_id);
create policy vaults_update_own on public.vaults
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy vaults_delete_own on public.vaults
  for delete using (auth.uid() = user_id);
