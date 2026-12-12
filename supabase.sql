-- ============================================================
-- OyeChat · SQL completo para Supabase
-- Pégalo TODO en Supabase > SQL Editor > New query, y pulsa Run.
--
-- Todas las tablas llevan el prefijo oye_ para NO tocar ni chocar
-- con las tablas que ya existen en tu proyecto (profiles, posts,
-- likes, reposts, follows, messages, notifications).
-- Se puede ejecutar más de una vez sin borrar datos.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------------- Tablas ----------------

create table if not exists public.oye_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-zA-Z0-9_]{3,30}$'),
  display_name text not null check (char_length(trim(display_name)) between 1 and 60),
  bio text not null default '' check (char_length(bio) <= 240),
  avatar_url text,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.oye_conversations (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('direct','group')),
  title text not null default '' check (char_length(title) <= 80),
  description text not null default '' check (char_length(description) <= 240),
  direct_key text unique,
  created_by uuid references public.oye_profiles(id) on delete set null,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.oye_members (
  conversation_id uuid not null references public.oye_conversations(id) on delete cascade,
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  pinned boolean not null default false,
  archived boolean not null default false,
  muted boolean not null default false,
  last_read_at timestamptz not null default now(),
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.oye_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.oye_conversations(id) on delete cascade,
  sender_id uuid not null references public.oye_profiles(id) on delete cascade,
  kind text not null default 'text' check (kind in ('text','image','file','audio')),
  body text not null default '' check (char_length(body) <= 4000),
  reply_to uuid references public.oye_messages(id) on delete set null,
  attachment_path text,
  attachment_name text,
  attachment_type text,
  attachment_size bigint,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  check (char_length(trim(body)) > 0 or attachment_path is not null or deleted_at is not null)
);

create table if not exists public.oye_reactions (
  message_id uuid not null references public.oye_messages(id) on delete cascade,
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) <= 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table if not exists public.oye_relations (
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  other_id uuid not null references public.oye_profiles(id) on delete cascade,
  favorite boolean not null default false,
  blocked boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, other_id),
  check (user_id <> other_id)
);

create index if not exists oye_messages_conv_created_idx
  on public.oye_messages (conversation_id, created_at desc);
create index if not exists oye_members_user_idx
  on public.oye_members (user_id);
create index if not exists oye_conversations_last_message_idx
  on public.oye_conversations (last_message_at desc);
create index if not exists oye_reactions_message_idx
  on public.oye_reactions (message_id);
create index if not exists oye_profiles_username_idx
  on public.oye_profiles (lower(username));

-- ---------------- Funciones de ayuda (evitan recursión en RLS) ----------------
-- security definer: leen las tablas sin pasar otra vez por las políticas.
-- Solo miran al usuario que llama (auth.uid()), nunca a otro.

create or replace function public.oye_is_member(p_conversation uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_members
    where conversation_id = p_conversation and user_id = auth.uid()
  );
$$;

