// Screen text in both languages. Session titles and What's New titles stay in the original language.
window.TEXT = {
  ko: {
    brandSub: "세션 안내", unofficial: "비공식",
    navSessions: "세션", navAgenda: "내 일정", navNews: "What's New", navChat: "챗봇",
    toDark: "다크 모드", toLight: "라이트 모드", langLabel: "언어", yearLabel: "연도", themeLabel: "화면 테마",
    h1_2026: "닷새 동안 들을 세션을 고르세요",
    lead_2026: (n) => `세션 ${n}개를 주제와 수준, 직군으로 걸러 보고 날짜별 일정으로 만듭니다.`,
    h1_2025: "지난 세션을 영상과 정리로 다시 보세요",
    lead_2025: (n, h) => `영상 ${n}개, ${h}시간 분량에 간단한 요약과 상세 정리를 붙입니다.`,
    dBefore: (n) => `D-${n}`, dDuring: (n) => `${n}일차 진행 중`, dAfter: "종료",
    searchLabel: "세션 검색", searchPh: "세션 제목, 코드, 서비스 이름 (예: AgentCore, CMP307)", searchBtn: "세션 찾기",
    quick: "자주 찾는 조건", qLevel: "300 수준", qNew: (n) => `신규 출시 ${n}개`,
    sessions: "세션", videos: "영상", keynote: "키노트", noKeynote: "키노트 없음",
    weekNote: (n) => `시각은 라스베이거스 현지 시각입니다. 일요일(11월 29일)에는 사전 세션 ${n}개가 있습니다.`,
    weekNoteLink: "일요일 세션 보기",
    weekNote2025: "키노트 5개와 키노트 고객 발표 9개는 아래 키노트 다시 보기에 있습니다.",
    note: "시안", noteBody: "홈과 세션 상세 두 화면입니다. 세션, 일정, 주제, What's New는 실제 데이터이고, 요약과 상세 정리, 장 구분, 공지와 세션의 연결은 구성을 보이기 위한 예시입니다.",
    pickTitle: "내게 맞는 세션", pickSub: "고른 내용은 이 브라우저에만 저장합니다.",
    position: "직책", role: "기술 직군", industry: "산업", interests: "관심사", any: "선택 안 함",
    posExec: "임원", posManager: "관리자", posPractitioner: "실무자", posBeginner: "입문자",
    pickHint: "직책은 수준과 세션 유형에, 직군과 산업, 관심사는 세션 태그에 맞춰 봅니다.",
    whyLevel: "수준", whyType: "유형", whyRole: "직군", whyIndustry: "산업", whyInterest: "관심사",
    pickCount: (n) => `조건에 맞는 세션 ${n}개 가운데 점수가 높은 순서입니다.`, pickEmpty: "항목을 고르면 맞는 세션을 보여 줍니다.",
    pickAll: "추천 세션 모두 보기", makeAgenda: "추천 일정 만들기", slots: (n) => `${n}회 진행`, newLaunch: "신규 출시",
    topicsTitle: "주제별 세션", topicsAll: (n) => `주제 ${n}개 모두 보기`,
    newsTitle: "What's New", newsSub: (n) => `11월 1일부터 ${n}건`, newsAll: "전체 공지 보기",
    keynotesTitle: "키노트 다시 보기", keynotesSub: "영상과 정리로 봅니다.",
    crumbSessions: (y) => `${y} 세션`, play: "영상 재생", playNote: "재생하면 YouTube에서 영상을 불러옵니다.",
    tabSummary: "간단한 요약", tabDetail: "상세 정리", points: "핵심 내용",
    sample: "예시", download: "HTML로 내려받기", watch: "YouTube에서 보기",
    aiNote: "요약과 정리는 AI가 영상 자막으로 작성했습니다. 정확한 내용은 영상에서 확인하세요.",
    chapters: "장별 바로가기", facts: "세션 정보", fType: "유형", fLevel: "수준", fLength: "길이", fPublished: "게시일", fTopic: "주제",
    relNews: "관련 What's New", relSessions: "관련 세션", covered: "세션에서 다룸", related: "같은 서비스",
    soonTitle: "이 화면은 시안에 없습니다", soonBody: "시안은 홈과 세션 상세 두 화면만 만들었습니다. 나머지 화면은 시안을 확정한 뒤 같은 모양으로 만듭니다.", soonBack: "홈으로 돌아가기",
    foot1: "AWS 공식 사이트가 아닌 비공식 정리 사이트입니다. 세션 정보와 영상의 원문은 AWS에 있고, 요약과 정리는 AI가 작성했습니다.",
    foot2: (d) => `데이터 기준일 ${d}`, srcCatalog: "re:Invent 세션 카탈로그", srcYoutube: "AWS Events YouTube 채널", srcNews: "AWS What's New",
    weekdays: ["일", "월", "화", "수", "목", "금", "토"], month: (m) => `${m}월`,
  },
  en: {
    brandSub: "Session Guide", unofficial: "Unofficial",
    navSessions: "Sessions", navAgenda: "My agenda", navNews: "What's New", navChat: "Chatbot",
    toDark: "Dark mode", toLight: "Light mode", langLabel: "Language", yearLabel: "Year", themeLabel: "Theme",
    h1_2026: "Pick your sessions for the five days",
    lead_2026: (n) => `Filter ${n} sessions by topic, level and role, then turn them into a day-by-day plan.`,
    h1_2025: "Catch up on last year's sessions",
    lead_2025: (n, h) => `${n} videos, ${h} hours, each with a short summary and a full write-up.`,
    dBefore: (n) => `${n} days to go`, dDuring: (n) => `Day ${n}`, dAfter: "Ended",
    searchLabel: "Search sessions", searchPh: "Title, code or service (e.g. AgentCore, CMP307)", searchBtn: "Find sessions",
    quick: "Common filters", qLevel: "Level 300", qNew: (n) => `${n} new launches`,
    sessions: "sessions", videos: "videos", keynote: "Keynote", noKeynote: "No keynote",
    weekNote: (n) => `Times are local to Las Vegas. Sunday, Nov 29 has ${n} pre-event sessions.`,
    weekNoteLink: "See Sunday sessions",
    weekNote2025: "The 5 keynotes and 9 customer segments are under Watch the keynotes below.",
    note: "Prototype", noteBody: "Two screens: home and session detail. Sessions, schedule, topics and What's New are real data. Summaries, write-ups, chapters and the links between announcements and sessions are samples that show the layout.",
    pickTitle: "Sessions for you", pickSub: "Your choices stay in this browser.",
    position: "Position", role: "Technical role", industry: "Industry", interests: "Interests", any: "Not set",
    posExec: "Executive", posManager: "Manager", posPractitioner: "Practitioner", posBeginner: "New to AWS",
    pickHint: "Position sets level and session type. Role, industry and interests match session tags.",
    whyLevel: "Level", whyType: "Type", whyRole: "Role", whyIndustry: "Industry", whyInterest: "Interests",
    pickCount: (n) => `Top matches out of ${n} sessions that fit.`, pickEmpty: "Choose an item to see matching sessions.",
    pickAll: "See all matches", makeAgenda: "Build my agenda", slots: (n) => `${n} time slots`, newLaunch: "New launch",
    topicsTitle: "Sessions by topic", topicsAll: (n) => `See all ${n} topics`,
    newsTitle: "What's New", newsSub: (n) => `${n} announcements since Nov 1`, newsAll: "See all announcements",
    keynotesTitle: "Watch the keynotes", keynotesSub: "Video with a write-up.",
    crumbSessions: (y) => `${y} sessions`, play: "Play video", playNote: "Playing loads the video from YouTube.",
    tabSummary: "Short summary", tabDetail: "Full write-up", points: "Key points",
    sample: "Sample", download: "Download as HTML", watch: "Watch on YouTube",
    aiNote: "The summary and write-up were written by AI from the video captions. Check the video for exact details.",
    chapters: "Chapters", facts: "Session info", fType: "Type", fLevel: "Level", fLength: "Length", fPublished: "Published", fTopic: "Topic",
    relNews: "Related What's New", relSessions: "Related sessions", covered: "Covered in this session", related: "Same service",
    soonTitle: "This screen is not in the prototype", soonBody: "The prototype has two screens, home and session detail. The others follow the same look once it is confirmed.", soonBack: "Back to home",
    foot1: "This is an unofficial guide, not an AWS site. Session information and videos belong to AWS. Summaries and write-ups were written by AI.",
    foot2: (d) => `Data as of ${d}`, srcCatalog: "re:Invent session catalog", srcYoutube: "AWS Events on YouTube", srcNews: "AWS What's New",
    weekdays: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"], month: (m) => ["", "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][m],
  },
};

