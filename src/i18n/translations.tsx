import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type {
  Live2DPartMeta,
  ParamGroupId,
  ParamId,
  RenderOptions,
  TrackingMode,
} from '../types/live2d';

export type Locale = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko';

export interface LocaleMeta {
  id: Locale;
  nativeName: string;
  shortCode: string;
  htmlLang: string;
}

export const LOCALES: LocaleMeta[] = [
  { id: 'zh-CN', nativeName: '简体中文', shortCode: '简', htmlLang: 'zh-CN' },
  { id: 'zh-TW', nativeName: '繁體中文', shortCode: '繁', htmlLang: 'zh-TW' },
  { id: 'en', nativeName: 'English', shortCode: 'EN', htmlLang: 'en' },
  { id: 'ja', nativeName: '日本語', shortCode: '日', htmlLang: 'ja' },
  { id: 'ko', nativeName: '한국어', shortCode: '한', htmlLang: 'ko' },
];

const STORAGE_KEY = 'live2d-studio-locale';

export function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY) as Locale | null;
    if (saved && LOCALES.some((l) => l.id === saved)) return saved;
  } catch {
    // ignore storage errors
  }
  const nav = (navigator.language || 'zh-CN').toLowerCase();
  if (nav.startsWith('zh-tw') || nav.startsWith('zh-hk') || nav.startsWith('zh-hant')) return 'zh-TW';
  if (nav.startsWith('zh')) return 'zh-CN';
  if (nav.startsWith('ja')) return 'ja';
  if (nav.startsWith('ko')) return 'ko';
  return 'en';
}

export interface TranslationDict {
  // Modes
  trackingMode: string;
  modeCursor: string;
  modeCursorShort: string;
  modeSway: string;
  modeDemo: string;
  modeWebcam: string;
  modeManual: string;
  actions: string;
  // Top bar & tools
  wireframe: string;
  snapshot: string;
  toggleTheme: string;
  switchLanguage: string;
  bgStudio: string;
  bgDark: string;
  bgTransparent: string;
  bgChroma: string;
  switchBg: string;
  recenter: string;
  head9AxisLabel: string;
  head9AxisMode9: string;
  head9AxisMode3: string;
  head9AxisActiveHint: string;
  head9AxisFallbackHint: string;
  head9AxisOffHint: string;
  zoomIn: string;
  zoomOut: string;
  mobileToolbar: string;
  // Expressions & vowels
  expressions: string;
  expressionsTitle: string;
  vowels: string;
  vowelsAiueo: string;
  vowelRest: string;
  // Tracking
  tracking: string;
  liveTracking: string;
  cameraOff: string;
  cameraOffShort: string;
  startingCamera: string;
  startTracking: string;
  startFrontTracking: string;
  stopTracking: string;
  captured: string;
  waitingFace: string;
  privacy: string;
  privacyLandmarksOnly: string;
  calibrate: string;
  mirror: string;
  audioLipSync: string;
  sensitivity: string;
  landmarks: string;
  smoothing: string;
  headGain: string;
  exprGain: string;
  // iPhone VTS & OBS sync
  sourceWebcam: string;
  sourceIphoneVts: string;
  iphoneIpLabel: string;
  iphoneIpPlaceholder: string;
  iphoneConnecting: string;
  iphoneConnect: string;
  iphoneDisconnect: string;
  iphoneWaitingData: string;
  copyObsUrl: string;
  iphoneBridgeLocalOnly: string;
  toastIphoneNeedIp: string;
  toastIphoneInvalidIp: string;
  toastIphoneRequested: string;
  toastIphoneDisconnected: string;
  toastIphoneConnectFailed: string;
  toastObsUrlCopied: string;
  // Inspector tabs & labels
  controlPanel: string;
  closePanel: string;
  tabParams: string;
  tabParts: string;
  tabPhysics: string;
  doubleClickReset: string;
  sliderPhysicsTip: string;
  sliderResetTip: string;
  reset: string;
  exportJson: string;
  exportRigJson: string;
  layersCount: string;
  filterAll: string;
  filterFace: string;
  filterHair: string;
  filterBody: string;
  filterAccessory: string;
  // Physics
  physicsEngine: string;
  autoBreath: string;
  autoBlink: string;
  ledGlow: string;
  hairStiffness: string;
  hairDamping: string;
  eyeJelly: string;
  clothIntensity: string;
  earBounce: string;
  bustIntensity: string;
  bustSoftness: string;
  breathSpeed: string;
  blinkInterval: string;
  maskBadge: string;
  // Loading / errors / toasts
  loadingModel: string;
  loadFailed: string;
  cameraUnsupported: string;
  toastTrackingOn: string;
  toastCameraFailed: string;
  toastTrackingOff: string;
  toastCalibrated: string;
  toastAudioOn: string;
  toastAudioOff: string;
  toastMicDenied: string;
  toastParamsReset: string;
  toastSnapshotSaved: string;
  toastExported: string;
  toastViewReset: string;
  // First-visit brand guide
  guideTitle: string;
  guideDesc: string;
  guideCta: string;
  guideDismiss: string;
  xPostLabel: string;
  xPostTooltip: string;
  biliLabel: string;
  biliTooltip: string;
  githubTooltip: string;
  previewLayer: string;
  previewBackdrop: string;
  downloadPng: string;
  fitView: string;
  // Multi-character switcher
  switchCharacter: string;
  characterRoster: string;
  characterActive: string;
  characterSwitched: string;
  characterNoLedHint: string;
  // Command palette
  commandPalette: string;
  commandSearchPlaceholder: string;
  commandEmpty: string;
  commandHint: string;
  commandGroupActions: string;
  commandGroupCharacters: string;
  commandGroupExpressions: string;
  commandGroupModes: string;
  // Undo / Redo
  undo: string;
  redo: string;
  toastUndone: string;
  toastRedone: string;
  nothingToUndo: string;
  nothingToRedo: string;
  // Contextual hints
  contextHintTitle: string;
  contextHintCursor: string;
  contextHintManual: string;
  contextHintDemo: string;
  contextHintWebcam: string;
  contextHintCharacter: string;
  // Desktop Pet mode
  petMode: string;
  petRunning: string;
  petStageTitle: string;
  petStageDesc: string;
  petRecall: string;
  petShow: string;
  petHide: string;
  petLock: string;
  petUnlock: string;
  petResetSize: string;
  petSwitchChar: string;
  petResizeHint: string;
  petTrackingActive: string;
  petLockedBadge: string;
  petHiddenBadge: string;
  toastPetOpened: string;
  toastPetClosed: string;
  toastPetFailed: string;
  toastPetElectronMissing: string;
  // Param groups
  paramGroups: Record<ParamGroupId, string>;
  // Expressions
  exprNames: Record<string, string>;
  // Params
  paramLabels: Record<ParamId, string>;
}

