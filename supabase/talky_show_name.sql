-- ============================================================
-- Talky 질문·답변에 이름 표시 고르기 — 2026-12-07
--
-- 무엇
--   글을 쓸 때 "익명"(기본) 또는 "이름 표시"를 고른다.
--   - author_name 열: 이름 표시를 고른 글에만 쓴 시점의 프로필 이름을 넣는다. null이면 익명.
--   - 이름은 앱이 보내지 않고 서버가 profiles.name 에서 읽는다(남의 이름으로 쓰지 못하게).
--     표에 직접 insert 하는 정책은 없고 RPC로만 쓴다.
--   - 탈퇴하면 author_id 가 null 이 되는(mentor_keep_posts.sql) 순간 author_name 도 지운다.
--     남는 글은 예전처럼 이름 없이 남는다(약관 제18조·방침 3항).
--
-- 함수
--   ask_question / submit_answer 에 p_show_name 인자를 하나 더 받는 판을 새로 만든다.
--   예전 판(인자 4개 / 2개)은 그대로 둔다 — 이미 깔린 빌드 4·5가 계속 익명으로 글을 쓸 수 있다.
--   새 판에는 기본값을 두지 않는다(두면 인자 수가 같은 호출이 어느 판인지 모호해진다).
--
-- SQL Editor에서 한 번 실행한다. 여러 번 돌려도 된다.
-- ============================================================

alter table public.mentor_questions add column if not exists author_name text;
alter table public.mentor_answers   add column if not exists author_name text;

-- 탈퇴(author_id → null) 때 이름도 지운다
create or replace function public.mentor_clear_name_on_detach()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.author_id is null then
    new.author_name := null;
  end if;
  return new;
end;
$$;

drop trigger if exists mentor_questions_clear_name on public.mentor_questions;
create trigger mentor_questions_clear_name
  before update on public.mentor_questions
  for each row execute function public.mentor_clear_name_on_detach();

drop trigger if exists mentor_answers_clear_name on public.mentor_answers;
create trigger mentor_answers_clear_name
  before update on public.mentor_answers
  for each row execute function public.mentor_clear_name_on_detach();

-- 쓰는 사람의 표시 이름 — 비어 있으면 null(익명으로 나간다)
create or replace function public._talky_display_name(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(btrim(p.name), '') from public.profiles p where p.id = p_uid;
$$;
revoke all on function public._talky_display_name(uuid) from public, anon, authenticated;

create or replace function public.ask_question(
  p_country text, p_school_id text, p_title text, p_body text, p_show_name boolean
)
returns public.mentor_questions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.mentor_questions;
begin
  if v_uid is null then
    raise exception 'auth_required' using errcode = '28000';
  end if;
  if p_country is null or btrim(p_country) = '' then
    raise exception 'country_required' using errcode = '22023';
  end if;
  if p_title is null or btrim(p_title) = '' or p_body is null or btrim(p_body) = '' then
    raise exception 'title_and_body_required' using errcode = '22023';
  end if;

  insert into public.mentor_questions (author_id, country, school_id, title, body, author_name)
  values (v_uid, btrim(p_country), p_school_id, btrim(p_title), btrim(p_body),
          case when p_show_name then public._talky_display_name(v_uid) end)
  returning * into v_row;

  return v_row;
end;
$$;

create or replace function public.submit_answer(p_question_id uuid, p_body text, p_show_name boolean)
returns public.mentor_answers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_author uuid;
  v_row public.mentor_answers;
begin
  if v_uid is null then
    raise exception 'auth_required' using errcode = '28000';
  end if;
  if p_body is null or btrim(p_body) = '' then
    raise exception 'body_required' using errcode = '22023';
  end if;

  select author_id into v_author from public.mentor_questions where id = p_question_id;
  if not found then
    raise exception 'question_not_found' using errcode = 'P0002';
  end if;
  if v_author = v_uid then
    raise exception 'cannot_answer_own_question' using errcode = 'check_violation';
  end if;

  insert into public.mentor_answers (question_id, author_id, body, author_name)
  values (p_question_id, v_uid, btrim(p_body),
          case when p_show_name then public._talky_display_name(v_uid) end)
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function public.ask_question(text, text, text, text, boolean) from anon, public;
revoke execute on function public.submit_answer(uuid, text, boolean) from anon, public;
grant execute on function public.ask_question(text, text, text, text, boolean) to authenticated;
grant execute on function public.submit_answer(uuid, text, boolean) to authenticated;
