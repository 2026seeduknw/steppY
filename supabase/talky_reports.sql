-- ============================================================
-- Talky 질문·답변 신고 — App Store 심사 가이드라인 1.2(사용자 콘텐츠)
--
-- 친구 기록·댓글 신고에 쓰는 content_reports(supabase/friends.sql)를 그대로 쓴다.
-- kind에 'question'(mentor_questions.id), 'answer'(mentor_answers.id)만 더 받게 한다.
-- 신고는 앱에서 읽을 수 없다 — Supabase 대시보드 Table Editor에서
-- content_reports를 handled = false로 걸러 보고, 지울 글은 지운 뒤 handled = true로 바꾼다.
--
-- friends.sql이 먼저 적용돼 있어야 한다. 여러 번 돌려도 된다.
-- ============================================================

alter table public.content_reports drop constraint if exists content_reports_kind_check;
alter table public.content_reports
  add constraint content_reports_kind_check
  check (kind in ('entry', 'comment', 'user', 'question', 'answer'));