const ZH_CN: TranslationDict = {
  trackingMode: '追踪模式',
  modeCursor: '光标跟随',
  modeCursorShort: '跟随',
  modeSway: '左右摆步',
  modeDemo: '演示',
  modeWebcam: '面捕',
  modeManual: '手动',
  actions: '动作',
  wireframe: '线框',
  snapshot: '快照',
  toggleTheme: '切换明暗主题',
  switchLanguage: '切换语言',
  bgStudio: '网格',
  bgDark: '暗夜',
  bgTransparent: '透明',
  bgChroma: '绿幕',
  switchBg: '切换背景',
  recenter: '居中',
  head9AxisLabel: '头部九轴',
  head9AxisMode9: '九轴',
  head9AxisMode3: '三轴',
  head9AxisActiveHint: '当前模型已启用九轴头部变形（点击切换三轴对比）',
  head9AxisFallbackHint: '当前模型未配置九轴数据，已自动回退三轴头部',
  head9AxisOffHint: '已切换至标准三轴头部（点击启用九轴）',
  zoomIn: '放大画布',
  zoomOut: '缩小画布',
  mobileToolbar: '移动端工具栏',
  expressions: '表情',
  expressionsTitle: '表情与口型',
  vowels: '口型',
  vowelsAiueo: '口型 (AIUEO)',
  vowelRest: '闭',
  tracking: '面捕',
  liveTracking: '实时面捕',
  cameraOff: '未开启摄像头',
  cameraOffShort: '未开启',
  startingCamera: '正在启动...',
  startTracking: '开启面捕',
  startFrontTracking: '开启前置面捕',
  stopTracking: '停止面捕',
  captured: '已捕捉',
  waitingFace: '等待人脸',
  privacy: '隐私',
  privacyLandmarksOnly: '仅捕捉点',
  calibrate: '校准',
  mirror: '镜像',
  audioLipSync: '音捕',
  sensitivity: '灵敏度',
  landmarks: '点云',
  smoothing: '平滑度',
  headGain: '头部增益',
  exprGain: '表情增益',
  sourceWebcam: '摄像头',
  sourceIphoneVts: 'iPhone VTS',
  iphoneIpLabel: 'iPhone 局域网 IP',
  iphoneIpPlaceholder: '例如 192.168.1.105',
  iphoneConnecting: '正在连接...',
  iphoneConnect: '连接 iPhone 面捕',
  iphoneDisconnect: '断开 iPhone',
  iphoneWaitingData: '等待 iPhone 数据 (点此断开)',
  copyObsUrl: '复制 OBS 透明源链接',
  iphoneBridgeLocalOnly: 'iPhone UDP 桥接需在本地运行 npm run dev / preview 使用',
  toastIphoneNeedIp: '请先输入 iPhone 局域网 IP',
  toastIphoneInvalidIp: '请输入有效的 IPv4 地址（例如 192.168.1.105）',
  toastIphoneRequested: '已请求 iPhone 面捕，请保持 VTube Studio 在前台',
  toastIphoneDisconnected: '已断开 iPhone 面捕',
  toastIphoneConnectFailed: '连接 iPhone 失败',
  toastObsUrlCopied: '已复制 OBS 透明源链接',
  controlPanel: '控制面板',
  closePanel: '收起面板',
  tabParams: '参数',
  tabParts: '图层',
  tabPhysics: '物理',
  doubleClickReset: '双击滑块重置单项',
  sliderPhysicsTip: '物理引擎实时解算输出',
  sliderResetTip: '双击重置为默认值',
  reset: '重置',
  exportJson: '导出',
  exportRigJson: '导出 rig.json',
  layersCount: '图层',
  filterAll: '全部',
  filterFace: '面部',
  filterHair: '头发',
  filterBody: '身体',
  filterAccessory: '配饰',
  physicsEngine: '物理引擎',
  autoBreath: '自然呼吸',
  autoBlink: '自动眨眼',
  ledGlow: '霓虹脉动',
  hairStiffness: '发丝弹性',
  hairDamping: '阻尼系数',
  eyeJelly: '果冻眼',
  clothIntensity: '布料裙摆',
  earBounce: '头饰弹性',
  bustIntensity: '乳摇强度',
  bustSoftness: '乳摇柔软度',
  breathSpeed: '呼吸速率',
  blinkInterval: '眨眼间隔',
  maskBadge: '蒙版',
  loadingModel: '正在加载模型...',
  loadFailed: '模型加载失败',
  cameraUnsupported: '当前浏览器环境不支持摄像头访问（需要 HTTPS 或 localhost）',
  toastTrackingOn: '面捕已开启',
  toastCameraFailed: '摄像头启动失败',
  toastTrackingOff: '已关闭面捕',
  toastCalibrated: '已校准',
  toastAudioOn: '音频口型已开启',
  toastAudioOff: '已关闭音频口型',
  toastMicDenied: '无法访问麦克风',
  toastParamsReset: '参数已重置',
  toastSnapshotSaved: '快照已保存',
  toastExported: '已导出 rig.json',
  toastViewReset: '视角已居中',
  guideTitle: '探索 LangCore 语核',
  guideDesc: '了解语核酱背后的 AI 生态与产品',
  guideCta: '去看看',
  guideDismiss: '关闭引导',
  xPostLabel: '推文',
  xPostTooltip: '前往 X (Twitter) 查看讨论',
  biliLabel: 'B站',
  biliTooltip: '前往 Bilibili 观看演示视频',
  githubTooltip: '查看 GitHub 开源仓库',
  previewLayer: '放大预览图层',
  previewBackdrop: '切换底色',
  downloadPng: '下载 PNG',
  fitView: '适配',
  switchCharacter: '切换角色',
  characterRoster: '角色列表',
  characterActive: '当前',
  characterSwitched: '已切换至',
  characterNoLedHint: '该角色无霓虹灯效部件',
  commandPalette: '命令面板',
  commandSearchPlaceholder: '搜索操作、表情、角色或参数…',
  commandEmpty: '未找到匹配的命令',
  commandHint: '按 ⌘K / Ctrl+K 打开命令面板',
  commandGroupActions: '快捷操作',
  commandGroupCharacters: '角色切换',
  commandGroupExpressions: '表情预设',
  commandGroupModes: '追踪模式',
  undo: '撤销',
  redo: '重做',
  toastUndone: '已撤销',
  toastRedone: '已重做',
  nothingToUndo: '暂无可撤销操作',
  nothingToRedo: '暂无可重做操作',
  contextHintTitle: '提示',
  contextHintCursor: '移动光标引导视线与头部，拖拽画布平移、滚轮缩放',
  contextHintManual: '在右侧面板精调参数，双击滑块即可快速重置',
  contextHintDemo: '正在自动演示呼吸、视线游移与微表情',
  contextHintWebcam: '纯本地面捕与音捕，视频流仅在浏览器内处理',
  contextHintCharacter: '支持实时热切换角色并自动匹配专属物理效果',
  petMode: '桌宠',
  petRunning: '桌宠运行中',
  petStageTitle: '桌宠正在桌面运行',
  petStageDesc: '左侧面捕、表情、语音和右侧参数面板仍可实时遥控桌宠，主画布已暂停以节省显卡占用。',
  petRecall: '召回主舞台',
  petShow: '显示桌宠',
  petHide: '隐藏桌宠',
  petLock: '锁定鼠标穿透',
  petUnlock: '解锁穿透',
  petResetSize: '重置位置与大小',
  petSwitchChar: '切换角色',
  petResizeHint: '拖动等比调整大小（也可滚轮缩放）',
  petTrackingActive: '桌宠端面捕中',
  petLockedBadge: '已锁定穿透',
  petHiddenBadge: '已隐藏',
  toastPetOpened: '桌宠已弹出到桌面',
  toastPetClosed: '桌宠已召回主舞台',
  toastPetFailed: '桌宠启动失败',
  toastPetElectronMissing: '未检测到本地 Electron 运行时，请先执行 npm install',
  paramGroups: {
    head: '头部',
    eyes: '眼部',
    mouth: '口部',
    brows: '眉毛',
    body: '身体',
    physics: '物理输出',
  },
  exprNames: {
    default: '默认',
    happy: '开心',
    focused: '专注',
    amused: '俏皮眨眼',
    sleepy: '困倦',
    shy: '鼓腮害羞',
    surprised: '星芒惊喜',
    smug: '得意坏笑',
  },
  paramLabels: {
    ParamAngleX: '左右转 (X)',
    ParamAngleY: '上下抬 (Y)',
    ParamAngleZ: '倾斜 (Z)',
    ParamEyeLOpen: '左眼开合',
    ParamEyeROpen: '右眼开合',
    ParamEyeLSmile: '左眼微笑',
    ParamEyeRSmile: '右眼微笑',
    ParamEyeBallX: '视线水平',
    ParamEyeBallY: '视线垂直',
    ParamEyeStarry: '星星眼',
    ParamBrowLY: '左眉上下',
    ParamBrowRY: '右眉上下',
    ParamBrowLAngle: '左眉角度',
    ParamBrowRAngle: '右眉角度',
    ParamBrowLForm: '左眉弯曲',
    ParamBrowRForm: '右眉弯曲',
    ParamMouthOpenY: '张口幅度',
    ParamMouthForm: '微笑 / 嘟嘴',
    ParamMouthFunnel: '圆唇 (O)',
    ParamMouthPucker: '撅嘴 (U)',
    ParamMouthX: '嘴角歪斜',
    ParamCheek: '脸颊泛红',
    ParamCheekPuff: '脸颊鼓腮',
    ParamBodyAngleX: '身体左右',
    ParamBodyAngleY: '身体前后',
    ParamBodyAngleZ: '身体侧倾',
    ParamBreath: '呼吸起伏',
    ParamArmL: '左臂摆动',
    ParamArmR: '右臂摆动',
    ParamLegSpread: '双腿开合',
    ParamLegStep: '双腿摆步',
    ParamHairFront: '刘海摆动',
    ParamHairSide1: '侧发中段',
    ParamHairSide2: '侧发尾段',
    ParamHairBack1: '后发中段',
    ParamHairBack2: '后发尾段',
    ParamHairBackWingR1: '右外卷中段',
    ParamHairBackWingR2: '右外卷尾段',
    ParamHairBackWingL1: '左外卷中段',
    ParamHairBackWingL2: '左外卷尾段',
    ParamAhoge: '呆毛弹性',
    ParamCatEarBounce: '头饰弹跳',
    ParamCatEarGlow: '高光脉冲',
    ParamEyeJellyX: '果冻眼 X',
    ParamEyeJellyY: '果冻眼 Y',
    ParamLashWiggle: '睫毛微颤',
    ParamSkirtSway: '裙摆中段',
    ParamSkirtSway2: '裙摆下缘',
    ParamPetticoatSway: '白衬裙中段',
    ParamPetticoatSway2: '白衬裙荷叶摆',
    ParamRibbonSway: '飘带物理',
    ParamTailSway: '鲸鱼尾摆',
    ParamBustX: '胸部左右摇',
    ParamBustY: '胸部上下摇',
    ParamCharmSkirtSway: '裙星挂饰',
    ParamCharmRibbonSway: '飘带星饰',
    ParamCharmLegSway: '腿环星饰',
    ParamEarringSwayR: '右耳坠物理',
    ParamEarringSwayL: '左耳坠物理',
  },
};

