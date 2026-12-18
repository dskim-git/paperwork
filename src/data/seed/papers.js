/**
 * 논문 후보 씨앗. 청사진의 "검색으로 존재를 확인한 문헌", "기억에 근거한 후보",
 * "AI 리터러시 측정 도구 고르기"의 후보 표, local-only/README.md의 두 편을 옮겼다. (2026-12-18)
 *
 * 상태는 청사진의 구분을 그대로 잇는다.
 *   found        검색으로 존재와 서지의 큰 틀만 확인. 내용과 숫자는 원문에서 확인한다
 *   remembered   기억에 근거한 후보. 제목, 연도, 학술지를 반드시 다시 확인한다
 *   bibliography 서지 확인함 (Yoon 외 두 편: 공동연구 보고서 원고의 참고문헌에서 옮김)
 *   abstract     초록까지 확인 (M-4 도구 후보)
 *
 * memo에는 "출발점으로 삼는 까닭"을 적었다. 읽은 뒤에는 개요·핵심 결과·관계·한계를 채운다.
 */

const a = (...names) => names.map((n) => {
  const comma = n.indexOf(',');
  return comma === -1 ? { family: n } : { family: n.slice(0, comma).trim(), given: n.slice(comma + 1).trim() };
});

const found = (p) => ({ status: 'found', origin: 'foreign', language: 'en', ...p });
const remembered = (p) => ({ status: 'remembered', origin: 'foreign', language: 'en', memo: '기억에 근거한 후보. 제목, 연도, 학술지를 다시 확인한다.', ...p });

