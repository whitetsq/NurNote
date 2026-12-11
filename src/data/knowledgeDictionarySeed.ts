import type { KnowledgeEntry } from '../types/study';

const BASE_CREATED_AT = '2026-01-15T08:00:00.000Z';

export const SEED_KNOWLEDGE_ENTRIES: KnowledgeEntry[] = [
  {
    id: 'ke-digitalis',
    title: '洋地黄类药物中毒与护理',
    aliases: ['洋地黄', '地高辛', '西地兰', '毛花苷丙', '黄绿视', '二联律'],
    subject: '专业实践能力',
    chapter: '循环系统 · 用药护理',
    summary:
      '洋地黄治疗窗极窄，给药前必听心率满 1 分钟，成人低于 60 次/分立即停药；低钾血症是最常见诱因。',
    keyPoints: [
      '发药红线：成人心率 ＜ 60 次/分（婴幼儿 ＜ 80 次/分）或节律骤变，立即停药并报告医生。',
      '三大中毒表现：胃肠道（厌食最早）、神经视觉（黄绿视）、心律失常（室性期前收缩二联律最常见）。',
      '救治原则：停药 + 纠正低钾；快速型心律失常用苯妥英钠/利多卡因，缓慢性心律失常用阿托品。',
    ],
    mnemonic: '「洋地黄前听一分，成人六十婴八十；低钾诱发二联律，快补钾、慢阿托」',
    comparisons: [
      {
        versus: '洋地黄效应 vs 洋地黄中毒',
        distinction: '心电图 ST-T 鱼钩样改变仅提示用过洋地黄（洋地黄效应），并非中毒特异性指标。',
      },
      {
        versus: '快速型 vs 缓慢性中毒心律失常',
        distinction: '室早/室速（快）停药补钾 + 苯妥英钠/利多卡因；房室传导阻滞/窦缓（慢）用阿托品。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》循环系统护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-hypokalemia', 'ke-acute-lhf'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-acute-lhf',
    title: '急性左心衰竭（急性肺水肿）急救',
    aliases: ['急性左心衰', '肺水肿', '粉红色泡沫痰', '乙醇湿化', '端坐呼吸', 'NIV'],
    subject: '专业知识',
    chapter: '循环系统 · 心力衰竭',
    summary:
      '夜间突发极度呼吸困难伴大量粉红色泡沫痰；考试常考“端坐双腿下垂 + 乙醇湿化高流量吸氧 + 吗啡/呋塞米”，现代临床强调低氧时给氧、呼吸窘迫首选无创正压通气且不常规使用吗啡。',
    keyPoints: [
      '体位（通用核心）：立即端坐位、双腿下垂，借重力减少下肢静脉回心血量。',
      '考试记忆口径：教材常考高流量 6～8 L/min 吸氧加 20%～30% 乙醇湿化，以及吗啡镇静减前负荷（呼衰/昏迷禁用）、呋塞米利尿、硝普钠扩血管。',
      '临床监护与支持：持续监测 SpO₂ 与血压，呼吸窘迫或低氧血症明显时尽早评估无创正压通气（CPAP/BiPAP）及静脉利尿/扩血管方案。',
    ],
    clinicalUpdate:
      '临床更新提醒（ESC 急性心衰共识及指南 2026 更新）：不再常规推荐吗啡等阿片类药物（可能增加机械通气与不良预后风险），仅在极重度焦虑/疼痛且密切监护时谨慎评估；氧疗针对低氧血症（SpO₂ ＜ 90%），呼吸窘迫优先考虑无创正压通气（NIV）；乙醇湿化属国内考试传统考点，现代临床已不作为常规急救方案。',
    suggestedCloze:
      '急性左心衰（肺水肿）典型表现为大量{{粉红色泡沫痰}}，首选体位为{{端坐位、双腿下垂}}以减少回心血量；传统教材常考{{6～8 L/min}}吸氧并加{{20%～30%乙醇}}湿化。',
    mnemonic: '「粉红泡沫肺水肿，端坐垂腿减回血；考试记乙醇利尿扩血管，临床不常规用吗啡」',
    comparisons: [
      {
        versus: '急性左心衰体位 vs 休克体位',
        distinction: '左心衰端坐双腿下垂（减少回心血量）；休克中凹卧位抬高下肢 20°～30°（增加回心血量）。',
        titleA: '急性左心衰（肺水肿）',
        titleB: '休克患者',
        rows: [
          { aspect: '首选体位', a: '端坐位，双腿下垂', b: '中凹卧位（头胸抬高 10°～20°，下肢抬高 20°～30°）' },
          { aspect: '血流机制', a: '减少下肢静脉回心血量，减轻肺淤血', b: '增加静脉回心血量，保证心脑重要脏器灌注' },
          { aspect: '护理要点', a: '监测 SpO₂、遵医嘱利尿/扩血管/无创通气', b: '快速建立静脉通路扩容，保暖监测尿量' },
        ],
      },
      {
        versus: '急性肺水肿吸氧 vs COPD Ⅱ型呼衰吸氧',
        distinction: '肺水肿纠低氧给高流量吸氧（必要时无创通气）；Ⅱ型呼衰控制性低流量吸氧并盯 SpO₂ 88%～92%。',
        titleA: '急性肺水肿氧疗',
        titleB: 'COPD Ⅱ型呼衰氧疗',
        rows: [
          { aspect: '氧疗策略', a: '低氧时高流量吸氧，呼吸窘迫考虑无创通气（考试常考 6～8 L/min）', b: '持续低流量控制性氧疗（1～2 L/min，25%～29%）' },
          { aspect: '核心目标', a: '迅速纠正低氧血症，改善呼吸窘迫', b: '维持 SpO₂ 88%～92%，防止高氧加重 CO₂ 潴留' },
        ],
      },
    ],
    sourceRefs: [
      '人卫版《初级护师指导》循环系统护理',
      'ESC 急慢性心力衰竭指南及急性心衰共识（2026 更新参考）',
    ],
    medicalSources: [
      {
        title: '全国卫生专业技术资格考试指导·护理学（初级师）循环系统',
        organization: '人民卫生出版社',
        version: '现行初级护师考试指导教材',
        recommendation: '考试口径：端坐位双腿下垂、高流量乙醇湿化吸氧及常规利尿扩血管要点。',
      },
      {
        title: 'ESC Guidelines & Focused Update for the Diagnosis and Treatment of Acute and Chronic Heart Failure',
        organization: 'European Society of Cardiology (ESC)',
        version: '2021 指南 / 2023 重点更新及急性心衰共识参考',
        publishedAt: '2023',
        doi: '10.1093/eurheartj/ehad195',
        url: 'https://doi.org/10.1093/eurheartj/ehad195',
        recommendation: '不常规推荐阿片类药物；低氧（SpO₂ < 90%）时给氧，呼吸窘迫尽早评估 NIV。',
      },
    ],
    reviewedAt: '2026-12-05',
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-digitalis', 'ke-shock-position', 'ke-copd-o2'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-copd-o2',
    title: 'Ⅰ型与Ⅱ型呼吸衰竭血气标准及吸氧原则',
    aliases: ['COPD', '呼衰', '呼吸衰竭', 'Ⅱ型呼衰', '低流量吸氧', '血气分析', 'PaCO2', '88-92'],
    subject: '相关专业知识',
    chapter: '呼吸系统 · 慢性阻塞性肺疾病',
    summary:
      'Ⅱ型呼衰存在缺氧伴 CO₂ 潴留，采用控制性低流量低浓度吸氧，临床目标血氧饱和度 SpO₂ 88%～92%，并结合动脉血气动态调整。',
    keyPoints: [
      'Ⅰ型呼衰：PaO₂ ＜ 60 mmHg，PaCO₂ 正常或降低，可给较高浓度吸氧（＞35%）。',
      'Ⅱ型呼衰（考试口径）：PaO₂ ＜ 60 mmHg 且 PaCO₂ ＞ 50 mmHg，持续低流量吸氧（1～2 L/min，氧浓度 25%～29%）。',
      '血氧目标与监测：对高碳酸血症风险患者实施控制性氧疗，目标 SpO₂ 维持在 88%～92%，并在吸氧调整后复查动脉血气（pH、PaCO₂）防呼吸性酸中毒加重。',
    ],
    clinicalUpdate:
      '临床更新提醒（BTS 2017 成人急诊氧疗指南 / GOLD 2025～2026 报告）：切勿仅机械死守固定 1～2 L/min，而应以目标 SpO₂ 88%～92% 为导向进行滴定（常用 Venturi 面罩精准控氧），并在给氧 30～60 分钟内复查动脉血气，密切关注 pH 与 PaCO₂ 变化。',
    suggestedCloze:
      'Ⅱ型呼衰血气标准为 PaO₂ ＜ {{60 mmHg}} 且 PaCO₂ ＞ {{50 mmHg}}；控制性低流量吸氧常用 {{1～2 L/min}}，临床目标 SpO₂ 维持在 {{88%～92%}}。',
    mnemonic: '「一型缺氧无高碳，二型缺氧碳过五十；二型控氧低流量，盯住血氧八八到九二」',
    comparisons: [
      {
        versus: 'Ⅰ型呼衰 vs Ⅱ型呼衰',
        distinction: 'Ⅰ型仅缺氧（换气障碍为主），Ⅱ型缺氧伴 CO₂ ＞ 50 mmHg（通气不足为主）。',
        titleA: 'Ⅰ型呼吸衰竭',
        titleB: 'Ⅱ型呼吸衰竭',
        rows: [
          { aspect: '血气诊断', a: 'PaO₂ ＜ 60 mmHg，PaCO₂ 正常或降低', b: 'PaO₂ ＜ 60 mmHg 且 PaCO₂ ＞ 50 mmHg' },
          { aspect: '主要机制', a: '换气功能障碍（如肺炎、ARDS）', b: '肺泡通气不足（如 COPD 急性加重）' },
          { aspect: '氧疗原则', a: '可给较高浓度吸氧（＞35%）', b: '持续低流量控制性吸氧，目标 SpO₂ 88%～92% 并监测血气' },
        ],
      },
    ],
    sourceRefs: [
      '人卫版《初级护师指导》呼吸系统护理',
      'BTS 2017 成人急诊氧疗指南 / GOLD 2025～2026 指南',
    ],
    medicalSources: [
      {
        title: 'BTS Guideline for Oxygen Use in Adults in Healthcare and Emergency Settings',
        organization: 'British Thoracic Society (BTS)',
        version: '2017 成人急诊氧疗指南（Thorax）',
        publishedAt: '2017',
        doi: '10.1136/thoraxjnl-2016-209729',
        url: 'https://doi.org/10.1136/thoraxjnl-2016-209729',
        recommendation: '高碳酸血症呼吸衰竭风险患者目标 SpO₂ 88%～92%，并按血气结果滴定调整。',
      },
      {
        title: 'Global Strategy for Prevention, Diagnosis and Management of COPD',
        organization: 'Global Initiative for Chronic Obstructive Lung Disease (GOLD)',
        version: 'GOLD 2025 / 2026 Report',
        publishedAt: '2026',
        url: 'https://goldcopd.org/2025-gold-report/',
        recommendation: 'COPD 急性加重期给氧目标 SpO₂ 88%～92%，给氧后复查血气防 CO₂ 潴留与酸中毒。',
      },
    ],
    reviewedAt: '2026-12-05',
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-acute-lhf', 'ke-abg-acidbase'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-hypokalemia',
    title: '低钾血症与静脉补钾“四不宜”原则',
    aliases: ['低钾', '补钾', '氯化钾', 'KCl', '见尿补钾', '四不宜', 'U波'],
    subject: '相关专业知识',
    chapter: '外科护理 · 水电解质平衡',
    summary:
      '血钾正常值 3.5～5.5 mmol/L，静脉补钾牢记“见尿补钾、浓度不超 0.3%、速度不超 60 滴/分、严禁静推”。',
    keyPoints: [
      '不宜过早：见尿补钾，成人尿量须 ＞ 40 ml/h（或 ＞ 500 ml/24h）。',
      '不宜过浓：氯化钾浓度 ≤ 0.3%（即 10% KCl 最多 15 ml 加入 500 ml 液体）。',
      '不宜过快/过多：成人滴速 ≤ 60 滴/分（20 mmol/h），每日总量 3～6 g，绝对禁止直接静脉推注。',
    ],
    mnemonic: '「见尿补钾四十尿，浓度不过千分三，每分不过六十滴，严禁静推防骤停」',
    comparisons: [
      {
        versus: '低钾血症 ECG vs 高钾血症 ECG',
        distinction: '低钾见 T 波低平倒置、出现 U 波；高钾见 T 波高尖呈帐篷状，最危险是心搏骤停。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》外科体液代谢失衡'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-digitalis', 'ke-dka'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-mgso4',
    title: '子痫前期硫酸镁用药监测与中毒解救',
    aliases: ['硫酸镁', '子痫前期', '妊高征', '膝反射', '葡萄糖酸钙'],
    subject: '专业知识',
    chapter: '妇产科护理 · 妊娠期高血压疾病',
    summary:
      '硫酸镁是子痫前期解痉首选药，每次用药前必查“膝反射、呼吸、尿量”三大红线，中毒用 10% 葡萄糖酸钙解救。',
    keyPoints: [
      '停药三大红线：① 膝腱反射减弱或消失（最早出现）；② 呼吸 ＜ 16 次/分；③ 尿量 ＜ 17 ml/h（或 ＜ 400 ml/24h）。',
      '特效解毒药：10% 葡萄糖酸钙 10 ml 静脉缓慢推注（3 分钟以上）。',
      '环境护理：单人暗室避免声光刺激，左侧卧位改善胎盘血供，床旁备开口器与抢救车。',
    ],
    mnemonic: '「硫酸镁，盯三线：膝反射在、呼十六、尿十七；钙镁相克救中毒，十毫葡钙慢慢推」',
    comparisons: [
      {
        versus: '硫酸镁静滴 vs 硫酸镁口服',
        distinction: '静滴/肌注起解痉抗抽搐作用；口服几乎不吸收，仅起导泻与利胆作用。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》妇产科护理学'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-placenta-previa', 'ke-postpartum-hemorrhage'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-placenta-previa',
    title: '前置胎盘与胎盘早剥鉴别',
    aliases: ['前置胎盘', '胎盘早剥', '无痛性流血', '板状腹', '妊娠晚期出血'],
    subject: '专业知识',
    chapter: '妇产科护理 · 妊娠晚期出血',
    summary:
      '妊娠晚期出血核心鉴别：前置胎盘“无痛、反复流血、子宫软”；胎盘早剥“突发剧痛、板状硬腹、休克重于外出血”。',
    keyPoints: [
      '前置胎盘：无诱因、无痛性反复阴道流血；子宫软、轮廓清、胎位清；严禁肛查和阴道检查，首选 B 超。',
      '胎盘早剥：多有妊高征或外伤诱因；突发持续性剧烈腹痛；子宫硬如板状伴压痛，失血性休克常重于外露出血量。',
      '护理红线：怀疑前置胎盘禁做肛门/阴道检查，防大出血。',
    ],
    mnemonic: '「前置无痛子宫软，反复流血胎位清；早剥剧痛板状腹，休克程度重于血」',
    comparisons: [
      {
        versus: '前置胎盘 vs 胎盘早剥',
        distinction: '看腹痛与子宫硬度：前置无痛且软、禁肛查；早剥剧痛板状硬、易并发 DIC。',
        titleA: '前置胎盘',
        titleB: '胎盘早剥',
        rows: [
          { aspect: '腹痛表现', a: '无诱因、无痛性反复阴道流血', b: '突发持续性剧烈腹痛' },
          { aspect: '子宫体征', a: '子宫软、无压痛、胎位清', b: '子宫硬如板状、压痛明显、胎位不清' },
          { aspect: '出血与休克', a: '贫血/休克程度与外出血量成正比', b: '休克程度常重于外露出血量，易并发 DIC' },
          { aspect: '检查与红线', a: '首选 B 超，严禁肛查和阴道检查', b: '及时终止妊娠，防产后出血与肾衰' },
        ],
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》妇产科护理学'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-mgso4', 'ke-postpartum-hemorrhage'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-postpartum-hemorrhage',
    title: '产后出血病因鉴别与首要护理',
    aliases: ['产后出血', '子宫收缩乏力', '软产道裂伤', '按摩子宫', '500ml'],
    subject: '专业知识',
    chapter: '妇产科护理 · 分娩期并发症',
    summary:
      '胎儿娩出后 24 小时内出血 ≥ 500 ml（剖宫产 ≥ 1000 ml）为产后出血；最常见病因是子宫收缩乏力，首要措施为按摩子宫。',
    keyPoints: [
      '子宫收缩乏力（最常见）：胎盘娩出后间歇性暗红血伴血块，子宫软、轮廓不清 → 首要措施：按摩子宫 + 缩宫素。',
      '软产道裂伤：胎儿娩出后立即持续流出鲜红色血，子宫硬、轮廓清楚 → 及时检查并缝合止血。',
      '胎盘因素（滞留/粘连/植入）：胎儿娩出后数分钟出血、胎盘未完整娩出 → 徒手剥离或清宫。',
    ],
    mnemonic: '「宫缩乏力暗红软，先按子宫缩宫素；产道裂伤鲜红硬，立刻探查快缝合」',
    comparisons: [
      {
        versus: '宫缩乏力 vs 软产道裂伤',
        distinction: '乏力是间歇暗红血 + 子宫软；裂伤是持续鲜红血 + 子宫硬。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》妇产科护理学'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-placenta-previa', 'ke-puerperal-infection'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-peptic-ulcer',
    title: '胃溃疡（GU）与十二指肠溃疡（DU）鉴别',
    aliases: ['胃溃疡', '十二指肠溃疡', '消化性溃疡', 'GU', 'DU', '餐后痛', '饥饿痛', 'Hp'],
    subject: '基础知识',
    chapter: '消化系统 · 消化性溃疡',
    summary:
      '胃溃疡为餐后痛（进食-疼痛-缓解），十二指肠溃疡为饥饿痛/夜间痛（疼痛-进食-缓解）；确诊首选胃镜。',
    keyPoints: [
      '胃溃疡（GU）：餐后 0.5～1 小时疼痛，至下次餐前缓解；好发于胃角与胃窦小弯，年龄偏大。',
      '十二指肠溃疡（DU）：空腹/饥饿痛及夜间痛，进食后缓解；好发于十二指肠球部，青壮年多见。',
      '确诊检查：胃镜检查 + 活检；常见并发症有出血（最常见）、穿孔、幽门梗阻、癌变（仅 GU 易癌变）。',
    ],
    mnemonic: '「胃溃疡，饱了痛；十二指肠，饿了痛、夜里痛，吃点东西就轻松」',
    comparisons: [
      {
        versus: '胃溃疡 vs 十二指肠溃疡',
        distinction: 'GU 餐后痛、胃小弯、可癌变；DU 饥饿/夜间痛、十二指肠球部、极少癌变。',
        titleA: '胃溃疡（GU）',
        titleB: '十二指肠溃疡（DU）',
        rows: [
          { aspect: '疼痛节律', a: '餐后 0.5～1h 痛（进食-疼痛-缓解）', b: '空腹/饥饿痛、夜间痛（疼痛-进食-缓解）' },
          { aspect: '好发部位', a: '胃角和胃窦小弯侧', b: '十二指肠球部' },
          { aspect: '癌变风险', a: '少数可癌变，需胃镜活检随访', b: '极少癌变' },
        ],
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》消化系统护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-pancreatitis', 'ke-hepatic-encephalopathy'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-stroke-diff',
    title: '脑出血与脑血栓形成（脑梗死）核心鉴别',
    aliases: ['脑出血', '脑梗死', '脑血栓', '脑卒中', '头颅CT', '中风'],
    subject: '专业知识',
    chapter: '神经系统 · 脑血管疾病',
    summary:
      '活动激动急骤起病多为脑出血，安静睡眠缓慢起病多为脑血栓；两者急诊鉴别首选头颅 CT。',
    keyPoints: [
      '脑出血：活动/情绪激动时急骤发病，血压显著升高，剧烈头痛呕吐；CT 见高密度出血灶。',
      '脑血栓形成：安静或睡眠中起病，进展相对缓慢，意识多清醒；CT 在 24 小时内常无明显异常（用于先排除出血）。',
      '急性期护理：脑出血减少搬动震动，床头抬高 15°～30° 减轻脑水肿，保持大便通畅防颅压骤升。',
    ],
    mnemonic: '「动静分血栓出血，活动激怒多出血，安静熟睡多血栓；头颅CT先区分，溶栓之前必排血」',
    comparisons: [
      {
        versus: '脑出血 vs 脑血栓形成',
        distinction: '出血动态急起、头痛重、CT 高密度；血栓静态起病、意识较清、4.5h 内符合指征可溶栓。',
        titleA: '脑出血',
        titleB: '脑血栓形成（脑梗死）',
        rows: [
          { aspect: '起病状态', a: '活动或情绪激动时急骤起病', b: '安静或睡眠中起病，进展较缓' },
          { aspect: '急诊头颅 CT', a: '立即可见高密度出血灶', b: '24h 内常无明显低密度灶（先用于排除出血）' },
          { aspect: '急性期原则', a: '控血压、降颅压，减少搬动，严禁溶栓', b: '发病 4.5h 内符合指征尽早静脉溶栓' },
        ],
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》神经系统护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-icp-herniation', 'ke-gcs'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-icp-herniation',
    title: '颅内压增高“三主征”与脑疝急救',
    aliases: ['颅内压增高', '脑疝', '库欣反应', '两慢一高', '甘露醇', '小脑幕切迹疝', '枕骨大孔疝'],
    subject: '专业知识',
    chapter: '神经系统 · 颅内压增高',
    summary:
      '颅内压增高典型三主征为头痛、喷射性呕吐、视神经乳头水肿；脑疝首选 20% 甘露醇 250 ml 15～30 分钟快速静滴。',
    keyPoints: [
      '三主征：头痛（最常见，清晨/夜间加重）、喷射性呕吐、视神经乳头水肿（最客观体征）。',
      '库欣（Cushing）反应：血压升高、脉搏慢而有力、呼吸深慢（“两慢一高”）。',
      '脑疝鉴别与禁忌：小脑幕切迹疝先昏迷+患侧瞳孔散大；枕骨大孔疝突发呼吸骤停；颅压高严禁腰椎穿刺与高位肥皂水灌肠。',
    ],
    mnemonic: '「颅压三主头吐水肿，库欣反应两慢一高；甘露醇半时滴完，严禁腰穿防脑疝」',
    comparisons: [
      {
        versus: '小脑幕切迹疝 vs 枕骨大孔疝',
        distinction: '切迹疝先出现进行性意识障碍+患侧瞳孔散大；大孔疝生命体征紊乱早、易突发呼吸骤停。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》神经外科护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-stroke-diff', 'ke-gcs'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-tb-drugs',
    title: '一线抗结核药物不良反应与隔离规范',
    aliases: ['肺结核', '抗结核药', '异烟肼', '利福平', '链霉素', '乙胺丁醇', '吡嗪酰胺', 'N95'],
    subject: '专业知识',
    chapter: '呼吸系统 · 肺结核',
    summary:
      '掌握“早期、规律、全程、适量、联合”十字化疗原则，重点记忆五种一线抗结核药各自最常考的毒副作用。',
    keyPoints: [
      '异烟肼（H）：周围神经炎（加服维生素 B₆ 预防）、肝毒性。',
      '利福平（R）：肝损害、尿液等体液呈橘红色（属正常药物染色，提前告知患者）。',
      '链霉素（S）：第 8 对脑神经损伤（耳鸣耳聋）及肾毒性；乙胺丁醇（E）：球后视神经炎；吡嗪酰胺（Z）：高尿酸血症/痛风。',
    ],
    mnemonic: '「异烟神经炎，利福尿橘红，链霉耳聋肾受损，乙胺伤视眼，吡嗪尿酸痛风来」',
    comparisons: [
      {
        versus: '异烟肼 vs 乙胺丁醇神经毒性',
        distinction: '异烟肼损周围神经（手脚麻木，补 VitB₆）；乙胺丁醇损视神经（视野缺损、红绿色盲）。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》传染病与呼吸护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-copd-o2', 'ke-aseptic-time'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-aseptic-time',
    title: '无菌物品开启后有效保存时间',
    aliases: ['无菌技术', '无菌盘', '无菌溶液', '持物钳', '无菌包', '有效时间'],
    subject: '专业实践能力',
    chapter: '基础护理 · 无菌技术',
    summary:
      '基础护理必背时间数字：抽好药液 2 小时、无菌盘和干式持物钳 4 小时、开启的无菌溶液 24 小时、未拆无菌包 7 天。',
    keyPoints: [
      '铺好的无菌盘：4 小时内有效；干式无菌持物钳：4 小时更换一次。',
      '开启的无菌溶液：24 小时内有效；已开启的静脉输液/抽出药液：超过 2 小时不得使用。',
      '未开封的无菌包：环境温湿度达标时有效期 7 天；持物钳取用时始终保持钳端向下。',
    ],
    mnemonic: '「抽药两小时，盘钳四小时，溶液二十四，无菌包七天」',
    comparisons: [
      {
        versus: '开启无菌溶液 vs 开启静脉输液',
        distinction: '无菌溶液（如冲洗盐水）开瓶后 24 小时有效；配好的静脉药液仅 2 小时有效。',
      },
    ],
    sourceRefs: ['人卫版《基础护理学》无菌技术操作规范'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-transfusion', 'ke-penicillin'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-shock-position',
    title: '临床高频特殊体位速查（休克/左心衰/腰穿）',
    aliases: ['卧位', '体位', '中凹卧位', '端坐位', '去枕仰卧位', '头低足高位', '半坐卧位'],
    subject: '专业实践能力',
    chapter: '基础护理 · 卧位与安全',
    summary:
      '不同病症体位看血流与解剖机制：休克中凹抬腿促回流，左心衰端坐垂腿减回流，腰穿去枕防低颅压头痛。',
    keyPoints: [
      '休克：中凹卧位（头胸抬高 10°～20° 利呼吸，下肢抬高 20°～30° 增回心血量）。',
      '急性左心衰：端坐位双腿下垂；腰穿/全麻未醒：去枕仰卧位（腰穿 4～6h 防头痛，全麻头偏一侧防窒息）。',
      '胎膜早破/肺部体位引流：头低足高位；腹腔感染/腹部术后：半坐卧位（促使炎性渗出局限盆腔，减少毒素吸收）。',
    ],
    mnemonic: '「休克中凹抬下肢，左衰端坐腿下垂，腰穿去枕防头痛，胎膜早破头低足高」',
    comparisons: [
      {
        versus: '全麻未醒去枕仰卧 vs 腰穿术后去枕仰卧',
        distinction: '全麻未醒目的是防呕吐物误吸窒息（头偏一侧）；腰穿术后目的是防脑脊液漏致低颅压头痛。',
      },
    ],
    sourceRefs: ['人卫版《基础护理学》卧位与安全'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-acute-lhf', 'ke-burn-fluid'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-burn-fluid',
    title: '成人烧伤面积（九分法）与第一个 24h 补液公式',
    aliases: ['烧伤', '烧伤补液', '新九分法', '烧伤面积', '30-50ml/h'],
    subject: '相关专业知识',
    chapter: '外科护理 · 烧伤护理',
    summary:
      '成人深Ⅱ度、Ⅲ度烧伤首个 24h 补液量 = 体重×面积×1.5 ml + 2000 ml 基础水分；前 8 小时输总量一半，尿量 30～50 ml/h 最可靠。',
    keyPoints: [
      '新九分法（成人）：头颈 9%（3-3-3），双上肢 18%（5-6-7），躯干 27%（13-13-1），双下肢 46%（5-7-13-21）。',
      '首个 24h 补液：体重(kg)×Ⅱ°Ⅲ°面积(%)×1.5 ml + 生理需要量 2000 ml；晶胶比一般 2:1（特重 1:1）。',
      '输液分配与指标：伤后前 8 小时输完总量 1/2，后 16 小时输完另一半；补液有效最可靠指标是成人尿量 30～50 ml/h。',
    ],
    mnemonic: '「三三三头面颈，五六七双上肢，躯干前后十三一，双下五七十三二一；前八输半尿三五」',
    comparisons: [
      {
        versus: '首个 24h 补液 vs 第二个 24h 补液',
        distinction: '第二个 24h 胶体与晶体减半，但基础生理需要量 2000 ml 不减半！',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》外科烧伤护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-shock-position', 'ke-hypokalemia'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-peds-growth',
    title: '小儿体重身高估算公式与前囟闭合',
    aliases: ['小儿体重', '小儿身高', '前囟', '生长发育', '年龄乘2加8'],
    subject: '基础知识',
    chapter: '儿科护理 · 生长发育',
    summary:
      '2～12 岁体重 = 年龄×2 + 8（kg），身高 = 年龄×7 + 75（cm）；前囟 1～1.5 岁闭合，凹陷示脱水、隆起示颅压高。',
    keyPoints: [
      '1 岁内体重：1～6 月 = 出生体重 + 月龄×0.7；7～12 月 = 6 + 月龄×0.25（1 岁约 10 kg）。',
      '2～12 岁公式：体重 = 年龄×2 + 8（kg）；身长/高 = 年龄×7 + 75（cm）。',
      '前囟：出生时约 1.5～2 cm，1～1.5 岁闭合（最迟 2 岁）；早闭见小头畸形，晚闭见佝偻病/呆小病。',
    ],
    mnemonic: '「二岁体重年龄二加八，身高年龄七加七十五；前囟一岁半闭合，凹陷脱水隆颅高」',
    comparisons: [
      {
        versus: '前囟早闭 vs 前囟晚闭',
        distinction: '早闭多见小头畸形；晚闭多见维生素 D 缺乏性佝偻病、先天性甲减（呆小病）或脑积水。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》儿科护理学'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-peds-diarrhea', 'ke-peds-vaccine', 'ke-neonatal-jaundice'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-peds-diarrhea',
    title: '小儿腹泻脱水判断与液体疗法张力选择',
    aliases: ['小儿腹泻', '补液', '2:1等张液', '2:3:1', '4:3:2', '等渗性脱水', '轮状病毒'],
    subject: '专业知识',
    chapter: '儿科护理 · 消化系统疾病',
    summary:
      '重度脱水伴休克首批 2:1 等张含钠液快速扩容；累积损失量张力口诀“低渗 2/3 张、等渗 1/2 张、高渗 1/3 张”。',
    keyPoints: [
      '脱水性质看血钠：低渗 ＜ 130 mmol/L，等渗 130～150 mmol/L，高渗 ＞ 150 mmol/L。',
      '首批扩容（重度脱水伴休克）：2:1 等张含钠液 20 ml/kg，30～60 分钟内快速静滴，无尿禁补钾。',
      '累积损失量张力：低渗 2/3 张（4:3:2 液），等渗 1/2 张（2:3:1 液），高渗 1/3～1/5 张。',
    ],
    mnemonic: '「低二三、等二分、高三分；重脱休克二比一，二十毫升半时完，见尿补钾记心间」',
    comparisons: [
      {
        versus: '2:1 等张液 vs 2:3:1 液 vs 4:3:2 液',
        distinction: '2:1 为等张（休克扩容）；2:3:1 为 1/2 张（等渗脱水）；4:3:2 为 2/3 张（低渗脱水）。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》儿科消化与补液'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-peds-growth', 'ke-hypokalemia'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-neonatal-jaundice',
    title: '新生儿生理性黄疸与病理性黄疸鉴别',
    aliases: ['新生儿黄疸', '生理性黄疸', '病理性黄疸', '蓝光疗法', '胆红素'],
    subject: '基础知识',
    chapter: '儿科护理 · 新生儿疾病',
    summary:
      '生后 24 小时内出黄、退而复现、持续过久或每日胆红素升幅 ＞ 85 μmol/L 即为病理性黄疸；蓝光照射护眼护会阴。',
    keyPoints: [
      '生理性：生后 2～3 天出现，4～5 天达峰，足月儿 2 周内消退（早产儿 3～4 周），一般情况良好。',
      '病理性：24 小时内出现；持续超 2 周（足月）或 4 周（早产）；退而复现；每日上升 ＞ 85 μmol/L。',
      '蓝光护理：戴黑色眼罩护眼，穿尿布护会阴，监测体温和水分补充，防胆红素脑病（核黄疸）。',
    ],
    mnemonic: '「生理二三现、两周足月消；一天内出黄、退了又复现，一定是病理」',
    comparisons: [
      {
        versus: '生理性黄疸 vs 病理性黄疸',
        distinction: '关键抓“24 小时内出现”和“退而复现”，只要出现其中一条即直接判病理性。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》儿科新生儿护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-peds-growth', 'ke-peds-vaccine'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-peds-vaccine',
    title: '儿童国家免疫规划首针接种时间表',
    aliases: ['计划免疫', '疫苗', '卡介苗', '乙肝疫苗', '脊灰', '百白破', '麻腮风'],
    subject: '基础知识',
    chapter: '儿科护理 · 计划免疫',
    summary:
      '记忆顺口溜“出生乙肝卡介苗，二月脊灰炎正好，三四五月百白破，八月麻腮风乙脑”；活疫苗禁用碘伏消毒皮肤。',
    keyPoints: [
      '出生时：卡介苗（左上臂三角肌皮内）+ 乙肝疫苗第 1 针（肌内）。',
      '2 月龄：脊髓灰质炎灭活疫苗；3、4、5 月龄：百白破疫苗。',
      '8 月龄：麻腮风疫苗 + 乙脑减毒活疫苗；接种活疫苗用 75% 乙醇消毒，严禁用碘伏（会灭活疫苗）。',
    ],
    mnemonic: '「出生乙肝卡介苗，二月脊灰炎正好，三四五月百白破，八月麻腮风乙脑」',
    comparisons: [
      {
        versus: '活疫苗皮肤消毒 vs 常规注射消毒',
        distinction: '卡介苗、麻腮风等减毒活疫苗必须用 75% 乙醇，不可用碘伏以免杀灭活疫苗。',
      },
    ],
    sourceRefs: ['国家免疫规划疫苗儿童免疫程序'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-peds-growth', 'ke-neonatal-jaundice'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-pancreatitis',
    title: '急性胰腺炎病因、淀粉酶时间与镇痛/营养原则',
    aliases: ['急性胰腺炎', '淀粉酶', '禁吗啡', '哌替啶', 'Oddi括约肌', '血钙', '阿片类', '肠内营养'],
    subject: '基础知识',
    chapter: '消化系统 · 急腹症护理',
    summary:
      '我国最常见病因为胆石症；血淀粉酶 6～12h 升高但高低与病情轻重不成正比；考试常考禁食禁饮及禁用吗啡/选哌替啶，现代指南支持尽早经口/肠内营养且不将吗啡列为绝对禁忌。',
    keyPoints: [
      '病因与酶学：我国胆道疾病最常见；血淀粉酶 6～12h 升高、48h 下降；尿淀粉酶 12～14h 升高、持续 1～2 周。',
      '考试记忆口径：传统教材常考“禁食禁饮、胃肠减压”以及“禁用吗啡（恐 Oddi 括约肌痉挛），选用哌替啶 + 阿托品”。',
      '重症评估标志：血钙 ＜ 2.0 mmol/L 属于 Ranson / Glasgow 等重症评分指标之一，提示重症风险增高与预后不良（不能单独凭低血钙确诊坏死性胰腺炎，需结合临床与影像学评估）。',
    ],
    clinicalUpdate:
      '临床更新提醒（2025 IAP/APA 急性胰腺炎管理指南）：① 营养策略：轻至中度患者只要有食欲、无明显呕吐或肠梗阻，推荐尽早恢复经口进食；无法经口进食时考虑早期肠内营养（EN），不再一刀切长期禁食；② 镇痛策略：推荐使用阿片类或 NSAIDs，重度疼痛阿片类镇痛更优，现行循证未证实吗啡恶化胰腺炎预后。',
    suggestedCloze:
      '我国急性胰腺炎最常见病因为{{胆道疾病（胆石症）}}；血淀粉酶伤后{{6～12h}}升高，血钙低于{{2.0 mmol/L}}是重症评分提示指标之一。',
    mnemonic: '「国人胰炎多胆石，血六尿十二升起；考试记禁食哌替啶，临床早进食不忌吗啡，血钙低于二警重症」',
    comparisons: [
      {
        versus: '考试传统口径 vs 2025 IAP 临床指南',
        distinction: '考试题多按传统教材选禁食禁饮与哌替啶；2025 指南强调早期经口/肠内营养及按疼痛强度合理用阿片类或 NSAIDs。',
        titleA: '初级护师考试口径',
        titleB: '2025 IAP/APA 临床指南',
        rows: [
          { aspect: '饮食与营养', a: '常考严格禁食禁饮、胃肠减压', b: '轻至中度有食欲且无呕吐尽早经口进食；不能经口时考虑早期肠内营养' },
          { aspect: '镇痛选药', a: '常考禁用吗啡，选哌替啶 + 阿托品', b: '阿片类与 NSAIDs 均可用，重度疼痛阿片类镇痛更优' },
          { aspect: '低血钙意义', a: '常考血钙 ＜ 2.0 mmol/L 提示重症', b: '属 Ranson/Glasgow 重症评分指标之一，需结合影像/器官功能综合判定' },
        ],
      },
    ],
    sourceRefs: [
      '人卫版《初级护师指导》消化系统护理',
      '2025 IAP/APA 急性胰腺炎管理修订指南',
    ],
    medicalSources: [
      {
        title: 'IAP/APA Evidence-Based Guidelines for the Management of Acute Pancreatitis (2025 Revision)',
        organization: 'International Association of Pancreatology (IAP)',
        version: '2025 修订版指南（Pancreatology）',
        publishedAt: '2025',
        doi: '10.1016/j.pan.2025.04.020',
        url: 'https://doi.org/10.1016/j.pan.2025.04.020',
        recommendation: '推荐尽早经口进食或早期肠内营养；镇痛可选阿片类或 NSAIDs，不再绝对禁忌吗啡。',
      },
      {
        title: '全国卫生专业技术资格考试指导·护理学（初级师）消化系统',
        organization: '人民卫生出版社',
        version: '现行初级护师考试指导教材',
        recommendation: '考试口径：胆道病因、血/尿淀粉酶时间窗、禁食减压与哌替啶镇痛考点。',
      },
    ],
    reviewedAt: '2026-12-05',
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-peptic-ulcer', 'ke-hepatic-encephalopathy'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-hepatic-encephalopathy',
    title: '肝性脑病灌肠、饮食与用药原则',
    aliases: ['肝性脑病', '肝昏迷', '禁肥皂水', '食醋灌肠', '血氨', '扑翼样震颤', '乳果糖'],
    subject: '专业知识',
    chapter: '消化系统 · 肝硬化并发症',
    summary:
      '氨中毒是最主要机制，严禁肥皂水（碱性）灌肠、乳果糖为一线标准降血氨治疗；考试常考弱酸性食醋灌肠及昏迷期禁蛋白，临床需区分门诊维持期与急性昏迷期营养原则。',
    keyPoints: [
      '灌肠与降氨红线（通用核心）：严禁用肥皂水（碱性）灌肠（会增加肠道氨吸收）；乳果糖为一线标准降血氨治疗，典型体征为扑翼样震颤，避免诱发昏迷的镇静安眠药。',
      '传统考试口径：教材常考“宜用生理盐水或弱酸性食醋溶液灌肠”以及“昏迷期禁食蛋白质，神志清醒后从少量植物蛋白逐步恢复”。',
      '临床分层营养：对于门诊肝性脑病患者，现代指南反对长期常规限制蛋白质以防肌少症；急性昏迷或气道未保护阶段仍需优先评估误吸风险并遵循个体化营养支持。',
    ],
    clinicalUpdate:
      '临床更新提醒（2026 ACG 肝性脑病指南）：① 一线治疗以口服/经管乳果糖（维持每日 2～3 次软便）为核心，不能口服时可遵医嘱行乳果糖保留灌肠（“食醋灌肠”属国内考试传统口径，非现代指南首选）；② 2026 ACG 指南推荐每日蛋白质摄入目标 1.2～1.5 g/kg 仅明确适用于「门诊肝性脑病患者」（防肌少症，优先植物蛋白与乳制品蛋白、睡前加餐），切勿无条件套用于急性重度昏迷患者。',
    suggestedCloze:
      '肝性脑病严禁用{{肥皂水（碱性）}}灌肠，一线降血氨药物为{{乳果糖}}；典型神经体征为{{扑翼样震颤}}；现代指南对门诊肝性脑病患者推荐每日蛋白{{1.2～1.5 g/kg}}。',
    mnemonic: '「肝脑灌肠禁肥皂，一线降氨乳果糖；考试记食醋与昏迷禁蛋白，门诊不限蛋白防肌少」',
    comparisons: [
      {
        versus: '植物蛋白 vs 动物蛋白（肝性脑病）',
        distinction: '植物蛋白含蛋氨酸与芳香族氨基酸较少、含纤维素促排便，比动物蛋白更不易诱发肝昏迷。',
        titleA: '植物蛋白 / 乳蛋白',
        titleB: '传统动物红肉蛋白',
        rows: [
          { aspect: '氨基酸构成', a: '支链氨基酸比例较高，蛋氨酸/芳香族氨基酸较少', b: '产氨前体与芳香族氨基酸相对较多' },
          { aspect: '肠道效应', a: '含膳食纤维，促排便减少肠道氨吸收', b: '易致便秘，增加肠道产氨与吸收风险' },
        ],
      },
    ],
    sourceRefs: [
      '人卫版《初级护师指导》消化系统护理',
      '2026 ACG 肝性脑病临床指南',
    ],
    medicalSources: [
      {
        title: 'ACG Clinical Guideline: Management of Hepatic Encephalopathy',
        organization: 'American College of Gastroenterology (ACG)',
        version: '2026 临床指南（Am J Gastroenterol）',
        publishedAt: '2026',
        doi: '10.14309/ajg.0000000000003899',
        url: 'https://doi.org/10.14309/ajg.0000000000003899',
        recommendation: '乳果糖为标准降血氨治疗；门诊肝性脑病患者避免常规限蛋白（目标 1.2～1.5 g/kg/d）。',
      },
      {
        title: '全国卫生专业技术资格考试指导·护理学（初级师）消化系统',
        organization: '人民卫生出版社',
        version: '现行初级护师考试指导教材',
        recommendation: '考试口径：禁用肥皂水灌肠、弱酸性食醋灌肠、扑翼样震颤及昏迷期饮食护理考点。',
      },
    ],
    reviewedAt: '2026-12-05',
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-peptic-ulcer', 'ke-pancreatitis'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-cpr',
    title: '成人高质量心肺复苏（CPR）标准参数',
    aliases: ['CPR', '心肺复苏', '胸外按压', '30:2', '5-6cm', '100-120次'],
    subject: '专业实践能力',
    chapter: '急危重症 · 心搏骤停急救',
    summary:
      '成人胸外按压牢记“胸骨下半部、深度 5～6 cm、频率 100～120 次/分、按压通气比 30:2、判断颈动脉不超 10 秒”。',
    keyPoints: [
      '判断时间：判断意识与触摸颈动脉搏动须在 10 秒内完成，黄金抢救时间 4～6 分钟。',
      '按压三要素：胸骨下半部（两乳头连线中点）、深度 5～6 cm、频率 100～120 次/分，充分回弹。',
      '按压/通气比：成人单双人均为 30:2；顺序 C-A-B（胸外按压→开放气道→人工呼吸）。',
    ],
    mnemonic: '「胸骨下段两乳间，深度五六频百二，三十比二莫中断，十秒判断黄金四六分」',
    comparisons: [
      {
        versus: '成人 CPR vs 儿童/婴儿双人 CPR 比例',
        distinction: '成人单双人均为 30:2；儿童/婴儿单人 30:2，双人施救为 15:2。',
      },
    ],
    sourceRefs: ['AHA 心肺复苏指南 / 人卫版初级护师教材'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-penicillin', 'ke-gcs'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-penicillin',
    title: '青霉素过敏性休克急救与皮试浓度',
    aliases: ['青霉素', '过敏性休克', '肾上腺素', '皮试液', '200-500U', '肌内注射', '大腿外侧'],
    subject: '专业实践能力',
    chapter: '基础护理 · 药物过敏试验',
    summary:
      '过敏性休克立刻停药平卧、呼救，临床首选早期大腿外侧肌内注射（IM）肾上腺素（成人 0.3～0.5 mg，儿童按体重计算）；皮试浓度 200～500 U/ml（20 分钟看结果）。',
    keyPoints: [
      '皮试标准（考试口径）：浓度 200～500 U/ml，前臂掌侧下段皮内注射 0.1 ml（含 20～50 U），20 分钟观察结果。',
      '急救首选（临床优先）：立即停药平卧、保持气道通畅，首选大腿中段前外侧肌内注射（IM）1:1000 肾上腺素——成人单次常用 0.3～0.5 mg（儿童按体重 0.01 mg/kg 计算，单次最大不超过 0.3 mg），必要时 5～15 分钟重复。',
      '综合支持：高流量吸氧、建立静脉通路扩容、警惕喉头水肿备气管插管/切开，随后遵医嘱联合糖皮质激素/抗组胺药（不可替代肾上腺素）。',
    ],
    clinicalUpdate:
      '临床更新提醒（2024 AHA/ARC 急救指南及严重过敏反应规范）：肌肉注射（尤其大腿前外侧股外侧肌 IM）吸收速度显著快于且更稳定于皮下注射（SC），是过敏性休克唯一首选给药途径；需明确区分成人剂量（0.3～0.5 mg）与儿童按体重给药（0.01 mg/kg）；国内传统考试教材可能出现“0.1% 肾上腺素 0.5～1 ml 皮下或肌内注射”表述，答题需留意教材口径，临床实操严格执行 IM 与体重核算。',
    suggestedCloze:
      '青霉素皮试浓度为{{200～500 U/ml}}，皮内注射 0.1 ml 后{{20 分钟}}判读；过敏性休克首选早期{{大腿外侧肌内注射（IM）}}肾上腺素（成人 0.3～0.5 mg）。',
    mnemonic: '「过敏休克停药卧，肾上腺素大腿外侧肌注最先救；成人零三到零五，儿童按体重算剂量」',
    comparisons: [
      {
        versus: '肾上腺素肌内注射（IM）vs 皮下注射（SC）',
        distinction: '大腿外侧肌内注射起效最快、血药浓度最稳定，为过敏性休克首选；皮下注射吸收慢且不稳定，临床不再作为首选。',
        titleA: '大腿外侧肌内注射（IM）',
        titleB: '皮下注射（SC）',
        rows: [
          { aspect: '临床地位', a: '国内外指南明确首选途径（成人 0.3～0.5 mg，儿童 0.01 mg/kg）', b: '吸收慢且休克时外周灌注差，不作首选' },
          { aspect: '达峰速度', a: '快且血药浓度峰值可靠', b: '明显延迟且波动大' },
        ],
      },
    ],
    sourceRefs: [
      '人卫版《基础护理学》给药护理',
      '2024 AHA/ARC 急救指南（过敏性休克肌注肾上腺素规范）',
    ],
    medicalSources: [
      {
        title: '2024 AHA and American Red Cross Guidelines for First Aid (Anaphylaxis)',
        organization: 'American Heart Association (AHA) / Red Cross',
        version: '2024 急救指南（Circulation）',
        publishedAt: '2024',
        doi: '10.1161/CIR.0000000000001281',
        url: 'https://doi.org/10.1161/CIR.0000000000001281',
        recommendation: '严重过敏反应首选股外侧肌肌内注射肾上腺素，明确区分成人与儿童按体重剂量。',
      },
      {
        title: '基础护理学·药物过敏试验与过敏反应护理',
        organization: '人民卫生出版社',
        version: '现行护理学规划教材',
        recommendation: '考试口径：青霉素皮试液浓度 200～500 U/ml、0.1 ml 皮内注射、20 分钟观察判读。',
      },
    ],
    reviewedAt: '2026-12-05',
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-cpr', 'ke-transfusion'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-transfusion',
    title: '输血反应分类与急性溶血紧急处置',
    aliases: ['输血反应', '溶血反应', '酱油色尿', '碳酸氢钠', '枸橼酸钠中毒', '热敷腰部'],
    subject: '专业实践能力',
    chapter: '基础护理 · 静脉输血',
    summary:
      '发热反应最常见，急性溶血最危重（腰背剧痛 + 酱油色尿）；第一时间停血、更换新输液器盐水保通路（切勿冲洗原输血管路）、评估 ABC、核对身份与血袋并保留余血及输血器送检。',
    keyPoints: [
      '初始急救五步（临床核心）：① 立即停止输血；② 断开并更换全新输液器以生理盐水维持静脉通路（切勿冲洗原输血器管路，避免将管内残余异型血冲入体内）；③ 评估 ABC 与生命体征；④ 双人复核患者身份与血袋标签；⑤ 立刻通知医生与输血科，保留血袋及原输血器与血样送检。',
      '传统考试口径（护肾考点）：教材常考 5% 碳酸氢钠碱化尿液、双侧腰部封闭/热敷以缓解肾血管痉挛；临床核心为积极扩容维持尿量、防治休克与 DIC。',
      '枸橼酸钠中毒（大量输库血）：考试口径常考“每输 1000 ml 库血静注 10% 葡萄糖酸钙 10 ml”；现代临床原则为动态监测游离钙（离子钙）及心电图，按需个体化补钙而非机械按袋固定推注。',
    ],
    clinicalUpdate:
      '临床更新提醒（Australian Red Cross Lifeblood 2026 输血反应指南）：① 停血后必须保留原输血袋与输血器整体送输血科复核，严禁冲洗原输血管路；② 碱化尿液、腰部热敷及“每 1000 ml 库血固定补 10 ml 葡萄糖酸钙”均属国内考试传统口径，现代临床溶血救治以液体复苏、维持肾灌注和抗休克/抗 DIC 为主，大量输血补钙以游离钙监测为依据。',
    suggestedCloze:
      '急性溶血典型表现为腰背剧痛与{{酱油色尿（血红蛋白尿）}}；第一时间必须{{立即停止输血}}、换新输液器盐水保通路（{{切勿冲洗原输血管路}}），并保留血袋与输血器送检。',
    mnemonic: '「腰背剧痛酱油尿，停血换管莫冲管，评ABC核身份、留袋留器报血库；考试记碱化与固定补钙，临床盯离子钙」',
    comparisons: [
      {
        versus: '急性溶血反应 vs 输血过敏反应',
        distinction: '溶血典型腰背剧痛 + 酱油色尿（ABO 不合）；过敏见荨麻疹/喉头水肿（停血抗过敏/肾上腺素）。',
        titleA: '急性溶血反应',
        titleB: '输血过敏反应',
        rows: [
          { aspect: '典型表现', a: '寒战高热、腰背剧痛、酱油色尿、休克/DIC', b: '皮肤瘙痒、荨麻疹、支气管痉挛或喉头水肿' },
          { aspect: '首要处置', a: '立即停血、换新管盐水（不冲原管）、留袋留器送检并报血库', b: '轻症减慢/暂停给抗组胺药；重症停血并肌注肾上腺素' },
        ],
      },
    ],
    sourceRefs: [
      '人卫版《基础护理学》静脉输血',
      'Australian Red Cross Lifeblood 2026 输血反应临床指南',
    ],
    medicalSources: [
      {
        title: 'Immediate Management of Suspected Transfusion Reactions',
        organization: 'Australian Red Cross Lifeblood',
        version: '2026 临床指南更新',
        publishedAt: '2026',
        url: 'https://www.lifeblood.com.au/health-professionals/clinical-excellence/adverse-events/management-suspected-reactions',
        recommendation: '立即停血、换管维持通路（勿冲洗原输血管路）、评估 ABC、床旁核对并保留血袋及输血器送检。',
      },
      {
        title: '基础护理学·静脉输血反应及护理',
        organization: '人民卫生出版社',
        version: '现行护理学规划教材',
        recommendation: '考试口径：溶血三期表现、碱化尿液/腰部热敷护肾及大量输库血补钙考点。',
      },
    ],
    reviewedAt: '2026-12-05',
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-penicillin', 'ke-aseptic-time'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-dka',
    title: '糖尿病酮症酸中毒（DKA）识别与补液换糖时机',
    aliases: ['DKA', '酮症酸中毒', '糖尿病急症', '烂苹果味', '13.9', 'Kussmaul呼吸'],
    subject: '相关专业知识',
    chapter: '内分泌系统 · 糖尿病护理',
    summary:
      'DKA 典型表现为深大呼吸 + 烂苹果味；抢救第一步是大量补液（生理盐水）+ 小剂量普通胰岛素，血糖降至 13.9 mmol/L 改输葡萄糖。',
    keyPoints: [
      '特征表现：深大呼吸（Kussmaul 呼吸）、呼气烂苹果味（丙酮味）、明显脱水与酸中毒。',
      '抢救首要措施：立即开放双静脉大量补液（首选生理盐水）+ 小剂量普通胰岛素持续静滴（0.1 U/kg·h）。',
      '换液红线：当血糖降至 13.9 mmol/L 时，改输 5% 葡萄糖并按比例加胰岛素防低血糖；见尿及时补钾。',
    ],
    mnemonic: '「烂苹果味深大呼，补液优先小剂量；血糖降到十三九，赶紧换糖防低糖」',
    comparisons: [
      {
        versus: 'DKA 呼气气味 vs 肝昏迷/有机磷中毒气味',
        distinction: 'DKA 烂苹果味；肝性脑病肝臭味；有机磷农药中毒大蒜味；尿毒症氨味（尿味）。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》内分泌代谢护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-hypokalemia', 'ke-organophosphate'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-ami-angina',
    title: '心绞痛与急性心肌梗死（AMI）鉴别',
    aliases: ['心绞痛', '心肌梗死', '心梗', 'AMI', '硝酸甘油', '肌钙蛋白', '室颤'],
    subject: '相关专业知识',
    chapter: '循环系统 · 冠心病',
    summary:
      '心绞痛 3～5 分钟含硝酸甘油即缓解；急性心梗超 30 分钟含药不缓解、肌钙蛋白最特异，24h 内最主要死因是室颤。',
    keyPoints: [
      '疼痛与用药：心绞痛 3～5 min、含服硝酸甘油 1～3 min 缓解；心梗 ＞ 30 min、含服硝酸甘油不缓解。',
      '标志物与 ECG：肌钙蛋白（cTnI/cTnT）诊断心梗最特异；典型心梗见 ST 段弓背向上抬高 + 病理性 Q 波。',
      '关键护理：心梗 24 小时内最常见死因为室性心律失常（室颤），急性期绝对卧床，保持大便通畅严禁用力排便。',
    ],
    mnemonic: '「绞痛三五分，硝酸含服灵；心梗半小时，含药不缓解，肌钙蛋白最特异」',
    comparisons: [
      {
        versus: '心绞痛 vs 急性心肌梗死',
        distinction: '看时长（3～5分 vs ＞30分）、硝酸甘油效果（缓解 vs 不缓解）、肌钙蛋白（阴性 vs 明显升高）。',
        titleA: '心绞痛',
        titleB: '急性心肌梗死（AMI）',
        rows: [
          { aspect: '持续时间', a: '3～5 分钟，一般不超过 15 分钟', b: '持续 ＞ 30 分钟甚至数小时' },
          { aspect: '硝酸甘油效果', a: '舌下含服 1～3 分钟迅速缓解', b: '含服硝酸甘油多不缓解' },
          { aspect: '心肌标志物', a: '肌钙蛋白正常', b: '肌钙蛋白（cTnI/cTnT）显著升高' },
        ],
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》循环系统护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-acute-lhf', 'ke-hypertension'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-hypertension',
    title: '高血压分级标准与常见降压药副作用',
    aliases: ['高血压', '高血压分级', 'ACEI', '干咳', '氨氯地平', '硝苯地平', '140/90'],
    subject: '基础知识',
    chapter: '循环系统 · 原发性高血压',
    summary:
      '非同日三次测血压 ≥ 140/90 mmHg 确诊高血压；分级记“140/90 一级、160/100 二级、180/110 三级”。',
    keyPoints: [
      '分级标准：1 级 140～159 / 90～99；2 级 160～179 / 100～109；3 级 ≥ 180 / ≥ 110 mmHg（就高不就低）。',
      '高频降压药副作用：ACEI（卡托普利/依那普利）引起刺激性干咳；CCB（硝苯地平）踝部水肿、面部潮红；β 阻滞剂（美托洛尔）支气管哮喘禁用。',
      '生活方式：每日食盐摄入 ＜ 6 g，戒烟限酒、规律有氧运动，不可擅自停药防反跳。',
    ],
    mnemonic: '「一四九一、一六十、一八一一三级高；普利干咳地平肿，洛尔哮喘要忌口」',
    comparisons: [
      {
        versus: 'ACEI（普利类）vs ARB（沙坦类）',
        distinction: '普利类易致刺激性干咳，不能耐受时可换用沙坦类（极少引起干咳）；两者妊娠期均禁用。',
      },
    ],
    sourceRefs: ['中国高血压防治指南 / 人卫版初级护师教材'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-ami-angina', 'ke-stroke-diff'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-organophosphate',
    title: '有机磷农药中毒毒蕈碱/烟碱表现与洗胃禁忌',
    aliases: ['有机磷中毒', '洗胃', '敌百虫', '乐果', '阿托品化', '大蒜味', '针尖样瞳孔'],
    subject: '专业实践能力',
    chapter: '急危重症 · 急性中毒护理',
    summary:
      '呼气大蒜味 + 针尖样瞳孔 + 肌束震颤为典型表现；敌百虫禁用碱洗胃，乐果禁用高锰酸钾；阿托品化警惕勿与阿托品中毒混淆。',
    keyPoints: [
      '洗胃禁忌：强酸强碱腐蚀性毒物、食管胃底静脉曲张、近期消化道出血/穿孔绝对禁洗胃。',
      '洗胃液红线：敌百虫禁用碳酸氢钠（变剧毒敌敌畏）；1605/1059/乐果禁用高锰酸钾（氧化增毒）。',
      '阿托品化指标：瞳孔较前扩大、口干皮肤干燥、颜面潮红、肺部湿啰音消失、心率 90～100 次/分（若烦躁谵妄高热抽搐为阿托品中毒）。',
    ],
    mnemonic: '「大蒜味针尖瞳，敌百虫忌碱乐果忌锰；阿托品化瞳大口干肺音消，谵妄高热是中毒」',
    comparisons: [
      {
        versus: '阿托品化 vs 阿托品中毒',
        distinction: '阿托品化神志好转、心率约 90～100；阿托品中毒出现瞳孔极度散大、高热、谵妄狂躁甚至昏迷。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》中毒急救护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-dka', 'ke-cpr'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-thyroid-postop',
    title: '甲状腺大部切除术后并发症鉴别与急救',
    aliases: ['甲状腺术后', '呼吸困难窒息', '手足抽搐', '喉返神经', '喉上神经', '甲状旁腺'],
    subject: '相关专业知识',
    chapter: '外科护理 · 甲状腺疾病',
    summary:
      '术后 48 小时内最危急并发症是呼吸困难与窒息（床旁备拆线包+气切包）；术后 1～3 天手足抽搐为甲状旁腺受损致低血钙。',
    keyPoints: [
      '呼吸困难和窒息（最危急）：多因切口内出血压迫气管，立即床旁拆线敞开切口清除血肿并吸氧。',
      '神经损伤鉴别：一侧喉返神经→声音嘶哑；双侧喉返→失音/窒息；喉上神经外支→音调降低；内支→饮水呛咳。',
      '手足抽搐：误伤甲状旁腺致低钙，发作时立即静注 10% 葡萄糖酸钙 10～20 ml，限制高磷食物（肉、蛋、乳）。',
    ],
    mnemonic: '「甲术后怕窒息，床旁拆线气切包；喉返嘶哑喉上呛，抽搐旁腺补葡钙」',
    comparisons: [
      {
        versus: '喉上神经内支 vs 喉上神经外支',
        distinction: '内支司感觉 → 饮水呛咳；外支司运动 → 声带松弛、音调降低。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》外科护理学'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-mgso4', 'ke-cpr'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-pressure-ulcer',
    title: '压力性损伤（压疮）1～4 期肉眼分期与预防',
    aliases: ['压疮', '压力性损伤', '褥疮', '指压不变白', '翻身'],
    subject: '基础知识',
    chapter: '基础护理 · 皮肤护理',
    summary:
      '分期按组织缺损深度递进：1 期指压不变白红斑、2 期水疱露真皮、3 期全层见脂肪、4 期暴露骨骼肌腱；预防最有效是每 2 小时翻身。',
    keyPoints: [
      '1 期：皮肤完整，局部指压不变白的红斑；2 期：部分皮层缺失伴真皮暴露（水疱或浅表溃疡）。',
      '3 期：全层皮肤缺失，可见皮下脂肪但未见骨骼/肌腱；4 期：全层组织缺失，骨骼、肌腱或肌肉外露。',
      '预防核心：每 2 小时翻身减压一次，避免拖、拉、拽动作以减少剪切力与摩擦力。',
    ],
    mnemonic: '「一期红斑指压不白，二期水疱露真皮，三期全层见脂肪，四期深可见骨肌」',
    comparisons: [
      {
        versus: '压疮 3 期 vs 压疮 4 期',
        distinction: '3 期可见皮下脂肪但骨骼/肌腱未暴露；4 期直接可见或触及骨骼、肌腱或肌肉。',
      },
    ],
    sourceRefs: ['人卫版《基础护理学》皮肤护理'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-shock-position', 'ke-aseptic-time'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-fever-types',
    title: '临床四大常见热型鉴别（稽留热/弛张热/间歇热）',
    aliases: ['热型', '稽留热', '弛张热', '间歇热', '不规则热', '发热护理'],
    subject: '基础知识',
    chapter: '基础护理 · 生命体征评估',
    summary:
      '看 24 小时体温波动幅度和是否降至正常：稽留热波动 ＜ 1℃，弛张热波动 ＞ 2℃ 不降正常，间歇热高热与正常交替。',
    keyPoints: [
      '稽留热：持续 39～40℃，24h 波动 ＜ 1℃，常见于肺炎链球菌肺炎、伤寒。',
      '弛张热（败血症热型）：＞ 39℃，24h 波动 ＞ 2℃ 且最低仍在正常以上，常见于败血症、风湿热、化脓性炎症。',
      '间歇热：高热期与无热期交替出现，常见于疟疾；物理降温擦浴后 30 分钟复测体温。',
    ],
    mnemonic: '「稽留不满一，肺炎和伤寒；弛张超过二，败血风湿热；间歇忽高忽正常，典型是疟疾」',
    comparisons: [
      {
        versus: '稽留热 vs 弛张热',
        distinction: '两者最低体温都在正常以上，关键区别是 24h 波动幅度（稽留 ＜ 1℃，弛张 ＞ 2℃）。',
      },
    ],
    sourceRefs: ['人卫版《基础护理学》生命体征观察'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-puerperal-infection', 'ke-abg-acidbase'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-puerperal-infection',
    title: '产褥期恶露分期与产褥感染识别',
    aliases: ['恶露', '血性恶露', '浆液恶露', '白色恶露', '产褥感染', '子宫复旧'],
    subject: '基础知识',
    chapter: '妇产科护理 · 产褥期管理',
    summary:
      '正常恶露有血腥味无臭味，持续 4～6 周：血性 3～4 天 → 浆液 10 天 → 白色 3 周；若恶露有臭味伴产后 24h 后高热警惕产褥感染。',
    keyPoints: [
      '恶露三期：血性恶露（3～4 天，鲜红）→ 浆液恶露（约 10 天，淡红）→ 白色恶露（约 3 周，白色黏稠）。',
      '子宫复旧：产后第 1 日宫底平脐，以后每日下降 1～2 cm，产后 10 日降至骨盆腔内（腹部触不到）。',
      '产褥病率定义：分娩 24 小时以后的 10 日内，每日口测体温 4 次，有 2 次 ≥ 38℃。',
    ],
    mnemonic: '「血三四、浆十天、白三周，共四六周无臭味；产后十日入盆腔，每日下降一两厘」',
    comparisons: [
      {
        versus: '正常恶露 vs 异常恶露',
        distinction: '正常恶露有血腥味但无臭味；若出现腐臭味或血性恶露持续超过 2 周，提示宫腔残留或产褥感染。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》妇产科护理学'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-postpartum-hemorrhage', 'ke-fever-types'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-abg-acidbase',
    title: '动脉血气分析正常值与酸碱失衡速判',
    aliases: ['血气分析', 'ABG', 'pH', 'PaO2', 'PaCO2', '代谢性酸中毒', '呼吸性酸中毒'],
    subject: '基础知识',
    chapter: '基础医学 · 酸碱平衡',
    summary:
      '正常动脉血 pH 7.35～7.45，PaCO₂ 35～45 mmHg，HCO₃⁻ 22～27 mmol/L；看 pH 定酸碱，看 PaCO₂ 定呼吸，看 HCO₃⁻ 定代谢。',
    keyPoints: [
      '三大正常参考值：pH 7.35～7.45；PaCO₂ 35～45 mmHg；HCO₃⁻ 22～27 mmol/L（平均 24）。',
      '呼吸性看 PaCO₂：PaCO₂ ＞ 45 为呼酸（通气不足如 COPD），＜ 35 为呼碱（过度通气如癔症）。',
      '代谢性看 HCO₃⁻：HCO₃⁻ ＜ 22 为代酸（腹泻、DKA、肾衰），＞ 27 为代碱（剧烈呕吐、胃肠减压）。',
    ],
    mnemonic: '「pH 七三五到七四五，碳三五四五、碱二二二七；吐碱泻酸记牢靠，呼看碳、代看碱」',
    comparisons: [
      {
        versus: '剧烈呕吐 vs 严重腹泻酸碱失衡',
        distinction: '幽门梗阻/剧烈呕吐丢胃酸 → 代谢性碱中毒；严重腹泻/肠瘘丢碱性肠液 → 代谢性酸中毒。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》水电解质酸碱平衡'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-copd-o2', 'ke-dka', 'ke-hypokalemia'],
    createdAt: BASE_CREATED_AT,
  },
  {
    id: 'ke-gcs',
    title: '格拉斯哥昏迷评分（GCS）分值与判断',
    aliases: ['GCS', '格拉斯哥', '昏迷评分', '意识障碍', '睁眼', '语言', '运动'],
    subject: '相关专业知识',
    chapter: '神经系统 · 意识评估',
    summary:
      'GCS 总分 3～15 分（睁眼 4 + 语言 5 + 运动 6），≤ 8 分提示昏迷，评分越低意识障碍越重。',
    keyPoints: [
      '三项满分：睁眼反应 1～4 分、语言反应 1～5 分、运动反应 1～6 分，总分最低 3 分、最高 15 分。',
      '分级判读：15 分为意识清楚；13～14 分轻度；9～12 分中度；≤ 8 分为昏迷（重度意识障碍）。',
      '临床意义：动态连续评分比单次评分更重要，分值下降 ≥ 2 分警惕颅内血肿或脑疝进展。',
    ],
    mnemonic: '「睁四语五动六分，最低三分最高十五；八分以下判昏迷，越低越重盯瞳孔」',
    comparisons: [
      {
        versus: '浅昏迷 vs 深昏迷',
        distinction: '浅昏迷对强疼痛刺激有回避反应、角膜/瞳孔反射存在；深昏迷全身肌肉松弛、深浅反射全部消失。',
      },
    ],
    sourceRefs: ['人卫版《初级护师指导》神经系统评估'],
    verificationStatus: 'builtin',
    relatedEntryIds: ['ke-icp-herniation', 'ke-stroke-diff', 'ke-cpr'],
    createdAt: BASE_CREATED_AT,
  },
];
