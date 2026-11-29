export type NavMenuId =
  | 'dashboard'
  | 'accesskey'
  | 'deposit'
  | 'withdrawal'
  | 'p2p'
  | 'market'
  | 'referral'
  | 'setting';

export interface NavMenuItem {
  id: NavMenuId;
  label: string;
  description: string;
}

export const NAV_MENUS: NavMenuItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Ringkasan utama ekosistem masternode BossX',
  },
  {
    id: 'accesskey',
    label: 'AccessKey',
    description: 'Pengelolaan kunci akses dan otorisasi node',
  },
  {
    id: 'deposit',
    label: 'Deposit',
    description: 'Isi saldo BossX atau USDT ke dompet validator',
  },
  {
    id: 'withdrawal',
    label: 'Withdrawal',
    description: 'Tarik saldo BossX atau USDT ke dompet eksternal',
  },
  {
    id: 'p2p',
    label: 'Peer to Peer',
    description: 'Transfer BossX antar akun validator menggunakan @uid',
  },
  {
    id: 'market',
    label: 'Internal Market',
    description: 'Jual beli BossX & USDT internal serta pantau pasar BTC/USDT live dari Binance',
  },
  {
    id: 'referral',
    label: 'Referral',
    description: 'Undang validator baru menggunakan kode referral @uid dan klaim bonus BossX',
  },
  {
    id: 'setting',
    label: 'Setting',
    description: 'Pengaturan tampilan dan preferensi akun BossX',
  },
];
