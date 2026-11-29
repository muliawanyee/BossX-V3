import {onAuthStateChanged, signOut, type User} from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AccessKeyView} from './components/AccessKeyView';
import {AuthView} from './components/AuthView';
import {BossXLogo} from './components/BossXLogo';
import {BossXAgentPanel} from './components/BossXAgentWidget';
import {DashboardView} from './components/DashboardView';
import {DepositView} from './components/DepositView';
import {Header} from './components/Header';
import {InternalMarketView} from './components/InternalMarketView';
import {PeerToPeerView} from './components/PeerToPeerView';
import {ReferralView} from './components/ReferralView';
import {SettingsView} from './components/SettingsView';
import {Sidebar} from './components/Sidebar';
import {WithdrawalView} from './components/WithdrawalView';
import {OperationType, auth, db, handleFirestoreError} from './firebase';
import {
  DEFAULT_FERY_PHOTO_URL,
  USERNAME_PATTERN,
  isSyntheticUsernameEmail,
  type AuthProviderKind,
  type UserProfile,
} from './types/auth';
import type {
  AccessKeyItem,
  AgentTelemetryPayload,
  ClaimRecord,
  DailyActivationRecord,
  DepositAsset,
  DepositRecord,
  EngineLogEntry,
  InternalMarketPair,
  LogLevel,
  MarketOrderRecord,
  MarketOrderSide,
  MarketOrderType,
  P2PTransferRecord,
  ReferralRecord,
  ValidatorDirectoryProfile,
  WithdrawalRecord,
} from './types/masternode';
import type {NavMenuId} from './types/navigation';

const STORAGE_KEYS = {
  theme: 'bossx_theme',
  activeMenu: 'bossx_active_menu',
  pendingRefCode: 'bossx_pending_ref',
} as const;

const CONTRACT_DURATION_SECONDS = 40_000_000;
const MONTHLY_REWARD_RATE = 0.15;
const SECONDS_PER_MONTH = 30 * 24 * 3600; // 2.592.000 detik
const DEFAULT_BTC_BALANCE = 3.0315414;

interface NodeState {
  activeKeyCode: string | null;
  activeStakeAmount: number;
  isRunning: boolean;
  hasStarted: boolean;
  contractStartedAt: number | null;
  remainingSeconds: number;
  sessionReward: number;
  pendingReward: number;
  autoClaimSeconds: number;
  autoClaimCount: number;
  totalAutoClaimed: number;
  usdtBalance: number;
  bossxBalance: number;
  btcBalance: number;
  lastTickAt: number | null;
  lastStoppedAtMs: number | null;
  dailyActivations: DailyActivationRecord[];
  claimHistory: ClaimRecord[];
  depositHistory: DepositRecord[];
  withdrawalHistory: WithdrawalRecord[];
  marketHistory: MarketOrderRecord[];
}

const DEFAULT_NODE_STATE: NodeState = {
  activeKeyCode: null,
  activeStakeAmount: 0,
  isRunning: false,
  hasStarted: false,
  contractStartedAt: null,
  remainingSeconds: CONTRACT_DURATION_SECONDS,
  sessionReward: 0,
  pendingReward: 0,
  autoClaimSeconds: 60,
  autoClaimCount: 0,
  totalAutoClaimed: 0,
  usdtBalance: 0,
  bossxBalance: 1000,
  btcBalance: DEFAULT_BTC_BALANCE,
  lastTickAt: null,
  lastStoppedAtMs: null,
  dailyActivations: [],
  claimHistory: [],
  depositHistory: [],
  withdrawalHistory: [],
  marketHistory: [],
};

function calculateRewardPerSecond(stakeAmount: number): number {
  if (!Number.isFinite(stakeAmount) || stakeAmount <= 0) return 0;
  return (stakeAmount * MONTHLY_REWARD_RATE) / SECONDS_PER_MONTH;
}

function computeContractRemainingSeconds(
  contractStartedAt: number | null,
  nowMs: number
): number {
  if (contractStartedAt === null) return CONTRACT_DURATION_SECONDS;
  const elapsed = Math.max(0, Math.floor((nowMs - contractStartedAt) / 1000));
  return Math.max(0, CONTRACT_DURATION_SECONDS - elapsed);
}

function findFirstSixAmAfter(startMs: number, endMs: number): number | null {
  const candidate = new Date(startMs);
  candidate.setHours(6, 0, 0, 0);
  if (candidate.getTime() <= startMs) {
    candidate.setDate(candidate.getDate() + 1);
  }
  const sixAmMs = candidate.getTime();
  return sixAmMs <= endMs ? sixAmMs : null;
}

function formatLogTimestamp(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function formatDateKey(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDelayDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  if (clamped === 0) return '0 dtk (Tepat waktu)';
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} jam`);
  if (minutes > 0) parts.push(`${minutes} mnt`);
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds} dtk`);
  return parts.join(' ');
}

