-- ============================================================
-- 심사용 데모 계정 test1@steppy.test 다시 채우기 — 2026-12-07
--
-- 왜
--   시연 중 test1을 실수로 탈퇴해 기록·사진·프로필이 모두 지워졌다.
--   심사 Notes는 "학교 확정·예시 기록·친구가 있는 계정"이라고 적어 두었으니 그 상태로 되돌린다.
--
-- 순서
--   1) 대시보드 Authentication → Users → Add user 에서 test1@steppy.test 를 다시 만든다.
--      "Auto Confirm User" 켜기, 비밀번호는 App Store Connect에 넣은 것과 같게.
--   2) supabase/test_accounts.sql 의 [2단계]를 실행한다(이름·친구·오늘 기록).
--   3) 이 파일을 실행한다. 여러 번 돌려도 된다(기록은 제목이 같으면 건너뛴다).
--   4) 앱에서 test1로 로그인해 기록 2~3개에 사진을 붙인다(사진 파일은 SQL로 넣을 수 없다).
-- ============================================================

do $$
declare
  v_uid uuid;
  v_school text;
begin
  select id into v_uid from auth.users where email = 'test1@steppy.test';
  if v_uid is null then
    raise exception 'test1@steppy.test 계정이 없어요. 대시보드에서 먼저 만드세요.';
  end if;

  select id into v_school from public.schools
   where name = 'American University' or name ilike 'American University%'
   order by (name = 'American University') desc
   limit 1;
  if v_school is null then
    raise exception 'American University 학교를 찾지 못했어요.';
  end if;

  -- 기본 정보 + 확정 학교 + 파견 기간 (탈퇴 전 test1과 같은 값)
  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;
  update public.profiles set
    name                = 'steppY',
    major               = '신소재공학전공',
    gpa                 = 3.51,
    gpa_scale           = 4.3,
    language_tests      = '[{"type":"TOEFL","score":100,"date":"2026-08"}]'::jsonb,
    exchange_term       = '{"unit":"semester","season":"가을학기","year":2027,"track":"english","length":1}'::jsonb,
    academic            = '{"degree":"undergrad","field":"sci","percentile":92.6,"semesters":5}'::jsonb,
    confirmed_school_id = v_school,
    program_start       = date '2027-09-01',
    program_end         = date '2027-12-20',
    onboarded_at        = coalesce(onboarded_at, now())
  where id = v_uid;

  -- 1지망 = 확정 학교
  insert into public.user_wishlist (user_id, rank, school_id)
  values (v_uid, 1, v_school)
  on conflict do nothing;

  -- 지난 기록들 (출국 전, 직접 넣은 도시). 친구 공개와 나만 보기를 섞는다.
  insert into public.user_journal (user_id, entry_date, phase, title, body, location, visibility, created_at)
  select v_uid, t.d, 'prepare', t.title, t.body,
         jsonb_build_object('country', '대한민국', 'city', t.city, 'countryCode', 'KR'),
         t.vis, t.d + time '21:00'
  from (values
    (date '2026-11-14', '교환 지원 결심', E'국제처 설명회 다녀왔다.\n미국 동부 쪽 학교가 생각보다 많다.', '서울', 'friends'),
    (date '2026-11-21', '토플 점수 나옴', E'100점! 목표 넘겼다.\n이제 1지망 정하기.', '서울', 'friends'),
    (date '2026-11-28', '학교 비교하는 밤', E'American University랑 다른 두 곳 생활비 비교.\nDC가 비싸긴 한데 인턴 기회가 많다.', '서울', 'private'),
    (date '2026-12-03', '부산 여행', E'출국 전에 국내 여행 한 번.\n바다 보면서 지원서 생각 정리했다.', '부산', 'friends'),
    (date '2026-12-06', '국밥 한 그릇', E'지원서 마감 앞두고 든든하게.\n서류 체크리스트 반은 끝냈다.', '서울', 'friends')
  ) as t(d, title, body, city, vis)
  where not exists (
    select 1 from public.user_journal j
     where j.user_id = v_uid and j.entry_date = t.d and j.title = t.title
  );
end $$;

-- 확인
select p.name, p.major, p.gpa, s.name as school, p.program_start,
       (select count(*) from public.user_journal j where j.user_id = p.id) as journal_count,
       (select count(*) from public.friendships f where p.id in (f.requester, f.addressee) and f.status = 'accepted') as friends
  from public.profiles p
  join auth.users u on u.id = p.id
  left join public.schools s on s.id = p.confirmed_school_id
 where u.email = 'test1@steppy.test';
