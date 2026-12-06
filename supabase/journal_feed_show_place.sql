-- ============================================================
-- 직접 넣은 도시·국가는 친구에게도 보이게 — 2026-12-06
--
-- 왜
--   11-26에 친구에게 기록 위치를 숨겼다(journal_feed_hide_location.sql). 그때는 도시·국가를
--   사진 촬영 위치(GPS)에서 자동으로 읽어서 개인위치정보였다(위치정보법 제19조 제3자 제공).
--   12-03(약관·방침 1.3)부터는 회원이 도시를 직접 적거나 목록에서 고른다. 회원이 쓴 내용이라
--   친구 공개 기록이면 제목·본문처럼 친구에게 보여도 된다고 본다.
--
-- 어떻게
--   - location_manual 열: 지금 앱은 직접 입력만 하므로, 앞으로 location이 저장·변경될 때마다
--     트리거가 true로 표시한다. 예전 GPS로 붙은 도시(버전 1.2까지)는 false로 남아 계속 본인만 본다.
--   - journal_feed(): 내 기록은 그대로, 친구 기록은 location_manual이 true일 때만 location을 준다.
--   - 표의 친구 읽기 정책은 다시 열지 않는다(예전 GPS 도시가 REST로 새지 않게).
--   - 12-03~12-06에 직접 넣은 도시는 false로 시작한다(GPS와 구분할 수 없음). 기록 수정에서
--     도시를 다시 고르면 친구에게 보인다.
--
-- SQL Editor에서 한 번 실행한다. 여러 번 돌려도 된다. 앱을 다시 빌드할 필요는 없다.
-- ============================================================

alter table public.user_journal
  add column if not exists location_manual boolean not null default false;

create or replace function public.mark_location_manual()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.location is distinct from old.location then
    new.location_manual := new.location is not null;
  else
    new.location_manual := old.location_manual;   -- 앱이 이 열을 직접 바꾸지 못하게
  end if;
  return new;
end;
$$;

drop trigger if exists user_journal_mark_location_manual on public.user_journal;
create trigger user_journal_mark_location_manual
  before insert or update on public.user_journal
  for each row execute function public.mark_location_manual();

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
         case when j.user_id = (select auth.uid()) or j.location_manual then j.location else null end,
         j.song, j.now_playing, j.weather, j.visibility, j.created_at
    from public.user_journal j
   where j.user_id = (select auth.uid())
      or (j.visibility = 'friends' and public.are_friends((select auth.uid()), j.user_id));
$$;

revoke all on function public.journal_feed() from public, anon;
grant execute on function public.journal_feed() to authenticated;