function createLogEntry(
  level: LogLevel,
  message: string,
  atDate: Date = new Date()
): EngineLogEntry {
  return {
    id: `${atDate.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: formatLogTimestamp(atDate),
    level,
    message,
  };
}

function getInitialTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'dark';
  const saved = window.localStorage.getItem(STORAGE_KEYS.theme);
  return saved === 'light' ? 'light' : 'dark';
}

function getInitialMenu(): NavMenuId {
  if (typeof window === 'undefined') return 'dashboard';
  const saved = window.localStorage.getItem(STORAGE_KEYS.activeMenu);
  if (
    saved === 'accesskey' ||
    saved === 'deposit' ||
    saved === 'withdrawal' ||
    saved === 'p2p' ||
    saved === 'market' ||
    saved === 'referral' ||
    saved === 'setting'
  ) {
    return saved;
  }
  return 'dashboard';
}

function getDefaultLogs(): EngineLogEntry[] {
  return [
    createLogEntry(
      'info',
      'BossX Masternode Validator siap · saldo virtual 1000 BossX · reward 15%/bulan (30 hari)'
    ),
    createLogEntry(
      'info',
      'Kontrak 40.000.000 detik berjalan terus sejak Power ON pertama · auto-stop harian pukul 06:00:00.'
    ),
  ];
}

function buildFallbackProfile(
  firebaseUser: User,
  intent?: {
    authProvider: AuthProviderKind;
    username?: string;
    displayName?: string;
  } | null,
  preferredTheme: 'dark' | 'light' = 'dark'
): UserProfile {
  const rawEmail = (firebaseUser.email ?? '').trim().slice(0, 160);
  const isSynthetic = isSyntheticUsernameEmail(rawEmail);
  const extractedUsername = isSynthetic
    ? rawEmail.split('@')[0]?.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 32) ?? ''
    : '';
  const cleanIntentUsername = (intent?.username ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 32);

  const username = cleanIntentUsername || extractedUsername;
  const authProvider: AuthProviderKind =
    intent?.authProvider ??
    (firebaseUser.providerData.some((p) => p.providerId === 'google.com')
      ? 'google'
      : isSynthetic
        ? 'username'
        : 'email');

  const isFeryAccount =
    rawEmail.toLowerCase() === 'muliawan.yee@gmail.com' ||
    (firebaseUser.displayName ?? '').toLowerCase().includes('fery muliawan') ||
    (intent?.displayName ?? '').toLowerCase().includes('fery muliawan');

  const resolvedName = (
    intent?.displayName ||
    firebaseUser.displayName ||
    (username ? username : rawEmail.split('@')[0]) ||
    'Validator BossX'
  )
    .trim()
    .slice(0, 80);

  const resolvedPhoto = (
    firebaseUser.photoURL ||
    (isFeryAccount ? DEFAULT_FERY_PHOTO_URL : '')
  ).slice(0, 500);

  const rawUidSlug = firebaseUser.uid.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 6);
  const validatorUid = isFeryAccount
    ? '001x'
    : (rawUidSlug || 'bx01').toLowerCase();

  return {
    uid: firebaseUser.uid,
    displayName: resolvedName || 'Validator BossX',
    username: USERNAME_PATTERN.test(username) || username === '' ? username : '',
    email: rawEmail,
    photoURL: resolvedPhoto,
    authProvider,
    validatorUid,
    theme: preferredTheme,
  };
}

function serializeMasternodeState(
  ownerId: string,
  nodeState: NodeState,
  accessKeys: AccessKeyItem[],
  logs: EngineLogEntry[]
) {
  const contractStartedAt =
    nodeState.contractStartedAt !== null && nodeState.contractStartedAt > 0
      ? Math.floor(nodeState.contractStartedAt)
      : 0;
  const remainingSeconds =
    contractStartedAt > 0
      ? computeContractRemainingSeconds(contractStartedAt, Date.now())
      : Math.min(CONTRACT_DURATION_SECONDS, Math.max(0, Math.floor(nodeState.remainingSeconds)));

  return {
    ownerId,
    activeKeyCode: (nodeState.activeKeyCode ?? '').slice(0, 64),
    activeStakeAmount: Math.max(0, Number(nodeState.activeStakeAmount) || 0),
    isRunning: Boolean(nodeState.isRunning && remainingSeconds > 0),
    hasStarted: Boolean(nodeState.hasStarted),
    contractStartedAt,
    remainingSeconds,
    sessionReward: Math.max(0, Number(nodeState.sessionReward) || 0),
    pendingReward: Math.max(0, Number(nodeState.pendingReward) || 0),
    autoClaimSeconds: Math.min(60, Math.max(0, Number(nodeState.autoClaimSeconds) || 0)),
    autoClaimCount: Math.max(0, Math.floor(Number(nodeState.autoClaimCount) || 0)),
    totalAutoClaimed: Math.max(0, Number(nodeState.totalAutoClaimed) || 0),
    usdtBalance: Math.max(0, Number(nodeState.usdtBalance) || 0),
    bossxBalance: Math.max(0, Number(nodeState.bossxBalance) || 0),
    btcBalance: Math.max(0, Number(nodeState.btcBalance) || 0),
    lastTickAt:
      nodeState.lastTickAt !== null && nodeState.lastTickAt > 0
        ? Math.floor(nodeState.lastTickAt)
        : 0,
    lastStoppedAtMs:
      nodeState.lastStoppedAtMs !== null && nodeState.lastStoppedAtMs > 0
        ? Math.floor(nodeState.lastStoppedAtMs)
        : 0,
    dailyActivations: nodeState.dailyActivations.slice(-90),
    claimHistory: nodeState.claimHistory.slice(-100),
    accessKeys: accessKeys.slice(-10),
    logs: logs.slice(-120),
    depositHistory: nodeState.depositHistory.slice(-100),
    withdrawalHistory: nodeState.withdrawalHistory.slice(-100),
    marketHistory: nodeState.marketHistory.slice(-100),
  };
}

function deserializeMasternodeState(data: Record<string, unknown>): {
  nodeState: NodeState;
  accessKeys: AccessKeyItem[];
  logs: EngineLogEntry[];
} {
  const contractStartedAtRaw =
    typeof data.contractStartedAt === 'number' && data.contractStartedAt > 0
      ? data.contractStartedAt
      : null;
  const remainingSeconds =
    contractStartedAtRaw !== null
      ? computeContractRemainingSeconds(contractStartedAtRaw, Date.now())
      : typeof data.remainingSeconds === 'number' && data.remainingSeconds >= 0
        ? Math.min(CONTRACT_DURATION_SECONDS, data.remainingSeconds)
        : CONTRACT_DURATION_SECONDS;

  const activeKeyRaw =
    typeof data.activeKeyCode === 'string' && data.activeKeyCode.trim() !== ''
      ? data.activeKeyCode
      : null;

  const marketHistory = Array.isArray(data.marketHistory)
    ? (data.marketHistory as MarketOrderRecord[])
    : [];
  const hasBtcTrade = marketHistory.some((item) => item.pair === 'BTC/USDT');

  return {
    nodeState: {
      activeKeyCode: activeKeyRaw,
      activeStakeAmount:
        typeof data.activeStakeAmount === 'number' && data.activeStakeAmount >= 0
          ? data.activeStakeAmount
          : 0,
      isRunning: remainingSeconds > 0 ? Boolean(data.isRunning) : false,
      hasStarted: Boolean(data.hasStarted),
      contractStartedAt: contractStartedAtRaw,
      remainingSeconds,
      sessionReward:
        typeof data.sessionReward === 'number' && data.sessionReward >= 0
          ? data.sessionReward
          : 0,
      pendingReward:
        typeof data.pendingReward === 'number' && data.pendingReward >= 0
          ? data.pendingReward
          : 0,
      autoClaimSeconds:
        typeof data.autoClaimSeconds === 'number' && data.autoClaimSeconds > 0
          ? Math.min(60, data.autoClaimSeconds)
          : 60,
      autoClaimCount:
        typeof data.autoClaimCount === 'number' && data.autoClaimCount >= 0
          ? data.autoClaimCount
          : 0,
      totalAutoClaimed:
        typeof data.totalAutoClaimed === 'number' && data.totalAutoClaimed >= 0
          ? data.totalAutoClaimed
          : 0,
      usdtBalance:
        typeof data.usdtBalance === 'number' && data.usdtBalance >= 0
          ? data.usdtBalance
          : 0,
      bossxBalance:
        typeof data.bossxBalance === 'number' && data.bossxBalance >= 0
          ? data.bossxBalance
          : 1000,
      btcBalance:
        typeof data.btcBalance === 'number' &&
        data.btcBalance >= 0 &&
        (data.btcBalance > 0 || hasBtcTrade)
          ? data.btcBalance
          : DEFAULT_BTC_BALANCE,
      lastTickAt:
        typeof data.lastTickAt === 'number' && data.lastTickAt > 0
          ? data.lastTickAt
          : null,
      lastStoppedAtMs:
        typeof data.lastStoppedAtMs === 'number' && data.lastStoppedAtMs > 0
          ? data.lastStoppedAtMs
          : null,
      dailyActivations: Array.isArray(data.dailyActivations)
        ? (data.dailyActivations as DailyActivationRecord[])
        : [],
      claimHistory: Array.isArray(data.claimHistory)
        ? (data.claimHistory as ClaimRecord[])
        : [],
      depositHistory: Array.isArray(data.depositHistory)
        ? (data.depositHistory as DepositRecord[])
        : [],
      withdrawalHistory: Array.isArray(data.withdrawalHistory)
        ? (data.withdrawalHistory as WithdrawalRecord[])
        : [],
      marketHistory,
    },
    accessKeys: Array.isArray(data.accessKeys)
      ? (data.accessKeys as AccessKeyItem[])
      : [],
    logs:
      Array.isArray(data.logs) && data.logs.length > 0
        ? (data.logs as EngineLogEntry[])
        : getDefaultLogs(),
  };
}

/**
 * Advances active reward accrual & 60-second auto-claim cycle for `elapsedSeconds`.
 * Note: `remainingSeconds` is always derived continuously from `contractStartedAt`.
 */
function advanceRewardSeconds(
  prev: NodeState,
  elapsedSeconds: number
): {
  sessionReward: number;
  pendingReward: number;
  autoClaimSeconds: number;
  autoClaimedCycles: number;
  autoClaimedTotal: number;
} {
  const effectiveSeconds = Math.max(0, elapsedSeconds);
  const rewardRate = calculateRewardPerSecond(prev.activeStakeAmount);

  if (effectiveSeconds <= 0) {
    return {
      sessionReward: prev.sessionReward,
      pendingReward: prev.pendingReward,
      autoClaimSeconds: prev.autoClaimSeconds,
      autoClaimedCycles: 0,
      autoClaimedTotal: 0,
    };
  }

  let sessionReward = prev.sessionReward;
  let pendingReward = prev.pendingReward;
  let autoClaimSeconds = prev.autoClaimSeconds;
  let autoClaimedCycles = 0;
  let autoClaimedTotal = 0;

  if (effectiveSeconds < autoClaimSeconds) {
    sessionReward += effectiveSeconds * rewardRate;
    autoClaimSeconds -= effectiveSeconds;
  } else {
    const firstBatch = sessionReward + autoClaimSeconds * rewardRate;
    pendingReward += firstBatch;
    autoClaimedCycles += 1;
    autoClaimedTotal += firstBatch;

    const leftover = effectiveSeconds - autoClaimSeconds;
    const fullCycles = Math.floor(leftover / 60);
    const tailSeconds = leftover % 60;

    if (fullCycles > 0) {
      const batchAmount = fullCycles * 60 * rewardRate;
      pendingReward += batchAmount;
      autoClaimedCycles += fullCycles;
      autoClaimedTotal += batchAmount;
    }

    sessionReward = tailSeconds * rewardRate;
    autoClaimSeconds = 60 - tailSeconds;
  }

  return {
    sessionReward,
    pendingReward,
    autoClaimSeconds,
    autoClaimedCycles,
    autoClaimedTotal,
  };
}

function getRandomHex(length: number): string {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function generateAccessKeyCode(length = 25): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [cloudDataLoaded, setCloudDataLoaded] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [activeMenu, setActiveMenu] = useState<NavMenuId>(getInitialMenu);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [nodeState, setNodeState] = useState<NodeState>(DEFAULT_NODE_STATE);
  const [accessKeys, setAccessKeys] = useState<AccessKeyItem[]>([]);
  const [logs, setLogs] = useState<EngineLogEntry[]>(getDefaultLogs);
  const [p2pTransfers, setP2pTransfers] = useState<P2PTransferRecord[]>([]);
  const [myUpline, setMyUpline] = useState<ReferralRecord | null>(null);
  const [invitedReferrals, setInvitedReferrals] = useState<ReferralRecord[]>([]);
  const [referralLoaded, setReferralLoaded] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const authIntentRef = useRef<{
    authProvider: AuthProviderKind;
    username?: string;
    displayName?: string;
  } | null>(null);
  const nodeStateRef = useRef(nodeState);
  nodeStateRef.current = nodeState;
  const accessKeysRef = useRef(accessKeys);
  accessKeysRef.current = accessKeys;
  const logsRef = useRef(logs);
  logsRef.current = logs;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const isApplyingSnapshotRef = useRef(false);
  const masternodeDocExistsRef = useRef(false);
  const lastSavedTimestampRef = useRef(0);
  const claimingTransferIdsRef = useRef<Set<string>>(new Set());
  const autoBoundRefAttemptedRef = useRef(false);
  const myUplineRef = useRef<ReferralRecord | null>(null);
  myUplineRef.current = myUpline;

  const tickCountRef = useRef(0);
  const shareCountRef = useRef(1);
  const blockHeightRef = useRef(894210);

  if (fatalError) {
    throw fatalError;
  }

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  const appendLog = useCallback(
    (level: LogLevel, message: string, atDate: Date = new Date()) => {
      setLogs((prev) =>
        [...prev, createLogEntry(level, message, atDate)].slice(-120)
      );
    },
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rawRef = params.get('ref');
    if (rawRef) {
      const normalized = rawRef
        .trim()
        .replace(/^@+/, '')
        .toLowerCase()
        .replace(/[^a-z0-9_\-]/g, '')
        .slice(0, 24);
      if (normalized) {
        window.localStorage.setItem(STORAGE_KEYS.pendingRefCode, normalized);
      }
      params.delete('ref');
      const nextQuery = params.toString();
      const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setCurrentUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setUserProfile(null);
        setCloudDataLoaded(false);
        masternodeDocExistsRef.current = false;
        claimingTransferIdsRef.current.clear();
        autoBoundRefAttemptedRef.current = false;
        setNodeState(DEFAULT_NODE_STATE);
        setAccessKeys([]);
        setLogs(getDefaultLogs());
        setP2pTransfers([]);
        setMyUpline(null);
        setInvitedReferrals([]);
        setReferralLoaded(false);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !currentUser) return;

    let cancelled = false;
    const uid = currentUser.uid;
    const userDocPath = `users/${uid}`;
    const stateDocPath = `masternodeStates/${uid}`;
    const userRef = doc(db, 'users', uid);
    const stateRef = doc(db, 'masternodeStates', uid);

    let unsubUser: (() => void) | null = null;
    let unsubState: (() => void) | null = null;
    let unsubSentP2P: (() => void) | null = null;
    let unsubReceivedP2P: (() => void) | null = null;
    let unsubMyUpline: (() => void) | null = null;
    let unsubInvitedReferrals: (() => void) | null = null;
    let sentTransfersMap = new Map<string, P2PTransferRecord>();
    let receivedTransfersMap = new Map<string, P2PTransferRecord>();

    const parseReferralSnapshot = (
      docId: string,
      data: Record<string, unknown>
    ): ReferralRecord => {
      const createdAtMs =
        data.createdAt instanceof Timestamp
          ? data.createdAt.toMillis()
          : Date.now();
      return {
        refereeUid: typeof data.refereeUid === 'string' ? data.refereeUid : docId,
        refereeValidatorUid:
          typeof data.refereeValidatorUid === 'string'
            ? data.refereeValidatorUid
            : '',
        refereeDisplayName:
          typeof data.refereeDisplayName === 'string'
            ? data.refereeDisplayName
            : 'Validator BossX',
        referrerUid:
          typeof data.referrerUid === 'string' ? data.referrerUid : '',
        referrerValidatorUid:
          typeof data.referrerValidatorUid === 'string'
            ? data.referrerValidatorUid
            : '',
        referrerDisplayName:
          typeof data.referrerDisplayName === 'string'
            ? data.referrerDisplayName
            : 'Validator BossX',
        refereeStakeAmount:
          typeof data.refereeStakeAmount === 'number'
            ? data.refereeStakeAmount
            : 0,
        rewardBossx:
          typeof data.rewardBossx === 'number' ? data.rewardBossx : 0,
        rewardStatus: data.rewardStatus === 'claimed' ? 'claimed' : 'pending',
        createdAtMs,
        createdAtText: formatLogTimestamp(new Date(createdAtMs)),
      };
    };

    const syncMergedTransfers = () => {
      const merged = new Map<string, P2PTransferRecord>([
        ...sentTransfersMap,
        ...receivedTransfersMap,
      ]);
      setP2pTransfers(
        Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs)
      );
    };

    const parseTransferSnapshot = (
      docId: string,
      data: Record<string, unknown>
    ): P2PTransferRecord => {
      const createdAtMs =
        data.createdAt instanceof Timestamp
          ? data.createdAt.toMillis()
          : Date.now();
      return {
        id: typeof data.id === 'string' ? data.id : docId,
        senderUid: typeof data.senderUid === 'string' ? data.senderUid : '',
        senderValidatorUid:
          typeof data.senderValidatorUid === 'string'
            ? data.senderValidatorUid
            : '001x',
        senderDisplayName:
          typeof data.senderDisplayName === 'string'
            ? data.senderDisplayName
            : 'Validator BossX',
        recipientUid:
          typeof data.recipientUid === 'string' ? data.recipientUid : '',
        recipientValidatorUid:
          typeof data.recipientValidatorUid === 'string'
            ? data.recipientValidatorUid
            : '',
        recipientDisplayName:
          typeof data.recipientDisplayName === 'string'
            ? data.recipientDisplayName
            : 'Validator BossX',
        asset: 'BOSSX',
        amount: typeof data.amount === 'number' ? data.amount : 0,
        note: typeof data.note === 'string' ? data.note : '',
        status: data.status === 'claimed' ? 'claimed' : 'sent',
        createdAtMs,
        createdAtText: formatLogTimestamp(new Date(createdAtMs)),
      };
    };

    const syncPublicDirectory = async (profile: UserProfile) => {
      const normalizedHandle = profile.validatorUid
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_\-]/g, '')
        .slice(0, 24);
      if (!normalizedHandle) return;
      const dirPath = `validatorDirectory/${normalizedHandle}`;
      const dirRef = doc(db, 'validatorDirectory', normalizedHandle);
      try {
        const dirSnap = await getDoc(dirRef);
        if (cancelled) return;
        if (!dirSnap.exists()) {
          await setDoc(dirRef, {
            uid: profile.uid,
            validatorUid: normalizedHandle,
            displayName: (profile.displayName || 'Validator BossX').slice(0, 80),
            photoURL: (profile.photoURL || '').slice(0, 500),
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingDir = dirSnap.data();
          if (
            existingDir.uid === profile.uid &&
            (existingDir.displayName !== profile.displayName ||
              existingDir.photoURL !== profile.photoURL)
          ) {
            await updateDoc(dirRef, {
              displayName: (profile.displayName || 'Validator BossX').slice(0, 80),
              photoURL: (profile.photoURL || '').slice(0, 500),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, dirPath);
        } catch (wrappedErr) {
          setFatalError(
            wrappedErr instanceof Error
              ? wrappedErr
              : new Error(String(wrappedErr))
          );
        }
      }
    };

    const claimIncomingTransfers = async (records: P2PTransferRecord[]) => {
      for (const item of records) {
        if (
          item.status !== 'sent' ||
          item.recipientUid !== uid ||
          claimingTransferIdsRef.current.has(item.id)
        ) {
          continue;
        }
        claimingTransferIdsRef.current.add(item.id);
        const transferPath = `p2pTransfers/${item.id}`;
        const transferRef = doc(db, 'p2pTransfers', item.id);

        try {
          const claimedAmount = await runTransaction(db, async (tx) => {
            const [transferSnap, currentStateSnap] = await Promise.all([
              tx.get(transferRef),
              tx.get(stateRef),
            ]);
            if (!transferSnap.exists() || !currentStateSnap.exists()) {
              return 0;
            }
            const tData = transferSnap.data();
            if (tData.status !== 'sent' || tData.recipientUid !== uid) {
              return 0;
            }
            const amount =
              typeof tData.amount === 'number' && tData.amount > 0
                ? tData.amount
                : 0;
            if (amount <= 0) return 0;

            const currentBossxBalance = Number(
              currentStateSnap.data().bossxBalance ?? 0
            );
            tx.update(stateRef, {
              bossxBalance: Math.max(0, currentBossxBalance + amount),
              updatedAt: serverTimestamp(),
            });
            tx.update(transferRef, {
              status: 'claimed',
              updatedAt: serverTimestamp(),
            });
            return amount;
          });

          if (claimedAmount > 0 && !cancelled) {
            appendLog(
              'success',
              `P2P Masuk dari @${item.senderValidatorUid} · +${claimedAmount.toFixed(8)} BossX masuk ke My Wallet Balance`
            );
            showToast(
              `Menerima ${claimedAmount.toFixed(8)} BossX dari @${item.senderValidatorUid}.`
            );
          }
        } catch (err) {
          claimingTransferIdsRef.current.delete(item.id);
          try {
            handleFirestoreError(err, OperationType.WRITE, transferPath);
          } catch (wrappedErr) {
            setFatalError(
              wrappedErr instanceof Error
                ? wrappedErr
                : new Error(String(wrappedErr))
            );
          }
        }
      }
    };

    const initAndSubscribe = async () => {
      try {
        const userSnap = await getDoc(userRef);
        if (cancelled) return;

        if (!userSnap.exists()) {
          const initialProfile = buildFallbackProfile(
            currentUser,
            authIntentRef.current,
            themeRef.current
          );
          try {
            await setDoc(userRef, {
              ...initialProfile,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, userDocPath);
          }
          setUserProfile(initialProfile);
          void syncPublicDirectory(initialProfile);
        }

        const stateSnap = await getDoc(stateRef);
        if (cancelled) return;

        if (!stateSnap.exists()) {
          const initialPayload = serializeMasternodeState(
            uid,
            DEFAULT_NODE_STATE,
            [],
            getDefaultLogs()
          );
          try {
            await setDoc(stateRef, {
              ...initialPayload,
              updatedAt: serverTimestamp(),
            });
            masternodeDocExistsRef.current = true;
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, stateDocPath);
          }
        } else {
          masternodeDocExistsRef.current = true;
          const rawState = stateSnap.data() as Record<string, unknown>;
          const existingMarketHistory = Array.isArray(rawState.marketHistory)
            ? (rawState.marketHistory as MarketOrderRecord[])
            : [];
          const hasBtcTrade = existingMarketHistory.some(
            (item) => item.pair === 'BTC/USDT'
          );
          if (
            typeof rawState.btcBalance !== 'number' ||
            (rawState.btcBalance === 0 && !hasBtcTrade) ||
            !Array.isArray(rawState.marketHistory)
          ) {
            const upgraded = deserializeMasternodeState(rawState);
            const upgradedPayload = serializeMasternodeState(
              uid,
              upgraded.nodeState,
              upgraded.accessKeys,
              upgraded.logs
            );
            const {ownerId: _ignoredOwner, ...updatableFields} =
              upgradedPayload;
            void _ignoredOwner;
            try {
              await updateDoc(stateRef, {
                ...updatableFields,
                updatedAt: serverTimestamp(),
              });
            } catch (err) {
              handleFirestoreError(err, OperationType.UPDATE, stateDocPath);
            }
          }
        }

        unsubUser = onSnapshot(
          userRef,
          (snap) => {
            if (!snap.exists()) return;
            const data = snap.data();
            const profile: UserProfile = {
              uid: typeof data.uid === 'string' ? data.uid : uid,
              displayName:
                typeof data.displayName === 'string'
                  ? data.displayName
                  : 'Validator BossX',
              username: typeof data.username === 'string' ? data.username : '',
              email: typeof data.email === 'string' ? data.email : '',
              photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
              authProvider:
                data.authProvider === 'google' ||
                data.authProvider === 'email' ||
                data.authProvider === 'username'
                  ? data.authProvider
                  : 'email',
              validatorUid:
                typeof data.validatorUid === 'string' ? data.validatorUid : '001x',
              theme: data.theme === 'light' ? 'light' : 'dark',
            };
            setUserProfile(profile);
            setTheme(profile.theme);
            void syncPublicDirectory(profile);
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.GET, userDocPath);
            } catch (err) {
              setFatalError(err instanceof Error ? err : new Error(String(err)));
            }
          }
        );

        unsubState = onSnapshot(
          stateRef,
          (snap) => {
            if (!snap.exists()) {
              setCloudDataLoaded(true);
              return;
            }
            isApplyingSnapshotRef.current = true;
            const parsed = deserializeMasternodeState(
              snap.data() as Record<string, unknown>
            );
            setNodeState(parsed.nodeState);
            setAccessKeys(parsed.accessKeys);
            setLogs(parsed.logs);
            masternodeDocExistsRef.current = true;
            setCloudDataLoaded(true);
            window.setTimeout(() => {
              isApplyingSnapshotRef.current = false;
            }, 0);
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.GET, stateDocPath);
            } catch (err) {
              setFatalError(err instanceof Error ? err : new Error(String(err)));
            }
          }
        );

        const p2pCollection = collection(db, 'p2pTransfers');
        unsubSentP2P = onSnapshot(
          query(p2pCollection, where('senderUid', '==', uid)),
          (snap) => {
            sentTransfersMap = new Map();
            snap.forEach((docItem) => {
              const rec = parseTransferSnapshot(
                docItem.id,
                docItem.data() as Record<string, unknown>
              );
              sentTransfersMap.set(rec.id, rec);
            });
            syncMergedTransfers();
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.LIST, 'p2pTransfers');
            } catch (err) {
              setFatalError(err instanceof Error ? err : new Error(String(err)));
            }
          }
        );

        unsubReceivedP2P = onSnapshot(
          query(p2pCollection, where('recipientUid', '==', uid)),
          (snap) => {
            receivedTransfersMap = new Map();
            const pendingToClaim: P2PTransferRecord[] = [];
            snap.forEach((docItem) => {
              const rec = parseTransferSnapshot(
                docItem.id,
                docItem.data() as Record<string, unknown>
              );
              receivedTransfersMap.set(rec.id, rec);
              if (rec.status === 'sent') {
                pendingToClaim.push(rec);
              }
            });
            syncMergedTransfers();
            if (pendingToClaim.length > 0) {
              void claimIncomingTransfers(pendingToClaim);
            }
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.LIST, 'p2pTransfers');
            } catch (err) {
              setFatalError(err instanceof Error ? err : new Error(String(err)));
            }
          }
        );

        const myReferralRef = doc(db, 'referrals', uid);
        unsubMyUpline = onSnapshot(
          myReferralRef,
          (snap) => {
            if (snap.exists()) {
              setMyUpline(
                parseReferralSnapshot(
                  snap.id,
                  snap.data() as Record<string, unknown>
                )
              );
            } else {
              setMyUpline(null);
            }
            setReferralLoaded(true);
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.GET, `referrals/${uid}`);
            } catch (err) {
              setFatalError(err instanceof Error ? err : new Error(String(err)));
            }
          }
        );

        const referralsCollection = collection(db, 'referrals');
        unsubInvitedReferrals = onSnapshot(
          query(referralsCollection, where('referrerUid', '==', uid)),
          (snap) => {
            const list: ReferralRecord[] = [];
            snap.forEach((docItem) => {
              list.push(
                parseReferralSnapshot(
                  docItem.id,
                  docItem.data() as Record<string, unknown>
                )
              );
            });
            setInvitedReferrals(
              list.sort((a, b) => b.createdAtMs - a.createdAtMs)
            );
          },
          (error) => {
            try {
              handleFirestoreError(error, OperationType.LIST, 'referrals');
            } catch (err) {
              setFatalError(err instanceof Error ? err : new Error(String(err)));
            }
          }
        );
      } catch (error) {
        if (cancelled) return;
        try {
          handleFirestoreError(error, OperationType.GET, userDocPath);
        } catch (err) {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    void initAndSubscribe();

    return () => {
      cancelled = true;
      unsubUser?.();
      unsubState?.();
      unsubSentP2P?.();
      unsubReceivedP2P?.();
      unsubMyUpline?.();
      unsubInvitedReferrals?.();
    };
  }, [appendLog, authReady, currentUser, showToast]);

  const persistMasternodeToCloud = useCallback(async () => {
    if (!currentUser || !cloudDataLoaded || isApplyingSnapshotRef.current) return;
    const uid = currentUser.uid;
    const stateDocPath = `masternodeStates/${uid}`;
    const stateRef = doc(db, 'masternodeStates', uid);
    const payload = serializeMasternodeState(
      uid,
      nodeStateRef.current,
      accessKeysRef.current,
      logsRef.current
    );

    try {
      if (masternodeDocExistsRef.current) {
        await updateDoc(stateRef, {
          activeKeyCode: payload.activeKeyCode,
          activeStakeAmount: payload.activeStakeAmount,
          isRunning: payload.isRunning,
          hasStarted: payload.hasStarted,
          contractStartedAt: payload.contractStartedAt,
          remainingSeconds: payload.remainingSeconds,
          sessionReward: payload.sessionReward,
          pendingReward: payload.pendingReward,
          autoClaimSeconds: payload.autoClaimSeconds,
          autoClaimCount: payload.autoClaimCount,
          totalAutoClaimed: payload.totalAutoClaimed,
          usdtBalance: payload.usdtBalance,
          bossxBalance: payload.bossxBalance,
          btcBalance: payload.btcBalance,
          lastTickAt: payload.lastTickAt,
          lastStoppedAtMs: payload.lastStoppedAtMs,
          dailyActivations: payload.dailyActivations,
          claimHistory: payload.claimHistory,
          accessKeys: payload.accessKeys,
          logs: payload.logs,
          depositHistory: payload.depositHistory,
          withdrawalHistory: payload.withdrawalHistory,
          marketHistory: payload.marketHistory,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(stateRef, {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        masternodeDocExistsRef.current = true;
      }
      lastSavedTimestampRef.current = Date.now();

      const committedStake =
        payload.accessKeys[0]?.stakeAmount &&
        payload.accessKeys[0].stakeAmount >= 10
          ? payload.accessKeys[0].stakeAmount
          : payload.activeStakeAmount >= 10
            ? payload.activeStakeAmount
            : 0;
      const upline = myUplineRef.current;
      if (
        committedStake >= 10 &&
        upline &&
        upline.rewardStatus === 'pending' &&
        upline.refereeStakeAmount === 0
      ) {
        const referralPath = `referrals/${uid}`;
        const rewardBossx = Number((committedStake * 0.05).toFixed(8));
        try {
          await updateDoc(doc(db, 'referrals', uid), {
            refereeStakeAmount: committedStake,
            rewardBossx,
            updatedAt: serverTimestamp(),
          });
          appendLog(
            'info',
            `Bonus referral 5% (${rewardBossx.toFixed(8)} BossX) untuk pengundang @${upline.referrerValidatorUid} telah aktif.`
          );
        } catch (refErr) {
          try {
            handleFirestoreError(refErr, OperationType.UPDATE, referralPath);
          } catch (wrappedRefErr) {
            setFatalError(
              wrappedRefErr instanceof Error
                ? wrappedRefErr
                : new Error(String(wrappedRefErr))
            );
          }
        }
      }
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, stateDocPath);
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }, [appendLog, cloudDataLoaded, currentUser]);

  useEffect(() => {
    if (!currentUser || !cloudDataLoaded || isApplyingSnapshotRef.current) return;
    const now = Date.now();
    const delayMs =
      nodeState.isRunning && now - lastSavedTimestampRef.current < 4500
        ? 4500
        : 350;
    const timer = window.setTimeout(() => {
      void persistMasternodeToCloud();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    accessKeys,
    cloudDataLoaded,
    currentUser,
    logs,
    nodeState,
    persistMasternodeToCloud,
  ]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem(STORAGE_KEYS.theme, theme);
  }, [theme]);

  const handleSetTheme = useCallback(
    (nextTheme: 'dark' | 'light') => {
      setTheme(nextTheme);
      if (currentUser && userProfile && userProfile.theme !== nextTheme) {
        const userDocPath = `users/${currentUser.uid}`;
        updateDoc(doc(db, 'users', currentUser.uid), {
          theme: nextTheme,
          updatedAt: serverTimestamp(),
        }).catch((error) => {
          try {
            handleFirestoreError(error, OperationType.UPDATE, userDocPath);
          } catch (err) {
            setFatalError(err instanceof Error ? err : new Error(String(err)));
          }
        });
      }
    },
    [currentUser, userProfile]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await persistMasternodeToCloud();
      await signOut(auth);
      showToast('Anda telah keluar dari akun.');
    } catch {
      showToast('Gagal keluar akun. Silakan coba lagi.');
    }
  }, [persistMasternodeToCloud, showToast]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.activeMenu, activeMenu);
  }, [activeMenu]);

  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileSidebarOpen]);

  /**
   * Continuous engine loop:
   * 1) Once `hasStarted` is true, `Masa Berlaku Validasi` (40.000.000s) ALWAYS counts down
   *    from `contractStartedAt` even while `isRunning` is false (e.g., missed daily activation after 06:00:00).
   * 2) Reward accrual & 60s Auto Claim ONLY run while `isRunning === true` and stop automatically at 06:00:00.
   */
  useEffect(() => {
    if (!nodeState.hasStarted || nodeState.remainingSeconds <= 0) return;

    const processTick = () => {
      const prev = nodeStateRef.current;
      if (!prev.hasStarted) return;

      const nowMs = Date.now();
      const nextRemainingSeconds = computeContractRemainingSeconds(
        prev.contractStartedAt,
        nowMs
      );
      const contractExpired = nextRemainingSeconds <= 0;

      // Case A: Node is OFF (e.g. stopped at 06:00:00 and user hasn't turned Power ON yet).
      // Contract validity STILL counts down, while rewards stay frozen at 0 accrual.
      if (!prev.isRunning) {
        if (nextRemainingSeconds !== prev.remainingSeconds) {
          setNodeState((curr) => ({
            ...curr,
            remainingSeconds: nextRemainingSeconds,
          }));
          if (contractExpired) {
            appendLog(
              'warning',
              'Masa Berlaku Validasi 40.000.000 detik telah habis · kontrak selesai.'
            );
            showToast('Masa kontrak 40.000.000 detik telah berakhir.');
          }
        }
        return;
      }

      // Case B: Node is ON (`isRunning === true`).
      const fromMs = prev.lastTickAt ?? nowMs - 1000;
      const sixAmBoundary = findFirstSixAmAfter(fromMs, nowMs);

      if (sixAmBoundary !== null) {
        const contractEndAtMs =
          prev.contractStartedAt !== null
            ? prev.contractStartedAt + CONTRACT_DURATION_SECONDS * 1000
            : sixAmBoundary;
        const effectiveStopMs = Math.min(sixAmBoundary, contractEndAtMs);
        const validSeconds = Math.max(0, Math.floor((effectiveStopMs - fromMs) / 1000));
        const accrued = advanceRewardSeconds(prev, validSeconds);
        const finalPending = accrued.pendingReward + accrued.sessionReward;

        const nextAutoClaimCount = prev.autoClaimCount + accrued.autoClaimedCycles;
        const nextTotalAutoClaimed =
          prev.totalAutoClaimed + accrued.autoClaimedTotal + accrued.sessionReward;

        setNodeState({
          ...prev,
          isRunning: false,
          remainingSeconds: nextRemainingSeconds,
          sessionReward: 0,
          pendingReward: finalPending,
          autoClaimSeconds: 60,
          autoClaimCount: nextAutoClaimCount,
          totalAutoClaimed: nextTotalAutoClaimed,
          lastTickAt: sixAmBoundary,
          lastStoppedAtMs: sixAmBoundary,
        });

        appendLog(
          'warning',
          `Auto-stop harian pukul 06:00:00 tercapai · validasi berhenti otomatis · ${accrued.sessionReward.toFixed(8)} BossX dipindah ke Reward Validasi · Masa Berlaku Validasi tetap berjalan mundur`,
          new Date(sixAmBoundary)
        );
        showToast('Validasi berhenti otomatis pukul 06:00:00. Klik Power ON lagi untuk lanjut.');
        return;
      }

      const elapsedSeconds = Math.max(0, Math.floor((nowMs - fromMs) / 1000));
      if (elapsedSeconds === 0 && !contractExpired) {
        return;
      }

      // Cap accrued reward if the 40M-second contract ended inside this interval
      const maxRewardSeconds = prev.remainingSeconds;
      const validRewardSeconds = Math.min(elapsedSeconds, maxRewardSeconds);
      const accrued = advanceRewardSeconds(prev, validRewardSeconds);
      const nextAutoClaimCount = prev.autoClaimCount + accrued.autoClaimedCycles;
      const nextTotalAutoClaimed = prev.totalAutoClaimed + accrued.autoClaimedTotal;

      setNodeState({
        ...prev,
        isRunning: !contractExpired,
        remainingSeconds: nextRemainingSeconds,
        sessionReward: contractExpired ? 0 : accrued.sessionReward,
        pendingReward: contractExpired
          ? accrued.pendingReward + accrued.sessionReward
          : accrued.pendingReward,
        autoClaimSeconds: contractExpired ? 60 : accrued.autoClaimSeconds,
        autoClaimCount: nextAutoClaimCount,
        totalAutoClaimed: nextTotalAutoClaimed,
        lastTickAt: nowMs,
      });

      if (contractExpired) {
        appendLog(
          'warning',
          'Masa Berlaku Validasi 40.000.000 detik telah habis · kontrak selesai.'
        );
        showToast('Masa kontrak 40.000.000 detik telah berakhir.');
        return;
      }

      if (accrued.autoClaimedCycles > 0) {
        const startMin = String(prev.autoClaimCount + 1).padStart(2, '0');
        const endMin = String(nextAutoClaimCount).padStart(2, '0');
        const cycleTag =
          accrued.autoClaimedCycles === 1 ? `#${endMin}` : `#${startMin}-#${endMin}`;

        appendLog(
          'success',
          `Auto-claim cycle ${cycleTag} done +${accrued.autoClaimedTotal.toFixed(8)} BossX dipindahkan ke Reward Validasi · #${nextTotalAutoClaimed.toFixed(8)} BossX`
        );
      }

      tickCountRef.current += 1;
      const tickNum = tickCountRef.current;
      const rewardRate = calculateRewardPerSecond(prev.activeStakeAmount);
      const hashrateVal = 46.2 + Math.random() * 4.5;
      const hashrate = hashrateVal.toFixed(2);
      const latency = Math.floor(14 + Math.random() * 19);

      if (tickNum % 15 === 0) {
        const acceptedTotal = Math.max(0, shareCountRef.current - 1);
        const temp = Math.floor(58 + Math.random() * 6);
        const fanRpm = Math.floor(3950 + Math.random() * 350);
        appendLog(
          'info',
          `Engine stats · avg=${hashrate} MH/s · accepted=${acceptedTotal} (100.0%) · ping=${latency}ms · temp=${temp}°C · fan=${fanRpm} RPM · pending=${accrued.pendingReward.toFixed(8)} BossX`
        );
      } else if (tickNum % 9 === 0) {
        blockHeightRef.current += 1;
        appendLog(
          'info',
          `Stratum detected new block · job=${getRandomHex(8)} · height=${blockHeightRef.current.toLocaleString('en-US')} · diff=1024 · nbits=1a03a7b4`
        );
      } else if (tickNum % 3 === 0) {
        const shareNo = String(shareCountRef.current).padStart(4, '0');
        shareCountRef.current += 1;
        appendLog(
          'success',
          `Share #${shareNo} accepted (${latency}ms) · diff=1024 · nonce=0x${getRandomHex(8)} · ${hashrate} MH/s · +${(rewardRate * 3).toFixed(8)} BossX`
        );
      }
    };

    processTick();
    const interval = window.setInterval(processTick, 1000);
    return () => window.clearInterval(interval);
  }, [nodeState.hasStarted, nodeState.isRunning, nodeState.remainingSeconds, appendLog, showToast]);

  const handleGenerateKey = useCallback(
    (
      stakeAmount: number
    ): {ok: boolean; message: string; keyItem?: AccessKeyItem} => {
      if (accessKeysRef.current.length >= 1) {
        appendLog(
          'error',
          'Pembelian Access Key ditolak · batas 1 akun hanya 1 Access Key.'
        );
        showToast('Batas 1 akun hanya 1 Access Key.');
        return {
          ok: false,
          message: 'Setiap akun hanya dapat membeli 1 Access Key.',
        };
      }

      const fee = 1;
      if (!Number.isFinite(stakeAmount) || stakeAmount < 10) {
        appendLog('error', 'Pembelian Access Key gagal · minimal stake adalah 10 BossX.');
        return {
          ok: false,
          message: 'Minimal stake untuk generate Access Key adalah 10 BossX.',
        };
      }

      const totalCost = stakeAmount + fee;
      const currentBalance = nodeStateRef.current.bossxBalance;
      if (currentBalance < totalCost) {
        appendLog(
          'error',
          `Pembelian Access Key gagal · saldo tidak cukup (butuh ${totalCost.toFixed(2)} BossX).`
        );
        return {
          ok: false,
          message: `Saldo BossX tidak cukup. Dibutuhkan ${totalCost.toFixed(2)} BossX (termasuk fee 1.00 BossX).`,
        };
      }

      const newKey: AccessKeyItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        code: generateAccessKeyCode(25),
        stakeAmount,
        fee,
        status: 'unused',
        createdAt: formatLogTimestamp(new Date()),
      };

      setNodeState((prev) => ({
        ...prev,
        bossxBalance: Math.max(0, prev.bossxBalance - totalCost),
      }));
      setAccessKeys([newKey]);

      const ratePerSec = calculateRewardPerSecond(stakeAmount);
      appendLog(
        'success',
        `Beli Access Key berhasil · code=${newKey.code} · stake=${stakeAmount.toFixed(2)} BossX · fee=1.00 BossX · rate=${ratePerSec.toFixed(8)} BossX/dtk`
      );
      showToast('Access Key 25 karakter berhasil dibeli.');
      return {
        ok: true,
        message: `Access Key berhasil dibuat dengan stake ${stakeAmount.toFixed(2)} BossX (fee 1.00 BossX).`,
        keyItem: newKey,
      };
    },
    [appendLog, showToast]
  );

  const handleRedeemKey = useCallback(
    (rawCode: string): {ok: boolean; message: string} => {
      const cleaned = rawCode.trim().toUpperCase();
      if (cleaned.length < 6) {
        appendLog(
          'error',
          'Redeem ditolak · format kode Access Key tidak valid.'
        );
        return {
          ok: false,
          message: 'Masukkan kode Access Key 25 karakter yang valid.',
        };
      }

      if (nodeStateRef.current.activeKeyCode) {
        appendLog(
          'error',
          'Redeem ditolak · akun sudah memiliki kontrak Access Key aktif.'
        );
        return {
          ok: false,
          message: 'Akun ini sudah memiliki Access Key aktif (batas 1 akun 1 key).',
        };
      }

      const existingKey = accessKeysRef.current.find(
        (item) => item.code === cleaned
      );

      if (!existingKey) {
        appendLog(
          'error',
          `Redeem ditolak · kode ${cleaned} tidak ditemukan. Beli dulu di menu Access Key.`
        );
        return {
          ok: false,
          message: 'Kode Access Key tidak ditemukan. Beli terlebih dahulu di menu Access Key.',
        };
      }

      if (existingKey.status === 'redeemed') {
        appendLog(
          'error',
          `Redeem ditolak · Access Key ${cleaned} sudah pernah digunakan (hangus).`
        );
        showToast('Access Key ini sudah pernah digunakan.');
        return {
          ok: false,
          message: 'Access Key ini sudah pernah digunakan dan telah hangus.',
        };
      }

      const nowText = formatLogTimestamp(new Date());
      setAccessKeys((prev) =>
        prev.map((item) =>
          item.id === existingKey.id
            ? {...item, status: 'redeemed', redeemedAt: nowText}
            : item
        )
      );

      setNodeState((prev) => ({
        ...prev,
        activeKeyCode: cleaned,
        activeStakeAmount: existingKey.stakeAmount,
        isRunning: false,
        hasStarted: false,
        contractStartedAt: null,
        remainingSeconds: CONTRACT_DURATION_SECONDS,
        sessionReward: 0,
        autoClaimSeconds: 60,
        autoClaimCount: 0,
        totalAutoClaimed: 0,
        lastTickAt: null,
        lastStoppedAtMs: null,
        dailyActivations: [],
      }));
      appendLog(
        'success',
        `Redeem Access Key ${cleaned} berhasil · stake=${existingKey.stakeAmount.toFixed(2)} BossX · kontrak 40.000.000 detik siap · klik Power ON`
      );
      showToast('Redeem berhasil! Klik tombol Power untuk memulai validasi.');
      return {
        ok: true,
        message: 'Redeem berhasil. Klik tombol Power pada dial untuk memulai.',
      };
    },
    [appendLog, showToast]
  );

  const handleToggleRunning = useCallback(() => {
    const prev = nodeStateRef.current;

    if (!prev.activeKeyCode) {
      appendLog(
        'warning',
        'Power ON ditunda · belum ada Access Key yang di-redeem pada akun ini.'
      );
      showToast('Redeem Access Key terlebih dahulu sebelum menyalakan Power.');
      return;
    }

    if (prev.isRunning) {
      showToast(
        'Validasi sedang berjalan dan tidak dapat dimatikan manual (Auto-stop pukul 06:00:00).'
      );
      return;
    }

    const now = new Date();
    if (now.getHours() === 6 && now.getMinutes() === 0 && now.getSeconds() === 0) {
      appendLog(
        'warning',
        'Power ON ditunda 1 detik · proses auto-stop 06:00:00 sedang berlangsung (aktifkan mulai 06:00:01).'
      );
      showToast('Auto-stop pukul 06:00:00 sedang berlangsung. Aktifkan lagi pukul 06:00:01.');
      return;
    }

    const nowMs = now.getTime();
    const currentRemaining = prev.hasStarted
      ? computeContractRemainingSeconds(prev.contractStartedAt, nowMs)
      : CONTRACT_DURATION_SECONDS;

    if (currentRemaining <= 0) {
      appendLog('error', 'Worker start aborted · masa kontrak 40.000.000 detik telah habis.');
      showToast('Durasi kontrak Access Key sudah habis.');
      return;
    }

    const isFirstStart = !prev.hasStarted;
    const rewardRate = calculateRewardPerSecond(prev.activeStakeAmount);

    let delaySeconds = 0;
    if (!isFirstStart && prev.lastStoppedAtMs !== null) {
      if (nowMs > prev.lastStoppedAtMs + 1000) {
        delaySeconds = Math.max(0, Math.floor((nowMs - prev.lastStoppedAtMs) / 1000));
      }
    }
    const estimatedMissedReward = delaySeconds * rewardRate;
    const activationRecord: DailyActivationRecord = {
      id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      dateKey: formatDateKey(now),
      activatedAtMs: nowMs,
      activatedAtText: formatLogTimestamp(now),
      isFirstEver: isFirstStart,
      delaySeconds,
      estimatedMissedReward,
    };

    setNodeState((curr) => ({
      ...curr,
      isRunning: true,
      hasStarted: true,
      contractStartedAt: curr.contractStartedAt ?? nowMs,
      remainingSeconds: currentRemaining,
      lastTickAt: nowMs,
      lastStoppedAtMs: null,
      dailyActivations: [...curr.dailyActivations, activationRecord].slice(-90),
    }));

    if (isFirstStart) {
      appendLog(
        'info',
        `Power ON pertama kali · kontrak 40.000.000 detik mulai berjalan mundur tanpa henti · rate=${rewardRate.toFixed(8)} BossX/dtk`
      );
    } else {
      const delayInfo =
        delaySeconds > 0
          ? ` · terlambat ${formatDelayDuration(delaySeconds)}`
          : ' · tepat waktu';
      appendLog(
        'info',
        `Power ON · aktivasi ulang validasi${delayInfo} · sisa kontrak ${currentRemaining.toLocaleString('id-ID')} detik · rate=${rewardRate.toFixed(8)} BossX/dtk`
      );
    }
    appendLog(
      'info',
      `Stratum connected stratum+tcp://node.bossx.io:3333 · worker=001x.validator authorized · diff=1024 · job=${getRandomHex(8)}`
    );

    showToast('Validasi Masternode BossX dimulai (berhenti otomatis pukul 06:00:00).');
  }, [appendLog, showToast]);

  const handleClaimToWallet = useCallback(() => {
    const prev = nodeStateRef.current;
    if (prev.pendingReward <= 0) {
      appendLog('warning', 'Claim dibatalkan · saldo Reward Validasi masih 0.00000000 BossX.');
      showToast('Belum ada reward validasi untuk diklaim.');
      return;
    }
    const now = new Date();
    const claimedAmount = prev.pendingReward;
    const claimEntry: ClaimRecord = {
      id: `${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
      amount: claimedAmount,
      claimedAtMs: now.getTime(),
      claimedAtText: formatLogTimestamp(now),
    };

    setNodeState((curr) => ({
      ...curr,
      bossxBalance: curr.bossxBalance + claimedAmount,
      pendingReward: 0,
      claimHistory: [...curr.claimHistory, claimEntry].slice(-100),
    }));
    appendLog(
      'success',
      `Claim to Wallet tx=${getRandomHex(12)} · +${claimedAmount.toFixed(8)} BossX masuk ke My Wallet Balance`
    );
    showToast(`${claimedAmount.toFixed(8)} BossX berhasil diklaim ke wallet.`);
  }, [appendLog, showToast]);

  const handleWithdraw = useCallback(
    (params: {
      asset: DepositAsset;
      network: 'TRC20' | 'BEP20';
      destinationAddress: string;
      amount: number;
    }): {ok: boolean; message: string; record?: WithdrawalRecord} => {
      const {asset, network, destinationAddress, amount} = params;
      const trimmedAddress = destinationAddress.trim();

      const validNetwork =
        asset === 'BOSSX'
          ? network === 'TRC20'
          : network === 'TRC20' || network === 'BEP20';
      if (!validNetwork) {
        return {
          ok: false,
          message: `Jaringan ${network} tidak didukung untuk aset ${asset}.`,
        };
      }

      const isAddressValid =
        network === 'TRC20'
          ? /^T[1-9A-HJ-NP-Za-km-z]{25,41}$/.test(trimmedAddress)
          : /^0x[a-fA-F0-9]{40}$/.test(trimmedAddress);
      if (!isAddressValid) {
        return {
          ok: false,
          message:
            network === 'TRC20'
              ? 'Alamat tujuan TRON (TRC20) tidak valid. Pastikan diawali huruf T.'
              : 'Alamat tujuan BNB Smart Chain (BEP20) tidak valid. Pastikan diawali 0x.',
        };
      }

      const fee = asset === 'BOSSX' ? 0.5 : network === 'TRC20' ? 1 : 0.5;
      const minWithdraw = asset === 'BOSSX' ? 1 : 10;

      if (!Number.isFinite(amount) || amount < minWithdraw) {
        return {
          ok: false,
          message: `Minimal penarikan adalah ${minWithdraw} ${asset}.`,
        };
      }

      if (amount <= fee) {
        return {
          ok: false,
          message: `Nominal penarikan harus lebih besar dari biaya jaringan (${fee} ${asset}).`,
        };
      }

      const prev = nodeStateRef.current;
      const availableBalance =
        asset === 'BOSSX' ? prev.bossxBalance : prev.usdtBalance;
      if (amount > availableBalance) {
        appendLog(
          'error',
          `Withdrawal ${asset} (${network}) ditolak · saldo ${asset} tidak mencukupi.`
        );
        return {
          ok: false,
          message: `Saldo ${asset} tidak mencukupi untuk penarikan ini.`,
        };
      }

      const now = new Date();
      const netAmount = Math.max(0, amount - fee);
      const record: WithdrawalRecord = {
        id: `${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
        asset,
        network,
        destinationAddress: trimmedAddress,
        amount,
        fee,
        netAmount,
        txHash: `0x${getRandomHex(16)}`,
        createdAtMs: now.getTime(),
        createdAtText: formatLogTimestamp(now),
        status: 'completed',
      };

      setNodeState((curr) => ({
        ...curr,
        bossxBalance:
          asset === 'BOSSX'
            ? Math.max(0, curr.bossxBalance - amount)
            : curr.bossxBalance,
        usdtBalance:
          asset === 'USDT'
            ? Math.max(0, curr.usdtBalance - amount)
            : curr.usdtBalance,
        withdrawalHistory: [...curr.withdrawalHistory, record].slice(-100),
      }));

      const formattedAmount =
        asset === 'BOSSX' ? amount.toFixed(8) : amount.toFixed(2);
      const formattedNet =
        asset === 'BOSSX' ? netAmount.toFixed(8) : netAmount.toFixed(2);

      appendLog(
        'success',
        `Withdrawal ${formattedAmount} ${asset} (${network}) ke ${trimmedAddress} berhasil · bersih=${formattedNet} ${asset} · tx=${record.txHash}`
      );
      showToast(`Withdrawal ${formattedAmount} ${asset} berhasil dikirim.`);

      return {
        ok: true,
        message: `Penarikan ${formattedAmount} ${asset} (${network}) berhasil dikirim. Estimasi diterima ${formattedNet} ${asset}.`,
        record,
      };
    },
    [appendLog, showToast]
  );

  const handleLookupP2PRecipient = useCallback(
    async (
      rawHandle: string
    ): Promise<{
      ok: boolean;
      message?: string;
      recipient?: ValidatorDirectoryProfile;
    }> => {
      if (!currentUser) {
        return {ok: false, message: 'Sesi login tidak aktif.'};
      }
      const handle = rawHandle.trim().replace(/^@+/, '').toLowerCase();
      if (!/^[a-z0-9_\-]{1,24}$/.test(handle)) {
        return {
          ok: false,
          message:
            'Format @uid tidak valid. Gunakan huruf, angka, garis bawah, atau tanda hubung.',
        };
      }

      const dirPath = `validatorDirectory/${handle}`;
      try {
        const snap = await getDoc(doc(db, 'validatorDirectory', handle));
        if (!snap.exists()) {
          return {
            ok: false,
            message: `Pengguna dengan @${handle} tidak ditemukan. Pastikan akun tujuan sudah pernah login.`,
          };
        }
        const data = snap.data();
        const recipientUid = typeof data.uid === 'string' ? data.uid : '';
        if (!recipientUid) {
          return {ok: false, message: `Data @${handle} tidak lengkap.`};
        }
        if (recipientUid === currentUser.uid) {
          return {
            ok: false,
            message: 'Tidak dapat mengirim transfer P2P ke akun Anda sendiri.',
          };
        }
        return {
          ok: true,
          recipient: {
            uid: recipientUid,
            validatorUid:
              typeof data.validatorUid === 'string'
                ? data.validatorUid
                : handle,
            displayName:
              typeof data.displayName === 'string'
                ? data.displayName
                : 'Validator BossX',
            photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
          },
        };
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, dirPath);
        } catch (wrappedErr) {
          return {
            ok: false,
            message:
              wrappedErr instanceof Error
                ? wrappedErr.message
                : 'Gagal memeriksa @uid tujuan.',
          };
        }
        return {ok: false, message: 'Gagal memeriksa @uid tujuan.'};
      }
    },
    [currentUser]
  );

  const handleSendP2PTransfer = useCallback(
    async (params: {
      recipientHandle: string;
      amount: number;
      note: string;
    }): Promise<{ok: boolean; message: string}> => {
      if (!currentUser) {
        return {ok: false, message: 'Silakan login terlebih dahulu.'};
      }
      const cleanHandle = params.recipientHandle
        .trim()
        .replace(/^@+/, '')
        .toLowerCase();
      if (!/^[a-z0-9_\-]{1,24}$/.test(cleanHandle)) {
        return {ok: false, message: 'Format @uid penerima tidak valid.'};
      }

      const amount = params.amount;
      if (!Number.isFinite(amount) || amount < 0.01 || amount > 100_000_000) {
        return {
          ok: false,
          message: 'Nominal transfer harus antara 0.01 hingga 100.000.000 BossX.',
        };
      }

      const senderProfile =
        userProfile ??
        buildFallbackProfile(currentUser, authIntentRef.current, themeRef.current);
      const senderHandle = senderProfile.validatorUid
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_\-]/g, '')
        .slice(0, 24) || '001x';
      const senderDisplayName =
        (senderProfile.displayName || 'Validator BossX').trim().slice(0, 80) ||
        'Validator BossX';
      const cleanNote = params.note.trim().slice(0, 140);

      const dirRef = doc(db, 'validatorDirectory', cleanHandle);
      const stateRef = doc(db, 'masternodeStates', currentUser.uid);
      const transferId = `p2p_${Date.now()}_${getRandomHex(8)}`;
      const transferRef = doc(db, 'p2pTransfers', transferId);

      try {
        const result = await runTransaction(db, async (tx) => {
          const [dirSnap, stateSnap] = await Promise.all([
            tx.get(dirRef),
            tx.get(stateRef),
          ]);

          if (!dirSnap.exists()) {
            throw new Error(
              `PENERIMA_TIDAK_DITEMUKAN:@${cleanHandle} belum terdaftar atau belum pernah login.`
            );
          }

          const dirData = dirSnap.data();
          const recipientUid =
            typeof dirData.uid === 'string' ? dirData.uid : '';
          const recipientDisplayName =
            (typeof dirData.displayName === 'string'
              ? dirData.displayName
              : 'Validator BossX'
            )
              .trim()
              .slice(0, 80) || 'Validator BossX';

          if (!recipientUid || recipientUid === currentUser.uid) {
            throw new Error(
              'PENERIMA_TIDAK_VALID:Tidak dapat mengirim ke akun milik sendiri.'
            );
          }

          if (!stateSnap.exists()) {
            throw new Error(
              'STATE_TIDAK_DITEMUKAN:Data dompet Anda belum siap. Silakan coba lagi.'
            );
          }

          const currentBossxBalance = Number(stateSnap.data().bossxBalance ?? 0);
          if (amount > currentBossxBalance) {
            throw new Error(
              'SALDO_TIDAK_CUKUP:Saldo BossX Anda tidak mencukupi untuk transfer P2P ini.'
            );
          }

          tx.update(stateRef, {
            bossxBalance: Math.max(0, currentBossxBalance - amount),
            updatedAt: serverTimestamp(),
          });

          tx.set(transferRef, {
            id: transferId,
            senderUid: currentUser.uid,
            senderValidatorUid: senderHandle,
            senderDisplayName,
            recipientUid,
            recipientValidatorUid: cleanHandle,
            recipientDisplayName,
            asset: 'BOSSX',
            amount,
            note: cleanNote,
            status: 'sent',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          return {recipientDisplayName};
        });

        appendLog(
          'success',
          `Transfer P2P ${amount.toFixed(8)} BossX ke @${cleanHandle} (${result.recipientDisplayName}) berhasil · tx=${transferId}`
        );
        showToast(
          `Berhasil kirim ${amount.toFixed(8)} BossX ke @${cleanHandle}.`
        );
        return {
          ok: true,
          message: `Transfer ${amount.toFixed(8)} BossX ke @${cleanHandle} (${result.recipientDisplayName}) berhasil dikirim.`,
        };
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : String(err);
        if (
          rawMessage.startsWith('PENERIMA_TIDAK_DITEMUKAN:') ||
          rawMessage.startsWith('PENERIMA_TIDAK_VALID:') ||
          rawMessage.startsWith('STATE_TIDAK_DITEMUKAN:') ||
          rawMessage.startsWith('SALDO_TIDAK_CUKUP:')
        ) {
          const cleanMsg = rawMessage.split(':').slice(1).join(':');
          appendLog('error', `Transfer P2P ke @${cleanHandle} ditolak · ${cleanMsg}`);
          return {ok: false, message: cleanMsg};
        }

        try {
          handleFirestoreError(
            err,
            OperationType.WRITE,
            `p2pTransfers/${transferId}`
          );
        } catch (wrappedErr) {
          return {
            ok: false,
            message:
              wrappedErr instanceof Error
                ? wrappedErr.message
                : 'Transfer P2P gagal diproses.',
          };
        }
        return {ok: false, message: 'Transfer P2P gagal diproses.'};
      }
    },
    [appendLog, currentUser, showToast, userProfile]
  );

  const handleBindReferrer = useCallback(
    async (rawCode: string): Promise<{ok: boolean; message: string}> => {
      if (!currentUser) {
        return {ok: false, message: 'Silakan login terlebih dahulu.'};
      }

      const cleanCode = rawCode.trim().replace(/^@+/, '').toLowerCase();
      if (!/^[a-z0-9_\-]{1,24}$/.test(cleanCode)) {
        return {
          ok: false,
          message:
            'Format kode referral @uid tidak valid. Gunakan huruf, angka, garis bawah, atau tanda hubung.',
        };
      }

      const myProfile =
        userProfile ??
        buildFallbackProfile(currentUser, authIntentRef.current, themeRef.current);
      const myValidatorHandle =
        myProfile.validatorUid
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_\-]/g, '')
          .slice(0, 24) || '001x';
      const myDisplayName =
        (myProfile.displayName || 'Validator BossX').trim().slice(0, 80) ||
        'Validator BossX';

      if (cleanCode === myValidatorHandle) {
        return {
          ok: false,
          message: 'Tidak dapat menggunakan kode referral milik sendiri.',
        };
      }

      const dirRef = doc(db, 'validatorDirectory', cleanCode);
      const myReferralRef = doc(db, 'referrals', currentUser.uid);
      const myStateRef = doc(db, 'masternodeStates', currentUser.uid);

      try {
        const result = await runTransaction(db, async (tx) => {
          const [existingRefSnap, dirSnap, myStateSnap] = await Promise.all([
            tx.get(myReferralRef),
            tx.get(dirRef),
            tx.get(myStateRef),
          ]);

          if (existingRefSnap.exists()) {
            throw new Error(
              'SUDAH_TERKAIT:Akun Anda sudah memiliki pengundang referral yang terdaftar.'
            );
          }

          if (!dirSnap.exists()) {
            throw new Error(
              `KODE_TIDAK_DITEMUKAN:Kode referral @${cleanCode} tidak ditemukan. Pastikan pengundang sudah pernah login.`
            );
          }

          const dirData = dirSnap.data();
          const referrerUid =
            typeof dirData.uid === 'string' ? dirData.uid : '';
          const referrerDisplayName =
            (typeof dirData.displayName === 'string'
              ? dirData.displayName
              : 'Validator BossX'
            )
              .trim()
              .slice(0, 80) || 'Validator BossX';

          if (!referrerUid || referrerUid === currentUser.uid) {
            throw new Error(
              'REFERRER_TIDAK_VALID:Tidak dapat menautkan akun milik sendiri sebagai pengundang.'
            );
          }

          const stateData = myStateSnap.exists() ? myStateSnap.data() : {};
          const stateKeys = Array.isArray(stateData.accessKeys)
            ? (stateData.accessKeys as Array<{stakeAmount?: unknown}>)
            : [];
          const firstKeyStake =
            stateKeys.length > 0 && typeof stateKeys[0]?.stakeAmount === 'number'
              ? Number(stateKeys[0].stakeAmount)
              : 0;
          const activeStake =
            typeof stateData.activeStakeAmount === 'number'
              ? Number(stateData.activeStakeAmount)
              : 0;
          const verifiedStake =
            firstKeyStake >= 10
              ? firstKeyStake
              : activeStake >= 10
                ? activeStake
                : 0;
          const rewardBossx =
            verifiedStake >= 10
              ? Number((verifiedStake * 0.05).toFixed(8))
              : 0;

          tx.set(myReferralRef, {
            refereeUid: currentUser.uid,
            refereeValidatorUid: myValidatorHandle,
            refereeDisplayName: myDisplayName,
            referrerUid,
            referrerValidatorUid: cleanCode,
            referrerDisplayName,
            refereeStakeAmount: verifiedStake,
            rewardBossx,
            rewardStatus: 'pending',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          return {referrerDisplayName};
        });

        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(STORAGE_KEYS.pendingRefCode);
        }

        appendLog(
          'success',
          `Kode referral @${cleanCode} (${result.referrerDisplayName}) berhasil dikaitkan ke akun Anda.`
        );
        showToast(
          `Berhasil terhubung dengan pengundang @${cleanCode} (${result.referrerDisplayName}).`
        );
        return {
          ok: true,
          message: `Kode referral @${cleanCode} (${result.referrerDisplayName}) berhasil ditautkan secara permanen.`,
        };
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : String(err);
        if (
          rawMessage.startsWith('SUDAH_TERKAIT:') ||
          rawMessage.startsWith('KODE_TIDAK_DITEMUKAN:') ||
          rawMessage.startsWith('REFERRER_TIDAK_VALID:')
        ) {
          const cleanMsg = rawMessage.split(':').slice(1).join(':');
          return {ok: false, message: cleanMsg};
        }

        try {
          handleFirestoreError(
            err,
            OperationType.CREATE,
            `referrals/${currentUser.uid}`
          );
        } catch (wrappedErr) {
          return {
            ok: false,
            message:
              wrappedErr instanceof Error
                ? wrappedErr.message
                : 'Gagal menautkan kode referral.',
          };
        }
        return {ok: false, message: 'Gagal menautkan kode referral.'};
      }
    },
    [appendLog, currentUser, showToast, userProfile]
  );

  useEffect(() => {
    if (
      !currentUser ||
      !cloudDataLoaded ||
      !referralLoaded ||
      !userProfile ||
      myUpline !== null ||
      autoBoundRefAttemptedRef.current
    ) {
      return;
    }

    const pendingCode =
      typeof window !== 'undefined'
        ? window.localStorage.getItem(STORAGE_KEYS.pendingRefCode)
        : null;
    if (!pendingCode) return;

    autoBoundRefAttemptedRef.current = true;
    const cleanPending = pendingCode.trim().replace(/^@+/, '').toLowerCase();
    const myHandle = userProfile.validatorUid.trim().toLowerCase();
    if (!cleanPending || cleanPending === myHandle) {
      window.localStorage.removeItem(STORAGE_KEYS.pendingRefCode);
      return;
    }

    void handleBindReferrer(cleanPending).then((res) => {
      if (!res.ok) {
        window.localStorage.removeItem(STORAGE_KEYS.pendingRefCode);
      }
    });
  }, [
    cloudDataLoaded,
    currentUser,
    handleBindReferrer,
    myUpline,
    referralLoaded,
    userProfile,
  ]);

  const handleClaimReferralBonus = useCallback(
    async (refereeUids?: string[]): Promise<{ok: boolean; message: string}> => {
      if (!currentUser) {
        return {ok: false, message: 'Silakan login terlebih dahulu.'};
      }

      const targets = invitedReferrals.filter(
        (item) =>
          item.rewardStatus === 'pending' &&
          item.rewardBossx > 0 &&
          item.referrerUid === currentUser.uid &&
          (!refereeUids || refereeUids.includes(item.refereeUid))
      );

      if (targets.length === 0) {
        return {
          ok: false,
          message: 'Belum ada bonus referral 5% yang siap diklaim.',
        };
      }

      const stateRef = doc(db, 'masternodeStates', currentUser.uid);
      let totalClaimed = 0;
      let claimedCount = 0;

      for (const item of targets) {
        const referralRef = doc(db, 'referrals', item.refereeUid);
        const referralPath = `referrals/${item.refereeUid}`;

        try {
          const claimedAmount = await runTransaction(db, async (tx) => {
            const [refSnap, stateSnap] = await Promise.all([
              tx.get(referralRef),
              tx.get(stateRef),
            ]);

            if (!refSnap.exists() || !stateSnap.exists()) {
              return 0;
            }

            const refData = refSnap.data();
            if (
              refData.referrerUid !== currentUser.uid ||
              refData.rewardStatus !== 'pending'
            ) {
              return 0;
            }

            const rewardAmount = Number(refData.rewardBossx ?? 0);
            if (!Number.isFinite(rewardAmount) || rewardAmount <= 0) {
              return 0;
            }

            const currentBossx = Number(stateSnap.data().bossxBalance ?? 0);
            tx.update(stateRef, {
              bossxBalance: Math.max(0, currentBossx + rewardAmount),
              updatedAt: serverTimestamp(),
            });
            tx.update(referralRef, {
              rewardStatus: 'claimed',
              updatedAt: serverTimestamp(),
            });

            return rewardAmount;
          });

          if (claimedAmount > 0) {
            totalClaimed += claimedAmount;
            claimedCount += 1;
          }
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.WRITE, referralPath);
          } catch (wrappedErr) {
            return {
              ok: false,
              message:
                wrappedErr instanceof Error
                  ? wrappedErr.message
                  : 'Gagal mengklaim bonus referral.',
            };
          }
        }
      }

      if (claimedCount === 0) {
        return {
          ok: false,
          message: 'Bonus referral sudah diklaim sebelumnya atau belum tersedia.',
        };
      }

      appendLog(
        'success',
        `Klaim bonus referral berhasil · +${totalClaimed.toFixed(8)} BossX (${claimedCount} undangan) masuk ke My Wallet Balance`
      );
      showToast(
        `Berhasil klaim +${totalClaimed.toFixed(8)} BossX bonus referral!`
      );

      return {
        ok: true,
        message: `Berhasil mengklaim ${totalClaimed.toFixed(8)} BossX dari ${claimedCount} validator undangan ke My Wallet Balance.`,
      };
    },
    [appendLog, currentUser, invitedReferrals, showToast]
  );

  const handleExecuteMarketTrade = useCallback(
    (params: {
      pair: InternalMarketPair;
      side: MarketOrderSide;
      orderType: MarketOrderType;
      price: number;
      amount: number;
    }): {ok: boolean; message: string; order?: MarketOrderRecord} => {
      const {pair, side, orderType, price, amount} = params;
      if (!Number.isFinite(price) || price <= 0) {
        return {ok: false, message: 'Harga eksekusi harus lebih besar dari 0.'};
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        return {ok: false, message: 'Jumlah order harus lebih besar dari 0.'};
      }

      const feeRate = 0.001; // 0.10%
      const totalUsdt = Number((amount * price).toFixed(8));
      if (!Number.isFinite(totalUsdt) || totalUsdt <= 0) {
        return {ok: false, message: 'Total nilai transaksi tidak valid.'};
      }

      const current = nodeStateRef.current;
      const baseAsset = pair === 'BOSSX/USDT' ? 'BOSSX' : 'BTC';
      const now = new Date();
      const nowMs = now.getTime();

      if (side === 'buy') {
        if (current.usdtBalance + 1e-10 < totalUsdt) {
          return {
            ok: false,
            message: `Saldo USDT tidak mencukupi. Dibutuhkan ${totalUsdt.toFixed(4)} USDT.`,
          };
        }
        const feeBase = Number((amount * feeRate).toFixed(8));
        const netBase = Number(Math.max(0, amount - feeBase).toFixed(8));
        const orderRecord: MarketOrderRecord = {
          id: `mkt-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
          pair,
          side,
          orderType,
          price,
          amount,
          totalUsdt,
          fee: feeBase,
          feeAsset: baseAsset,
          createdAtMs: nowMs,
          createdAtText: formatLogTimestamp(now),
          status: 'filled',
        };

        setNodeState((prev) => ({
          ...prev,
          usdtBalance: Number(Math.max(0, prev.usdtBalance - totalUsdt).toFixed(8)),
          bossxBalance:
            pair === 'BOSSX/USDT'
              ? Number((prev.bossxBalance + netBase).toFixed(8))
              : prev.bossxBalance,
          btcBalance:
            pair === 'BTC/USDT'
              ? Number((prev.btcBalance + netBase).toFixed(8))
              : prev.btcBalance,
          marketHistory: [orderRecord, ...prev.marketHistory].slice(0, 100),
        }));

        const decimals = baseAsset === 'BTC' ? 7 : 4;
        const msg = `Beli ${netBase.toFixed(decimals)} ${baseAsset} (${pair}) @ $${price.toLocaleString('en-US', {maximumFractionDigits: 4})} sukses · ${totalUsdt.toFixed(4)} USDT terpakai.`;
        appendLog('success', `Internal Market: ${msg}`, now);
        showToast(msg);
        return {ok: true, message: msg, order: orderRecord};
      }

      const availableBase =
        pair === 'BOSSX/USDT' ? current.bossxBalance : current.btcBalance;
      if (availableBase + 1e-10 < amount) {
        return {
          ok: false,
          message: `Saldo ${baseAsset} tidak mencukupi. Tersedia ${availableBase.toFixed(baseAsset === 'BTC' ? 7 : 4)} ${baseAsset}.`,
        };
      }

      const feeUsdt = Number((totalUsdt * feeRate).toFixed(8));
      const netUsdt = Number(Math.max(0, totalUsdt - feeUsdt).toFixed(8));
      const orderRecord: MarketOrderRecord = {
        id: `mkt-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
        pair,
        side,
        orderType,
        price,
        amount,
        totalUsdt,
        fee: feeUsdt,
        feeAsset: 'USDT',
        createdAtMs: nowMs,
        createdAtText: formatLogTimestamp(now),
        status: 'filled',
      };

      setNodeState((prev) => ({
        ...prev,
        usdtBalance: Number((prev.usdtBalance + netUsdt).toFixed(8)),
        bossxBalance:
          pair === 'BOSSX/USDT'
            ? Number(Math.max(0, prev.bossxBalance - amount).toFixed(8))
            : prev.bossxBalance,
        btcBalance:
          pair === 'BTC/USDT'
            ? Number(Math.max(0, prev.btcBalance - amount).toFixed(8))
            : prev.btcBalance,
        marketHistory: [orderRecord, ...prev.marketHistory].slice(0, 100),
      }));

      const decimals = baseAsset === 'BTC' ? 7 : 4;
      const msg = `Jual ${amount.toFixed(decimals)} ${baseAsset} (${pair}) @ $${price.toLocaleString('en-US', {maximumFractionDigits: 4})} sukses · +${netUsdt.toFixed(4)} USDT masuk ke saldo.`;
      appendLog('success', `Internal Market: ${msg}`, now);
      showToast(msg);
      return {ok: true, message: msg, order: orderRecord};
    },
    [appendLog, showToast]
  );

  const handleResetState = useCallback(() => {
    setNodeState(DEFAULT_NODE_STATE);
    setAccessKeys([]);
    tickCountRef.current = 0;
    shareCountRef.current = 1;
    appendLog('info', 'State berhasil direset untuk testing · saldo virtual 1000 BossX.');
    showToast('State masternode berhasil direset.');
  }, [appendLog, showToast]);

  const handleClearLogs = useCallback(() => {
    setLogs([]);
    showToast('Log engine dibersihkan.');
  }, [showToast]);

  const activeRewardPerSecond = calculateRewardPerSecond(nodeState.activeStakeAmount);

  const agentTelemetry: AgentTelemetryPayload = useMemo(() => {
    const now = new Date();
    const nowMs = now.getTime();
    const primaryKey = accessKeys[0] ?? null;

    let currentDelaySeconds = 0;
    if (
      !nodeState.isRunning &&
      nodeState.hasStarted &&
      nodeState.remainingSeconds > 0 &&
      nodeState.lastStoppedAtMs !== null
    ) {
      if (nowMs > nodeState.lastStoppedAtMs + 1000) {
        currentDelaySeconds = Math.max(
          0,
          Math.floor((nowMs - nodeState.lastStoppedAtMs) / 1000)
        );
      }
    }

    const totalClaimedAmount = nodeState.claimHistory.reduce(
      (sum, item) => sum + item.amount,
      0
    );

    const pastDelaySeconds = nodeState.dailyActivations.reduce(
      (sum, item) => sum + item.delaySeconds,
      0
    );
    const pastMissedReward = nodeState.dailyActivations.reduce(
      (sum, item) => sum + item.estimatedMissedReward,
      0
    );
    const contractElapsedSeconds = nodeState.hasStarted
      ? Math.max(0, CONTRACT_DURATION_SECONDS - nodeState.remainingSeconds)
      : 0;
    const totalDelaySeconds = pastDelaySeconds + currentDelaySeconds;
    const activeValidationSeconds = Math.max(
      0,
      contractElapsedSeconds - totalDelaySeconds
    );
    const efficiencyPercent =
      contractElapsedSeconds > 0
        ? Math.min(100, (activeValidationSeconds / contractElapsedSeconds) * 100)
        : 100;
    const currentMissedReward = currentDelaySeconds * activeRewardPerSecond;
    const totalMissedReward = pastMissedReward + currentMissedReward;
    const earnedSoFar = nodeState.totalAutoClaimed + nodeState.sessionReward;
    const projectedEndReward =
      earnedSoFar + nodeState.remainingSeconds * activeRewardPerSecond;
    const maxTheoreticalReward = CONTRACT_DURATION_SECONDS * activeRewardPerSecond;

    const totalActivations = nodeState.dailyActivations.length;
    const onTimeCount = nodeState.dailyActivations.filter(
      (item) => item.delaySeconds === 0
    ).length;
    const lateCount = totalActivations - onTimeCount;

    const sortedBest = [...nodeState.dailyActivations].sort(
      (a, b) => a.delaySeconds - b.delaySeconds || a.activatedAtMs - b.activatedAtMs
    );
    const sortedWorst = [...nodeState.dailyActivations].sort(
      (a, b) => b.delaySeconds - a.delaySeconds || b.activatedAtMs - a.activatedAtMs
    );
    const bestItem = sortedBest[0] ?? null;
    const worstItem = sortedWorst[0] ?? null;

    const activeProfile =
      userProfile ??
      (currentUser
        ? buildFallbackProfile(currentUser, authIntentRef.current, theme)
        : null);

    return {
      ownerName: activeProfile?.displayName ?? 'Validator BossX',
      ownerUid: activeProfile?.validatorUid ?? '001x',
      currentTimeText: formatLogTimestamp(now),
      bossxBalance: nodeState.bossxBalance,
      usdtBalance: nodeState.usdtBalance,
      accessKey: primaryKey
        ? {
            code: primaryKey.code,
            stakeAmount: primaryKey.stakeAmount,
            fee: primaryKey.fee,
            status: primaryKey.status,
            purchasedAt: primaryKey.createdAt,
            redeemedAt: primaryKey.redeemedAt ?? null,
          }
        : null,
      activeKeyCode: nodeState.activeKeyCode,
      activeStakeAmount: nodeState.activeStakeAmount,
      rewardPerSecond: activeRewardPerSecond,
      rewardPerMinute: activeRewardPerSecond * 60,
      isRunning: nodeState.isRunning,
      hasStarted: nodeState.hasStarted,
      firstPowerOnAtText:
        nodeState.contractStartedAt !== null
          ? formatLogTimestamp(new Date(nodeState.contractStartedAt))
          : null,
      remainingSeconds: nodeState.remainingSeconds,
      sessionReward: nodeState.sessionReward,
      pendingReward: nodeState.pendingReward,
      autoClaimSeconds: nodeState.autoClaimSeconds,
      autoClaimCount: nodeState.autoClaimCount,
      totalAutoClaimed: nodeState.totalAutoClaimed,
      lastStoppedAtText:
        nodeState.lastStoppedAtMs !== null
          ? formatLogTimestamp(new Date(nodeState.lastStoppedAtMs))
          : null,
      currentDelaySeconds,
      currentDelayFormatted: formatDelayDuration(currentDelaySeconds),
      currentMissedReward,
      disciplineMetrics: {
        contractElapsedSeconds,
        activeValidationSeconds,
        totalDelaySeconds,
        efficiencyPercent,
        totalMissedReward,
        projectedEndReward,
        maxTheoreticalReward,
      },
      dailyPerformance: {
        totalActivations,
        onTimeCount,
        lateCount,
        bestDay: bestItem
          ? {
              dateKey: bestItem.dateKey,
              activatedAtText: bestItem.activatedAtText,
              delayFormatted: formatDelayDuration(bestItem.delaySeconds),
            }
          : null,
        worstDay: worstItem
          ? {
              dateKey: worstItem.dateKey,
              activatedAtText: worstItem.activatedAtText,
              delaySeconds: worstItem.delaySeconds,
              delayFormatted: formatDelayDuration(worstItem.delaySeconds),
              estimatedMissedReward: worstItem.estimatedMissedReward,
            }
          : null,
      },
      dailyActivations: nodeState.dailyActivations.map((item) => ({
        dateKey: item.dateKey,
        activatedAtText: item.activatedAtText,
        isFirstEver: item.isFirstEver,
        delaySeconds: item.delaySeconds,
        delayFormatted: formatDelayDuration(item.delaySeconds),
        estimatedMissedReward: item.estimatedMissedReward,
      })),
      claimHistory: nodeState.claimHistory.map((item) => ({
        amount: item.amount,
        claimedAtText: item.claimedAtText,
      })),
      totalClaimedAmount,
    };
  }, [accessKeys, activeRewardPerSecond, currentUser, nodeState, theme, userProfile]);

  const hasProactiveAlert =
    !nodeState.isRunning &&
    nodeState.hasStarted &&
    nodeState.remainingSeconds > 0 &&
    nodeState.lastStoppedAtMs !== null;

  if (!authReady || (currentUser && !cloudDataLoaded)) {
    return (
      <div className="flex min-h-screen w-full flex-col items-center justify-center gap-4 bg-[#F6F7F9] text-slate-900 dark:bg-[#080A0F] dark:text-[#F3F4F6]">
        <BossXLogo />
        <div className="flex items-center gap-2.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent dark:border-[#E8C76A]" />
          <span>Menyiapkan sesi validator BossX...</span>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthView
        theme={theme}
        onToggleTheme={() =>
          handleSetTheme(theme === 'dark' ? 'light' : 'dark')
        }
        onAuthIntent={(intent) => {
          authIntentRef.current = intent;
        }}
      />
    );
  }

  const effectiveProfile: UserProfile =
    userProfile ?? buildFallbackProfile(currentUser, authIntentRef.current, theme);

  return (
    <div className="flex min-h-screen w-full bg-[#F6F7F9] text-slate-900 dark:bg-[#080A0F] dark:text-[#F3F4F6]">
      <Sidebar
        activeMenu={activeMenu}
        onSelectMenu={setActiveMenu}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        agentOpen={agentOpen}
        onToggleAgent={() => setAgentOpen((prev) => !prev)}
        hasProactiveAlert={hasProactiveAlert}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebarCollapse={() => setSidebarCollapsed((prev) => !prev)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          displayName={effectiveProfile.displayName}
          validatorUid={effectiveProfile.validatorUid}
          photoURL={effectiveProfile.photoURL}
          onSignOut={() => void handleSignOut()}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          {activeMenu === 'dashboard' ? (
            <DashboardView
              activeKeyCode={nodeState.activeKeyCode}
              activeStakeAmount={nodeState.activeStakeAmount}
              rewardPerSecond={activeRewardPerSecond}
              isRunning={nodeState.isRunning}
              hasStarted={nodeState.hasStarted}
              remainingSeconds={nodeState.remainingSeconds}
              sessionReward={nodeState.sessionReward}
              pendingReward={nodeState.pendingReward}
              autoClaimSeconds={nodeState.autoClaimSeconds}
              usdtBalance={nodeState.usdtBalance}
              bossxBalance={nodeState.bossxBalance}
              logs={logs}
              onRedeemKey={handleRedeemKey}
              onToggleRunning={handleToggleRunning}
              onClaimToWallet={handleClaimToWallet}
              onResetState={handleResetState}
              onClearLogs={handleClearLogs}
              onNavigate={setActiveMenu}
            />
          ) : activeMenu === 'accesskey' ? (
            <AccessKeyView
              bossxBalance={nodeState.bossxBalance}
              accessKeys={accessKeys}
              onGenerateKey={handleGenerateKey}
              onGoToDashboard={() => setActiveMenu('dashboard')}
            />
          ) : activeMenu === 'deposit' ? (
            <DepositView
              validatorUid={effectiveProfile.validatorUid}
              bossxBalance={nodeState.bossxBalance}
              usdtBalance={nodeState.usdtBalance}
              depositHistory={nodeState.depositHistory}
              onGoToAccessKey={() => setActiveMenu('accesskey')}
            />
          ) : activeMenu === 'withdrawal' ? (
            <WithdrawalView
              bossxBalance={nodeState.bossxBalance}
              usdtBalance={nodeState.usdtBalance}
              withdrawalHistory={nodeState.withdrawalHistory}
              onWithdraw={handleWithdraw}
              onGoToDeposit={() => setActiveMenu('deposit')}
            />
          ) : activeMenu === 'p2p' ? (
            <PeerToPeerView
              currentUid={currentUser.uid}
              myValidatorUid={effectiveProfile.validatorUid}
              bossxBalance={nodeState.bossxBalance}
              transfers={p2pTransfers}
              onLookupRecipient={handleLookupP2PRecipient}
              onSendTransfer={handleSendP2PTransfer}
            />
          ) : activeMenu === 'market' ? (
            <InternalMarketView
              bossxBalance={nodeState.bossxBalance}
              usdtBalance={nodeState.usdtBalance}
              btcBalance={nodeState.btcBalance}
              marketHistory={nodeState.marketHistory}
              onExecuteTrade={handleExecuteMarketTrade}
              onGoToDeposit={() => setActiveMenu('deposit')}
            />
          ) : activeMenu === 'referral' ? (
            <ReferralView
              myValidatorUid={effectiveProfile.validatorUid}
              bossxBalance={nodeState.bossxBalance}
              myUpline={myUpline}
              invitedMembers={invitedReferrals}
              onBindReferrer={handleBindReferrer}
              onClaimReferralBonus={handleClaimReferralBonus}
            />
          ) : (
            <SettingsView
              theme={theme}
              onToggleTheme={() =>
                handleSetTheme(theme === 'dark' ? 'light' : 'dark')
              }
              onSetTheme={handleSetTheme}
              profile={effectiveProfile}
              onSignOut={() => void handleSignOut()}
            />
          )}
        </main>
      </div>

      <BossXAgentPanel
        isOpen={agentOpen}
        sidebarCollapsed={sidebarCollapsed}
        telemetry={agentTelemetry}
        onClose={() => setAgentOpen(false)}
      />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-5 bottom-5 z-50 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-900 shadow-lg dark:border-[#25334D] dark:bg-[#0F172A] dark:text-slate-100"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