// Sample content for the session detail. The one-line intro, summary and points restate the official abstract only.
window.DETAIL_TEXT = {
  ko: {
    oneLine: "에이전트가 대화와 사용자를 기억하게 만드는 방법을 Amazon Bedrock AgentCore Memory와 Experian 사례로 설명합니다.",
    summary: "메모리를 갖춘 에이전트는 더 개인화된 응답을 내지만, 운영 환경에서 메모리를 구현하기는 쉽지 않습니다. 이 세션은 Amazon Bedrock AgentCore Memory로 맥락을 이해하는 에이전트를 만드는 방법을 다룹니다. 후반부에는 Experian이 자사 AI 서비스 전반의 대화 메모리 구조를 어떻게 다시 설계하고 있는지 소개합니다.",
    points: [
      "단기 메모리와 장기 메모리를 안전하게 관리하는 방법",
      "사용자 이력을 중심으로 에이전트의 상호작용을 구성하는 방법",
      "메모리를 확장하는 방법",
      "Experian의 계층형 컨텍스트 프레임워크",
      "AgentCore Memory가 나온 뒤 Experian이 더 단순한 구조로 방향을 잡은 배경",
    ],
    chapters: [[0, "소개"], [190, "에이전트에 메모리가 필요한 이유"], [585, "단기 메모리와 장기 메모리"], [1290, "Experian의 사례"], [2460, "정리와 질문"]],
    detailNote: "실제 상세 정리는 영상 자막으로 만듭니다. 여기서는 글, 표, 인용, 코드가 어떻게 보이는지 확인합니다.",
    detail: `
<h2>에이전트에 메모리가 필요한 이유</h2>
<p>메모리가 없는 에이전트는 대화가 끝나면 사용자가 누구였는지, 무엇을 물었는지 잊습니다. 세션 초록은 메모리를 갖춘 에이전트가 더 개인화된 응답을 낸다고 설명하면서, 구현이 어렵다는 점을 먼저 짚습니다.</p>
<blockquote>implementing memory in production is no easy task<cite>세션 초록에서</cite></blockquote>
<h2>단기 메모리와 장기 메모리</h2>
<p>세션은 두 가지 메모리를 나눠 다룹니다. 아래 표는 두 메모리의 일반적인 구분입니다.</p>
<table><thead><tr><th>구분</th><th>단기 메모리</th><th>장기 메모리</th></tr></thead><tbody>
<tr><td>범위</td><td>한 번의 대화</td><td>여러 대화에 걸친 기록</td></tr>
<tr><td>담는 내용</td><td>방금 주고받은 말과 진행 중인 작업</td><td>사용자의 선호와 반복해서 쓰는 사실</td></tr>
<tr><td>쓰임</td><td>대화 흐름 유지</td><td>개인화</td></tr></tbody></table>
<h3>코드로 보면</h3>
<p>에이전트는 답하기 전에 두 메모리에서 맥락을 가져옵니다. 함수 이름은 <code>memory.recent</code>처럼 설명용으로 붙였습니다.</p>
<pre><code># 시안용 예시: 실제 API 이름이 아닙니다
history = memory.recent(session_id, last=10)       # 단기 메모리
profile = memory.search(user_id, query=question)   # 장기 메모리
answer = agent.reply(question, context=history + profile)</code></pre>
<h2>Experian의 사례</h2>
<p>Experian은 자사 AI 서비스 전반의 대화 메모리 구조를 다시 설계하고 있습니다. 이 장에서 다루는 내용은 다음과 같습니다.</p>
<ul><li>계층형 컨텍스트 프레임워크</li><li>AgentCore Memory를 쓸 수 있게 된 뒤 더 단순한 구조로 방향을 바꾼 과정</li></ul>`,
  },
  en: {
    oneLine: "How to make agents remember conversations and users with Amazon Bedrock AgentCore Memory, with Experian's experience.",
    summary: "Agents with memory give more personalized answers, but memory is hard to implement in production. This session covers how to build context-aware agents with Amazon Bedrock AgentCore Memory. In the second half, Experian explains how it is redesigning conversational memory across its AI products.",
    points: [
      "Managing short-term and long-term memory securely",
      "Structuring agent interactions around user history",
      "Scaling memory",
      "Experian's framework for hierarchical context",
      "Why AgentCore Memory moved Experian toward a simpler design",
    ],
    chapters: [[0, "Introduction"], [190, "Why agents need memory"], [585, "Short-term and long-term memory"], [1290, "Experian's experience"], [2460, "Wrap-up and questions"]],
    detailNote: "The real write-up is made from the video captions. This sample shows how text, tables, quotes and code look.",
    detail: `
<h2>Why agents need memory</h2>
<p>An agent without memory forgets who the user was and what they asked once the conversation ends. The abstract says agents with memory give more personalized answers, and names the difficulty first.</p>
<blockquote>implementing memory in production is no easy task<cite>From the session abstract</cite></blockquote>
<h2>Short-term and long-term memory</h2>
<p>The session treats the two kinds of memory separately. The table shows the usual distinction.</p>
<table><thead><tr><th></th><th>Short-term memory</th><th>Long-term memory</th></tr></thead><tbody>
<tr><td>Scope</td><td>One conversation</td><td>Records across conversations</td></tr>
<tr><td>Holds</td><td>Recent turns and the task in progress</td><td>User preferences and facts used again</td></tr>
<tr><td>Used for</td><td>Keeping the thread</td><td>Personalization</td></tr></tbody></table>
<h3>In code</h3>
<p>Before it answers, the agent reads context from both. Names such as <code>memory.recent</code> are for illustration.</p>
<pre><code># Sample for the prototype: these are not real API names
history = memory.recent(session_id, last=10)       # short-term memory
profile = memory.search(user_id, query=question)   # long-term memory
answer = agent.reply(question, context=history + profile)</code></pre>
<h2>Experian's experience</h2>
<p>Experian is redesigning conversational memory across its AI products. This chapter covers:</p>
<ul><li>A framework for hierarchical context</li><li>How the availability of AgentCore Memory led to a simpler approach</li></ul>`,
  },
};
