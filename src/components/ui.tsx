'use client';

// 必須是第一個 import：在玻璃引擎建立之前，先決定這台裝置要不要啟動 WebGL（細節見 ./glass/boot.ts）
import './glass/boot';
import { DialogClose } from '@ui-sdk/react/dialog';
import Link from 'next/link';
import { createContext, useCallback, useContext, useMemo, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { IconX } from './icons';
import { GlassButton, type GlassButtonProps } from './liquid-glass/glass-button';
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle, createConfirm } from './liquid-glass/glass-dialog';
import { GlassInput, type GlassInputProps } from './liquid-glass/glass-input';
import { GlassLayer } from './liquid-glass/glass-layer';
import { GlassSelect } from './liquid-glass/glass-select';
import { GlassTabs, type GlassTabsProps } from './liquid-glass/glass-tabs';
import { GlassToaster, toast as glassToast } from './liquid-glass/glass-toast';

export { Stage } from './glass/Stage';
export { Surface, useGlassMode, type SurfaceRole } from './glass/Surface';

// =====================================================================
// 設計系統：整個網站的玻璃元件都從這裡來，頁面不直接碰元件庫。
//
// 兩種玻璃，各司其職（為什麼這樣分，細節見 docs/DESIGN.md「玻璃的成本模型」）：
//   - 面板（Surface）：清透玻璃，折射背後的桌布（Stage）。面積大、數量多，所以讓它們「跟著頁面一起捲」（引擎沿用同一張背景照片），
//     並且置頂的面板一律標 pinned。面板不疊面板。
//   - 控制項（Button、Tabs、TextInput、TextArea、Select）：tinted 玻璃，吃自己的底色，不拍背景，面積小，打字、捲動、重畫都幾乎免費。
//     輸入框絕對不用清透玻璃：每打一個字都會牽動重畫。
//   - 對話框、確認框：元件庫的 GlassDialog（折射背後的整個頁面）。
// 不用 GlassBadge（永遠在流動，會讓引擎待機也一直在跑）：徽章是 CSS 珠子（Chip）。
// =====================================================================

// ---------------------------------------------------------------------
// 按鈕
// ---------------------------------------------------------------------
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost';

const TONE: Record<ButtonVariant, string> = {
  primary: 'bg-(--primary) text-(--primary-ink)',
  secondary: 'bg-(--btn-bg) text-(--ink)',
  ghost: 'bg-(--ghost-bg) text-(--ink-2)',
  danger: 'bg-(--danger) text-(--danger-ink)',
  'danger-ghost': 'bg-(--danger-ghost) text-(--danger)',
};

type ButtonProps = {
  variant?: ButtonVariant;
  size?: 'lg' | 'md' | 'sm';
  /** 只有圖示的圓形按鈕（記得加 aria-label） */
  iconOnly?: boolean;
  block?: boolean;
  /** 給了就會變成連結（用 next/link，保留前端換頁） */
  href?: string;
  className?: string;
  children?: ReactNode;
} & Omit<GlassButtonProps, 'material' | 'size' | 'tint' | 'asChild' | 'className' | 'children'>;

export function Button({ variant = 'secondary', size = 'md', iconOnly = false, block = false, href, className = '', children, icon, iconPosition = 'start', ...rest }: ButtonProps) {
  const classes = ['ui-btn', variant === 'secondary' || variant === 'ghost' ? 'ui-btn-line' : '', TONE[variant], iconOnly ? `ui-btn-icon ui-btn-icon-${size}` : '', block ? 'ui-btn-block' : '', className]
    .filter(Boolean)
    .join(' ');
  const common = { material: 'tinted' as const, size, icon, iconPosition, className: classes };
  if (href) {
    return (
      <GlassButton asChild {...common} {...rest}>
        <Link href={href}>{children}</Link>
      </GlassButton>
    );
  }
  return (
    <GlassButton {...common} {...rest}>
      {children}
    </GlassButton>
  );
}

// ---------------------------------------------------------------------
// 分頁（篩選、類別選擇）：選到的那格由一塊玻璃鏡片滑過去
// ---------------------------------------------------------------------
export function Tabs<T extends string>({ className = '', ...props }: GlassTabsProps<T>) {
  return <GlassTabs highlightClassName="bg-(--lens)" className={`ui-tabs ${className}`} {...props} />;
}

// ---------------------------------------------------------------------
// 輸入框（tinted：打字不會觸發任何重畫）
// ---------------------------------------------------------------------
// 輸入框的陰影：元件庫預設的是為「有照片的背景」調的（又大又軟又重）。放在我們淡淡的底色上會變成一片髒灰，
// 所以只把陰影縮小（其餘的光、邊緣、折射全部照原樣）。
const FIELD_OPTICS = { shadow: 0.5, shadowSoftness: 1, shadowOffset: 0.6, shadowFlush: false };