const ZH_TW: TranslationDict = {
  trackingMode: '追蹤模式',
  modeCursor: '游標跟隨',
  modeCursorShort: '跟隨',
  modeSway: '左右擺步',
  modeDemo: '展示',
  modeWebcam: '面捕',
  modeManual: '手動',
  actions: '動作',
  wireframe: '線框',
  snapshot: '快照',
  toggleTheme: '切換明暗主題',
  switchLanguage: '切換語言',
  bgStudio: '網格',
  bgDark: '暗夜',
  bgTransparent: '透明',
  bgChroma: '綠幕',
  switchBg: '切換背景',
  recenter: '置中',
  head9AxisLabel: '頭部九軸',
  head9AxisMode9: '九軸',
  head9AxisMode3: '三軸',
  head9AxisActiveHint: '目前模型已啟用九軸頭部變形',
  head9AxisFallbackHint: '目前模型未配置九軸資料，已自動回退三軸頭部',
  head9AxisOffHint: '已切換至標準三軸頭部',
  zoomIn: '放大畫布',
  zoomOut: '縮小畫布',
  mobileToolbar: '行動版工具列',
  expressions: '表情',
  expressionsTitle: '表情與口型',
  vowels: '口型',
  vowelsAiueo: '口型 (AIUEO)',
  vowelRest: '閉',
  tracking: '面捕',
  liveTracking: '即時面捕',
  cameraOff: '未開啟攝影機',
  cameraOffShort: '未開啟',
  startingCamera: '啟動中...',
  startTracking: '開啟面捕',
  startFrontTracking: '開啟前置面捕',
  stopTracking: '停止面捕',
  captured: '已捕捉',
  waitingFace: '等待人臉',
  privacy: '隱私',
  privacyLandmarksOnly: '僅捕捉點',
  calibrate: '校準',
  mirror: '鏡像',
  audioLipSync: '音捕',
  sensitivity: '靈敏度',
  landmarks: '點雲',
  smoothing: '平滑度',
  headGain: '頭部增益',
  exprGain: '表情增益',
  sourceWebcam: '攝影機',
  sourceIphoneVts: 'iPhone VTS',
  iphoneIpLabel: 'iPhone 區域網路 IP',
  iphoneIpPlaceholder: '例如 192.168.1.105',
  iphoneConnecting: '連線中...',
  iphoneConnect: '連線 iPhone 面捕',
  iphoneDisconnect: '中斷 iPhone',
  iphoneWaitingData: '等待 iPhone 資料 (點此中斷)',
  copyObsUrl: '複製 OBS 透明來源連結',
  iphoneBridgeLocalOnly: 'iPhone UDP 橋接需在本地執行 npm run dev / preview 使用',
  toastIphoneNeedIp: '請先輸入 iPhone 區域網路 IP',
  toastIphoneInvalidIp: '請輸入有效的 IPv4 位址（例如 192.168.1.105）',
  toastIphoneRequested: '已請求 iPhone 面捕，請保持 VTube Studio 在前景',
  toastIphoneDisconnected: '已中斷 iPhone 面捕',
  toastIphoneConnectFailed: '連線 iPhone 失敗',
  toastObsUrlCopied: '已複製 OBS 透明來源連結',
  controlPanel: '控制面板',
  closePanel: '收合面板',
  tabParams: '參數',
  tabParts: '圖層',
  tabPhysics: '物理',
  doubleClickReset: '連點滑桿重設單項',
  sliderPhysicsTip: '物理引擎即時輸出',
  sliderResetTip: '按兩下重設為預設值',
  reset: '重設',
  exportJson: '匯出',
  exportRigJson: '匯出 rig.json',
  layersCount: '圖層',
  filterAll: '全部',
  filterFace: '臉部',
  filterHair: '頭髮',
  filterBody: '身體',
  filterAccessory: '配飾',
  physicsEngine: '物理引擎',
  autoBreath: '自然呼吸',
  autoBlink: '自動眨眼',
  ledGlow: '霓虹脈動',
  hairStiffness: '髮絲彈性',
  hairDamping: '阻尼係數',
  eyeJelly: '果凍眼',
  clothIntensity: '布料裙襬',
  earBounce: '頭飾彈性',
  bustIntensity: '乳搖強度',
  bustSoftness: '乳搖柔軟度',
  breathSpeed: '呼吸速率',
  blinkInterval: '眨眼間隔',
  maskBadge: '遮罩',
  loadingModel: '正在載入模型...',
  loadFailed: '模型載入失敗',
  cameraUnsupported: '目前的瀏覽器環境不支援存取攝影機（需要 HTTPS 或 localhost）',
  toastTrackingOn: '面捕已開啟',
  toastCameraFailed: '攝影機啟動失敗',
  toastTrackingOff: '已關閉面捕',
  toastCalibrated: '已校準',
  toastAudioOn: '音訊口型已開啟',
  toastAudioOff: '已關閉音訊口型',
  toastMicDenied: '無法存取麥克風',
  toastParamsReset: '參數已重設',
  toastSnapshotSaved: '快照已儲存',
  toastExported: '已匯出 rig.json',
  toastViewReset: '視角已置中',
  guideTitle: '探索 LangCore 語核',
  guideDesc: '了解語核醬背後的 AI 生態與產品',
  guideCta: '去看看',
  guideDismiss: '關閉引導',
  xPostLabel: '貼文',
  xPostTooltip: '前往 X (Twitter) 查看討論',
  biliLabel: 'B站',
  biliTooltip: '前往 Bilibili 觀看演示影片',
  githubTooltip: '查看 GitHub 開源倉庫',
  previewLayer: '放大預覽圖層',
  previewBackdrop: '切換底色',
  downloadPng: '下載 PNG',
  fitView: '適配',
  switchCharacter: '切換角色',
  characterRoster: '角色列表',
  characterActive: '目前',
  characterSwitched: '已切換至',
  characterNoLedHint: '此角色無霓虹燈效部件',
  commandPalette: '命令面板',
  commandSearchPlaceholder: '搜尋操作、表情、角色或參數…',
  commandEmpty: '找不到相符的命令',
  commandHint: '按 ⌘K / Ctrl+K 開啟命令面板',
  commandGroupActions: '快捷操作',
  commandGroupCharacters: '角色切換',
  commandGroupExpressions: '表情預設',
  commandGroupModes: '追蹤模式',
  undo: '復原',
  redo: '重做',
  toastUndone: '已復原',
  toastRedone: '已重做',
  nothingToUndo: '暫無可復原操作',
  nothingToRedo: '暫無可重做操作',
  contextHintTitle: '提示',
  contextHintCursor: '移動游標引導視線與頭部，拖曳畫布平移、滾輪縮放',
  contextHintManual: '在右側面板微調參數，連點滑桿即可快速重設',
  contextHintDemo: '正在自動展示呼吸、視線游移與微表情',
  contextHintWebcam: '純本機面捕與音捕，視訊串流僅在瀏覽器內處理',
  contextHintCharacter: '支援即時熱切換角色並自動匹配專屬物理效果',
  petMode: '桌寵',
  petRunning: '桌寵執行中',
  petStageTitle: '桌寵正在桌面執行',
  petStageDesc: '左側表情、面捕、語音與右側參數面板仍可即時遙控桌寵，主畫布已暫停以節省顯示卡資源。',
  petRecall: '召回主舞台',
  petShow: '顯示桌寵',
  petHide: '隱藏桌寵',
  petLock: '鎖定滑鼠穿透',
  petUnlock: '解鎖穿透',
  petResetSize: '重設位置與大小',
  petSwitchChar: '切換角色',
  petResizeHint: '拖曳等比縮放（亦支援滾輪縮放）',
  petTrackingActive: '桌寵端面捕中',
  petLockedBadge: '已鎖定穿透',
  petHiddenBadge: '已隱藏',
  toastPetOpened: '桌寵已彈出至桌面',
  toastPetClosed: '桌寵已召回主舞台',
  toastPetFailed: '桌寵啟動失敗',
  toastPetElectronMissing: '未偵測到本機 Electron 執行環境，請先執行 npm install',
  paramGroups: {
    head: '頭部',
    eyes: '眼部',
    mouth: '口部',
    brows: '眉毛',
    body: '身體',
    physics: '物理輸出',
  },
  exprNames: {
    default: '預設',
    happy: '開心',
    focused: '專注',
    amused: '俏皮眨眼',
    sleepy: '睏倦',
    shy: '鼓腮害羞',
    surprised: '星芒驚喜',
    smug: '得意壞笑',
  },
  paramLabels: {
    ParamAngleX: '左右轉 (X)',
    ParamAngleY: '上下抬 (Y)',
    ParamAngleZ: '傾斜 (Z)',
    ParamEyeLOpen: '左眼開合',
    ParamEyeROpen: '右眼開合',
    ParamEyeLSmile: '左眼微笑',
    ParamEyeRSmile: '右眼微笑',
    ParamEyeBallX: '視線水平',
    ParamEyeBallY: '視線垂直',
    ParamEyeStarry: '星星眼',
    ParamBrowLY: '左眉上下',
    ParamBrowRY: '右眉上下',
    ParamBrowLAngle: '左眉角度',
    ParamBrowRAngle: '右眉角度',
    ParamBrowLForm: '左眉彎曲',
    ParamBrowRForm: '右眉彎曲',
    ParamMouthOpenY: '張口幅度',
    ParamMouthForm: '微笑 / 嘟嘴',
    ParamMouthFunnel: '圓唇 (O)',
    ParamMouthPucker: '撅嘴 (U)',
    ParamMouthX: '嘴角歪斜',
    ParamCheek: '臉頰泛紅',
    ParamCheekPuff: '臉頰鼓腮',
    ParamBodyAngleX: '身體左右',
    ParamBodyAngleY: '身體前後',
    ParamBodyAngleZ: '身體側傾',
    ParamBreath: '呼吸起伏',
    ParamArmL: '左臂擺動',
    ParamArmR: '右臂擺動',
    ParamLegSpread: '雙腿開合',
    ParamLegStep: '雙腿擺步',
    ParamHairFront: '瀏海擺動',
    ParamHairSide1: '側髮中段',
    ParamHairSide2: '側髮尾段',
    ParamHairBack1: '後髮中段',
    ParamHairBack2: '後髮尾段',
    ParamHairBackWingR1: '右外捲中段',
    ParamHairBackWingR2: '右外捲尾段',
    ParamHairBackWingL1: '左外捲中段',
    ParamHairBackWingL2: '左外捲尾段',
    ParamAhoge: '呆毛彈性',
    ParamCatEarBounce: '頭飾彈跳',
    ParamCatEarGlow: '高光脈衝',
    ParamEyeJellyX: '果凍眼 X',
    ParamEyeJellyY: '果凍眼 Y',
    ParamLashWiggle: '睫毛微顫',
    ParamSkirtSway: '裙襬中段',
    ParamSkirtSway2: '裙襬下緣',
    ParamPetticoatSway: '白襯裙中段',
    ParamPetticoatSway2: '白襯裙荷葉襬',
    ParamRibbonSway: '飄帶物理',
    ParamTailSway: '鯨魚尾擺',
    ParamBustX: '胸部左右搖',
    ParamBustY: '胸部上下搖',
    ParamCharmSkirtSway: '裙星掛飾',
    ParamCharmRibbonSway: '飄帶星飾',
    ParamCharmLegSway: '腿環星飾',
    ParamEarringSwayR: '右耳墜物理',
    ParamEarringSwayL: '左耳墜物理',
  },
};

