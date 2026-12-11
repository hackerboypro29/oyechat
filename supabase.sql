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

-- Listo. Si ves "Success. No rows returned", quedó bien.
