-- ============================================================
-- 프로필 사진 — 2026-12-06
--
-- 친구 목록·Friends Today에서 이름 첫 글자 대신 보일 사진.
--   - 사진 파일은 diary-photos 버킷(비공개)의 <내 id>/avatar-<uuid>.jpg 에 올리고,
--     경로만 profiles.avatar_path 에 둔다. 본인 폴더의 파일만 넣을 수 있다(아래 check).
--   - 볼 수 있는 사람: 본인, 그리고 친구 관계(수락됨 또는 요청 중)인 사람. 차단 사이는 안 보인다.
--     요청 중에도 보여 줘야 받은 요청이 누구인지 알아볼 수 있다.
--   - list_friends() 가 avatar_path 를 같이 돌려준다(반환 열이 바뀌어 drop 후 다시 만든다).
--   - 탈퇴하면 계정 정리에서 <id>/ 폴더째 지워지므로 따로 할 일은 없다.
--
-- SQL Editor에서 한 번 실행한다. 여러 번 돌려도 된다.
-- ============================================================

alter table public.profiles add column if not exists avatar_path text;

alter table public.profiles drop constraint if exists profiles_avatar_path_own;
alter table public.profiles add constraint profiles_avatar_path_own
  check (avatar_path is null or split_part(avatar_path, '/', 1) = id::text);

-- 이 경로가 "내가 볼 수 있는 사람의 프로필 사진"인지 — profiles는 본인만 읽게 막혀 있어 security definer로 본다
create or replace function public.can_see_avatar(path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
     where p.avatar_path = path
       and (
         p.id = (select auth.uid())
         or (
           exists (
             select 1 from public.friendships f
              where (f.requester = (select auth.uid()) and f.addressee = p.id)
                 or (f.addressee = (select auth.uid()) and f.requester = p.id)
           )
           and not public.is_blocked_between((select auth.uid()), p.id)
         )
       )
  );
$$;

revoke all on function public.can_see_avatar(text) from public, anon;
grant execute on function public.can_see_avatar(text) to authenticated;

drop policy if exists diary_photos_select_avatar on storage.objects;
create policy diary_photos_select_avatar on storage.objects
  for select to authenticated
  using (bucket_id = 'diary-photos' and public.can_see_avatar(name));

-- 친구 목록에 프로필 사진 경로 추가 (friends.sql의 정의에 avatar_path 한 칸만 더함)
drop function if exists public.list_friends();
create or replace function public.list_friends()
returns table (friendship_id uuid, user_id uuid, name text, status text, direction text,
               school_name text, school_country text, school_city text, avatar_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id,
         o.id,
         coalesce(nullif(o.name, ''), '이름 없음'),
         f.status,
         case when f.status = 'accepted' then 'friend'
              when f.addressee = auth.uid() then 'incoming'
              else 'outgoing' end,
         coalesce(s.name_ko, s.name),
         coalesce(s.country_ko, s.country_en),
         s.city,
         o.avatar_path
    from public.friendships f
    join public.profiles o
      on o.id = case when f.requester = auth.uid() then f.addressee else f.requester end
    left join public.schools s on s.id = o.confirmed_school_id
   where auth.uid() in (f.requester, f.addressee)
     and not public.is_blocked_between(auth.uid(), o.id)
   order by f.status, f.created_at desc;
$$;

revoke all on function public.list_friends() from public, anon;
grant execute on function public.list_friends() to authenticated;