const EN: TranslationDict = {
  trackingMode: 'Tracking mode',
  modeCursor: 'Follow',
  modeCursorShort: 'Follow',
  modeSway: 'Side Sway',
  modeDemo: 'Demo',
  modeWebcam: 'Track',
  modeManual: 'Manual',
  actions: 'Actions',
  wireframe: 'Mesh',
  snapshot: 'Snap',
  toggleTheme: 'Toggle theme',
  switchLanguage: 'Language',
  bgStudio: 'Grid',
  bgDark: 'Dark',
  bgTransparent: 'Alpha',
  bgChroma: 'Green',
  switchBg: 'Background',
  recenter: 'Reset',
  head9AxisLabel: '9-Axis Head',
  head9AxisMode9: '9-Axis',
  head9AxisMode3: '3-Axis',
  head9AxisActiveHint: '9-axis head deformation active',
  head9AxisFallbackHint: 'Model lacks 9-axis head data; using 3-axis fallback',
  head9AxisOffHint: 'Using standard 3-axis head',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  mobileToolbar: 'Mobile toolbar',
  expressions: 'Expressions',
  expressionsTitle: 'Expressions & Lips',
  vowels: 'Vowels',
  vowelsAiueo: 'Vowels (AIUEO)',
  vowelRest: 'Rest',
  tracking: 'Face Track',
  liveTracking: 'Live Tracking',
  cameraOff: 'Camera off',
  cameraOffShort: 'Off',
  startingCamera: 'Starting...',
  startTracking: 'Start Tracking',
  startFrontTracking: 'Start Front Camera',
  stopTracking: 'Stop Tracking',
  captured: 'Locked',
  waitingFace: 'No Face',
  privacy: 'Privacy',
  privacyLandmarksOnly: 'Mesh Only',
  calibrate: 'Zero',
  mirror: 'Mirror',
  audioLipSync: 'Audio',
  sensitivity: 'Sensitivity',
  landmarks: 'Points',
  smoothing: 'Smoothing',
  headGain: 'Head Gain',
  exprGain: 'Expr Gain',
  sourceWebcam: 'Webcam',
  sourceIphoneVts: 'iPhone VTS',
  iphoneIpLabel: 'iPhone LAN IP',
  iphoneIpPlaceholder: 'e.g. 192.168.1.105',
  iphoneConnecting: 'Connecting...',
  iphoneConnect: 'Connect iPhone',
  iphoneDisconnect: 'Disconnect',
  iphoneWaitingData: 'Waiting for iPhone (Stop)',
  copyObsUrl: 'Copy OBS Transparent URL',
  iphoneBridgeLocalOnly: 'iPhone UDP bridge requires running locally via npm run dev / preview',
  toastIphoneNeedIp: 'Enter your iPhone LAN IP first',
  toastIphoneInvalidIp: 'Enter a valid IPv4 address (e.g. 192.168.1.105)',
  toastIphoneRequested: 'Requested iPhone stream — keep VTube Studio open',
  toastIphoneDisconnected: 'iPhone disconnected',
  toastIphoneConnectFailed: 'Failed to connect to iPhone',
  toastObsUrlCopied: 'OBS transparent URL copied',
  controlPanel: 'Control panel',
  closePanel: 'Close panel',
  tabParams: 'Params',
  tabParts: 'Layers',
  tabPhysics: 'Physics',
  doubleClickReset: 'Double-click slider to reset',
  sliderPhysicsTip: 'Live physics engine output',
  sliderResetTip: 'Double-click to reset to default',
  reset: 'Reset',
  exportJson: 'Export',
  exportRigJson: 'Export rig.json',
  layersCount: 'Layers',
  filterAll: 'All',
  filterFace: 'Face',
  filterHair: 'Hair',
  filterBody: 'Body',
  filterAccessory: 'Acc',
  physicsEngine: 'Physics',
  autoBreath: 'Breathing',
  autoBlink: 'Auto Blink',
  ledGlow: 'Glow Pulse',
  hairStiffness: 'Hair Spring',
  hairDamping: 'Damping',
  eyeJelly: 'Eye Jelly',
  clothIntensity: 'Cloth Sway',
  earBounce: 'Acc Bounce',
  bustIntensity: 'Bust Physics',
  bustSoftness: 'Bust Softness',
  breathSpeed: 'Breath Rate',
  blinkInterval: 'Blink Interval',
  maskBadge: 'Mask',
  loadingModel: 'Loading model...',
  loadFailed: 'Failed to load model',
  cameraUnsupported: 'Camera access is unavailable in this browser context. Use HTTPS or localhost.',
  toastTrackingOn: 'Face tracking active',
  toastCameraFailed: 'Camera failed to start',
  toastTrackingOff: 'Tracking stopped',
  toastCalibrated: 'Calibrated',
  toastAudioOn: 'Audio lip-sync on',
  toastAudioOff: 'Audio lip-sync off',
  toastMicDenied: 'Microphone unavailable',
  toastParamsReset: 'Parameters reset',
  toastSnapshotSaved: 'Snapshot saved',
  toastExported: 'Exported rig.json',
  toastViewReset: 'View recentered',
  guideTitle: 'Discover LangCore',
  guideDesc: 'Explore the AI ecosystem behind her',
  guideCta: 'Visit',
  guideDismiss: 'Dismiss',
  xPostLabel: 'X Post',
  xPostTooltip: 'View post on X (Twitter)',
  biliLabel: 'Bili',
  biliTooltip: 'Watch the demo on Bilibili',
  githubTooltip: 'View GitHub Repository',
  previewLayer: 'Inspect Layer',
  previewBackdrop: 'Backdrop',
  downloadPng: 'Download PNG',
  fitView: 'Fit',
  switchCharacter: 'Switch Character',
  characterRoster: 'Characters',
  characterActive: 'Active',
  characterSwitched: 'Switched to',
  characterNoLedHint: 'This character has no LED accessory',
  commandPalette: 'Command Palette',
  commandSearchPlaceholder: 'Search actions, expressions, characters, or params…',
  commandEmpty: 'No matching commands found',
  commandHint: 'Press ⌘K / Ctrl+K for Command Palette',
  commandGroupActions: 'Actions',
  commandGroupCharacters: 'Characters',
  commandGroupExpressions: 'Expressions',
  commandGroupModes: 'Tracking Modes',
  undo: 'Undo',
  redo: 'Redo',
  toastUndone: 'Undone',
  toastRedone: 'Redone',
  nothingToUndo: 'Nothing to undo',
  nothingToRedo: 'Nothing to redo',
  contextHintTitle: 'Studio Tip',
  contextHintCursor: 'Move cursor to guide gaze & head; drag canvas to pan, scroll to zoom',
  contextHintManual: 'Fine-tune sliders on the right; double-click any slider to reset',
  contextHintDemo: 'Auto-playing idle breathing, gaze drift & subtle expressions',
  contextHintWebcam: 'Local face & audio tracking — video never leaves your browser',
  contextHintCharacter: 'Hot-swap characters with tailored physics rigs',
  petMode: 'Desktop Pet',
  petRunning: 'Pet Active',
  petStageTitle: 'Desktop Pet Is Running',
  petStageDesc: 'Studio rendering is paused to save GPU. Expressions, tracking, speech, and sliders still control the floating pet live.',
  petRecall: 'Recall to Studio',
  petShow: 'Show Pet',
  petHide: 'Hide Pet',
  petLock: 'Lock Click-Through',
  petUnlock: 'Unlock Passthrough',
  petResetSize: 'Reset Size & Position',
  petSwitchChar: 'Switch Character',
  petResizeHint: 'Drag to resize proportionally (or scroll wheel)',
  petTrackingActive: 'Pet Face Tracking Active',
  petLockedBadge: 'Click-Through Locked',
  petHiddenBadge: 'Hidden',
  toastPetOpened: 'Desktop Pet launched',
  toastPetClosed: 'Desktop Pet recalled to Studio',
  toastPetFailed: 'Failed to launch Desktop Pet',
  toastPetElectronMissing: 'Local Electron runtime not found. Please run npm install.',
  paramGroups: {
    head: 'Head',
    eyes: 'Eyes',
    mouth: 'Mouth',
    brows: 'Brows',
    body: 'Body',
    physics: 'Physics Output',
  },
  exprNames: {
    default: 'Neutral',
    happy: 'Happy',
    focused: 'Focused',
    amused: 'Wink',
    sleepy: 'Sleepy',
    shy: 'Shy Pout',
    surprised: 'Starry',
    smug: 'Smug',
  },
  paramLabels: {
    ParamAngleX: 'Head Yaw (X)',
    ParamAngleY: 'Head Pitch (Y)',
    ParamAngleZ: 'Head Roll (Z)',
    ParamEyeLOpen: 'Left Eye Open',
    ParamEyeROpen: 'Right Eye Open',
    ParamEyeLSmile: 'Left Eye Smile',
    ParamEyeRSmile: 'Right Eye Smile',
    ParamEyeBallX: 'Gaze X',
    ParamEyeBallY: 'Gaze Y',
    ParamEyeStarry: 'Starry Eyes',
    ParamBrowLY: 'Left Brow Y',
    ParamBrowRY: 'Right Brow Y',
    ParamBrowLAngle: 'Left Brow Angle',
    ParamBrowRAngle: 'Right Brow Angle',
    ParamBrowLForm: 'Left Brow Form',
    ParamBrowRForm: 'Right Brow Form',
    ParamMouthOpenY: 'Mouth Open',
    ParamMouthForm: 'Smile / Pout',
    ParamMouthFunnel: 'Funnel (O)',
    ParamMouthPucker: 'Pucker (U)',
    ParamMouthX: 'Mouth Shift X',
    ParamCheek: 'Cheek Blush',
    ParamCheekPuff: 'Cheek Puff',
    ParamBodyAngleX: 'Body Yaw',
    ParamBodyAngleY: 'Body Pitch',
    ParamBodyAngleZ: 'Body Roll',
    ParamBreath: 'Breathing',
    ParamArmL: 'Left Arm',
    ParamArmR: 'Right Arm',
    ParamLegSpread: 'Leg Spread',
    ParamLegStep: 'Leg Sway Step',
    ParamHairFront: 'Bangs Sway',
    ParamHairSide1: 'Side Hair Mid',
    ParamHairSide2: 'Side Hair Tip',
    ParamHairBack1: 'Back Hair Mid',
    ParamHairBack2: 'Back Hair Tip',
    ParamHairBackWingR1: 'Back Wing R Mid',
    ParamHairBackWingR2: 'Back Wing R Tip',
    ParamHairBackWingL1: 'Back Wing L Mid',
    ParamHairBackWingL2: 'Back Wing L Tip',
    ParamAhoge: 'Ahoge Bounce',
    ParamCatEarBounce: 'Acc Bounce',
    ParamCatEarGlow: 'Glow Pulse',
    ParamEyeJellyX: 'Eye Jelly X',
    ParamEyeJellyY: 'Eye Jelly Y',
    ParamLashWiggle: 'Lash Wiggle',
    ParamSkirtSway: 'Skirt Mid',
    ParamSkirtSway2: 'Skirt Hem',
    ParamPetticoatSway: 'Petticoat Mid',
    ParamPetticoatSway2: 'Petticoat Hem',
    ParamRibbonSway: 'Ribbon Sway',
    ParamTailSway: 'Whale Tail',
    ParamBustX: 'Bust Sway',
    ParamBustY: 'Bust Bounce',
    ParamCharmSkirtSway: 'Skirt Star Charm',
    ParamCharmRibbonSway: 'Ribbon Star Charm',
    ParamCharmLegSway: 'Leg Star Charm',
    ParamEarringSwayR: 'Right Earring',
    ParamEarringSwayL: 'Left Earring',
  },
};