create or replace function public.oye_my_role(p_conversation uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select role from public.oye_members
  where conversation_id = p_conversation and user_id = auth.uid();
$$;

create or replace function public.oye_can_access_message(p_message uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.oye_messages m
    join public.oye_members mb on mb.conversation_id = m.conversation_id
    where m.id = p_message and mb.user_id = auth.uid()
  );
$$;

-- Miembro, y en chats 1 a 1 sin bloqueo en ninguna dirección.
create or replace function public.oye_can_send(p_conversation uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.oye_is_member(p_conversation)
  and not exists (
    select 1
    from public.oye_conversations c
    join public.oye_members mb
      on mb.conversation_id = c.id and mb.user_id <> auth.uid()
    join public.oye_relations r
      on r.blocked
     and ((r.user_id = mb.user_id and r.other_id = auth.uid())
       or (r.user_id = auth.uid() and r.other_id = mb.user_id))
    where c.id = p_conversation and c.type = 'direct'
  );
$$;

-- Convierte texto a uuid sin explotar si la ruta no es un uuid.
create or replace function public.oye_safe_uuid(p_text text)
returns uuid
language plpgsql immutable
as $$
begin
  return p_text::uuid;
exception when others then
  return null;
end;
$$;

-- ---------------- RPC: crear chats y manejar miembros ----------------

create or replace function public.oye_create_direct_chat(p_other uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_key text;
  v_id uuid;
begin
  if v_me is null then raise exception 'No has iniciado sesión'; end if;
  if p_other = v_me then raise exception 'No puedes abrir un chat contigo mismo'; end if;
  if not exists (select 1 from public.oye_profiles where id = p_other) then
    raise exception 'Ese usuario no existe';
  end if;
  if exists (
    select 1 from public.oye_relations
    where blocked and ((user_id = v_me and other_id = p_other)
                    or (user_id = p_other and other_id = v_me))
  ) then
    raise exception 'Hay un bloqueo entre ustedes';
  end if;

  v_key := least(v_me::text, p_other::text) || ':' || greatest(v_me::text, p_other::text);

  select id into v_id from public.oye_conversations where direct_key = v_key;
  if v_id is null then
    insert into public.oye_conversations (type, direct_key, created_by)
    values ('direct', v_key, v_me)
    on conflict (direct_key) do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from public.oye_conversations where direct_key = v_key;
    end if;
  end if;

  insert into public.oye_members (conversation_id, user_id, role)
  values (v_id, v_me, 'member'), (v_id, p_other, 'member')
  on conflict do nothing;

  return v_id;
end;
$$;

create or replace function public.oye_create_group(p_title text, p_member_ids uuid[] default '{}')
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
begin
  if v_me is null then raise exception 'No has iniciado sesión'; end if;
  if char_length(trim(coalesce(p_title,''))) = 0 then raise exception 'El grupo necesita un nombre'; end if;

  insert into public.oye_conversations (type, title, created_by)
  values ('group', left(trim(p_title), 80), v_me)
  returning id into v_id;

  insert into public.oye_members (conversation_id, user_id, role)
  values (v_id, v_me, 'owner');

  insert into public.oye_members (conversation_id, user_id, role)
  select v_id, p.id, 'member'
  from public.oye_profiles p
  where p.id = any (coalesce(p_member_ids, '{}'::uuid[])) and p.id <> v_me
  on conflict do nothing;

  return v_id;
end;
$$;

create or replace function public.oye_add_group_member(p_conversation uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(public.oye_my_role(p_conversation),'') not in ('owner','admin') then
    raise exception 'Solo el dueño o un admin puede añadir personas';
  end if;
  if not exists (select 1 from public.oye_conversations where id = p_conversation and type = 'group') then
    raise exception 'Eso no es un grupo';
  end if;
  if not exists (select 1 from public.oye_profiles where id = p_user) then
    raise exception 'Ese usuario no existe';
  end if;
  insert into public.oye_members (conversation_id, user_id, role)
  values (p_conversation, p_user, 'member')
  on conflict do nothing;
end;
$$;

create or replace function public.oye_remove_group_member(p_conversation uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_my_role text := public.oye_my_role(p_conversation);
  v_target_role text;
begin
  if coalesce(v_my_role,'') not in ('owner','admin') then
    raise exception 'Solo el dueño o un admin puede sacar personas';
  end if;
  select role into v_target_role from public.oye_members
  where conversation_id = p_conversation and user_id = p_user;
  if v_target_role is null then return; end if;
  if v_target_role = 'owner' then raise exception 'No se puede sacar al dueño'; end if;
  if v_target_role = 'admin' and v_my_role <> 'owner' then
    raise exception 'Solo el dueño puede sacar a un admin';
  end if;
  delete from public.oye_members
  where conversation_id = p_conversation and user_id = p_user;
end;
$$;

create or replace function public.oye_leave_conversation(p_conversation uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_next uuid;
begin
  if not public.oye_is_member(p_conversation) then return; end if;
  -- Si se va el dueño, el miembro más antiguo queda de dueño.
  if public.oye_my_role(p_conversation) = 'owner' then
    select user_id into v_next from public.oye_members
    where conversation_id = p_conversation and user_id <> v_me
    order by joined_at asc limit 1;
    if v_next is not null then
      update public.oye_members set role = 'owner'
      where conversation_id = p_conversation and user_id = v_next;
    end if;
  end if;
  delete from public.oye_members
  where conversation_id = p_conversation and user_id = v_me;
end;
$$;

create or replace function public.oye_set_conversation_prefs(
  p_conversation uuid,
  p_pinned boolean default null,
  p_archived boolean default null,
  p_muted boolean default null
)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.oye_members
  set pinned   = coalesce(p_pinned, pinned),
      archived = coalesce(p_archived, archived),
      muted    = coalesce(p_muted, muted)
  where conversation_id = p_conversation and user_id = auth.uid();
end;
$$;

create or replace function public.oye_mark_read(p_conversation uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update public.oye_members set last_read_at = now()
  where conversation_id = p_conversation and user_id = auth.uid();
end;
$$;

-- Solo usuarios con sesión pueden llamar estas funciones.
revoke execute on function public.oye_is_member(uuid) from public;
revoke execute on function public.oye_my_role(uuid) from public;
revoke execute on function public.oye_can_access_message(uuid) from public;
revoke execute on function public.oye_can_send(uuid) from public;
revoke execute on function public.oye_safe_uuid(text) from public;
revoke execute on function public.oye_create_direct_chat(uuid) from public;
revoke execute on function public.oye_create_group(text, uuid[]) from public;
revoke execute on function public.oye_add_group_member(uuid, uuid) from public;
revoke execute on function public.oye_remove_group_member(uuid, uuid) from public;
revoke execute on function public.oye_leave_conversation(uuid) from public;
revoke execute on function public.oye_set_conversation_prefs(uuid, boolean, boolean, boolean) from public;
revoke execute on function public.oye_mark_read(uuid) from public;

grant execute on function public.oye_is_member(uuid) to authenticated;
grant execute on function public.oye_my_role(uuid) to authenticated;
grant execute on function public.oye_can_access_message(uuid) to authenticated;
grant execute on function public.oye_can_send(uuid) to authenticated;
grant execute on function public.oye_safe_uuid(text) to authenticated;
grant execute on function public.oye_create_direct_chat(uuid) to authenticated;
grant execute on function public.oye_create_group(text, uuid[]) to authenticated;
grant execute on function public.oye_add_group_member(uuid, uuid) to authenticated;
grant execute on function public.oye_remove_group_member(uuid, uuid) to authenticated;
grant execute on function public.oye_leave_conversation(uuid) to authenticated;
grant execute on function public.oye_set_conversation_prefs(uuid, boolean, boolean, boolean) to authenticated;
grant execute on function public.oye_mark_read(uuid) to authenticated;

-- ---------------- Triggers ----------------

create or replace function public.oye_touch_conversation()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  update public.oye_conversations
  set last_message_at = new.created_at, updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists oye_messages_touch on public.oye_messages;
create trigger oye_messages_touch
  after insert on public.oye_messages
  for each row execute function public.oye_touch_conversation();

-- Al editar un mensaje no se puede cambiar de chat, autor ni adjunto.
create or replace function public.oye_protect_message()
returns trigger
language plpgsql
as $$
begin
  new.id := old.id;
  new.conversation_id := old.conversation_id;
  new.sender_id := old.sender_id;
  new.created_at := old.created_at;
  new.reply_to := old.reply_to;
  new.kind := old.kind;
  new.attachment_path := old.attachment_path;
  new.attachment_name := old.attachment_name;
  new.attachment_type := old.attachment_type;
  new.attachment_size := old.attachment_size;
  if new.body is distinct from old.body and new.deleted_at is null then
    new.edited_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists oye_messages_protect on public.oye_messages;
create trigger oye_messages_protect
  before update on public.oye_messages
  for each row execute function public.oye_protect_message();

create or replace function public.oye_touch_profile()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists oye_profiles_touch on public.oye_profiles;
create trigger oye_profiles_touch
  before update on public.oye_profiles
  for each row execute function public.oye_touch_profile();

-- ---------------- Seguridad (RLS) ----------------

alter table public.oye_profiles      enable row level security;
alter table public.oye_conversations enable row level security;
alter table public.oye_members       enable row level security;
alter table public.oye_messages      enable row level security;
alter table public.oye_reactions     enable row level security;
alter table public.oye_relations     enable row level security;

-- Permisos de tabla para la API (sin esto: "permission denied").
-- El RLS de abajo es el que decide qué filas ve cada quien.
grant select, insert, update on public.oye_profiles to authenticated;
grant select, update, delete on public.oye_conversations to authenticated;
grant select on public.oye_members to authenticated;
grant select, insert, update, delete on public.oye_messages to authenticated;
grant select, insert, delete on public.oye_reactions to authenticated;
grant select, insert, update, delete on public.oye_relations to authenticated;
grant all on public.oye_profiles, public.oye_conversations, public.oye_members,
  public.oye_messages, public.oye_reactions, public.oye_relations to service_role;

-- Perfiles: los ve quien tiene sesión; cada quien crea/edita solo el suyo.
drop policy if exists oye_profiles_select on public.oye_profiles;
create policy oye_profiles_select on public.oye_profiles
  for select to authenticated using (true);

drop policy if exists oye_profiles_insert on public.oye_profiles;
create policy oye_profiles_insert on public.oye_profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists oye_profiles_update on public.oye_profiles;
create policy oye_profiles_update on public.oye_profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Conversaciones: solo miembros. Se crean por RPC, no directo.
drop policy if exists oye_conversations_select on public.oye_conversations;
create policy oye_conversations_select on public.oye_conversations
  for select to authenticated using (public.oye_is_member(id));

drop policy if exists oye_conversations_update on public.oye_conversations;
create policy oye_conversations_update on public.oye_conversations
  for update to authenticated
  using (public.oye_my_role(id) in ('owner','admin'))
  with check (public.oye_my_role(id) in ('owner','admin'));

drop policy if exists oye_conversations_delete on public.oye_conversations;
create policy oye_conversations_delete on public.oye_conversations
  for delete to authenticated using (public.oye_my_role(id) = 'owner');

-- Miembros: lectura para miembros; cambios solo por RPC.
drop policy if exists oye_members_select on public.oye_members;
create policy oye_members_select on public.oye_members
  for select to authenticated using (public.oye_is_member(conversation_id));

-- Mensajes
drop policy if exists oye_messages_select on public.oye_messages;
create policy oye_messages_select on public.oye_messages
  for select to authenticated using (public.oye_is_member(conversation_id));

drop policy if exists oye_messages_insert on public.oye_messages;
create policy oye_messages_insert on public.oye_messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.oye_can_send(conversation_id));

drop policy if exists oye_messages_update on public.oye_messages;
create policy oye_messages_update on public.oye_messages
  for update to authenticated
  using (sender_id = auth.uid())
  with check (sender_id = auth.uid());

drop policy if exists oye_messages_delete on public.oye_messages;
create policy oye_messages_delete on public.oye_messages
  for delete to authenticated using (sender_id = auth.uid());

-- Reacciones
drop policy if exists oye_reactions_select on public.oye_reactions;
create policy oye_reactions_select on public.oye_reactions
  for select to authenticated using (public.oye_can_access_message(message_id));

drop policy if exists oye_reactions_insert on public.oye_reactions;
create policy oye_reactions_insert on public.oye_reactions
  for insert to authenticated
  with check (user_id = auth.uid() and public.oye_can_access_message(message_id));

drop policy if exists oye_reactions_delete on public.oye_reactions;
create policy oye_reactions_delete on public.oye_reactions
  for delete to authenticated using (user_id = auth.uid());

-- Favoritos y bloqueos: solo los propios.
drop policy if exists oye_relations_all on public.oye_relations;
create policy oye_relations_all on public.oye_relations
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------- Storage: fotos, archivos y notas de voz ----------------
-- Adjuntos privados en  <id-del-chat>/<id-del-usuario>/<archivo>
-- Avatares públicos en  <id-del-usuario>/<archivo>

insert into storage.buckets (id, name, public)
values ('oye-attachments', 'oye-attachments', false),
       ('oye-avatars', 'oye-avatars', true)
on conflict (id) do nothing;

drop policy if exists oye_attachments_select on storage.objects;
create policy oye_attachments_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'oye-attachments'
    and public.oye_is_member(public.oye_safe_uuid((storage.foldername(name))[1]))
  );

drop policy if exists oye_attachments_insert on storage.objects;
create policy oye_attachments_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'oye-attachments'
    and public.oye_can_send(public.oye_safe_uuid((storage.foldername(name))[1]))
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists oye_attachments_delete on storage.objects;
create policy oye_attachments_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'oye-attachments'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists oye_avatars_select on storage.objects;
create policy oye_avatars_select on storage.objects
  for select to public
  using (bucket_id = 'oye-avatars');

drop policy if exists oye_avatars_insert on storage.objects;
create policy oye_avatars_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'oye-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists oye_avatars_update on storage.objects;
create policy oye_avatars_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'oye-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists oye_avatars_delete on storage.objects;
create policy oye_avatars_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'oye-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------------- Realtime ----------------

do $$
declare
  t text;
begin
  foreach t in array array['oye_profiles','oye_conversations','oye_members','oye_messages','oye_reactions']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ============================================================
-- Sistema de administración
--
-- Super admin y admins con permisos, grupos públicos/privados, grupo
-- cerrado (solo escriben dueño y admins), sacar / banear / silenciar en
-- un grupo, borrar mensajes de otros, roles del grupo y bloqueo o
-- silencio global de cuentas. Todo se impone en el servidor (RLS +
-- RPC), no solo en la pantalla.
--
-- Esta sección va al final a propósito: reemplaza oye_can_send, los RPC
-- de crear chats y manejar miembros y varias políticas de arriba por
-- las versiones con reglas de administración. El resultado de correr
-- este archivo entero en un proyecto nuevo es el mismo que el de
-- aplicar admin-migration.sql sobre el esquema original, y se puede
-- correr más de una vez sin borrar datos. Aquí no hay ningún correo ni
-- cuenta sembrada: al final queda un ejemplo comentado.
-- ============================================================

-- ---------------- Columnas y tablas de administración ----------------
-- Ojo: oye_members.muted es la preferencia personal de notificaciones
-- (silenciar el chat para mí). NO se reutiliza: el silencio puesto por
-- un admin vive aparte, en oye_members.admin_muted.

alter table public.oye_conversations
  add column if not exists visibility text not null default 'private'
    check (visibility in ('private','public'));
alter table public.oye_conversations
  add column if not exists locked boolean not null default false;
alter table public.oye_members
  add column if not exists admin_muted boolean not null default false;

-- Admins globales. La llave apunta a auth.users (no al perfil), así el
-- super admin puede sembrarse aunque todavía no haya creado su perfil.
-- Permisos posibles: kick, ban, mute, delete_messages, manage_groups,
-- manage_users, grant_admin. El super admin puede con todo.
create table if not exists public.oye_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_super boolean not null default false,
  permissions text[] not null default '{}'
    check (permissions <@ array['kick','ban','mute','delete_messages',
                                 'manage_groups','manage_users','grant_admin']::text[]),
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bloqueo / silencio global de una cuenta.
create table if not exists public.oye_user_restrictions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  banned boolean not null default false,
  muted boolean not null default false,
  reason text not null default '' check (char_length(reason) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Baneos por grupo: la persona sale del grupo y no puede volver a entrar
-- ni ser añadida hasta que se le quite el baneo.
create table if not exists public.oye_group_bans (
  conversation_id uuid not null references public.oye_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  banned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists oye_conversations_public_idx
  on public.oye_conversations (type, visibility, last_message_at desc);
create index if not exists oye_group_bans_user_idx
  on public.oye_group_bans (user_id);

-- ---------------- Funciones de ayuda de administración ----------------
-- security definer igual que las demás: leen las tablas sin pasar otra
-- vez por RLS, así no hay recursión. Las que miran restricciones solo
-- miran al usuario que llama, nunca dejan espiar a otro.

create or replace function public.oye_all_permissions()
returns text[]
language sql immutable set search_path = public
as $$
  select array['kick','ban','mute','delete_messages',
               'manage_groups','manage_users','grant_admin']::text[];
$$;

-- Los admins son legibles por quien tiene sesión, así que preguntar por
-- otro no filtra nada que el RLS no deje ver.
create or replace function public.oye_user_is_super_admin(p_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_admins
    where user_id = p_user and is_super
  );
$$;

create or replace function public.oye_is_super_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.oye_user_is_super_admin(auth.uid());
$$;

create or replace function public.oye_is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_admins where user_id = auth.uid()
  );
$$;

-- El super admin tiene todos los permisos, tenga lo que tenga guardado.
create or replace function public.oye_has_permission(p_permission text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_admins
    where user_id = auth.uid()
      and (is_super or p_permission = any (permissions))
  );
$$;

create or replace function public.oye_im_globally_banned()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_user_restrictions
    where user_id = auth.uid() and banned
  );
$$;

create or replace function public.oye_im_globally_muted()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_user_restrictions
    where user_id = auth.uid() and muted
  );
$$;

-- Con sesión y sin bloqueo global. Una cuenta bloqueada no escribe,
-- no crea chats ni modera, aunque conserve permisos de admin.
create or replace function public.oye_require_active_user()
returns uuid
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'No has iniciado sesión'; end if;
  if public.oye_im_globally_banned() then
    raise exception 'Tu cuenta está bloqueada por un administrador';
  end if;
  return auth.uid();
end;
$$;

-- Grupo que un admin global con manage_groups puede inspeccionar.
-- Para cualquier otro devuelve false, sin revelar si el grupo existe.
create or replace function public.oye_is_managed_group(p_conversation uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.oye_has_permission('manage_groups')
  and exists (
    select 1 from public.oye_conversations
    where id = p_conversation and type = 'group'
  );
$$;

-- Reemplaza el oye_can_send original. Como los mensajes y Storage ya
-- pasan por aquí, todo esto se aplica de una vez:
-- miembro + sin bloqueo/silencio global + sin silencio de admin en el
-- grupo + sin baneo del grupo + en un grupo cerrado (locked) solo el
-- dueño, sus admins o un admin global con manage_groups (el super
-- incluido) + en chats 1 a 1 sin bloqueo personal en ninguna dirección.
create or replace function public.oye_can_send(p_conversation uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.oye_conversations c
    join public.oye_members mb
      on mb.conversation_id = c.id and mb.user_id = auth.uid()
    where c.id = p_conversation
      and not mb.admin_muted
      and not public.oye_im_globally_banned()
      and not public.oye_im_globally_muted()
      and not exists (
        select 1 from public.oye_group_bans gb
        where gb.conversation_id = c.id and gb.user_id = auth.uid()
      )
      and (c.type <> 'group' or not c.locked
           or mb.role in ('owner','admin')
           or public.oye_has_permission('manage_groups'))
      and not exists (
        select 1
        from public.oye_members other
        join public.oye_relations r
          on r.blocked
         and ((r.user_id = other.user_id and r.other_id = auth.uid())
           or (r.user_id = auth.uid() and r.other_id = other.user_id))
        where c.type = 'direct'
          and other.conversation_id = c.id
          and other.user_id <> auth.uid()
      )
  );
$$;

-- Reaccionar pide lo mismo que escribir en ese chat (un silenciado o
-- bloqueado tampoco reacciona), y no a un mensaje ya borrado.
create or replace function public.oye_can_react(p_message uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_messages m
    where m.id = p_message
      and m.deleted_at is null
      and public.oye_can_send(m.conversation_id)
  );
$$;

-- Comprueba que es un grupo y que quien llama lo puede moderar con ese
-- permiso: dueño o admin del grupo, o admin global con el permiso
-- concreto (el super siempre). Devuelve mi rol en el grupo (null si
-- modero desde fuera, sin ser miembro).
create or replace function public.oye_prepare_group_moderation(
  p_conversation uuid, p_permission text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_role text;
begin
  perform public.oye_require_active_user();
  if not exists (
    select 1 from public.oye_conversations
    where id = p_conversation and type = 'group'
  ) then
    raise exception 'Eso no es un grupo';
  end if;
  v_role := public.oye_my_role(p_conversation);
  if coalesce(v_role,'') not in ('owner','admin')
     and not public.oye_has_permission(p_permission) then
    raise exception 'No tienes permiso para moderar este grupo';
  end if;
  return v_role;
end;
$$;

-- Jerarquía al moderar a una persona de un grupo. Devuelve su rol en el
-- grupo (null si no es miembro). Reglas:
--   · nada contra uno mismo (para salir está "salir del grupo")
--   · el super admin está protegido de todo el mundo
--   · al dueño no se le saca ni se le banea (p_protect_owner)
--   · un admin del grupo no actúa sobre otro admin del grupo, salvo que
--     además tenga el permiso global concreto; el dueño sí puede
create or replace function public.oye_moderation_target_role(
  p_conversation uuid, p_user uuid, p_permission text, p_protect_owner boolean)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_my_role text;
  v_target_role text;
begin
  v_my_role := public.oye_prepare_group_moderation(p_conversation, p_permission);
  if p_user = auth.uid() then
    raise exception 'No puedes hacer eso contigo mismo';
  end if;
  if public.oye_user_is_super_admin(p_user) then
    raise exception 'El super admin está protegido';
  end if;
  select role into v_target_role from public.oye_members
  where conversation_id = p_conversation and user_id = p_user;
  if v_target_role = 'owner' and p_protect_owner then
    raise exception 'No se puede hacer eso al dueño del grupo';
  end if;
  if v_target_role = 'admin' and v_my_role = 'admin'
     and not public.oye_has_permission(p_permission) then
    raise exception 'Un admin del grupo no puede actuar sobre otro admin';
  end if;
  return v_target_role;
end;
$$;

-- ---------------- RPC: chats y grupos, con las reglas nuevas ----------------

-- Igual que el original, pero una cuenta bloqueada no abre chats y no
-- se abren chats nuevos con una cuenta bloqueada.
create or replace function public.oye_create_direct_chat(p_other uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
  v_key text;
  v_id uuid;
begin
  v_me := public.oye_require_active_user();
  if p_other = v_me then raise exception 'No puedes abrir un chat contigo mismo'; end if;
  if not exists (select 1 from public.oye_profiles where id = v_me) then
    raise exception 'Primero crea tu perfil';
  end if;
  if not exists (select 1 from public.oye_profiles where id = p_other) then
    raise exception 'Ese usuario no existe';
  end if;
  if exists (
    select 1 from public.oye_user_restrictions where user_id = p_other and banned
  ) then
    raise exception 'Esa cuenta está bloqueada';
  end if;
  if exists (
    select 1 from public.oye_relations
    where blocked and ((user_id = v_me and other_id = p_other)
                    or (user_id = p_other and other_id = v_me))
  ) then
    raise exception 'Hay un bloqueo entre ustedes';
  end if;

  v_key := least(v_me::text, p_other::text) || ':' || greatest(v_me::text, p_other::text);

  select id into v_id from public.oye_conversations where direct_key = v_key;
  if v_id is null then
    insert into public.oye_conversations (type, direct_key, created_by)
    values ('direct', v_key, v_me)
    on conflict (direct_key) do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from public.oye_conversations where direct_key = v_key;
    end if;
  end if;

  insert into public.oye_members (conversation_id, user_id, role)
  values (v_id, v_me, 'member'), (v_id, p_other, 'member')
  on conflict do nothing;

  return v_id;
end;
$$;

-- La versión vieja de 2 argumentos se borra: con la nueva de 3 (y sus
-- valores por defecto) las llamadas quedarían ambiguas.
drop function if exists public.oye_create_group(text, uuid[]);

create or replace function public.oye_create_group(
  p_title text,
  p_member_ids uuid[] default '{}',
  p_visibility text default 'private'
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
  v_id uuid;
  v_visibility text := coalesce(p_visibility, 'private');
begin
  v_me := public.oye_require_active_user();
  if not exists (select 1 from public.oye_profiles where id = v_me) then
    raise exception 'Primero crea tu perfil';
  end if;
  if char_length(trim(coalesce(p_title,''))) = 0 then raise exception 'El grupo necesita un nombre'; end if;
  if v_visibility not in ('private','public') then
    raise exception 'La visibilidad debe ser private o public';
  end if;

  insert into public.oye_conversations (type, title, created_by, visibility)
  values ('group', left(trim(p_title), 80), v_me, v_visibility)
  returning id into v_id;

  insert into public.oye_members (conversation_id, user_id, role)
  values (v_id, v_me, 'owner');

  -- Las cuentas bloqueadas no entran ni de salida.
  insert into public.oye_members (conversation_id, user_id, role)
  select v_id, p.id, 'member'
  from public.oye_profiles p
  where p.id = any (coalesce(p_member_ids, '{}'::uuid[])) and p.id <> v_me
    and not exists (
      select 1 from public.oye_user_restrictions r
      where r.user_id = p.id and r.banned
    )
  on conflict do nothing;

  return v_id;
end;
$$;

create or replace function public.oye_add_group_member(p_conversation uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.oye_prepare_group_moderation(p_conversation, 'manage_groups');
  if not exists (select 1 from public.oye_profiles where id = p_user) then
    raise exception 'Ese usuario no existe';
  end if;
  if exists (
    select 1 from public.oye_group_bans
    where conversation_id = p_conversation and user_id = p_user
  ) then
    raise exception 'Esa persona está baneada de este grupo';
  end if;
  if exists (
    select 1 from public.oye_user_restrictions where user_id = p_user and banned
  ) then
    raise exception 'Esa cuenta está bloqueada';
  end if;
  insert into public.oye_members (conversation_id, user_id, role)
  values (p_conversation, p_user, 'member')
  on conflict do nothing;
end;
$$;

-- Sacar del grupo (kick). Puede volver si lo añaden o si el grupo es
-- público; para que no vuelva, baneo del grupo.
create or replace function public.oye_remove_group_member(p_conversation uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_target_role text;
begin
  v_target_role := public.oye_moderation_target_role(p_conversation, p_user, 'kick', true);
  if v_target_role is null then return; end if;
  delete from public.oye_members
  where conversation_id = p_conversation and user_id = p_user;
end;
$$;

-- Banear / desbanear del grupo. Al banear también sale del grupo.
-- Se puede banear a quien ya no es miembro, para que no vuelva.
create or replace function public.oye_ban_group_member(
  p_conversation uuid, p_user uuid, p_banned boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_banned is null then raise exception 'Falta decir si se banea o se desbanea'; end if;
  perform public.oye_moderation_target_role(p_conversation, p_user, 'ban', true);
  if p_banned then
    if not exists (select 1 from public.oye_profiles where id = p_user) then
      raise exception 'Ese usuario no existe';
    end if;
    insert into public.oye_group_bans (conversation_id, user_id, banned_by)
    values (p_conversation, p_user, auth.uid())
    on conflict do nothing;
    delete from public.oye_members
    where conversation_id = p_conversation and user_id = p_user;
  else
    delete from public.oye_group_bans
    where conversation_id = p_conversation and user_id = p_user;
  end if;
end;
$$;

-- Silencio dentro del grupo (admin_muted). Al dueño solo lo silencia
-- —o le quita el silencio— el super admin.
create or replace function public.oye_mute_group_member(
  p_conversation uuid, p_user uuid, p_muted boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_target_role text;
begin
  if p_muted is null then raise exception 'Falta decir si se silencia o no'; end if;
  v_target_role := public.oye_moderation_target_role(p_conversation, p_user, 'mute', false);
  if v_target_role is null then raise exception 'Esa persona no está en el grupo'; end if;
  if v_target_role = 'owner' and not public.oye_is_super_admin() then
    raise exception 'Al dueño del grupo solo lo puede silenciar el super admin';
  end if;
  update public.oye_members set admin_muted = p_muted
  where conversation_id = p_conversation and user_id = p_user;
end;
$$;

-- Subir a admin del grupo o bajar a miembro. Solo el dueño o un admin
-- global con manage_groups (el super incluido). El rol de dueño no se
-- da ni se quita aquí: se hereda si el dueño se va.
create or replace function public.oye_set_group_role(
  p_conversation uuid, p_user uuid, p_role text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_target_role text;
begin
  perform public.oye_require_active_user();
  if p_role not in ('admin','member') then
    raise exception 'El rol debe ser admin o member';
  end if;
  if coalesce(public.oye_my_role(p_conversation),'') <> 'owner'
     and not public.oye_has_permission('manage_groups') then
    raise exception 'Solo el dueño o un admin global puede cambiar roles';
  end if;
  v_target_role := public.oye_moderation_target_role(
    p_conversation, p_user, 'manage_groups', true);
  if v_target_role is null then raise exception 'Esa persona no está en el grupo'; end if;
  update public.oye_members set role = p_role
  where conversation_id = p_conversation and user_id = p_user;
end;
$$;

-- Grupos públicos para explorar, con si ya estoy dentro o baneado.
-- Los mensajes siguen siendo solo para miembros.
create or replace function public.oye_public_groups()
returns table (
  id uuid, title text, description text, locked boolean,
  member_count bigint, joined boolean, banned boolean
)
language sql stable security definer set search_path = public
as $$
  select c.id, c.title, c.description, c.locked,
    (select count(*) from public.oye_members mb
     where mb.conversation_id = c.id),
    exists (select 1 from public.oye_members mb
            where mb.conversation_id = c.id and mb.user_id = auth.uid()),
    exists (select 1 from public.oye_group_bans gb
            where gb.conversation_id = c.id and gb.user_id = auth.uid())
  from public.oye_conversations c
  where c.type = 'group' and c.visibility = 'public'
  order by c.last_message_at desc;
$$;

-- Entrar a un grupo público. Un grupo cerrado (locked) deja entrar y
-- leer; lo que cierra es escribir.
create or replace function public.oye_join_public_group(p_conversation uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
begin
  v_me := public.oye_require_active_user();
  if not exists (select 1 from public.oye_profiles where id = v_me) then
    raise exception 'Primero crea tu perfil';
  end if;
  if not exists (
    select 1 from public.oye_conversations
    where id = p_conversation and type = 'group' and visibility = 'public'
  ) then
    raise exception 'Ese grupo no es público';
  end if;
  if exists (
    select 1 from public.oye_group_bans
    where conversation_id = p_conversation and user_id = v_me
  ) then
    raise exception 'Estás baneado de este grupo';
  end if;
  insert into public.oye_members (conversation_id, user_id, role)
  values (p_conversation, v_me, 'member')
  on conflict do nothing;
  return p_conversation;
end;
$$;

-- Nombre, descripción, visibilidad y cierre del grupo. Un null deja
-- ese dato como estaba.
create or replace function public.oye_update_group_settings(
  p_conversation uuid, p_title text, p_description text,
  p_visibility text, p_locked boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.oye_prepare_group_moderation(p_conversation, 'manage_groups');
  if p_title is not null and char_length(trim(p_title)) = 0 then
    raise exception 'El grupo necesita un nombre';
  end if;
  if p_visibility is not null and p_visibility not in ('private','public') then
    raise exception 'La visibilidad debe ser private o public';
  end if;
  update public.oye_conversations
  set title       = case when p_title is null then title
                         else left(trim(p_title), 80) end,
      description = case when p_description is null then description
                         else left(trim(p_description), 240) end,
      visibility  = coalesce(p_visibility, visibility),
      locked      = coalesce(p_locked, locked),
      updated_at  = now()
  where id = p_conversation;
end;
$$;

-- Borrar el grupo entero: el dueño o un admin global con manage_groups.
create or replace function public.oye_delete_group(p_conversation uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.oye_require_active_user();
  if not exists (
    select 1 from public.oye_conversations
    where id = p_conversation and type = 'group'
  ) then
    raise exception 'Eso no es un grupo';
  end if;
  if coalesce(public.oye_my_role(p_conversation),'') <> 'owner'
     and not public.oye_has_permission('manage_groups') then
    raise exception 'Solo el dueño o un admin global puede borrar el grupo';
  end if;
  delete from public.oye_conversations where id = p_conversation;
end;
$$;

-- Borrado suave de un mensaje: el propio siempre; el de otro, solo en
-- grupos y siendo dueño/admin del grupo o con delete_messages global.
-- Los mensajes del super admin no los borra nadie más, y un admin del
-- grupo sin permiso global no borra los del dueño ni los de otro admin.
create or replace function public.oye_admin_delete_message(p_message uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
  v_msg public.oye_messages%rowtype;
  v_my_role text;
  v_sender_role text;
begin
  v_me := public.oye_require_active_user();
  select * into v_msg from public.oye_messages where id = p_message;
  if not found then raise exception 'Ese mensaje no existe'; end if;
  if v_msg.deleted_at is not null then return; end if;

  if v_msg.sender_id <> v_me then
    if not exists (
      select 1 from public.oye_conversations
      where id = v_msg.conversation_id and type = 'group'
    ) then
      raise exception 'En un chat privado cada quien borra solo lo suyo';
    end if;
    if public.oye_user_is_super_admin(v_msg.sender_id) then
      raise exception 'El super admin está protegido';
    end if;
    v_my_role := public.oye_my_role(v_msg.conversation_id);
    if coalesce(v_my_role,'') not in ('owner','admin')
       and not public.oye_has_permission('delete_messages') then
      raise exception 'No tienes permiso para borrar mensajes de otros';
    end if;
    select role into v_sender_role from public.oye_members
    where conversation_id = v_msg.conversation_id and user_id = v_msg.sender_id;
    if v_my_role = 'admin' and v_sender_role in ('owner','admin')
       and not public.oye_has_permission('delete_messages') then
      raise exception 'Un admin del grupo no puede borrar mensajes del dueño ni de otro admin';
    end if;
  end if;

  update public.oye_messages set body = '', deleted_at = now()
  where id = p_message;
end;
$$;

-- ---------------- RPC: admins globales y cuentas ----------------

-- Dar o cambiar permisos de admin. Solo el super o quien tenga
-- grant_admin; quien no es super nunca crea, edita ni baja a un super,
-- y solo puede dar permisos que él mismo tiene. Nadie se edita a sí
-- mismo, así el super no se puede dejar fuera por accidente.
create or replace function public.oye_set_admin(
  p_user uuid, p_permissions text[], p_is_super boolean default false)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
  v_permissions text[];
  v_my_permissions text[];
  v_existing public.oye_admins%rowtype;
begin
  v_me := public.oye_require_active_user();
  if not public.oye_has_permission('grant_admin') then
    raise exception 'No tienes permiso para dar permisos de admin';
  end if;
  if p_user = v_me then raise exception 'No puedes cambiar tus propios permisos'; end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'Ese usuario no existe';
  end if;

  -- Sin repetidos y en el orden de siempre.
  select coalesce(
           array_agg(s.k order by array_position(public.oye_all_permissions(), s.k)),
           '{}'::text[])
  into v_permissions
  from (select distinct u.k from unnest(coalesce(p_permissions, '{}'::text[])) as u(k)) s;
  if not v_permissions <@ public.oye_all_permissions() then
    raise exception 'Hay un permiso que no existe';
  end if;

  select * into v_existing from public.oye_admins where user_id = p_user;

  if not public.oye_is_super_admin() then
    if coalesce(p_is_super, false) then
      raise exception 'Solo el super admin puede crear otro super admin';
    end if;
    if v_existing.is_super then
      raise exception 'El super admin está protegido';
    end if;
    select permissions into v_my_permissions
    from public.oye_admins where user_id = v_me;
    if not v_permissions <@ coalesce(v_my_permissions, '{}'::text[]) then
      raise exception 'Solo puedes dar permisos que tú también tienes';
    end if;
  end if;

  if coalesce(p_is_super, false) then
    v_permissions := public.oye_all_permissions();
  end if;

  insert into public.oye_admins (user_id, is_super, permissions, granted_by)
  values (p_user, coalesce(p_is_super, false), v_permissions, v_me)
  on conflict (user_id) do update
    set is_super = excluded.is_super,
        permissions = excluded.permissions,
        granted_by = excluded.granted_by,
        updated_at = now();

  -- Un super nuevo nace limpio: sin bloqueos ni silencios viejos que
  -- después nadie le podría quitar.
  if coalesce(p_is_super, false) then
    delete from public.oye_user_restrictions where user_id = p_user;
    delete from public.oye_group_bans where user_id = p_user;
    update public.oye_members set admin_muted = false where user_id = p_user;
  end if;
end;
$$;

create or replace function public.oye_revoke_admin(p_user uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
begin
  v_me := public.oye_require_active_user();
  if not public.oye_has_permission('grant_admin') then
    raise exception 'No tienes permiso para quitar permisos de admin';
  end if;
  if p_user = v_me then raise exception 'No puedes quitarte tus propios permisos'; end if;
  if public.oye_user_is_super_admin(p_user) and not public.oye_is_super_admin() then
    raise exception 'El super admin está protegido';
  end if;
  delete from public.oye_admins where user_id = p_user;
end;
$$;

-- Bloqueo global: con ban o con manage_users (el permiso de cuentas).
-- La cuenta bloqueada no escribe, no reacciona, no crea ni entra a
-- grupos y no modera. Al super y a uno mismo, nunca.
create or replace function public.oye_set_global_ban(p_user uuid, p_banned boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
begin
  v_me := public.oye_require_active_user();
  if p_banned is null then raise exception 'Falta decir si se bloquea o no'; end if;
  if not public.oye_has_permission('ban')
     and not public.oye_has_permission('manage_users') then
    raise exception 'No tienes permiso para bloquear cuentas';
  end if;
  if p_user = v_me then raise exception 'No puedes bloquearte a ti mismo'; end if;
  if public.oye_user_is_super_admin(p_user) then
    raise exception 'El super admin está protegido';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'Ese usuario no existe';
  end if;
  insert into public.oye_user_restrictions (user_id, banned, updated_by)
  values (p_user, p_banned, v_me)
  on conflict (user_id) do update
    set banned = excluded.banned,
        updated_by = excluded.updated_by,
        updated_at = now();
end;
$$;

-- Silencio global: con mute o con manage_users. Puede leer, no escribir.
create or replace function public.oye_set_global_mute(p_user uuid, p_muted boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
begin
  v_me := public.oye_require_active_user();
  if p_muted is null then raise exception 'Falta decir si se silencia o no'; end if;
  if not public.oye_has_permission('mute')
     and not public.oye_has_permission('manage_users') then
    raise exception 'No tienes permiso para silenciar cuentas';
  end if;
  if p_user = v_me then raise exception 'No puedes silenciarte a ti mismo'; end if;
  if public.oye_user_is_super_admin(p_user) then
    raise exception 'El super admin está protegido';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'Ese usuario no existe';
  end if;
  insert into public.oye_user_restrictions (user_id, muted, updated_by)
  values (p_user, p_muted, v_me)
  on conflict (user_id) do update
    set muted = excluded.muted,
        updated_by = excluded.updated_by,
        updated_at = now();
end;
$$;

-- ---------------- Protección de conversaciones ----------------
-- La política de update directo sigue para dueño/admin (compatibilidad),
-- pero nadie cambia el tipo, la llave del chat 1 a 1 ni el creador, y un
-- chat 1 a 1 jamás queda público ni cerrado. La app usa los RPC de arriba.

create or replace function public.oye_protect_conversation()
returns trigger
language plpgsql set search_path = public
as $$
begin
  new.id := old.id;
  new.type := old.type;
  new.direct_key := old.direct_key;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  if current_user = 'authenticated' then
    new.last_message_at := old.last_message_at;
  end if;
  if old.type = 'direct' then
    new.visibility := 'private';
    new.locked := false;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists oye_conversations_protect on public.oye_conversations;
create trigger oye_conversations_protect
  before update on public.oye_conversations
  for each row execute function public.oye_protect_conversation();

-- ---------------- Seguridad (RLS) de administración ----------------

alter table public.oye_admins            enable row level security;
alter table public.oye_user_restrictions enable row level security;
alter table public.oye_group_bans        enable row level security;

-- Lectura por la API; los cambios solo entran por los RPC de arriba.
revoke all on public.oye_admins, public.oye_user_restrictions,
  public.oye_group_bans from public, anon, authenticated;
grant select on public.oye_admins, public.oye_user_restrictions,
  public.oye_group_bans to authenticated;
grant all on public.oye_admins, public.oye_user_restrictions,
  public.oye_group_bans to service_role;

-- Quién es admin se ve (las insignias lo necesitan); escribir, solo RPC.
drop policy if exists oye_admins_select on public.oye_admins;
create policy oye_admins_select on public.oye_admins
  for select to authenticated using (true);

-- Restricciones: la mía, o todas si soy admin global.
drop policy if exists oye_user_restrictions_select on public.oye_user_restrictions;
create policy oye_user_restrictions_select on public.oye_user_restrictions
  for select to authenticated
  using (user_id = auth.uid() or public.oye_is_admin());

-- Baneos de grupo: el mío, los de mis grupos, o con ban / manage_groups.
drop policy if exists oye_group_bans_select on public.oye_group_bans;
create policy oye_group_bans_select on public.oye_group_bans
  for select to authenticated
  using (user_id = auth.uid()
         or public.oye_is_member(conversation_id)
         or public.oye_has_permission('ban')
         or public.oye_has_permission('manage_groups'));

-- Conversaciones: miembros, grupos públicos (solo la ficha; los
-- mensajes siguen siendo de miembros) y manage_groups en grupos.
-- Los chats 1 a 1 de otros no los ve ni el super admin.
drop policy if exists oye_conversations_select on public.oye_conversations;
create policy oye_conversations_select on public.oye_conversations
  for select to authenticated
  using (public.oye_is_member(id)
         or (type = 'group' and visibility = 'public')
         or (type = 'group' and public.oye_has_permission('manage_groups')));

drop policy if exists oye_conversations_update on public.oye_conversations;
create policy oye_conversations_update on public.oye_conversations
  for update to authenticated
  using (public.oye_my_role(id) in ('owner','admin')
         and not public.oye_im_globally_banned())
  with check (public.oye_my_role(id) in ('owner','admin')
              and not public.oye_im_globally_banned());

drop policy if exists oye_conversations_delete on public.oye_conversations;
create policy oye_conversations_delete on public.oye_conversations
  for delete to authenticated
  using (public.oye_my_role(id) = 'owner'
         and not public.oye_im_globally_banned());

-- Miembros: los de mis chats, o los de un grupo si tengo manage_groups.
drop policy if exists oye_members_select on public.oye_members;
create policy oye_members_select on public.oye_members
  for select to authenticated
  using (public.oye_is_member(conversation_id)
         or public.oye_is_managed_group(conversation_id));

-- Editar lo mío pide poder escribir en ese chat (un silenciado no edita
-- para saltarse el silencio); borrar lo mío se puede siempre.
drop policy if exists oye_messages_update on public.oye_messages;
create policy oye_messages_update on public.oye_messages
  for update to authenticated
  using (sender_id = auth.uid())
  with check (sender_id = auth.uid()
              and (public.oye_can_send(conversation_id)
                   or deleted_at is not null));

-- Reaccionar pasa por oye_can_send, igual que escribir y adjuntar.
drop policy if exists oye_reactions_insert on public.oye_reactions;
create policy oye_reactions_insert on public.oye_reactions
  for insert to authenticated
  with check (user_id = auth.uid() and public.oye_can_react(message_id));

-- Solo usuarios con sesión pueden llamar estas funciones.
revoke execute on function public.oye_all_permissions() from public, anon;
revoke execute on function public.oye_user_is_super_admin(uuid) from public, anon;
revoke execute on function public.oye_is_super_admin() from public, anon;
revoke execute on function public.oye_is_admin() from public, anon;
revoke execute on function public.oye_has_permission(text) from public, anon;
revoke execute on function public.oye_im_globally_banned() from public, anon;
revoke execute on function public.oye_im_globally_muted() from public, anon;
revoke execute on function public.oye_require_active_user() from public, anon;
revoke execute on function public.oye_is_managed_group(uuid) from public, anon;
revoke execute on function public.oye_can_send(uuid) from public, anon;
revoke execute on function public.oye_can_react(uuid) from public, anon;
revoke execute on function public.oye_prepare_group_moderation(uuid, text) from public, anon;
revoke execute on function public.oye_moderation_target_role(uuid, uuid, text, boolean) from public, anon;
revoke execute on function public.oye_create_direct_chat(uuid) from public, anon;
revoke execute on function public.oye_create_group(text, uuid[], text) from public, anon;
revoke execute on function public.oye_add_group_member(uuid, uuid) from public, anon;
revoke execute on function public.oye_remove_group_member(uuid, uuid) from public, anon;
revoke execute on function public.oye_ban_group_member(uuid, uuid, boolean) from public, anon;
revoke execute on function public.oye_mute_group_member(uuid, uuid, boolean) from public, anon;
revoke execute on function public.oye_set_group_role(uuid, uuid, text) from public, anon;
revoke execute on function public.oye_public_groups() from public, anon;
revoke execute on function public.oye_join_public_group(uuid) from public, anon;
revoke execute on function public.oye_update_group_settings(uuid, text, text, text, boolean) from public, anon;
revoke execute on function public.oye_delete_group(uuid) from public, anon;
revoke execute on function public.oye_admin_delete_message(uuid) from public, anon;
revoke execute on function public.oye_set_admin(uuid, text[], boolean) from public, anon;
revoke execute on function public.oye_revoke_admin(uuid) from public, anon;
revoke execute on function public.oye_set_global_ban(uuid, boolean) from public, anon;
revoke execute on function public.oye_set_global_mute(uuid, boolean) from public, anon;
revoke execute on function public.oye_protect_conversation() from public, anon;

grant execute on function public.oye_all_permissions() to authenticated;
grant execute on function public.oye_user_is_super_admin(uuid) to authenticated;
grant execute on function public.oye_is_super_admin() to authenticated;
grant execute on function public.oye_is_admin() to authenticated;
grant execute on function public.oye_has_permission(text) to authenticated;
grant execute on function public.oye_im_globally_banned() to authenticated;
grant execute on function public.oye_im_globally_muted() to authenticated;
grant execute on function public.oye_require_active_user() to authenticated;
grant execute on function public.oye_is_managed_group(uuid) to authenticated;
grant execute on function public.oye_can_send(uuid) to authenticated;
grant execute on function public.oye_can_react(uuid) to authenticated;
grant execute on function public.oye_prepare_group_moderation(uuid, text) to authenticated;
grant execute on function public.oye_moderation_target_role(uuid, uuid, text, boolean) to authenticated;
grant execute on function public.oye_create_direct_chat(uuid) to authenticated;
grant execute on function public.oye_create_group(text, uuid[], text) to authenticated;
grant execute on function public.oye_add_group_member(uuid, uuid) to authenticated;
grant execute on function public.oye_remove_group_member(uuid, uuid) to authenticated;
grant execute on function public.oye_ban_group_member(uuid, uuid, boolean) to authenticated;
grant execute on function public.oye_mute_group_member(uuid, uuid, boolean) to authenticated;
grant execute on function public.oye_set_group_role(uuid, uuid, text) to authenticated;
grant execute on function public.oye_public_groups() to authenticated;
grant execute on function public.oye_join_public_group(uuid) to authenticated;
grant execute on function public.oye_update_group_settings(uuid, text, text, text, boolean) to authenticated;
grant execute on function public.oye_delete_group(uuid) to authenticated;
grant execute on function public.oye_admin_delete_message(uuid) to authenticated;
grant execute on function public.oye_set_admin(uuid, text[], boolean) to authenticated;
grant execute on function public.oye_revoke_admin(uuid) to authenticated;
grant execute on function public.oye_set_global_ban(uuid, boolean) to authenticated;
grant execute on function public.oye_set_global_mute(uuid, boolean) to authenticated;
grant execute on function public.oye_protect_conversation() to authenticated;

-- ---------------- Realtime de administración ----------------

do $$
declare
  t text;
begin
  foreach t in array array['oye_admins','oye_user_restrictions','oye_group_bans']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;


-- ---------------- Pupa, el asistente ----------------
-- Las preguntas y respuestas que los admins le enseñan a Pupa desde el
-- panel admin. Las activadas las puede leer cualquiera (también sin
-- sesión, porque Pupa ayuda en la pantalla de entrar), así que nada de
-- secretos. Escribir solo puede el super admin o un admin con el
-- permiso manage_users, impuesto por RLS. Sin esta tabla, Pupa igual
-- responde con las respuestas que trae la app de fábrica.

create table if not exists public.oye_bot_answers (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(trim(question)) between 1 and 200),
  keywords text not null default '' check (char_length(keywords) <= 400),
  answer text not null check (char_length(trim(answer)) between 1 and 2000),
  enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists oye_bot_answers_enabled_idx
  on public.oye_bot_answers (enabled, updated_at desc);

-- Quién puede enseñarle: oye_has_permission ya incluye al super admin.
-- Una cuenta baneada no enseña nada, aunque conserve permisos.
create or replace function public.oye_can_teach_pupa()
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null
     and public.oye_has_permission('manage_users')
     and not public.oye_im_globally_banned();
$$;

revoke execute on function public.oye_can_teach_pupa() from public, anon;
grant execute on function public.oye_can_teach_pupa() to authenticated;

create or replace function public.oye_touch_bot_answer()
returns trigger
language plpgsql set search_path = public
as $$
begin
  new.id := old.id;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.oye_touch_bot_answer() from public, anon;
grant execute on function public.oye_touch_bot_answer() to authenticated;

drop trigger if exists oye_bot_answers_touch on public.oye_bot_answers;
create trigger oye_bot_answers_touch
  before update on public.oye_bot_answers
  for each row execute function public.oye_touch_bot_answer();

-- ---------------- Seguridad (RLS) ----------------

alter table public.oye_bot_answers enable row level security;

revoke all on public.oye_bot_answers from public, anon, authenticated;
grant select on public.oye_bot_answers to anon;
grant select, insert, update, delete on public.oye_bot_answers to authenticated;
grant all on public.oye_bot_answers to service_role;

-- Sin sesión: solo las respuestas activadas.
drop policy if exists oye_bot_answers_select_anon on public.oye_bot_answers;
create policy oye_bot_answers_select_anon on public.oye_bot_answers
  for select to anon using (enabled);

-- Con sesión: las activadas, y todas si puedes enseñarle
-- (así el panel admin ve también las apagadas).
drop policy if exists oye_bot_answers_select on public.oye_bot_answers;
create policy oye_bot_answers_select on public.oye_bot_answers
  for select to authenticated
  using (enabled or public.oye_can_teach_pupa());

drop policy if exists oye_bot_answers_insert on public.oye_bot_answers;
create policy oye_bot_answers_insert on public.oye_bot_answers
  for insert to authenticated
  with check (public.oye_can_teach_pupa() and updated_by = auth.uid());

drop policy if exists oye_bot_answers_update on public.oye_bot_answers;
create policy oye_bot_answers_update on public.oye_bot_answers
  for update to authenticated
  using (public.oye_can_teach_pupa())
  with check (public.oye_can_teach_pupa() and updated_by = auth.uid());

drop policy if exists oye_bot_answers_delete on public.oye_bot_answers;
create policy oye_bot_answers_delete on public.oye_bot_answers
  for delete to authenticated
  using (public.oye_can_teach_pupa());


-- ---------------- Estadísticas de la página ----------------
-- oye_admin_stats(): conteos (usuarios, nuevos de 2 días o menos, de la
-- casa de más de 2 días, grupos, chats, mensajes, admins, baneados,
-- respuestas de Pupa) y los 1000 perfiles más nuevos, para el panel
-- admin. Solo números y datos de perfil: nunca el contenido de un
-- mensaje ni correos. Solo el super admin o un admin con manage_users,
-- impuesto aquí dentro; sin esta función, el panel avisa y la app sigue.

create or replace function public.oye_admin_stats()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_pupa jsonb := null;
begin
  -- oye_has_permission ya incluye al super admin. Una cuenta baneada
  -- no ve estadísticas, aunque conserve permisos.
  if auth.uid() is null
     or not public.oye_has_permission('manage_users')
     or public.oye_im_globally_banned() then
    raise exception 'Solo el super admin o un admin con manage_users puede ver las estadísticas';
  end if;

  if to_regclass('public.oye_bot_answers') is not null then
    execute 'select jsonb_build_object('
         || '''total'', count(*), '
         || '''enabled'', count(*) filter (where enabled)) '
         || 'from public.oye_bot_answers'
      into v_pupa;
  end if;

  return jsonb_build_object(
    'generated_at', v_now,
    -- Nuevo = creó su perfil hace 2 días o menos. Más de 2 = de la casa.
    'totals', jsonb_build_object(
      'users', (select count(*) from public.oye_profiles),
      'new_users', (select count(*) from public.oye_profiles
                    where created_at >= v_now - interval '2 days'),
      'old_users', (select count(*) from public.oye_profiles
                    where created_at < v_now - interval '2 days'),
      -- En línea igual que la app: last_seen de hace menos de 150 segundos.
      'online', (select count(*) from public.oye_profiles
                 where last_seen > v_now - interval '150 seconds'),
      'active_24h', (select count(*) from public.oye_profiles
                     where last_seen >= v_now - interval '24 hours'),
      'groups', (select count(*) from public.oye_conversations where type = 'group'),
      'groups_public', (select count(*) from public.oye_conversations
                        where type = 'group' and visibility = 'public'),
      'groups_private', (select count(*) from public.oye_conversations
                         where type = 'group' and visibility <> 'public'),
      'direct_chats', (select count(*) from public.oye_conversations where type = 'direct'),
      -- Mensajes sin contar los borrados. Solo el número, nunca el texto.
      'messages', (select count(*) from public.oye_messages where deleted_at is null),
      'messages_24h', (select count(*) from public.oye_messages
                       where deleted_at is null and created_at >= v_now - interval '24 hours'),
      'messages_7d', (select count(*) from public.oye_messages
                      where deleted_at is null and created_at >= v_now - interval '7 days'),
      'reactions', (select count(*) from public.oye_reactions),
      'admins', (select count(*) from public.oye_admins),
      'super_admins', (select count(*) from public.oye_admins where is_super),
      'banned', (select count(*) from public.oye_user_restrictions where banned),
      'muted', (select count(*) from public.oye_user_restrictions where muted),
      'group_bans', (select count(*) from public.oye_group_bans),
      'pupa_answers', v_pupa
    ),
    -- Perfiles creados por día, últimos 7 días (días de la base de datos).
    'signups', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'count', d.n) order by d.day), '[]'::jsonb)
      from (
        select g::date as day,
               (select count(*) from public.oye_profiles p where p.created_at::date = g::date) as n
        from generate_series(current_date - 6, current_date, interval '1 day') g
      ) d
    ),
    -- Los 1000 perfiles más nuevos. Sin correos.
    'users', (
      select coalesce(jsonb_agg(u order by u.created_at desc), '[]'::jsonb)
      from (
        select p.id, p.display_name, p.username, p.avatar_url,
               p.created_at, p.last_seen,
               (a.user_id is not null) as is_admin,
               coalesce(a.is_super, false) as is_super,
               coalesce(r.banned, false) as banned,
               coalesce(r.muted, false) as muted
        from public.oye_profiles p
        left join public.oye_admins a on a.user_id = p.id
        left join public.oye_user_restrictions r on r.user_id = p.id
        order by p.created_at desc
        limit 1000
      ) u
    ),
    'users_truncated', (select count(*) from public.oye_profiles) > 1000
  );
end;
$$;

revoke execute on function public.oye_admin_stats() from public, anon;
grant execute on function public.oye_admin_stats() to authenticated;

-- ============================================================
-- OyeChat · La Esquina y Mi Tarima
--
-- La Esquina es el rincón público de OyeChat: ahí la gente suelta
-- sus "oyes" (las publicaciones), les da "eco" a los oyes de otros
-- (repetirlos para que suenen más lejos), responde, cita, vota en
-- encuestas y sigue temas con #. Mi Tarima es la ficha de cada
-- quien: portada, lugar, página web, oye fijado, seguidores y
-- seguidos. Es un diseño propio de OyeChat, no una copia de otra red.
--
-- En el SQL completo va después del sistema de administración,
-- porque usa oye_profiles, oye_relations,
-- oye_has_permission, oye_im_globally_banned, oye_im_globally_muted
-- y oye_require_active_user.
-- Se puede ejecutar más de una vez sin borrar datos.
--
-- Reglas que se imponen en el servidor (RLS + triggers + RPC), no
-- solo en la pantalla:
--   · Todo lo social pide sesión; sin sesión no se lee nada de estas
--     tablas. Solo las imágenes del bucket oye-social son públicas
--     por su dirección, igual que los avatares.
--   · Un bloqueo personal (oye_relations.blocked, en cualquier
--     dirección) esconde los oyes de la otra persona e impide
--     seguirla, darle me gusta, eco, votar, guardar, reportar o
--     responderle. Un admin con delete_messages sí ve los oyes para
--     moderar, pero el bloqueo igual le impide interactuar.
--   · En las tablas sociales nuevas y en el bucket, una cuenta
--     baneada no publica ni interactúa; la única escritura que
--     conserva es marcar sus propios avisos como leídos o no leídos.
--     Una silenciada no publica, no responde, no cita, no edita ni
--     crea temas con #; sí puede dar me gusta y seguir gente.
--   · Los # y las @ se leen del texto en el servidor, y los avisos
--     los crean los triggers: nadie puede fabricar avisos ni temas
--     escribiendo directo en las tablas.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------------- Mi Tarima: campos nuevos del perfil ----------------
-- Portada, lugar y página web. La política que ya existe deja que
-- cada quien edite solo su propio perfil, así que no hace falta más.

alter table public.oye_profiles
  add column if not exists banner_url text
    check (banner_url is null or char_length(banner_url) <= 1000),
  add column if not exists location text not null default ''
    check (char_length(location) <= 80),
  add column if not exists website text not null default ''
    check (char_length(website) <= 200
           and (website = '' or website ~ '^https?://[^[:space:]]+$'));

-- Encuesta válida: ninguna opción, o de 2 a 4 opciones con texto.
-- Va en una función porque un check no puede mirar dentro del arreglo.
create or replace function public.oye_valid_poll_options(p_options text[])
returns boolean
language sql immutable set search_path = public
as $$
  select p_options is not null
     and coalesce(array_ndims(p_options), 1) = 1
     and cardinality(p_options) in (0, 2, 3, 4)
     and not exists (
       select 1 from unnest(p_options) as o(v)
       where v is null or char_length(trim(v)) not between 1 and 120
     );
$$;

-- ---------------- Tablas de La Esquina ----------------

-- Los oyes. Un oye puede llevar texto, una imagen, una encuesta, o
-- ser respuesta de otro o cita de otro (no las dos cosas a la vez).
-- Borrar es suave (deleted_at): la fila queda para que las respuestas
-- no pierdan su hilo, pero el contenido se limpia y deja de verse.
create table if not exists public.oye_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.oye_profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 1000),
  image_path text check (image_path is null or char_length(image_path) <= 500),
  reply_to uuid references public.oye_posts(id) on delete set null,
  quote_of uuid references public.oye_posts(id) on delete set null,
  poll_options text[] not null default '{}'
    check (public.oye_valid_poll_options(poll_options)),
  poll_ends_at timestamptz,
  views bigint not null default 0 check (views >= 0),
  pinned boolean not null default false,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (char_length(trim(body)) > 0
         or image_path is not null
         or cardinality(poll_options) > 0
         or deleted_at is not null),
  check (reply_to is null or quote_of is null),
  check (reply_to is null or reply_to <> id),
  check (quote_of is null or quote_of <> id)
);

create table if not exists public.oye_post_likes (
  post_id uuid not null references public.oye_posts(id) on delete cascade,
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Los ecos: repetir el oye de otro para que suene en tu tarima.
create table if not exists public.oye_post_reposts (
  post_id uuid not null references public.oye_posts(id) on delete cascade,
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Guardados: privados, solo los ve su dueño.
create table if not exists public.oye_post_bookmarks (
  post_id uuid not null references public.oye_posts(id) on delete cascade,
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.oye_follows (
  follower_id uuid not null references public.oye_profiles(id) on delete cascade,
  following_id uuid not null references public.oye_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

-- Temas con #. La llave va en minúsculas y sin el #; display guarda
-- cómo se escribió la primera vez (con sus mayúsculas y acentos).
create table if not exists public.oye_hashtags (
  tag text primary key
    check (tag ~ '^[a-z0-9_áéíóúüñ]{2,40}$'),
  display text not null
    check (display ~ '^[A-Za-z0-9_ÁÉÍÓÚÜÑáéíóúüñ]{2,40}$'),
  description text not null default '' check (char_length(description) <= 240),
  created_by uuid references public.oye_profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.oye_post_hashtags (
  post_id uuid not null references public.oye_posts(id) on delete cascade,
  tag text not null references public.oye_hashtags(tag) on delete cascade,
  primary key (post_id, tag)
);

create table if not exists public.oye_hashtag_follows (
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  tag text not null references public.oye_hashtags(tag) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, tag)
);

create table if not exists public.oye_post_mentions (
  post_id uuid not null references public.oye_posts(id) on delete cascade,
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  primary key (post_id, user_id)
);

-- Un voto por persona y encuesta; option_index empieza en 0, como en
-- la app. El voto de cada quien es privado: los totales salen por el
-- RPC oye_poll_counts, sin decir quién votó qué.
create table if not exists public.oye_poll_votes (
  post_id uuid not null references public.oye_posts(id) on delete cascade,
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  option_index integer not null check (option_index between 0 and 3),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Avisos. Solo los escriben los triggers del servidor.
create table if not exists public.oye_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.oye_profiles(id) on delete cascade,
  actor_id uuid not null references public.oye_profiles(id) on delete cascade,
  type text not null
    check (type in ('mention','like','reply','quote','repost','follow')),
  post_id uuid references public.oye_posts(id) on delete cascade,
  tag text references public.oye_hashtags(tag) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (user_id <> actor_id)
);

-- Sin avisos repetidos: dar me gusta, quitarlo y volverlo a dar no
-- vuelve a avisar, y seguir / dejar de seguir tampoco hace ruido.
create unique index if not exists oye_notifications_post_unique_idx
  on public.oye_notifications (user_id, actor_id, type, post_id)
  where post_id is not null;
create unique index if not exists oye_notifications_follow_unique_idx
  on public.oye_notifications (user_id, actor_id, type)
  where type = 'follow';

-- Reportes para los admins: uno por persona y oye.
create table if not exists public.oye_post_reports (
  post_id uuid not null references public.oye_posts(id) on delete cascade,
  reporter_id uuid not null references public.oye_profiles(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  primary key (post_id, reporter_id)
);

-- Un solo oye fijado por tarima, impuesto por la base de datos.
create unique index if not exists oye_posts_one_pinned_idx
  on public.oye_posts (author_id)
  where pinned and deleted_at is null;

create index if not exists oye_posts_created_idx
  on public.oye_posts (created_at desc) where deleted_at is null;
create index if not exists oye_posts_author_created_idx
  on public.oye_posts (author_id, created_at desc);
create index if not exists oye_posts_reply_to_idx
  on public.oye_posts (reply_to, created_at) where reply_to is not null;
create index if not exists oye_posts_quote_of_idx
  on public.oye_posts (quote_of) where quote_of is not null;
create index if not exists oye_post_likes_user_idx
  on public.oye_post_likes (user_id, created_at desc);
create index if not exists oye_post_reposts_user_idx
  on public.oye_post_reposts (user_id, created_at desc);
create index if not exists oye_post_bookmarks_user_idx
  on public.oye_post_bookmarks (user_id, created_at desc);
create index if not exists oye_follows_following_idx
  on public.oye_follows (following_id);
create index if not exists oye_post_hashtags_tag_idx
  on public.oye_post_hashtags (tag);
create index if not exists oye_hashtag_follows_tag_idx
  on public.oye_hashtag_follows (tag);
create index if not exists oye_post_mentions_user_idx
  on public.oye_post_mentions (user_id);
create index if not exists oye_notifications_user_created_idx
  on public.oye_notifications (user_id, created_at desc);
create index if not exists oye_post_reports_post_idx
  on public.oye_post_reports (post_id);

-- ---------------- Funciones de ayuda ----------------
-- security definer igual que las del SQL principal: leen sin pasar
-- otra vez por RLS, así no hay recursión. La que mira bloqueos entre
-- dos personas es interna (nadie con sesión la puede llamar, para que
-- no sirva para espiar quién bloqueó a quién); las que usa el RLS
-- solo miran al usuario que llama.

create or replace function public.oye_pair_blocked(p_a uuid, p_b uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select p_a is not null and p_b is not null and p_a <> p_b and exists (
    select 1 from public.oye_relations r
    where r.blocked
      and ((r.user_id = p_a and r.other_id = p_b)
        or (r.user_id = p_b and r.other_id = p_a))
  );
$$;

create or replace function public.oye_blocked_with_me(p_other uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.oye_pair_blocked(auth.uid(), p_other);
$$;

-- Ver un oye: existe, no está borrado, y no hay bloqueo con su autor.
-- Un admin con delete_messages (el super incluido) también lo ve,
-- para poder moderarlo aunque haya bloqueo.
create or replace function public.oye_can_see_post(p_post uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.oye_posts p
    where p.id = p_post
      and p.deleted_at is null
      and (p.author_id = auth.uid()
           or not public.oye_pair_blocked(auth.uid(), p.author_id)
           or public.oye_has_permission('delete_messages'))
  );
$$;

-- Interactuar (me gusta, eco, guardar, responder, citar, votar) es
-- más estricto: el permiso de admin no salta un bloqueo personal.
create or replace function public.oye_can_interact_post(p_post uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.oye_posts p
    where p.id = p_post
      and p.deleted_at is null
      and (p.author_id = auth.uid()
           or not public.oye_pair_blocked(auth.uid(), p.author_id))
  );
$$;

-- Reportar: un oye con el que puedo interactuar, y que no sea mío.
create or replace function public.oye_can_report_post(p_post uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_posts p
    where p.id = p_post and p.author_id <> auth.uid()
  ) and public.oye_can_interact_post(p_post);
$$;

-- Votar: la encuesta existe, la opción está dentro, no ha cerrado
-- (sin fecha de cierre = abierta) y el oye no está escondido para mí.
create or replace function public.oye_can_vote(p_post uuid, p_option integer)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.oye_posts p
    where p.id = p_post
      and cardinality(p.poll_options) between 2 and 4
      and p_option between 0 and cardinality(p.poll_options) - 1
      and (p.poll_ends_at is null or p.poll_ends_at > now())
  ) and public.oye_can_interact_post(p_post);
$$;

-- Crea un aviso si toca: nunca a uno mismo, nunca entre bloqueados,
-- y nunca repetido (los índices únicos de arriba hacen el resto).
-- Interna: solo la llaman los triggers del servidor.
create or replace function public.oye_notify(
  p_user uuid, p_actor uuid, p_type text, p_post uuid default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_user is null or p_actor is null or p_user = p_actor then return; end if;
  if public.oye_pair_blocked(p_user, p_actor) then return; end if;
  if not exists (select 1 from public.oye_profiles where id = p_user) then return; end if;
  if not exists (select 1 from public.oye_profiles where id = p_actor) then return; end if;

  if p_post is not null then
    insert into public.oye_notifications (user_id, actor_id, type, post_id)
    values (p_user, p_actor, p_type, p_post)
    on conflict (user_id, actor_id, type, post_id) where post_id is not null
    do nothing;
  else
    insert into public.oye_notifications (user_id, actor_id, type, post_id)
    values (p_user, p_actor, p_type, null)
    on conflict (user_id, actor_id, type) where type = 'follow'
    do nothing;
  end if;
end;
$$;

-- ---------------- RPC de La Esquina ----------------

-- Crear un tema con # a propósito (desde la tarima o al publicar).
-- Quita el #, pasa a minúsculas y valida. Si el tema ya existe,
-- devuelve su llave sin tocar lo que ya había (ni la descripción).
create or replace function public.oye_create_hashtag(
  p_tag text, p_description text default '')
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
  v_display text;
  v_tag text;
begin
  v_me := public.oye_require_active_user();
  if public.oye_im_globally_muted() then
    raise exception 'Estás silenciado por un administrador';
  end if;
  if not exists (select 1 from public.oye_profiles where id = v_me) then
    raise exception 'Primero crea tu perfil';
  end if;

  v_display := regexp_replace(trim(coalesce(p_tag, '')), '^#+', '');
  v_tag := lower(v_display);
  if v_tag !~ '^[a-z0-9_áéíóúüñ]{2,40}$' then
    raise exception 'El tema debe tener de 2 a 40 letras, números o guiones bajos, sin espacios';
  end if;
  if char_length(coalesce(p_description, '')) > 240 then
    raise exception 'La descripción del tema es demasiado larga';
  end if;

  insert into public.oye_hashtags (tag, display, description, created_by)
  values (v_tag, v_display, trim(coalesce(p_description, '')), v_me)
  on conflict (tag) do nothing;

  return v_tag;
end;
$$;

-- Fijar un oye propio en lo alto de mi tarima (o soltarlo). Solo oyes
-- propios que no sean respuesta, y uno solo: fijar otro suelta el
-- anterior.
create or replace function public.oye_pin_post(p_post uuid, p_pinned boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
  v_post public.oye_posts%rowtype;
begin
  v_me := public.oye_require_active_user();

  select * into v_post from public.oye_posts where id = p_post;
  if not found or v_post.deleted_at is not null or v_post.author_id <> v_me then
    raise exception 'Ese oye no es tuyo o ya no está';
  end if;
  if coalesce(p_pinned, false) and v_post.reply_to is not null then
    raise exception 'Una respuesta no se puede fijar en la tarima';
  end if;

  if coalesce(p_pinned, false) then
    update public.oye_posts
    set pinned = false, updated_at = now()
    where author_id = v_me and pinned and id <> p_post;
    update public.oye_posts
    set pinned = true, updated_at = now()
    where id = p_post;
  else
    update public.oye_posts
    set pinned = false, updated_at = now()
    where id = p_post;
  end if;
end;
$$;

-- Borrar un oye: el propio, o cualquiera si tengo delete_messages.
-- Borrado suave: se limpia texto, imagen y encuesta, se suelta de la
-- tarima y se cortan sus temas y menciones. Los avisos que ya salieron
-- quedan, pero el oye deja de verse; los reportes quedan para los
-- admins. Borrar dos veces no da error.
create or replace function public.oye_delete_post(p_post uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
  v_post public.oye_posts%rowtype;
begin
  v_me := public.oye_require_active_user();

  select * into v_post from public.oye_posts where id = p_post;
  if not found then
    raise exception 'Ese oye ya no está';
  end if;
  if v_post.author_id <> v_me
     and not public.oye_has_permission('delete_messages') then
    raise exception 'No puedes borrar el oye de otra persona';
  end if;
  if v_post.deleted_at is not null then return; end if;

  update public.oye_posts
  set body = '',
      image_path = null,
      poll_options = '{}',
      poll_ends_at = null,
      pinned = false,
      deleted_at = now(),
      updated_at = now()
  where id = p_post;

  -- El trigger del texto ya los cortó al quedar vacío; esto es el
  -- cinturón además de los tirantes.
  delete from public.oye_post_hashtags where post_id = p_post;
  delete from public.oye_post_mentions where post_id = p_post;
end;
$$;

-- Sumar vistas a los oyes que se acaban de enseñar. Solo oyes de
-- otros, visibles para mí y sin repetir; como mucho 200 por llamada,
-- para que nadie infle contadores a lo bruto. Es un contador sencillo:
-- recargar la página puede volver a contar.
create or replace function public.oye_count_post_views(p_posts uuid[])
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid;
begin
  v_me := public.oye_require_active_user();

  update public.oye_posts p
  set views = p.views + 1
  where p.id in (
          select distinct u.id
          from unnest(coalesce(p_posts, '{}'::uuid[])) as u(id)
          where u.id is not null
          limit 200
        )
    and p.author_id <> v_me
    and p.deleted_at is null
    and not public.oye_pair_blocked(v_me, p.author_id);
end;
$$;

-- Totales de encuestas sin revelar quién votó qué. Solo de oyes que
-- quien llama puede ver; como mucho 500 por llamada.
create or replace function public.oye_poll_counts(p_posts uuid[])
returns table(post_id uuid, option_index integer, votes bigint)
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'No has iniciado sesión'; end if;

  return query
  select v.post_id, v.option_index, count(*)::bigint
  from public.oye_poll_votes v
  where v.post_id in (
          select distinct u.id
          from unnest(coalesce(p_posts, '{}'::uuid[])) as u(id)
          where u.id is not null
          limit 500
        )
    and public.oye_can_see_post(v.post_id)
  group by v.post_id, v.option_index;
end;
$$;

-- ---------------- Triggers ----------------

-- Al publicar directo desde la app, el servidor pone las fechas y los
-- contadores: nadie nace fijado, con vistas, editado, borrado ni con
-- fecha del futuro para quedarse arriba. Los RPC de arriba corren
-- como el dueño (security definer), no como 'authenticated', así que
-- esta protección no les estorba; es el mismo truco que ya usa
-- oye_protect_conversation.
create or replace function public.oye_prepare_post()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if current_user = 'authenticated' then
    new.views := 0;
    new.pinned := false;
    new.edited_at := null;
    new.deleted_at := null;
    new.created_at := now();
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists oye_posts_prepare on public.oye_posts;
create trigger oye_posts_prepare
  before insert on public.oye_posts
  for each row execute function public.oye_prepare_post();

-- Editar directo solo cambia el texto. Todo lo demás (autor, imagen,
-- encuesta, hilo, vistas, fijado, borrado, fechas) vuelve a como
-- estaba, así nadie se sube las vistas ni se fija un oye editando.
-- Fijar, borrar y contar vistas van por los RPC security definer, que
-- no corren como 'authenticated' y por eso sí pueden; no hay ninguna
-- llave ni ajuste que la app pueda encender para saltarse esto.
create or replace function public.oye_protect_post()
returns trigger
language plpgsql set search_path = public
as $$
begin
  new.id := old.id;
  new.author_id := old.author_id;
  new.created_at := old.created_at;
  if current_user = 'authenticated' then
    new.image_path := old.image_path;
    new.reply_to := old.reply_to;
    new.quote_of := old.quote_of;
    new.poll_options := old.poll_options;
    new.poll_ends_at := old.poll_ends_at;
    new.views := old.views;
    new.pinned := old.pinned;
    new.deleted_at := old.deleted_at;
    if new.body is distinct from old.body then
      new.edited_at := now();
      new.updated_at := now();
    else
      new.edited_at := old.edited_at;
      new.updated_at := old.updated_at;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists oye_posts_protect on public.oye_posts;
create trigger oye_posts_protect
  before update on public.oye_posts
  for each row execute function public.oye_protect_post();

-- Lee los # y las @ del texto cada vez que un oye nace o cambia su
-- texto, y al nacer manda los avisos. Editar no vuelve a avisar (así
-- nadie hace ruido editando), y borrar deja el texto vacío, con lo
-- que los temas y menciones se cortan solos.
--
-- El # o la @ no pueden venir pegados a una letra, un número, otro #
-- u otra @ (un correo no es una mención). Se captura la palabra
-- entera y luego se mide, para no recortar un tema demasiado largo y
-- convertirlo en otro. Temas: 2 a 40 con acentos y ñ, hasta 20 por
-- oye. Menciones: nombres de usuario de 3 a 30, sin importar
-- mayúsculas, hasta 30 por oye.
create or replace function public.oye_sync_post_links()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  r record;
  v_target_author uuid;
  v_user uuid;
begin
  delete from public.oye_post_hashtags where post_id = new.id;
  delete from public.oye_post_mentions where post_id = new.id;

  if new.deleted_at is null then
    -- Temas con #: el que no exista se registra solo, creado por el
    -- autor y con la forma en que lo escribió.
    for r in
      select tag, display from (
        select distinct on (lower(m[1]))
               lower(m[1]) as tag, m[1] as display, ord
        from regexp_matches(
               coalesce(new.body, ''),
               '(?:^|[^A-Za-z0-9_#@ÁÉÍÓÚÜÑáéíóúüñ])#([A-Za-z0-9_ÁÉÍÓÚÜÑáéíóúüñ]+)',
               'g') with ordinality as t(m, ord)
        where char_length(m[1]) between 2 and 40
        order by lower(m[1]), ord
      ) temas
      order by ord
      limit 20
    loop
      insert into public.oye_hashtags (tag, display, created_by)
      values (r.tag, r.display, new.author_id)
      on conflict (tag) do nothing;
      insert into public.oye_post_hashtags (post_id, tag)
      values (new.id, r.tag)
      on conflict do nothing;
    end loop;

    -- Menciones con @: solo gente que de verdad existe.
    insert into public.oye_post_mentions (post_id, user_id)
    select new.id, p.id
    from (
      select distinct on (lower(m[1])) lower(m[1]) as nombre, ord
      from regexp_matches(
             coalesce(new.body, ''),
             '(?:^|[^A-Za-z0-9_#@ÁÉÍÓÚÜÑáéíóúüñ])@([A-Za-z0-9_]+)',
             'g') with ordinality as t(m, ord)
      where char_length(m[1]) between 3 and 30
      order by lower(m[1]), ord
    ) nombres
    join public.oye_profiles p on lower(p.username) = nombres.nombre
    order by nombres.ord
    limit 30
    on conflict do nothing;
  end if;

  -- Avisos solo al nacer. Si es respuesta o cita, su autor recibe ese
  -- aviso y no además el de mención por el mismo oye.
  if tg_op = 'INSERT' and new.deleted_at is null then
    if new.reply_to is not null then
      select author_id into v_target_author
      from public.oye_posts where id = new.reply_to;
      perform public.oye_notify(v_target_author, new.author_id, 'reply', new.id);
    elsif new.quote_of is not null then
      select author_id into v_target_author
      from public.oye_posts where id = new.quote_of;
      perform public.oye_notify(v_target_author, new.author_id, 'quote', new.id);
    end if;

    for v_user in
      select user_id from public.oye_post_mentions where post_id = new.id
    loop
      if v_target_author is null or v_user <> v_target_author then
        perform public.oye_notify(v_user, new.author_id, 'mention', new.id);
      end if;
    end loop;
  end if;

  return new;
end;
$$;

drop trigger if exists oye_posts_sync_links on public.oye_posts;
create trigger oye_posts_sync_links
  after insert or update of body on public.oye_posts
  for each row execute function public.oye_sync_post_links();

-- Avisos de me gusta y de eco.
create or replace function public.oye_notify_post_reaction()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_author uuid;
begin
  select author_id into v_author from public.oye_posts where id = new.post_id;
  perform public.oye_notify(v_author, new.user_id, tg_argv[0], new.post_id);
  return new;
end;
$$;

drop trigger if exists oye_post_likes_notify on public.oye_post_likes;
create trigger oye_post_likes_notify
  after insert on public.oye_post_likes
  for each row execute function public.oye_notify_post_reaction('like');

drop trigger if exists oye_post_reposts_notify on public.oye_post_reposts;
create trigger oye_post_reposts_notify
  after insert on public.oye_post_reposts
  for each row execute function public.oye_notify_post_reaction('repost');

-- Aviso de seguidor nuevo.
create or replace function public.oye_notify_follow()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.oye_notify(new.following_id, new.follower_id, 'follow', null);
  return new;
end;
$$;

drop trigger if exists oye_follows_notify on public.oye_follows;
create trigger oye_follows_notify
  after insert on public.oye_follows
  for each row execute function public.oye_notify_follow();

-- Un aviso directo solo se puede marcar leído (o no leído): el resto
-- de la fila vuelve a como estaba.
create or replace function public.oye_protect_notification()
returns trigger
language plpgsql set search_path = public
as $$
begin
  new.id := old.id;
  new.user_id := old.user_id;
  new.actor_id := old.actor_id;
  new.type := old.type;
  new.post_id := old.post_id;
  new.tag := old.tag;
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists oye_notifications_protect on public.oye_notifications;
create trigger oye_notifications_protect
  before update on public.oye_notifications
  for each row execute function public.oye_protect_notification();

-- ---------------- Seguridad (RLS) ----------------

alter table public.oye_posts           enable row level security;
alter table public.oye_post_likes      enable row level security;
alter table public.oye_post_reposts    enable row level security;
alter table public.oye_post_bookmarks  enable row level security;
alter table public.oye_follows         enable row level security;
alter table public.oye_hashtags        enable row level security;
alter table public.oye_post_hashtags   enable row level security;
alter table public.oye_hashtag_follows enable row level security;
alter table public.oye_post_mentions   enable row level security;
alter table public.oye_poll_votes      enable row level security;
alter table public.oye_notifications   enable row level security;
alter table public.oye_post_reports    enable row level security;

-- Permisos de tabla para la API (sin esto: "permission denied").
-- Sin sesión no hay nada; los temas, menciones y avisos no se
-- escriben directo (triggers y RPC), y un oye no se borra directo.
revoke all on public.oye_posts, public.oye_post_likes,
  public.oye_post_reposts, public.oye_post_bookmarks, public.oye_follows,
  public.oye_hashtags, public.oye_post_hashtags,
  public.oye_hashtag_follows, public.oye_post_mentions,
  public.oye_poll_votes, public.oye_notifications,
  public.oye_post_reports from public, anon, authenticated;
grant select, insert, update on public.oye_posts to authenticated;
grant select, insert, delete on public.oye_post_likes to authenticated;
grant select, insert, delete on public.oye_post_reposts to authenticated;
grant select, insert, delete on public.oye_post_bookmarks to authenticated;
grant select, insert, delete on public.oye_follows to authenticated;
grant select on public.oye_hashtags to authenticated;
grant select on public.oye_post_hashtags to authenticated;
grant select, insert, delete on public.oye_hashtag_follows to authenticated;
grant select on public.oye_post_mentions to authenticated;
grant select, insert, update, delete on public.oye_poll_votes to authenticated;
grant select, update on public.oye_notifications to authenticated;
grant select, insert, update, delete on public.oye_post_reports to authenticated;
grant all on public.oye_posts, public.oye_post_likes,
  public.oye_post_reposts, public.oye_post_bookmarks, public.oye_follows,
  public.oye_hashtags, public.oye_post_hashtags,
  public.oye_hashtag_follows, public.oye_post_mentions,
  public.oye_poll_votes, public.oye_notifications,
  public.oye_post_reports to service_role;

-- Oyes: los ve quien tiene sesión, menos los borrados y los de gente
-- bloqueada conmigo (delete_messages sí, para moderar). Va escrita
-- sobre la propia fila y no con oye_can_see_post(id) a propósito:
-- una función que vuelve a mirar esta tabla no ve el oye que se
-- acaba de insertar en la misma orden, y publicar pidiendo la fila
-- de vuelta (lo que hace la API) fallaría.
drop policy if exists oye_posts_select on public.oye_posts;
create policy oye_posts_select on public.oye_posts
  for select to authenticated
  using (deleted_at is null
         and (author_id = auth.uid()
              or not public.oye_blocked_with_me(author_id)
              or public.oye_has_permission('delete_messages')));

-- Publicar: solo lo mío, sin baneo ni silencio, la imagen en mi
-- propia carpeta, y la respuesta o cita apuntando a un oye con el
-- que de verdad puedo interactuar.
drop policy if exists oye_posts_insert on public.oye_posts;
create policy oye_posts_insert on public.oye_posts
  for insert to authenticated
  with check (
    author_id = auth.uid()
    and not public.oye_im_globally_banned()
    and not public.oye_im_globally_muted()
    and (image_path is null
         or (image_path like auth.uid()::text || '/%'
             and image_path not like '%..%'))
    and (reply_to is null or public.oye_can_interact_post(reply_to))
    and (quote_of is null or public.oye_can_interact_post(quote_of))
  );

-- Editar: solo lo mío que sigue en pie, sin baneo ni silencio (un
-- silenciado no edita para saltarse el silencio). El trigger deja
-- cambiar únicamente el texto.
drop policy if exists oye_posts_update on public.oye_posts;
create policy oye_posts_update on public.oye_posts
  for update to authenticated
  using (author_id = auth.uid()
         and deleted_at is null
         and not public.oye_im_globally_banned()
         and not public.oye_im_globally_muted())
  with check (author_id = auth.uid()
              and not public.oye_im_globally_banned()
              and not public.oye_im_globally_muted());

-- Me gusta y ecos: se ven los de oyes visibles, menos los de gente
-- bloqueada conmigo. Quitar lo mío se puede aunque el oye ya no se
-- vea, para no quedar atado a algo escondido.
drop policy if exists oye_post_likes_select on public.oye_post_likes;
create policy oye_post_likes_select on public.oye_post_likes
  for select to authenticated
  using (public.oye_can_see_post(post_id)
         and (user_id = auth.uid() or not public.oye_blocked_with_me(user_id)));

drop policy if exists oye_post_likes_insert on public.oye_post_likes;
create policy oye_post_likes_insert on public.oye_post_likes
  for insert to authenticated
  with check (user_id = auth.uid()
              and not public.oye_im_globally_banned()
              and public.oye_can_interact_post(post_id));

drop policy if exists oye_post_likes_delete on public.oye_post_likes;
create policy oye_post_likes_delete on public.oye_post_likes
  for delete to authenticated
  using (user_id = auth.uid() and not public.oye_im_globally_banned());

drop policy if exists oye_post_reposts_select on public.oye_post_reposts;
create policy oye_post_reposts_select on public.oye_post_reposts
  for select to authenticated
  using (public.oye_can_see_post(post_id)
         and (user_id = auth.uid() or not public.oye_blocked_with_me(user_id)));

drop policy if exists oye_post_reposts_insert on public.oye_post_reposts;
create policy oye_post_reposts_insert on public.oye_post_reposts
  for insert to authenticated
  with check (user_id = auth.uid()
              and not public.oye_im_globally_banned()
              and public.oye_can_interact_post(post_id));

drop policy if exists oye_post_reposts_delete on public.oye_post_reposts;
create policy oye_post_reposts_delete on public.oye_post_reposts
  for delete to authenticated
  using (user_id = auth.uid() and not public.oye_im_globally_banned());

-- Guardados: privados de verdad, solo su dueño.
drop policy if exists oye_post_bookmarks_select on public.oye_post_bookmarks;
create policy oye_post_bookmarks_select on public.oye_post_bookmarks
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists oye_post_bookmarks_insert on public.oye_post_bookmarks;
create policy oye_post_bookmarks_insert on public.oye_post_bookmarks
  for insert to authenticated
  with check (user_id = auth.uid()
              and not public.oye_im_globally_banned()
              and public.oye_can_interact_post(post_id));

drop policy if exists oye_post_bookmarks_delete on public.oye_post_bookmarks;
create policy oye_post_bookmarks_delete on public.oye_post_bookmarks
  for delete to authenticated
  using (user_id = auth.uid() and not public.oye_im_globally_banned());

-- Seguidores y seguidos: públicos para quien tiene sesión (las
-- tarimas enseñan los números). Seguir pide que no haya bloqueo.
drop policy if exists oye_follows_select on public.oye_follows;
create policy oye_follows_select on public.oye_follows
  for select to authenticated using (true);

drop policy if exists oye_follows_insert on public.oye_follows;
create policy oye_follows_insert on public.oye_follows
  for insert to authenticated
  with check (follower_id = auth.uid()
              and not public.oye_im_globally_banned()
              and not public.oye_blocked_with_me(following_id));

drop policy if exists oye_follows_delete on public.oye_follows;
create policy oye_follows_delete on public.oye_follows
  for delete to authenticated
  using (follower_id = auth.uid() and not public.oye_im_globally_banned());

-- Temas: los lee quien tiene sesión; nacen por RPC o al publicar.
drop policy if exists oye_hashtags_select on public.oye_hashtags;
create policy oye_hashtags_select on public.oye_hashtags
  for select to authenticated using (true);

drop policy if exists oye_post_hashtags_select on public.oye_post_hashtags;
create policy oye_post_hashtags_select on public.oye_post_hashtags
  for select to authenticated
  using (public.oye_can_see_post(post_id));

-- Temas que sigue cada quien: visibles con sesión (los números de un
-- tema los necesitan); cada quien cambia solo los suyos.
drop policy if exists oye_hashtag_follows_select on public.oye_hashtag_follows;
create policy oye_hashtag_follows_select on public.oye_hashtag_follows
  for select to authenticated using (true);

drop policy if exists oye_hashtag_follows_insert on public.oye_hashtag_follows;
create policy oye_hashtag_follows_insert on public.oye_hashtag_follows
  for insert to authenticated
  with check (user_id = auth.uid() and not public.oye_im_globally_banned());

drop policy if exists oye_hashtag_follows_delete on public.oye_hashtag_follows;
create policy oye_hashtag_follows_delete on public.oye_hashtag_follows
  for delete to authenticated
  using (user_id = auth.uid() and not public.oye_im_globally_banned());

drop policy if exists oye_post_mentions_select on public.oye_post_mentions;
create policy oye_post_mentions_select on public.oye_post_mentions
  for select to authenticated
  using (public.oye_can_see_post(post_id));

-- Votos: cada quien ve solo el suyo (los totales van por RPC). Votar
-- y cambiar el voto piden encuesta abierta y opción válida; también
-- sirve si la app guarda el voto con upsert.
drop policy if exists oye_poll_votes_select on public.oye_poll_votes;
create policy oye_poll_votes_select on public.oye_poll_votes
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists oye_poll_votes_insert on public.oye_poll_votes;
create policy oye_poll_votes_insert on public.oye_poll_votes
  for insert to authenticated
  with check (user_id = auth.uid()
              and not public.oye_im_globally_banned()
              and public.oye_can_vote(post_id, option_index));

drop policy if exists oye_poll_votes_update on public.oye_poll_votes;
create policy oye_poll_votes_update on public.oye_poll_votes
  for update to authenticated
  using (user_id = auth.uid() and not public.oye_im_globally_banned())
  with check (user_id = auth.uid()
              and not public.oye_im_globally_banned()
              and public.oye_can_vote(post_id, option_index));

drop policy if exists oye_poll_votes_delete on public.oye_poll_votes;
create policy oye_poll_votes_delete on public.oye_poll_votes
  for delete to authenticated
  using (user_id = auth.uid() and not public.oye_im_globally_banned());

-- Avisos: solo los míos, y directo solo se marca leído o no leído
-- (el trigger protege el resto de la fila). Marcar los propios se
-- permite también con la cuenta baneada: es solo poner o quitar
-- read_at en filas propias, sin publicar, interactuar ni cambiar
-- contenido de nadie.
drop policy if exists oye_notifications_select on public.oye_notifications;
create policy oye_notifications_select on public.oye_notifications
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists oye_notifications_update on public.oye_notifications;
create policy oye_notifications_update on public.oye_notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Reportes: los míos, o todos si modero (delete_messages o
-- manage_users; el super siempre). Reportar lo propio no se puede.
drop policy if exists oye_post_reports_select on public.oye_post_reports;
create policy oye_post_reports_select on public.oye_post_reports
  for select to authenticated
  using (reporter_id = auth.uid()
         or public.oye_has_permission('delete_messages')
         or public.oye_has_permission('manage_users'));

drop policy if exists oye_post_reports_insert on public.oye_post_reports;
create policy oye_post_reports_insert on public.oye_post_reports
  for insert to authenticated
  with check (reporter_id = auth.uid()
              and not public.oye_im_globally_banned()
              and public.oye_can_report_post(post_id));

drop policy if exists oye_post_reports_update on public.oye_post_reports;
create policy oye_post_reports_update on public.oye_post_reports
  for update to authenticated
  using (reporter_id = auth.uid() and not public.oye_im_globally_banned())
  with check (reporter_id = auth.uid()
              and not public.oye_im_globally_banned()
              and public.oye_can_report_post(post_id));

drop policy if exists oye_post_reports_delete on public.oye_post_reports;
create policy oye_post_reports_delete on public.oye_post_reports
  for delete to authenticated
  using (reporter_id = auth.uid() and not public.oye_im_globally_banned());

-- Solo usuarios con sesión llaman estas funciones. Las internas
-- (bloqueos entre dos personas y crear avisos) no las llama nadie
-- desde la app: solo los triggers y los RPC del servidor.
revoke execute on function public.oye_pair_blocked(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.oye_notify(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.oye_valid_poll_options(text[]) from public, anon;
revoke execute on function public.oye_blocked_with_me(uuid) from public, anon;
revoke execute on function public.oye_can_see_post(uuid) from public, anon;
revoke execute on function public.oye_can_interact_post(uuid) from public, anon;
revoke execute on function public.oye_can_report_post(uuid) from public, anon;
revoke execute on function public.oye_can_vote(uuid, integer) from public, anon;
revoke execute on function public.oye_create_hashtag(text, text) from public, anon;
revoke execute on function public.oye_pin_post(uuid, boolean) from public, anon;
revoke execute on function public.oye_delete_post(uuid) from public, anon;
revoke execute on function public.oye_count_post_views(uuid[]) from public, anon;
revoke execute on function public.oye_poll_counts(uuid[]) from public, anon;
revoke execute on function public.oye_prepare_post() from public, anon;
revoke execute on function public.oye_protect_post() from public, anon;
revoke execute on function public.oye_sync_post_links() from public, anon;
revoke execute on function public.oye_notify_post_reaction() from public, anon;
revoke execute on function public.oye_notify_follow() from public, anon;
revoke execute on function public.oye_protect_notification() from public, anon;

grant execute on function public.oye_valid_poll_options(text[]) to authenticated;
grant execute on function public.oye_blocked_with_me(uuid) to authenticated;
grant execute on function public.oye_can_see_post(uuid) to authenticated;
grant execute on function public.oye_can_interact_post(uuid) to authenticated;
grant execute on function public.oye_can_report_post(uuid) to authenticated;
grant execute on function public.oye_can_vote(uuid, integer) to authenticated;
grant execute on function public.oye_create_hashtag(text, text) to authenticated;
grant execute on function public.oye_pin_post(uuid, boolean) to authenticated;
grant execute on function public.oye_delete_post(uuid) to authenticated;
grant execute on function public.oye_count_post_views(uuid[]) to authenticated;
grant execute on function public.oye_poll_counts(uuid[]) to authenticated;
grant execute on function public.oye_prepare_post() to authenticated;
grant execute on function public.oye_protect_post() to authenticated;
grant execute on function public.oye_sync_post_links() to authenticated;
grant execute on function public.oye_notify_post_reaction() to authenticated;
grant execute on function public.oye_notify_follow() to authenticated;
grant execute on function public.oye_protect_notification() to authenticated;

-- ---------------- Storage: imágenes de oyes y portadas ----------------
-- Bucket público en  <id-del-usuario>/<archivo> , igual que los
-- avatares: la imagen se ve por su dirección, pero cada quien sube,
-- cambia y borra solo en su propia carpeta, y una cuenta baneada no
-- toca nada. La app guarda image_path en el oye y la dirección
-- pública de la portada en el perfil.

insert into storage.buckets (id, name, public)
values ('oye-social', 'oye-social', true)
on conflict (id) do nothing;

drop policy if exists oye_social_select on storage.objects;
create policy oye_social_select on storage.objects
  for select to public
  using (bucket_id = 'oye-social');

drop policy if exists oye_social_insert on storage.objects;
create policy oye_social_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'oye-social'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.oye_im_globally_banned()
  );

-- Con with check también, para que nadie mueva un archivo a la
-- carpeta de otro renombrándolo.
drop policy if exists oye_social_update on storage.objects;
create policy oye_social_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'oye-social'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.oye_im_globally_banned()
  )
  with check (
    bucket_id = 'oye-social'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.oye_im_globally_banned()
  );

drop policy if exists oye_social_delete on storage.objects;
create policy oye_social_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'oye-social'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.oye_im_globally_banned()
  );

-- ---------------- Realtime ----------------
-- Solo lo que la pantalla necesita en vivo. Guardados, votos y
-- reportes se quedan fuera: son privados y se leen al abrir. El RLS
-- de arriba sigue mandando en lo que recibe cada quien.

do $$
declare
  t text;
begin
  foreach t in array array['oye_posts','oye_post_likes','oye_post_reposts',
                           'oye_follows','oye_hashtags','oye_post_hashtags',
                           'oye_notifications']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ---------------- Primer super admin (ejemplo, comentado) ----------------
-- Nadie nace admin. Cuando la cuenta dueña ya exista en Supabase Auth,
-- quita los guiones, pon su correo y corre solo esto una vez. No crea
-- cuentas ni usa contraseñas, y funciona aunque esa cuenta todavía no
-- tenga perfil en OyeChat, porque oye_admins apunta a auth.users.
--
-- insert into public.oye_admins (user_id, is_super, permissions, granted_by)
-- select id, true, public.oye_all_permissions(), null
-- from auth.users
-- where lower(email) = 'tu-correo@ejemplo.com'
-- on conflict (user_id) do update
--   set is_super = true,
--       permissions = excluded.permissions,
--       updated_at = now();

-- Listo. Si ves "Success. No rows returned", quedó bien.