export function TextInput({ className = '', clearable = false, optics, ...rest }: GlassInputProps) {
  // optics 物件的「身分」一變，玻璃層就重畫一次；受控輸入框每打一個字都會重新 render，
  // 所以沒有額外設定時直接用同一個常數，有的話也只在設定本身改變時才重新合併。
  const merged = useMemo(() => (optics ? { ...FIELD_OPTICS, ...optics } : FIELD_OPTICS), [optics]);
  return <GlassInput material="tinted" clearable={clearable} optics={merged} className={`ui-field w-full bg-(--field-bg) text-(--ink) ${className}`} {...rest} />;
}

/**
 * 多行輸入：同一種玻璃（tinted），外框是圓角方塊。
 * 玻璃的內側光影（內陰影、上緣反光、焦散）是為 40–64px 高的膠囊調的：套在 100px 以上的方塊上，
 * 整個上半部會被染成一片髒灰（實驗：A 現狀、B 不設 restHeight、C 收斂內側光影、E 全關＝一塊死白）。
 * 採 C：restHeight 讓邊緣和單行輸入框一樣薄，再把內側光影收到 20–40%，保留一圈細亮邊與淡淡的漸層。
 */
const AREA_OPTICS = { ...FIELD_OPTICS, inner: 0.2, fresnel: 0.4, reflection: 0.3, caustic: 0 };