const JA: TranslationDict = {
  trackingMode: 'トラッキングモード',
  modeCursor: 'カーソル追従',
  modeCursorShort: '追従',
  modeSway: '左右ステップ',
  modeDemo: 'デモ',
  modeWebcam: 'トラッキング',
  modeManual: '手動',
  actions: 'アクション',
  wireframe: 'メッシュ',
  snapshot: '撮影',
  toggleTheme: 'テーマ切替',
  switchLanguage: '言語切替',
  bgStudio: 'グリッド',
  bgDark: 'ダーク',
  bgTransparent: '透過',
  bgChroma: 'クロマ',
  switchBg: '背景切替',
  recenter: '中央',
  head9AxisLabel: '頭部9軸',
  head9AxisMode9: '9軸',
  head9AxisMode3: '3軸',
  head9AxisActiveHint: 'このモデルで9軸頭部が有効です',
  head9AxisFallbackHint: '9軸データ未対応のため3軸へ自動フォールバック中',
  head9AxisOffHint: '標準の3軸頭部を使用中',
  zoomIn: '拡大',
  zoomOut: '縮小',
  mobileToolbar: 'モバイルツールバー',
  expressions: '表情',
  expressionsTitle: '表情・口形',
  vowels: '口形',
  vowelsAiueo: '母音 (AIUEO)',
  vowelRest: '閉',
  tracking: '顔認識',
  liveTracking: 'リアルタイム顔認識',
  cameraOff: 'カメラ未起動',
  cameraOffShort: 'オフ',
  startingCamera: '起動中...',
  startTracking: 'トラッキング開始',
  startFrontTracking: 'フロントカメラ開始',
  stopTracking: 'トラッキング停止',
  captured: '認識中',
  waitingFace: '顔待機中',
  privacy: '非表示',
  privacyLandmarksOnly: '点群のみ',
  calibrate: '補正',
  mirror: '反転',
  audioLipSync: '音声',
  sensitivity: '感度',
  landmarks: '点群',
  smoothing: 'スムージング',
  headGain: '頭部ゲイン',
  exprGain: '表情ゲイン',
  sourceWebcam: 'カメラ',
  sourceIphoneVts: 'iPhone VTS',
  iphoneIpLabel: 'iPhone LAN IP',
  iphoneIpPlaceholder: '例: 192.168.1.105',
  iphoneConnecting: '接続中...',
  iphoneConnect: 'iPhone に接続',
  iphoneDisconnect: '切断',
  iphoneWaitingData: 'iPhone 待機中 (切断)',
  copyObsUrl: 'OBS 透過 URL をコピー',
  iphoneBridgeLocalOnly: 'iPhone UDP 連携はローカルの npm run dev / preview で利用できます',
  toastIphoneNeedIp: '先に iPhone の LAN IP を入力してください',
  toastIphoneInvalidIp: '有効な IPv4 アドレスを入力してください',
  toastIphoneRequested: 'iPhone に要求しました（VTube Studio を前面に保持）',
  toastIphoneDisconnected: 'iPhone 接続を解除しました',
  toastIphoneConnectFailed: 'iPhone への接続に失敗しました',
  toastObsUrlCopied: 'OBS 透過 URL をコピーしました',
  controlPanel: 'コントロールパネル',
  closePanel: 'パネルを閉じる',
  tabParams: 'パラメータ',
  tabParts: 'レイヤー',
  tabPhysics: '物理',
  doubleClickReset: 'ダブルクリックで項目リセット',
  sliderPhysicsTip: '物理エンジンのリアルタイム出力',
  sliderResetTip: 'ダブルクリックで初期値に戻す',
  reset: 'リセット',
  exportJson: '出力',
  exportRigJson: 'rig.json を出力',
  layersCount: 'レイヤー',
  filterAll: 'すべて',
  filterFace: '顔',
  filterHair: '髪',
  filterBody: '体',
  filterAccessory: '装飾',
  physicsEngine: '物理演算',
  autoBreath: '自動呼吸',
  autoBlink: '自動まばたき',
  ledGlow: '発光パルス',
  hairStiffness: '髪の硬さ',
  hairDamping: '減衰',
  eyeJelly: '瞳ぷるぷる',
  clothIntensity: '衣装の揺れ',
  earBounce: '装飾の弾み',
  bustIntensity: '胸揺れの強さ',
  bustSoftness: '胸揺れの柔らかさ',
  breathSpeed: '呼吸速度',
  blinkInterval: 'まばたき間隔',
  maskBadge: 'マスク',
  loadingModel: 'モデルを読み込み中...',
  loadFailed: '読み込みに失敗しました',
  cameraUnsupported: 'このブラウザー環境ではカメラにアクセスできません。HTTPS または localhost が必要です。',
  toastTrackingOn: '顔認識を開始しました',
  toastCameraFailed: 'カメラ起動に失敗しました',
  toastTrackingOff: '顔認識を停止しました',
  toastCalibrated: '基準位置を補正しました',
  toastAudioOn: '音声リップシンク ON',
  toastAudioOff: '音声リップシンク OFF',
  toastMicDenied: 'マイクにアクセスできません',
  toastParamsReset: 'パラメータをリセットしました',
  toastSnapshotSaved: 'スナップショットを保存しました',
  toastExported: 'rig.json を出力しました',
  toastViewReset: '表示を中央に戻しました',
  guideTitle: 'LangCore をチェック',
  guideDesc: '語核ちゃんの AI エコシステムを見る',
  guideCta: '公式サイトへ',
  guideDismiss: '閉じる',
  xPostLabel: 'X 投稿',
  xPostTooltip: 'X (Twitter) で投稿を見る',
  biliLabel: 'Bili',
  biliTooltip: 'Bilibili でデモ動画を見る',
  githubTooltip: 'GitHub リポジトリを見る',
  previewLayer: 'レイヤー拡大プレビュー',
  previewBackdrop: '背景切替',
  downloadPng: 'PNG 保存',
  fitView: '全体',
  switchCharacter: 'キャラ切替',
  characterRoster: 'キャラクター',
  characterActive: '使用中',
  characterSwitched: '切り替えました:',
  characterNoLedHint: 'このキャラには発光パーツがありません',
  commandPalette: 'コマンドパレット',
  commandSearchPlaceholder: '操作・表情・キャラ・パラメータを検索…',
  commandEmpty: '一致するコマンドがありません',
  commandHint: '⌘K / Ctrl+K でコマンドパレットを開く',
  commandGroupActions: 'クイック操作',
  commandGroupCharacters: 'キャラ切替',
  commandGroupExpressions: '表情プリセット',
  commandGroupModes: 'トラッキングモード',
  undo: '元に戻す',
  redo: 'やり直す',
  toastUndone: '元に戻しました',
  toastRedone: 'やり直しました',
  nothingToUndo: '元に戻せる操作はありません',
  nothingToRedo: 'やり直せる操作はありません',
  contextHintTitle: 'ヒント',
  contextHintCursor: 'カーソルで視線と頭部を操作、ドラッグで移動、スクロールで拡大縮小',
  contextHintManual: '右パネルでパラメータを微調整、ダブルクリックで項目リセット',
  contextHintDemo: '呼吸・視線移動・自然な表情を自動再生中',
  contextHintWebcam: 'ローカル顔認識・音声リップシンク対応（映像は端末内で処理）',
  contextHintCharacter: 'キャラクターをリアルタイム切替＆専用物理を自動適用',
  petMode: 'デスクトップ',
  petRunning: 'ペット起動中',
  petStageTitle: 'デスクトップペット実行中',
  petStageDesc: 'GPU 負荷軽減のためメイン描画を一時停止しています。表情・トラッキング・音声・パラメータは引き続き同期されます。',
  petRecall: 'スタジオに戻す',
  petShow: 'ペットを表示',
  petHide: 'ペットを隠す',
  petLock: 'クリックスルー固定',
  petUnlock: '固定解除',
  petResetSize: '位置とサイズをリセット',
  petSwitchChar: 'キャラ切替',
  petResizeHint: 'ドラッグで比率固定リサイズ（ホイールでも拡大縮小）',
  petTrackingActive: 'ペット側トラッキング中',
  petLockedBadge: '透過ロック中',
  petHiddenBadge: '非表示',
  toastPetOpened: 'デスクトップペットを起動しました',
  toastPetClosed: 'スタジオに戻しました',
  toastPetFailed: 'デスクトップペットの起動に失敗しました',
  toastPetElectronMissing: 'ローカル Electron が見つかりません。npm install を実行してください。',
  paramGroups: {
    head: '頭部',
    eyes: '目',
    mouth: '口',
    brows: '眉',
    body: '体',
    physics: '物理出力',
  },
  exprNames: {
    default: 'デフォルト',
    happy: '笑顔',
    focused: '集中',
    amused: 'ウインク',
    sleepy: '眠い',
    shy: '照れ・ぷく顔',
    surprised: 'キラキラ',
    smug: 'ドヤ顔',
  },
  paramLabels: {
    ParamAngleX: '角度 X',
    ParamAngleY: '角度 Y',
    ParamAngleZ: '角度 Z',
    ParamEyeLOpen: '左目 開閉',
    ParamEyeROpen: '右目 開閉',
    ParamEyeLSmile: '左目 笑顔',
    ParamEyeRSmile: '右目 笑顔',
    ParamEyeBallX: '視線 X',
    ParamEyeBallY: '視線 Y',
    ParamEyeStarry: '星目',
    ParamBrowLY: '左眉 上下',
    ParamBrowRY: '右眉 上下',
    ParamBrowLAngle: '左眉 角度',
    ParamBrowRAngle: '右眉 角度',
    ParamBrowLForm: '左眉 変形',
    ParamBrowRForm: '右眉 変形',
    ParamMouthOpenY: '口 開閉',
    ParamMouthForm: '口 変形',
    ParamMouthFunnel: 'すぼめ (O)',
    ParamMouthPucker: '突き出し (U)',
    ParamMouthX: '口 左右',
    ParamCheek: '頬赤らめ',
    ParamCheekPuff: '頬ふくらみ',
    ParamBodyAngleX: '体 回転 X',
    ParamBodyAngleY: '体 回転 Y',
    ParamBodyAngleZ: '体 傾き Z',
    ParamBreath: '呼吸',
    ParamArmL: '左腕',
    ParamArmR: '右腕',
    ParamLegSpread: '脚の開閉',
    ParamLegStep: 'ステップ揺れ',
    ParamHairFront: '前髪揺れ',
    ParamHairSide1: '横髪 中段',
    ParamHairSide2: '横髪 毛先',
    ParamHairBack1: '後髪 中段',
    ParamHairBack2: '後髪 毛先',
    ParamHairBackWingR1: '右外巻 中段',
    ParamHairBackWingR2: '右外巻 毛先',
    ParamHairBackWingL1: '左外巻 中段',
    ParamHairBackWingL2: '左外巻 毛先',
    ParamAhoge: 'アホ毛',
    ParamCatEarBounce: '装飾の揺れ',
    ParamCatEarGlow: '発光パルス',
    ParamEyeJellyX: '瞳揺れ X',
    ParamEyeJellyY: '瞳揺れ Y',
    ParamLashWiggle: 'まつ毛揺れ',
    ParamSkirtSway: 'スカート中段',
    ParamSkirtSway2: 'スカート裾',
    ParamPetticoatSway: 'パニエ中段',
    ParamPetticoatSway2: 'パニエ裾',
    ParamRibbonSway: 'リボン揺れ',
    ParamTailSway: 'クジラ尻尾',
    ParamBustX: '胸の横揺れ',
    ParamBustY: '胸の縦揺れ',
    ParamCharmSkirtSway: 'スカート星飾り',
    ParamCharmRibbonSway: 'リボン星飾り',
    ParamCharmLegSway: '脚リング星飾り',
    ParamEarringSwayR: '右イヤリング',
    ParamEarringSwayL: '左イヤリング',
  },
};

