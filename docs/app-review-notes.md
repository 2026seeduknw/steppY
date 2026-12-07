# App Review 답변 — Guideline 2.1 Information Needed (2026-12)

App Store Connect → 앱 → 버전 → **App Review 정보 → 메모(Notes)** 칸에 아래 영문을 붙여 넣는다.
`[DEMO_EMAIL]` · `[DEMO_PASSWORD]`는 넣지 말고, 같은 화면의 **로그인 정보(사용자 이름·암호)** 칸에 직접 입력한다.
화면 녹화 링크는 `[RECORDING_URL]` 자리에 넣는다(아래 "녹화 순서" 참고).

---

## Notes (영문, 붙여 넣을 부분)

```
Thank you for reviewing steppY. Answers to each item below.

1. SCREEN RECORDING
Recorded on a physical iPhone running the latest iOS, starting from app launch:
[RECORDING_URL]
It shows: launch and onboarding, browsing without an account, sign-up (email + email confirmation), login, the main features, user-generated content with reporting and blocking (Friends Today and Talky), and account deletion (Profile icon > 회원 탈퇴). The app has no paid content or in-app purchases.

2. PURPOSE AND AUDIENCE
steppY helps university students prepare for and record their study-abroad exchange semester. The content is based on Yonsei University's (Seoul, Korea) exchange program. It gathers information scattered across long PDF booklets and notices:
- Search the 270+ partner universities and check eligibility against the student's own GPA and language scores
- Find courses at the partner school similar to the student's major (for credit-transfer planning)
- A preparation checklist and deadline timeline (applications, visa, insurance, departure)
- Talky: an anonymous Q&A board between students
- A private travel journal during the exchange, optionally shared with friends
The app is free, has no ads, and no in-app purchases. The UI is in Korean.
Native features: camera and photo library (journal and profile photos) and push notifications (deadline reminders).

3. HOW TO ACCESS
- Most features work without an account: on the first screen tap "건너뛰기" or "로그인 없이 둘러보기".
- Anyone can create an account with any email address (로그인 > 회원가입, then tap the link in the confirmation email). For convenience, a demo account is entered in the Sign-In Information fields; it already has a confirmed partner school, sample journal entries and a friend, so every feature is visible right away.
- Bottom tabs depend on the user's stage. The demo account has a confirmed school, so it shows 홈 (checklist & deadlines) / 학점 인정 (course matching) / 기록하기 (journal) / 멘토 (Talky Q&A). Without an account the tabs include 학교 찾기 (school search).
- Report & block (Journal): 기록하기 tab > "Friends Today" lists friends' records posted today. Tap "⋯" on a record > choose a reason > 신고하기; it is hidden at once and the app offers to block the user. Friends Today > 친구 관리 also lists friends with 차단 and blocked users with unblock.
- Report & hide (Talky): open another user's question and tap "⋯" (top right) > "신고하기" (report), "이 질문 숨기기" (hide this post) or "이 작성자의 글 모두 숨기기" (hide everything by this author). Answers have a "신고" button with the same menu. Posts marked "예시 글" are built-in examples without a menu.
- Reports are reviewed by the operator within 24 hours; offending content is removed and repeat offenders are restricted.
- Account deletion: tap the profile icon (top left) > "회원 탈퇴", then confirm.

4. EXTERNAL SERVICES
- Supabase: authentication, database, file storage (journal photos), server functions
- Vercel: hosts the website (mysteppy.com) and the version-check file
- Apple Push Notification service: optional reminders
- Open-Meteo: weather for a journal entry, requested by our server using only the city's center coordinates
- iTunes Search API and Last.fm API: song search when attaching a song to a journal entry
- OpenStreetMap: map embed on a school's detail page
No AI services, payment processors or advertising SDKs are used.

5. REGIONAL DIFFERENCES
The app works the same in every region. All content is in Korean and follows Yonsei University's exchange program rules; anyone can sign up.

6. REGULATED INDUSTRY / THIRD-PARTY MATERIAL
The app is not in a regulated industry. Exchange information comes from Yonsei's publicly available exchange program materials, and every screen tells users to confirm details with the university's official notices. Partner university names and logos are shown only to identify each school; the terms of use state this and that steppY is not affiliated with those universities.
```