export function TextArea({ className = '', onValueChange, rows = 4, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & { onValueChange?: (value: string) => void }) {
  return (
    <div data-glass-host="" className={`ui-field ui-area w-full bg-(--field-bg) text-(--ink) ${className}`}>
      <GlassLayer material="tinted" swell={false} optics={AREA_OPTICS} restHeight={40} />
      <textarea className="ui-area-input" rows={rows} onChange={(e) => onValueChange?.(e.target.value)} {...rest} />
    </div>
  );
}

/**
 * 純 CSS 的輸入框，不是玻璃表面：一頁有很多格的表格（課表的 10 節）用這個，避免一頁幾十個玻璃輸入框。
 * 外觀與 TextInput 相同；API 一樣用 onValueChange(value)。一般表單請用 TextInput。
 */
export function PlainInput({ className = '', onValueChange, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { onValueChange?: (value: string) => void }) {
  return <input className={`ui-field ui-field-flat ${className}`} onChange={(e) => onValueChange?.(e.target.value)} {...rest} />;
}

/** 下拉選單：元件庫的 GlassSelect（展開的清單和按鈕是同一團玻璃）。label 只給螢幕報讀器，視覺上的標題請用 <Field>。 */
export function Select({ label, options, value, onValueChange, placeholder, className = '' }: { label: string; options: { value: string; label: string }[]; value: string; onValueChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <GlassSelect
      label={<span className="sr-only">{label}</span>}
      options={options}
      value={value}
      placeholder={placeholder}
      onValueChange={(v) => {
        if (v !== null) onValueChange(v);
      }}
      className={`ui-select w-full! gap-0! ${className}`}
    />
  );
}

// ---------------------------------------------------------------------
// Toast（通知）：呼叫方式不變 toast(text, 'ok' | 'error' | 'info')
// ---------------------------------------------------------------------
type ToastKind = 'ok' | 'error' | 'info';
const pushToast = (text: string, kind: ToastKind = 'ok') => {
  if (kind === 'error') glassToast.error(text, { duration: 6000 });
  else if (kind === 'info') glassToast.info(text, { duration: 3600 });
  else glassToast.success(text, { duration: 3200 });
};
const ToastCtx = createContext<(text: string, kind?: ToastKind) => void>(pushToast);
export const useToast = () => useContext(ToastCtx);

// ---------------------------------------------------------------------
// 確認對話框：取代瀏覽器內建的 confirm()。useConfirm()({ title, … }) 會回傳 Promise<boolean>
// ---------------------------------------------------------------------
type ConfirmOptions = {
  /** 說「要發生什麼事」，用問句：「把這筆移到垃圾桶？」 */
  title: string;
  /** 補充標題說不完的（可省略） */
  description?: string;
  /** 確認鍵的文字，要是動詞：「移到垃圾桶」 */
  confirm: string;
  cancel?: string;
  /** 會讓人失去東西的操作用紅字 */
  destructive?: boolean;
};
const ConfirmCtx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

function ConfirmHost({ children }: { children: ReactNode }) {
  const [ask] = useState(() => createConfirm());
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const confirm = useCallback(
    (o: ConfirmOptions) => {
      setOpts(o);
      return ask();
    },
    [ask],
  );
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {/* alert：一定要回答的問題。點外面不會關閉，焦點一開始落在第一個按鈕（取消），避免手滑直接確認 */}
      <GlassDialog alert controller={ask.controller}>
        <GlassDialogContent>
          <GlassDialogTitle>{opts?.title}</GlassDialogTitle>
          {opts?.description && <GlassDialogDescription>{opts.description}</GlassDialogDescription>}
          <GlassDialogFooter>
            <GlassDialogClose>{opts?.cancel ?? '取消'}</GlassDialogClose>
            <GlassDialogClose variant={opts?.destructive ? 'destructive' : 'solid'} value="confirm" className={opts?.destructive ? 'ui-confirm-danger' : 'ui-confirm-solid'}>
              {opts?.confirm}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </ConfirmCtx.Provider>
  );
}

/** 整個網站的玻璃服務：通知（toast）與確認對話框。放在根 layout 一次就好。 */
export function UiProvider({ children }: { children: ReactNode }) {
  return (
    <ConfirmHost>
      {children}
      {/* gather={false}：toast 出現時不要讓「整頁」往它傾斜、漾開漣漪。那個效果要把整個視窗拍成貼圖再全螢幕重畫，
          是全站最貴的一個動畫（手機上整個畫面會頓一下）；toast 自己的玻璃小面板照常保留。 */}
      <GlassToaster aria-label="通知" gather={false} labels={{ less: '收合', clear: '全部清除' }} />
    </ConfirmHost>
  );
}

// ---------------------------------------------------------------------
// Dialog：元件庫的 GlassDialog（焦點管理、Esc 關閉、點外面關閉、頁面鎖定、aria 都在裡面）
// ---------------------------------------------------------------------
// 對話框打開時，焦點會去「標了 autofocus 或 data-autofocus 的欄位，否則第一個能 Tab 到的東西」（元件庫 dialog-api.js 的 preferredFocus）。
// React 的 autoFocus 不會在 DOM 上留下 autofocus 屬性，元件庫看不到它，焦點就落在標題列的關閉鈕：
// 表單的第一個欄位請寫 data-autofocus=""（TextInput 會把它帶到 <input> 上）。
export function Dialog({
  open,
  onClose,
  title,
  children,
  variant = 'dialog',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** drawer：放表單用的較寬對話框 */
  variant?: 'dialog' | 'drawer';
}) {
  return (
    <GlassDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <GlassDialogContent className={variant === 'drawer' ? 'ui-dialog w-[min(36rem,calc(100%-1.5rem))]!' : 'ui-dialog w-[min(30rem,calc(100%-1.5rem))]!'}>
        <div className="dialog-head">
          <GlassDialogTitle className="dialog-title">{title}</GlassDialogTitle>
          <DialogClose render={<GlassButton material="tinted" size="sm" aria-label="關閉" className="ui-btn ui-btn-line ui-btn-icon ui-btn-icon-sm bg-(--btn-bg) text-(--ink-2)" />}>
            <IconX />
          </DialogClose>
        </div>
        <div className="dialog-scroll">{children}</div>
      </GlassDialogContent>
    </GlassDialog>
  );
}

// ---------------------------------------------------------------------
// 小零件
// ---------------------------------------------------------------------
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  // 說明文字放在 <label> 外面，螢幕報讀器才不會把整段說明當成欄位名稱
  return (
    <div className="field">
      <label className="field-inner">
        <span className="field-label">{label}</span>
        {children}
      </label>
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

/** 沒有 <label> 包住輸入元件（例如 Tabs、Select）時的欄位：用 role="group" 把標題和控制項連起來。 */
export function FieldGroup({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span className="field-label" aria-hidden>
        {label}
      </span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

/**
 * 開關：CSS 玻璃（一條軌道＋一顆會滑動、按住會拉長的圓鈕）。底下是真正的 <input type="checkbox">（鍵盤、螢幕報讀器、表單都照常運作），
 * 輸入元素鋪滿整個 <label>，所以點文字也會切換。刻意不用元件庫的 Switch：它自己開一個 WebGL context，一個開關不值得。
 */
export function Switch({ checked, onChange, children, disabled }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" className="switch-input" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track" aria-hidden>
        <span className="switch-knob" />
      </span>
      <span className="switch-label">{children}</span>
    </label>
  );
}

type ChipTone = 'plain' | 'primary' | 'ok' | 'warn' | 'danger';
/** 徽章：CSS 珠子（半透明、有一圈高光），不是玻璃表面。 */
export function Chip({ tone = 'plain', className = '', children }: { tone?: ChipTone; className?: string; children: ReactNode }) {
  return <span className={`chip chip-${tone} ${className}`}>{children}</span>;
}

export function Spinner({ label = '載入中' }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children}
    </div>
  );
}

/** 每個管理頁最上面的標題列。 */
export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="page-head-text">
        <h1 className="page-title">{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'sr-only';
    document.body.appendChild(ta);
    ta.select();
    const okCopy = document.execCommand('copy');
    ta.remove();
    return okCopy;
  }
}

export function formatDateTime(isoStr: string | null | undefined): string {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function timeAgo(isoStr: string | null | undefined): string {
  if (!isoStr) return '';
  const mins = Math.floor((Date.now() - new Date(isoStr).getTime()) / 60000);
  if (mins < 1) return '剛剛';
  if (mins < 60) return `${mins} 分鐘前`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h} 小時前`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days} 天前`;
  return formatDateTime(isoStr).slice(0, 10);
}
