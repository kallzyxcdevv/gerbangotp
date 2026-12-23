-- Jalankan sekali di Supabase > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.wa_auth (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  key_hash text not null unique,
  last4 text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists one_active_api_key on public.api_keys(active) where active = true;
create table if not exists public.otp_codes (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  used boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists otp_codes_phone_created on public.otp_codes(phone, created_at desc);
create table if not exists public.otp_logs (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  status text not null,
  detail text,
  otp_code_id uuid references public.otp_codes(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  event text not null,
  detail text,
  created_at timestamptz not null default now()
);

-- Seluruh akses database dilakukan backend menggunakan service-role key.
-- Jangan pernah menaruh service-role key di frontend.
alter table public.app_settings enable row level security;
alter table public.wa_auth enable row level security;
alter table public.api_keys enable row level security;
alter table public.otp_codes enable row level security;
alter table public.otp_logs enable row level security;
alter table public.activity_logs enable row level security;
