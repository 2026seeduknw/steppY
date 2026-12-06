-- ============================================================
-- 친구 기록 사진이 안 보이던 문제 고치기 — 2026-12-06
--
-- 증상
--   친구 기록이 글만 보이고 사진이 안 나온다. 친구 사진의 서명 URL을 만들면 "Object not found".
--
-- 원인
--   journal_feed_hide_location.sql 2)에서 user_journal의 친구 읽기 정책
--   (user_journal_select_friends)을 뺐다. 그런데 storage의 diary_photos_select_friends 정책은
--   user_journal을 직접 조회해서 "친구에게 공개된 기록의 사진인지" 확인한다. 그 조회에도 RLS가
--   걸리니 친구 기록은 0건으로 보이고, 친구 사진은 전부 거절됐다.
--
-- 고침
--   확인을 security definer 함수로 옮긴다(표의 RLS를 거치지 않는다). 조건은 예전과 똑같다:
--   경로 첫 칸이 글쓴이 id, 그 기록이 친구 공개, 사진이 그 기록에 실림, 서로 친구(차단 아님).
--   user_journal 친구 읽기 정책은 다시 열지 않는다 — 위치는 계속 친구에게 안 간다.
--
-- SQL Editor에서 한 번 실행한다. 여러 번 돌려도 된다. 앱을 다시 빌드할 필요는 없다.
-- ============================================================

create or replace function public.can_see_diary_photo(path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_journal j
     where j.user_id::text = (storage.foldername(path))[1]
       and j.visibility = 'friends'
       and path = any (j.photos)
       and public.are_friends((select auth.uid()), j.user_id)
  );
$$;

revoke all on function public.can_see_diary_photo(text) from public, anon;
grant execute on function public.can_see_diary_photo(text) to authenticated;

drop policy if exists diary_photos_select_friends on storage.objects;
create policy diary_photos_select_friends on storage.objects
  for select to authenticated
  using (bucket_id = 'diary-photos' and public.can_see_diary_photo(name));