const KO: TranslationDict = {
  trackingMode: '트래킹 모드',
  modeCursor: '커서 추적',
  modeCursorShort: '추적',
  modeSway: '좌우 스텝',
  modeDemo: '데모',
  modeWebcam: '페이스캠',
  modeManual: '수동',
  actions: '액션',
  wireframe: '메시',
  snapshot: '스냅샷',
  toggleTheme: '테마 전환',
  switchLanguage: '언어 변경',
  bgStudio: '그리드',
  bgDark: '다크',
  bgTransparent: '투명',
  bgChroma: '크로마',
  switchBg: '배경 전환',
  recenter: '중앙',
  head9AxisLabel: '머리 9축',
  head9AxisMode9: '9축',
  head9AxisMode3: '3축',
  head9AxisActiveHint: '이 모델에서 9축 머리 변형 활성화됨',
  head9AxisFallbackHint: '9축 데이터가 없어 3축으로 자동 폴백 중',
  head9AxisOffHint: '표준 3축 머리 사용 중',
  zoomIn: '확대',
  zoomOut: '축소',
  mobileToolbar: '모바일 도구 모음',
  expressions: '표정',
  expressionsTitle: '표정 및 입모양',
  vowels: '입모양',
  vowelsAiueo: '모음 (AIUEO)',
  vowelRest: '닫힘',
  tracking: '페이스트래킹',
  liveTracking: '실시간 트래킹',
  cameraOff: '카메라 꺼짐',
  cameraOffShort: '꺼짐',
  startingCamera: '시작 중...',
  startTracking: '트래킹 시작',
  startFrontTracking: '전면 카메라 시작',
  stopTracking: '트래킹 중지',
  captured: '인식됨',
  waitingFace: '얼굴 대기',
  privacy: '익명',
  privacyLandmarksOnly: '포인트만',
  calibrate: '보정',
  mirror: '좌우반전',
  audioLipSync: '음성',
  sensitivity: '감도',
  landmarks: '포인트',
  smoothing: '부드러움',
  headGain: '머리 감도',
  exprGain: '표정 감도',
  sourceWebcam: '웹캠',
  sourceIphoneVts: 'iPhone VTS',
  iphoneIpLabel: 'iPhone 로컬 IP',
  iphoneIpPlaceholder: '예: 192.168.1.105',
  iphoneConnecting: '연결 중...',
  iphoneConnect: 'iPhone 연결',
  iphoneDisconnect: '연결 해제',
  iphoneWaitingData: 'iPhone 대기 중 (중지)',
  copyObsUrl: 'OBS 투명 소스 URL 복사',
  iphoneBridgeLocalOnly: 'iPhone UDP 브리지는 로컬 npm run dev / preview 실행 시 사용할 수 있습니다',
  toastIphoneNeedIp: '먼저 iPhone 로컬 IP를 입력하세요',
  toastIphoneInvalidIp: '유효한 IPv4 주소를 입력하세요',
  toastIphoneRequested: 'iPhone 트래킹 요청됨 (VTube Studio 활성화 유지)',
  toastIphoneDisconnected: 'iPhone 연결 해제됨',
  toastIphoneConnectFailed: 'iPhone 연결 실패',
  toastObsUrlCopied: 'OBS 투명 소스 URL 복사됨',
  controlPanel: '제어 패널',
  closePanel: '패널 닫기',
  tabParams: '파라미터',
  tabParts: '레이어',
  tabPhysics: '물리',
  doubleClickReset: '슬라이더 더블클릭으로 초기화',
  sliderPhysicsTip: '물리 엔진의 실시간 출력',
  sliderResetTip: '두 번 클릭하여 기본값으로 초기화',
  reset: '초기화',
  exportJson: '내보내기',
  exportRigJson: 'rig.json 내보내기',
  layersCount: '레이어',
  filterAll: '전체',
  filterFace: '얼굴',
  filterHair: '헤어',
  filterBody: '바디',
  filterAccessory: '소품',
  physicsEngine: '물리 엔진',
  autoBreath: '자연 호흡',
  autoBlink: '자동 깜박임',
  ledGlow: '글로우 펄스',
  hairStiffness: '헤어 탄성',
  hairDamping: '감쇠 계수',
  eyeJelly: '눈동자 젤리',
  clothIntensity: '의상 흔들림',
  earBounce: '장식 탄성',
  bustIntensity: '가슴 흔들림 강도',
  bustSoftness: '가슴 흔들림 부드러움',
  breathSpeed: '호흡 속도',
  blinkInterval: '깜박임 간격',
  maskBadge: '마스크',
  loadingModel: '모델 불러오는 중...',
  loadFailed: '모델 로드 실패',
  cameraUnsupported: '이 브라우저 환경에서는 카메라에 액세스할 수 없습니다. HTTPS 또는 localhost가 필요합니다.',
  toastTrackingOn: '페이스트래킹 시작됨',
  toastCameraFailed: '카메라 시작 실패',
  toastTrackingOff: '트래킹 중지됨',
  toastCalibrated: '중립 보정 완료',
  toastAudioOn: '음성 립싱크 켜짐',
  toastAudioOff: '음성 립싱크 꺼짐',
  toastMicDenied: '마이크 접근 불가',
  toastParamsReset: '파라미터 초기화됨',
  toastSnapshotSaved: '스냅샷 저장됨',
  toastExported: 'rig.json 내보내기 완료',
  toastViewReset: '화면 중앙 정렬됨',
  guideTitle: 'LangCore 살펴보기',
  guideDesc: '랑코어 AI 생태계와 제품을 만나보세요',
  guideCta: '방문하기',
  guideDismiss: '닫기',
  xPostLabel: 'X 게시물',
  xPostTooltip: 'X (Twitter) 게시물 보기',
  biliLabel: 'Bili',
  biliTooltip: 'Bilibili에서 데모 영상 보기',
  githubTooltip: 'GitHub 저장소 보기',
  previewLayer: '레이어 확대 미리보기',
  previewBackdrop: '배경 전환',
  downloadPng: 'PNG 저장',
  fitView: '맞춤',
  switchCharacter: '캐릭터 전환',
  characterRoster: '캐릭터 목록',
  characterActive: '사용 중',
  characterSwitched: '전환됨:',
  characterNoLedHint: '이 캐릭터는 발광 파츠가 없습니다',
  commandPalette: '명령 팔레트',
  commandSearchPlaceholder: '작업, 표정, 캐릭터, 파라미터 검색…',
  commandEmpty: '일치하는 명령이 없습니다',
  commandHint: '⌘K / Ctrl+K로 명령 팔레트 열기',
  commandGroupActions: '빠른 작업',
  commandGroupCharacters: '캐릭터 전환',
  commandGroupExpressions: '표정 프리셋',
  commandGroupModes: '트래킹 모드',
  undo: '실행 취소',
  redo: '다시 실행',
  toastUndone: '실행 취소됨',
  toastRedone: '다시 실행됨',
  nothingToUndo: '되돌릴 작업이 없습니다',
  nothingToRedo: '다시 실행할 작업이 없습니다',
  contextHintTitle: '팁',
  contextHintCursor: '커서로 시선과 머리를 움직이고, 드래그로 이동, 휠로 확대/축소',
  contextHintManual: '오른쪽 패널에서 파라미터를 미세 조정하고, 더블클릭해 초기화하세요',
  contextHintDemo: '대기 호흡, 시선 이동 및 자연스러운 표정을 자동 재생 중입니다',
  contextHintWebcam: '로컬 페이스 및 오디오 트래킹 — 영상은 브라우저 내에서만 처리됩니다',
  contextHintCharacter: '캐릭터를 실시간 전환하고 전용 물리 효과를 자동 적용합니다',
  petMode: '데스크톱 펫',
  petRunning: '펫 실행 중',
  petStageTitle: '데스크톱 펫이 실행 중입니다',
  petStageDesc: 'GPU 절약을 위해 메인 캔버스가 일시 중지되었습니다. 표정·트래킹·음성·슬라이더로 펫을 실시간 제어할 수 있습니다.',
  petRecall: '스튜디오로 복귀',
  petShow: '펫 표시',
  petHide: '펫 숨기기',
  petLock: '클릭 투과 잠금',
  petUnlock: '잠금 해제',
  petResetSize: '위치 및 크기 초기화',
  petSwitchChar: '캐릭터 전환',
  petResizeHint: '드래그하여 비율 유지 크기 조절 (마우스 휠 지원)',
  petTrackingActive: '펫 트래킹 활성',
  petLockedBadge: '투과 잠금',
  petHiddenBadge: '숨김',
  toastPetOpened: '데스크톱 펫을 띄웠습니다',
  toastPetClosed: '데스크톱 펫을 스튜디오로 복귀했습니다',
  toastPetFailed: '데스크톱 펫 실행 실패',
  toastPetElectronMissing: '로컬 Electron 런타임이 없습니다. npm install을 실행하세요.',
  paramGroups: {
    head: '머리',
    eyes: '눈',
    mouth: '입',
    brows: '눈썹',
    body: '바디',
    physics: '물리 출력',
  },
  exprNames: {
    default: '기본',
    happy: '행복',
    focused: '집중',
    amused: '윙크',
    sleepy: '졸림',
    shy: '볼빵빵',
    surprised: '반짝임',
    smug: '능글미소',
  },
  paramLabels: {
    ParamAngleX: '고개 좌우 (X)',
    ParamAngleY: '고개 상하 (Y)',
    ParamAngleZ: '고개 기울기 (Z)',
    ParamEyeLOpen: '왼쪽 눈 개폐',
    ParamEyeROpen: '오른쪽 눈 개폐',
    ParamEyeLSmile: '왼쪽 눈 미소',
    ParamEyeRSmile: '오른쪽 눈 미소',
    ParamEyeBallX: '시선 좌우',
    ParamEyeBallY: '시선 상하',
    ParamEyeStarry: '별빛 눈동자',
    ParamBrowLY: '왼쪽 눈썹 상하',
    ParamBrowRY: '오른쪽 눈썹 상하',
    ParamBrowLAngle: '왼쪽 눈썹 각도',
    ParamBrowRAngle: '오른쪽 눈썹 각도',
    ParamBrowLForm: '왼쪽 눈썹 굴곡',
    ParamBrowRForm: '오른쪽 눈썹 굴곡',
    ParamMouthOpenY: '입 벌림',
    ParamMouthForm: '미소 / 뾰로통',
    ParamMouthFunnel: '둥근 입 (O)',
    ParamMouthPucker: '내민 입 (U)',
    ParamMouthX: '입꼬리 이동',
    ParamCheek: '볼 홍조',
    ParamCheekPuff: '볼 부풀리기',
    ParamBodyAngleX: '몸 좌우',
    ParamBodyAngleY: '몸 앞뒤',
    ParamBodyAngleZ: '몸 기울기',
    ParamBreath: '호흡',
    ParamArmL: '왼팔 스윙',
    ParamArmR: '오른팔 스윙',
    ParamLegSpread: '다리 벌림',
    ParamLegStep: '다리 스텝',
    ParamHairFront: '앞머리 흔들림',
    ParamHairSide1: '옆머리 중단',
    ParamHairSide2: '옆머리 끝단',
    ParamHairBack1: '뒷머리 중단',
    ParamHairBack2: '뒷머리 끝단',
    ParamHairBackWingR1: '우측 외컬 중단',
    ParamHairBackWingR2: '우측 외컬 끝단',
    ParamHairBackWingL1: '좌측 외컬 중단',
    ParamHairBackWingL2: '좌측 외컬 끝단',
    ParamAhoge: '바보털 탄성',
    ParamCatEarBounce: '장식 바운스',
    ParamCatEarGlow: '발광 펄스',
    ParamEyeJellyX: '눈 젤리 X',
    ParamEyeJellyY: '눈 젤리 Y',
    ParamLashWiggle: '속눈썹 떨림',
    ParamSkirtSway: '치마 중단',
    ParamSkirtSway2: '치마 끝단',
    ParamPetticoatSway: '속치마 중간',
    ParamPetticoatSway2: '속치마 프릴',
    ParamRibbonSway: '리본 흔들림',
    ParamTailSway: '고래 꼬리',
    ParamBustX: '가슴 좌우 흔들림',
    ParamBustY: '가슴 상하 흔들림',
    ParamCharmSkirtSway: '치마 별 참',
    ParamCharmRibbonSway: '리본 별 참',
    ParamCharmLegSway: '다리 별 참',
    ParamEarringSwayR: '오른쪽 귀걸이',
    ParamEarringSwayL: '왼쪽 귀걸이',
  },
};