export const PAPERS = [
  // ── 서지 확인함: 본 연구와 가장 가까운 두 편 ─────────────────────────────
  {
    id: 'seed-yoon-2024', status: 'bibliography', origin: 'foreign', language: 'en',
    title: 'Students’ use of generative artificial intelligence for proving',
    authors: a('Yoon, Hyejin', 'Hwang, Jihye', 'Lee, Kyungwon', 'Roh, Kyeong Hah', 'Kwon, Oh Nam'),
    year: 2024, journal: 'ZDM – Mathematics Education', volume: '56', issue: '7', pages: '1531-1551',
    doi: '10.1007/s11858-024-01629-0',
    topicCodes: ['A-5'],
    memo: '대학생이 생성형 AI로 증명하고 AI의 논증을 비교·검증하는 과정을 다룬 것으로 검색됨. 가장 가까운 증명 연구 후보. 예비 연구의 수업 설계가 이 연구를 따랐다. 번역본이 local-only/papers-translated/에 있다. 저자 이름(given)은 원문에서 확인한다.',
  },
  {
    id: 'seed-yoon-2026', status: 'bibliography', origin: 'foreign', language: 'en',
    title: 'Before or after? Beyond timing of students’ interaction with generative artificial intelligence in proving mathematical statements',
    authors: a('Yoon, Hyejin', 'Lee, Yeonjoo', 'Lee, Kyungwon', 'Kwon, Oh Nam'),
    year: 2026, journal: 'ZDM – Mathematics Education', volume: '58', issue: '5', pages: '945-962',
    doi: '10.1007/s11858-026-01800-9',
    topicCodes: ['A-2', 'A-5'],
    memo: '증명에서 생성형 AI를 쓰는 시점을 다룬 연구로, 본 연구와 가장 가깝다. 본 연구가 더하는 것을 이 논문과 견주어 써야 한다. 번역본이 local-only/papers-translated/에 있다. 저자 이름(given)은 원문에서 확인한다.',
  },

  // ── 검색으로 존재를 확인한 문헌 ─────────────────────────────────────────
  found({
    id: 'seed-kumar-2025',
    title: 'Math education with large language models: Peril or promise?',
    authors: a('Kumar', 'Rothschild', 'Goldstein', 'Hofman'), year: 2025, journal: 'AIED 2025',
    url: 'https://www.microsoft.com/en-us/research/publication/math-education-with-large-language-models-peril-or-promise/',
    topicCodes: ['A-2'],
    memo: '고등학교 수준 수학에서 먼저 풀어 본 뒤 AI 설명을 보는 조건을 다룬 실험으로 검색됨.',
  }),
  found({
    id: 'seed-arxiv-2504-10249', isPreprint: true,
    title: 'Struggle first, prompt later: How task complexity shapes learning with GenAI-assisted pretesting',
    authors: [], year: 2025, journal: 'arXiv', volume: '2504.10249',
    url: 'https://arxiv.org/html/2504.10249v1',
    topicCodes: ['A-2'],
    memo: '먼저 시도한 뒤 AI를 쓰는 조건과 바로 쓰는 조건의 비교로 검색됨. 심사 전 원고. 저자를 확인한다.',
  }),
  found({
    id: 'seed-arxiv-2604-19931', isPreprint: true,
    title: '(제목 확인 필요) arXiv 2604.19931',
    authors: [], year: 2026, journal: 'arXiv', volume: '2604.19931',
    url: 'https://arxiv.org/html/2604.19931v1',
    topicCodes: ['A-2'],
    memo: 'AI 도움을 늦춘 조건과 처음부터 준 조건 사이에 학습 차이가 없었다는 결과로 검색됨. 상반된 근거. 제목과 저자를 확인한다.',
  }),
  found({
    id: 'seed-bastani-2025',
    title: 'Generative AI without guardrails can harm learning: Evidence from high school mathematics',
    authors: a('Bastani'), year: 2025, journal: 'PNAS', volume: '122', issue: '26',
    url: 'https://papers.ssrn.com/abstract=4895486',
    topicCodes: ['I-2', 'A-1'],
    memo: '고등학생 수학에서 AI와 함께한 수행과 AI 없는 시험 결과가 갈린 현장 실험. 공저자를 확인한다.',
  }),
  found({
    id: 'seed-fan-2025',
    title: 'Beware of metacognitive laziness',
    authors: a('Fan'), year: 2025, journal: 'British Journal of Educational Technology',
    url: 'https://arxiv.org/abs/2412.09315',
    topicCodes: ['I-2', 'A-3'],
    memo: 'AI가 메타인지 과정을 대신하는 문제를 개념화. 공저자와 권호를 확인한다.',
  }),
  found({
    id: 'seed-gerlich-2025',
    title: 'AI tools in society: Impacts on cognitive offloading and the future of critical thinking',
    authors: a('Gerlich'), year: 2025, journal: 'Societies', volume: '15', issue: '1', pages: '6',
    url: 'https://ideas.repec.org/a/gam/jsoctx/v15y2025i1p6-d1559787.html',
    topicCodes: ['I-2'],
    memo: '인지적 외주화와 비판적 사고의 상관 연구. 정정 공지가 있어 정정판을 확인한다.',
  }),
  found({
    id: 'seed-sinha-kapur-2021',
    title: 'When problem solving followed by instruction works: Evidence for productive failure',
    authors: a('Sinha', 'Kapur'), year: 2021, journal: 'Review of Educational Research', volume: '91', issue: '5', pages: '761-798',
    doi: '10.3102/00346543211019105',
    topicCodes: ['B-1'],
    memo: '문제 해결 선행 학습의 메타분석. 조건에 따른 차이를 함께 본다.',
  }),
  found({
    id: 'seed-bearman-2024',
    title: 'Developing evaluative judgement for a time of generative artificial intelligence',
    authors: a('Bearman', 'Tai', 'Dawson', 'Boud', 'Ajjawi'), year: 2024,
    journal: 'Assessment & Evaluation in Higher Education', volume: '49', issue: '6', pages: '893-905',
    doi: '10.1080/02602938.2024.2335321',
    topicCodes: ['B-5'],
    memo: 'AI 산출물의 질을 판단하는 능력을 개념화. 3단계의 이론 근거 후보.',
  }),
  found({
    id: 'seed-bucinca-2021',
    title: 'To trust or to think: Cognitive forcing functions can reduce overreliance on AI',
    authors: a('Buçinca', 'Malaya', 'Gajos'), year: 2021, journal: 'Proceedings of the ACM on Human-Computer Interaction', volume: '5', issue: 'CSCW1',
    url: 'https://arxiv.org/abs/2102.09692',
    topicCodes: ['B-5', 'A-3'],
    memo: 'AI 답을 보기 전에 스스로 판단하게 하는 장치와 과의존의 관계.',
  }),
  found({
    id: 'seed-draxler-2024',
    title: 'The AI ghostwriter effect',
    authors: a('Draxler'), year: 2024, journal: 'ACM Transactions on Computer-Human Interaction',
    url: 'https://arxiv.org/abs/2303.03283',
    topicCodes: ['B-7'],
    memo: 'AI가 쓴 글의 소유감과 저자 표시의 어긋남. 4단계 반영 비율 해석의 근거 후보. 공저자를 확인한다.',
  }),
  found({
    id: 'seed-unesco-2024',
    title: 'AI competency framework for students',
    authors: a('UNESCO'), year: 2024, journal: 'UNESCO',
    url: 'https://www.cedefop.europa.eu/en/node/157949',
    topicCodes: ['B-6', 'I-3'],
    memo: '학생 AI 역량의 차원(인간 중심 관점, AI 윤리 등)과 수준.',
  }),
  found({
    id: 'seed-ng-2024',
    title: 'Design and validation of the AI literacy questionnaire: The affective, behavioural, cognitive and ethical approach',
    authors: a('Ng'), year: 2024, journal: 'British Journal of Educational Technology',
    doi: '10.1111/bjet.13411',
    topicCodes: ['M-4'],
    memo: '중등학생 대상으로 만든 AI 리터러시 설문(AILQ, 32문항, 5점). 윤리 차원 포함. 평가가 인지 영역 안에 들어 있어 따로 보고하기 어렵다. 공저자를 확인한다.',
  }),
  {
    id: 'seed-scenario-scale-2024', status: 'abstract', origin: 'domestic', language: 'ko',
    title: '시나리오 기법을 활용한 고등학생용 AI 역량 척도 개발 및 타당화',
    authors: [], year: 2024, journal: '교육학연구', volume: '62', issue: '5',
    url: 'https://scholar.kyobobook.co.kr/article/detail/4050069769516',
    topicCodes: ['M-4'],
    memo: '국내 고등학생 221명(한 학교). 시나리오 15개, 30문항. 요인: AI 기초이해, AI 활용 문제해결, AI 활용 연구·개발, AI 활용 평가, AI 윤리. "AI 활용 평가"가 AI 결과의 평가인지 원문에서 확인한다. 저자를 확인한다.',
  },
  found({
    id: 'seed-frontiers-2024',
    title: 'Using large language models to support pre-service teachers’ mathematical reasoning',
    authors: [], year: 2024, journal: 'Frontiers in Artificial Intelligence',
    url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11537848/',
    topicCodes: ['A-5'],
    memo: '예비 교사가 ChatGPT로 기하 증명을 만드는 탐색 연구. 저자를 확인한다.',
  }),
  {
    id: 'seed-nypi-genai', status: 'found', origin: 'domestic', language: 'ko',
    title: '청소년의 생성형 AI 이용실태 및 리터러시 증진방안 연구',
    authors: a('한국청소년정책연구원'), year: null, journal: '한국청소년정책연구원',
    url: 'https://zdnet.co.kr/view/?no=20250120153042',
    topicCodes: ['I-1'],
    memo: '국내 중고등학생의 이용 실태와 교육 경험. 발행 연도를 확인한다. 주소는 보도 기사다.',
  },

  // ── AI 리터러시 측정 도구 후보 (M-4). 2026-12-18 초록까지만 확인 ─────────
  {
    id: 'seed-noh-2024', status: 'abstract', origin: 'domestic', language: 'ko',
    title: '한국형 생성 인공지능 리터러시 척도',
    authors: a('Noh', 'Kim', 'Kim'), year: 2024, journal: '지식경영연구', volume: '25', issue: '3',
    url: 'https://koreascience.kr/article/JAKO202430343413388.page',
    topicCodes: ['M-4'],
    memo: '요인: AI 활용 능력, 비판적 평가, 윤리적 사용, 창의적 활용. 재려는 것과 가장 가깝고 한국어다. 고등학생에게 쓴 근거는 확인되지 않았다. 저자 한글 이름과 제목을 원문에서 확인한다.',
  },
  {
    id: 'seed-lintner-2024', status: 'abstract', origin: 'foreign', language: 'en',
    title: 'A systematic review of AI literacy scales',
    authors: a('Lintner'), year: 2024, journal: 'npj Science of Learning',
    doi: '10.1038/s41539-024-00264-4',
    topicCodes: ['M-4'],
    memo: '척도 16개를 검토(자기 보고 13, 수행 검사 3, 중등 대상 3). ChatGPT 리터러시 척도(대학생 822명, 25문항), AILS, SNAIL, Kim과 Lee의 척도가 이 논문의 표에서 왔다. 원 논문의 저자와 연도를 이 표의 참고문헌에서 다시 확인한다. 제목을 확인한다.',
  },
  {
    id: 'seed-openedu-2026', status: 'abstract', origin: 'domestic', language: 'ko',
    title: '생성형 AI 리터러시와 학습 유용성 인식의 관계: 중·고등학교 비교 연구',
    authors: [], year: 2026, journal: '열린교육연구', volume: '34', issue: '2',
    url: 'https://scholar.kyobobook.co.kr/article/detail/4010072000536',
    topicCodes: ['M-4'],
    memo: '전국 중·고등학생 3,959명. 요인: 비판적 평가, 소통, 창의적 활용, 윤리적 역량. 척도 개발 논문은 아니다. 문항의 출처를 따라간다.',
  },
  {
    id: 'seed-glat-2024', status: 'abstract', origin: 'foreign', language: 'en', isPreprint: true,
    title: 'GLAT: Generative AI literacy assessment test',
    authors: a('Jin'), year: 2024, journal: 'arXiv', volume: '2411.00283',
    url: 'https://arxiv.org/abs/2411.00283',
    topicCodes: ['M-4'],
    memo: '대학생 355명. 수행 검사, 객관식 20문항. 자기 보고보다 실제 과제 수행을 잘 예측했다고 보고한다. 제목과 공저자를 확인한다.',
  },
  {
    id: 'seed-gai-acs-2025', status: 'abstract', origin: 'domestic', language: 'ko',
    title: '생성형 AI 학업 부정행위 척도(GAI-ACS)',
    authors: [], year: 2025, journal: '교육혁신연구', volume: '35', issue: '2',
    url: 'https://scholar.kyobobook.co.kr/article/detail/4050071233180',
    topicCodes: ['M-4'],
    memo: '국내 대학생. 요인: AI 산출물 수용, AI 사용 미공개. RQ3-2(기여 밝히기)의 반대쪽을 잰다. 문항을 참고할 수 있다. 정확한 제목과 저자를 확인한다.',
  },
  remembered({ id: 'seed-kim-lee-scale', title: 'AI 리터러시 척도 (중학생 1,222명, 30문항)', authors: a('Kim', 'Lee'), year: null, origin: 'domestic', language: 'ko', topicCodes: ['M-4'],
    memo: 'Lintner(2024)의 표에서 옮김. 요인: 사회적 영향, AI 이해, AI 실행 계획, 문제 해결, 데이터 리터러시, AI 윤리. 비판적 평가 요인이 없다. 원 논문을 찾는다.' }),
  remembered({ id: 'seed-ails', title: 'AILS: AI literacy scale (12문항, 7점)', authors: [], year: null, topicCodes: ['M-4'],
    memo: 'Lintner(2024)의 표에서 옮김. 일반 성인. 요인: 인식, 사용, 평가, 윤리. 짧고 평가와 윤리가 따로 있다. 원 논문(Wang, Rau, & Yuan 2023?)을 확인한다.' }),
  remembered({ id: 'seed-snail', title: 'SNAIL: Scale for the assessment of non-experts’ AI literacy (31문항, 7점)', authors: [], year: null, topicCodes: ['M-4'],
    memo: 'Lintner(2024)의 표에서 옮김. 성인 비전문가, 대학생. 요인: 기술 이해, 비판적 평가, 실제 적용. 변화를 잡아낸 근거가 보고되었다. 윤리 요인이 없다.' }),

  // ── 기억에 근거한 후보 ───────────────────────────────────────────────────
  remembered({ id: 'seed-risko-gilbert-2016', title: 'Cognitive offloading', authors: a('Risko', 'Gilbert'), year: 2016, topicCodes: ['I-2'] }),
  remembered({ id: 'seed-soderstrom-bjork-2015', title: 'Learning versus performance', authors: a('Soderstrom', 'Bjork'), year: 2015, topicCodes: ['I-2'] }),

  remembered({ id: 'seed-harel-sowder-1998', title: 'Students’ proof schemes', authors: a('Harel', 'Sowder'), year: 1998, topicCodes: ['A-6', 'B-3'] }),
  remembered({ id: 'seed-healy-hoyles-2000', title: 'A study of proof conceptions in algebra', authors: a('Healy', 'Hoyles'), year: 2000, topicCodes: ['A-6', 'B-3'] }),
  remembered({ id: 'seed-selden-selden-2003', title: 'Validating proofs as texts', authors: a('Selden', 'Selden'), year: 2003, topicCodes: ['A-6', 'B-3'] }),
  remembered({ id: 'seed-stylianides-2007', title: 'Proof and proving in school mathematics', authors: a('Stylianides'), year: 2007, topicCodes: ['A-6', 'B-3'] }),
  remembered({ id: 'seed-weber-2001', title: 'Student difficulty in constructing proofs', authors: a('Weber'), year: 2001, topicCodes: ['A-6', 'B-3'] }),
  remembered({ id: 'seed-antonini-mariotti-2008', title: 'Indirect proof', authors: a('Antonini', 'Mariotti'), year: 2008, topicCodes: ['A-6', 'B-3'] }),
  remembered({ id: 'seed-mejia-ramos-2012', title: 'An assessment model for proof comprehension', authors: a('Mejia-Ramos'), year: 2012, topicCodes: ['A-6', 'B-3'] }),

  remembered({ id: 'seed-kapur-2008', title: 'Productive failure', authors: a('Kapur'), year: 2008, topicCodes: ['B-1'] }),
  remembered({ id: 'seed-loibl-2017', title: 'Towards a theory of when and how problem solving followed by instruction supports learning', authors: a('Loibl', 'Roll', 'Rummel'), year: 2017, topicCodes: ['B-1'] }),
  remembered({ id: 'seed-slamecka-graf-1978', title: 'The generation effect', authors: a('Slamecka', 'Graf'), year: 1978, topicCodes: ['B-1'] }),
  remembered({ id: 'seed-bjork-1994', title: 'Desirable difficulties', authors: a('Bjork'), year: 1994, topicCodes: ['B-1'] }),
  remembered({ id: 'seed-schwartz-martin-2004', title: 'Inventing to prepare for future learning', authors: a('Schwartz', 'Martin'), year: 2004, topicCodes: ['B-1'] }),

  remembered({ id: 'seed-flavell-1979', title: 'Metacognition and cognitive monitoring', authors: a('Flavell'), year: 1979, topicCodes: ['B-2'] }),
  remembered({ id: 'seed-zimmerman-2002', title: 'Becoming a self-regulated learner', authors: a('Zimmerman'), year: 2002, topicCodes: ['B-2'] }),
  remembered({ id: 'seed-kruger-dunning-1999', title: 'Unskilled and unaware of it', authors: a('Kruger', 'Dunning'), year: 1999, topicCodes: ['B-2'] }),

  remembered({ id: 'seed-rittle-johnson-star-2007', title: 'Does comparing solution methods facilitate conceptual and procedural knowledge?', authors: a('Rittle-Johnson', 'Star'), year: 2007, topicCodes: ['B-4'] }),
  remembered({ id: 'seed-chi-1989', title: 'Self-explanations', authors: a('Chi'), year: 1989, topicCodes: ['B-4'] }),
  remembered({ id: 'seed-durkin-rittle-johnson-2012', title: 'Incorrect examples', authors: a('Durkin', 'Rittle-Johnson'), year: 2012, topicCodes: ['B-4'] }),

  remembered({ id: 'seed-tai-2018', title: 'Developing evaluative judgement', authors: a('Tai'), year: 2018, topicCodes: ['B-5'] }),
  remembered({ id: 'seed-carless-boud-2018', title: 'The development of student feedback literacy', authors: a('Carless', 'Boud'), year: 2018, topicCodes: ['B-5'] }),
  remembered({ id: 'seed-lee-see-2004', title: 'Trust in automation', authors: a('Lee', 'See'), year: 2004, topicCodes: ['B-5'] }),
  remembered({ id: 'seed-parasuraman-manzey-2010', title: 'Complacency and bias in human use of automation', authors: a('Parasuraman', 'Manzey'), year: 2010, topicCodes: ['B-5'] }),

  remembered({ id: 'seed-long-magerko-2020', title: 'What is AI literacy?', authors: a('Long', 'Magerko'), year: 2020, topicCodes: ['B-6'] }),
  remembered({ id: 'seed-ng-2021', title: 'Conceptualizing AI literacy: An exploratory review', authors: a('Ng'), year: 2021, topicCodes: ['B-6'] }),

  remembered({ id: 'seed-johnson-1993', title: 'Source monitoring', authors: a('Johnson', 'Hashtroudi', 'Lindsay'), year: 1993, topicCodes: ['B-7'] }),

  remembered({ id: 'seed-wood-bruner-ross-1976', title: 'The role of tutoring in problem solving', authors: a('Wood', 'Bruner', 'Ross'), year: 1976, topicCodes: ['B-8'] }),
  remembered({ id: 'seed-nelson-le-gall-1981', title: 'Help-seeking', authors: a('Nelson-Le Gall'), year: 1981, topicCodes: ['B-8'] }),
  remembered({ id: 'seed-aleven-2003', title: 'Help seeking and help design in interactive learning environments', authors: a('Aleven'), year: 2003, topicCodes: ['B-8'] }),

  remembered({ id: 'seed-kirschner-2006', title: 'Why minimal guidance during instruction does not work', authors: a('Kirschner', 'Sweller', 'Clark'), year: 2006, topicCodes: ['B-9'] }),
  remembered({ id: 'seed-kalyuga-2007', title: 'Expertise reversal effect', authors: a('Kalyuga'), year: 2007, topicCodes: ['B-9'] }),

  remembered({ id: 'seed-richey-klein-2007', title: 'Design and development research', authors: a('Richey', 'Klein'), year: 2007, topicCodes: ['M-1'] }),
  remembered({ id: 'seed-mckenney-reeves-2012', title: 'Conducting educational design research', authors: a('McKenney', 'Reeves'), year: 2012, topicCodes: ['M-1'] }),
  remembered({ id: 'seed-dbrc-2003', title: 'Design-based research: An emerging paradigm for educational inquiry', authors: a('Design-Based Research Collective'), year: 2003, topicCodes: ['M-1'] }),

  remembered({ id: 'seed-creswell-plano-clark', title: 'Designing and conducting mixed methods research', authors: a('Creswell', 'Plano Clark'), year: null, topicCodes: ['M-2'] }),
  remembered({ id: 'seed-shadish-2002', title: 'Experimental and quasi-experimental designs for generalized causal inference', authors: a('Shadish', 'Cook', 'Campbell'), year: 2002, topicCodes: ['M-2'] }),

  remembered({ id: 'seed-cohen-1968', title: 'Weighted kappa', authors: a('Cohen'), year: 1968, topicCodes: ['M-3'] }),
  remembered({ id: 'seed-koo-li-2016', title: 'A guideline of selecting and reporting intraclass correlation coefficients', authors: a('Koo', 'Li'), year: 2016, topicCodes: ['M-3'] }),

  remembered({ id: 'seed-wang-rau-yuan-2023', title: 'AI literacy scale', authors: a('Wang', 'Rau', 'Yuan'), year: 2023, topicCodes: ['M-4'] }),
  remembered({ id: 'seed-carolus-2023', title: 'MAILS: Meta AI literacy scale', authors: a('Carolus'), year: 2023, topicCodes: ['M-4'] }),

  remembered({ id: 'seed-lakens-2013', title: 'Calculating and reporting effect sizes', authors: a('Lakens'), year: 2013, topicCodes: ['M-8'] }),
  remembered({ id: 'seed-tu-gilthorpe-2007', title: 'Mathematical coupling', authors: a('Tu', 'Gilthorpe'), year: 2007, topicCodes: ['M-8'] }),

  remembered({ id: 'seed-braun-clarke-2006', title: 'Using thematic analysis in psychology', authors: a('Braun', 'Clarke'), year: 2006, topicCodes: ['M-9'] }),
];