---

## 녹화 순서 (실제 iPhone, 최신 iOS)

설정 → 제어 센터에 '화면 기록'을 추가하고, 앱을 완전히 끈 상태에서 녹화를 시작한다.
3~5분이면 충분하다. 끝나면 YouTube(일부 공개)나 Google Drive(링크가 있는 모든 사용자)에 올려 링크를 `[RECORDING_URL]`에 넣는다.

1. 홈 화면에서 steppY 아이콘을 눌러 **앱 실행** → 온보딩 몇 장 넘기기
2. **둘러보기**: '건너뛰기' → 학교 찾기에서 학교 하나 열어 보기
3. **회원가입**: 로그인 화면 → 회원가입 → 이메일·비밀번호 입력, 필수 3가지 체크 → 가입 → (메일 앱에서 인증 링크 누르기) → 로그인
   - 새 계정을 만들 메일이 없으면 가입 화면까지 보여 주고, 이미 있는 계정으로 **로그인** 장면을 이어서 찍어도 된다
4. **주요 기능**: 준비하기(체크리스트 하나 체크, 다가오는 마감) → 학점 인정에서 조회하기 → 기록하기에서 기록 하나 쓰기(사진·노래 붙이기)
5. **사용자 콘텐츠 + 신고·차단**
   - 기록하기 → Friends Today에서 친구 기록의 **⋯** → 사유 고르고 신고 → 기록이 사라지고 이어서 **차단** 확인
   - Friends Today에는 **그날 올린** 친구 기록만 보인다 → 녹화 직전에 test2 계정으로 기록 하나를 올려 둔다
   - **이 기능은 빌드 5부터 들어간다**(빌드 4에는 Friends Today에 신고 버튼이 없다)
   - Talky(멘토 탭)에서 **다른 계정이 쓴 질문**을 열어 오른쪽 위 ⋯ → 메뉴 세 가지(신고하기 · 이 질문 숨기기 · 이 작성자의 글 모두 숨기기)가 보이게 잠깐 멈춤 → **신고하기** → 사유 고르고 신고
   - 신고한 질문은 바로 사라지므로, '이 작성자의 글 모두 숨기기'는 **다른 질문(또는 답변의 '신고')**에서 눌러 보여 준다
   - '예시 글' 표시가 있는 기본 글과 내가 쓴 글에는 ⋯ 메뉴가 없다(내 글은 '삭제'만 보인다)
   - 친구 관리 시트에서 차단 목록이 보이는 장면
6. **회원 탈퇴**: 왼쪽 위 프로필 아이콘 → 회원 탈퇴 → 무엇이 지워지는지 보이는 화면 → 탈퇴 확인
   - 데모 계정으로 하면 데모 계정이 사라진다. **녹화용으로 따로 만든 계정**으로 탈퇴하고, 심사용 데모 계정은 남겨 둔다

## 데모 계정 준비

- 이제 심사팀도 직접 가입할 수 있지만, 친구·기록이 채워진 화면을 바로 보도록 **로그인 정보 칸에 데모 계정을 넣는다**
- 데모 계정은 `test1@steppy.test`처럼 대시보드에서 Auto Confirm으로 만든 계정을 쓴다(비밀번호는 App Store Connect에만 직접 입력)
- 데모 계정에 미리 넣어 둘 것: 확정 파견교, 기록 2~3개, 친구 1명(test2) — Friends Today는 오늘 올린 기록만 보여서, **심사 기간에는 매일 test2로 친구 공개 기록을 하나씩** 올려 두면 심사자가 ⋯ 신고를 직접 눌러 볼 수 있다, Talky 질문 2개 이상과 답변 1개 — **데모 계정이 아닌 다른 테스트 계정(test2 등)으로** 써야 데모 계정에서 ⋯ 메뉴가 보인다(신고 1번·작성자 숨기기 1번에 하나씩 쓴다)
- 심사 기간에는 비밀번호를 바꾸지 않는다
- 신고 처리: 메모에 "24시간 안에 확인"이라고 적었으니, 심사 기간에는 Supabase `content_reports`를 하루 한 번 확인한다