const DICTIONARIES: Record<Locale, TranslationDict> = {
  'zh-CN': ZH_CN,
  'zh-TW': ZH_TW,
  en: EN,
  ja: JA,
  ko: KO,
};

interface I18nContextValue {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  t: TranslationDict;
  getBgLabel: (bg: RenderOptions['backgroundStyle']) => string;
  getModeLabel: (mode: TrackingMode, compact?: boolean) => string;
  getPartLabel: (part: Live2DPartMeta) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const meta = LOCALES.find((l) => l.id === locale);
    if (meta) {
      document.documentElement.lang = meta.htmlLang;
    }
  }, [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const t = DICTIONARIES[locale];
    return {
      locale,
      setLocale,
      t,
      getBgLabel: (bg) => {
        if (bg === 'studio') return t.bgStudio;
        if (bg === 'dark') return t.bgDark;
        if (bg === 'transparent') return t.bgTransparent;
        return t.bgChroma;
      },
      getModeLabel: (mode, compact = false) => {
        if (mode === 'cursor') return compact ? t.modeCursorShort : t.modeCursor;
        if (mode === 'sway') return t.modeSway;
        if (mode === 'demo') return t.modeDemo;
        if (mode === 'webcam') return t.modeWebcam;
        return t.modeManual;
      },
      getPartLabel: (part) => {
        if (locale === 'zh-CN' || locale === 'zh-TW') {
          return part.nameZh.replace(/（[^）]*）/g, '').trim();
        }
        return part.name;
      },
    };
  }, [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
