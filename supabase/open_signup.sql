-- ============================================================
-- 가입 메일 제한 풀기 — 2026-12-06
--
-- 예전에는 auth.users의 enforce_yonsei_email 트리거가 @yonsei.ac.kr(과 테스트용 @steppy.test)만
-- 가입시켰다. App Store 심사(가이드라인 3.2 — 특정 조직 전용 앱으로 보일 수 있음)와
-- "연세대생이 아니어도 쓸 수 있는 정보가 대부분"이라는 판단으로 누구나 이메일로 가입하게 바꾼다.
-- 약관 제5조·개인정보처리방침 1항도 같이 고쳤다(버전 1.3, 2026-12-10 시행 전).
--
-- 그대로 지켜야 하는 것
--   Authentication → Sign In / Providers 의 "Confirm email"은 켜 둔다.
--   받을 수 있는 주소인지 인증 메일로 확인하고, @steppy.test 같은 테스트 주소로
--   남이 계정을 만들어도 인증을 못 해 로그인할 수 없게 한다.
--
-- SQL Editor에서 한 번 실행한다. 여러 번 돌려도 된다.
-- ============================================================

drop trigger if exists enforce_yonsei_email_on_signup on auth.users;
drop function if exists public.enforce_yonsei_email();
