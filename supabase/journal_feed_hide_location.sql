-- ============================================================
-- 친구에게 기록의 위치(도시·국가)를 보여주지 않는다 — 2026-11-26
--
-- 왜
--   기록의 도시·국가는 사진 촬영 위치에서 온 개인위치정보다. 친구가 볼 수 있으면 위치정보의
--   제3자 제공이 되어 따로 동의를 받고 줄 때마다 알려야 한다(위치정보법 제19조). 그래서 친구에게는
--   위치를 아예 주지 않는다(이용약관 제30조, 개인정보처리방침 1항·7항).
--
-- 어떻게
--   화면에서만 숨기면 REST API(user_journal 직접 조회)로 친구가 location 을 그대로 읽을 수 있다.
--   그래서 친구 기록 읽기를 이 함수로만 하게 하고, 표에서 친구 읽기 정책을 뺀다.
--   함수는 내 기록은 위치까지, 친구가 공개한 기록은 위치를 null 로 돌려준다.
--   좋아요·댓글은 can_see_entry()(security definer)를 써서 그대로 동작한다.
--   사진(storage) 정책은 표를 직접 봐서 2) 뒤에 친구 사진이 막혔다 → friend_photos_fix.sql로 고침(2026-12-06).
--
-- 순서 — 1)과 2)를 따로 실행한다
--   1) 함수 만들기: 앱이 아직 표를 직접 읽어도 아무 영향이 없다(추가만 함). 2026-11-26 MCP로 적용함.
--   2) 정책 빼기: js/friends.js 가 journal_feed() 를 쓰는 버전이 배포된 뒤에 실행한다.
--      먼저 실행하면 예전 앱의 친구 피드가 비어 보인다.
-- ============================================================

-- 1) ---------------------------------------------------------------
create or replace function public.journal_feed()
returns table (
  id uuid, user_id uuid, entry_date date, title text, body text,
  photos text[], tags text[], location jsonb, song jsonb, now_playing jsonb,
  weather jsonb, visibility text, created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id, j.user_id, j.entry_date, j.title, j.body,
         j.photos, j.tags,
         case when j.user_id = (select auth.uid()) then j.location else null end,
         j.song, j.now_playing, j.weather, j.visibility, j.created_at
    from public.user_journal j
   where j.user_id = (select auth.uid())
      or (j.visibility = 'friends' and public.are_friends((select auth.uid()), j.user_id));
$$;

revoke all on function public.journal_feed() from public, anon;
grant execute on function public.journal_feed() to authenticated;

-- 2) 새 앱 배포 뒤에 실행 ----------------------------------------------
-- drop policy if exists user_journal_select_friends on public.user_journal;
