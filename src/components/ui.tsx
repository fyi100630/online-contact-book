'use client';

// 必須是第一個 import：在玻璃引擎建立之前，先決定這台裝置要不要啟動 WebGL（細節見 ./glass/boot.ts）
import './glass/boot';
import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, createConfirm } from '@ui-sdk/react/alert-dialog';
import { Button as SdkButton } from '@ui-sdk/react/button';
import { Dialog as SdkDialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog';
import Link from 'next/link';
import { createContext, useCallback, useContext, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { IconX } from './icons';
import { GlassButton, type GlassButtonProps } from './liquid-glass/glass-button';
import { GlassInput, type GlassInputProps } from './liquid-glass/glass-input';
import { GlassTabs, type GlassTabsProps } from './liquid-glass/glass-tabs';
import { GlassToaster, toast as glassToast } from './liquid-glass/glass-toast';

// =====================================================================
// 設計系統：整個網站的玻璃元件都從這裡來，頁面不直接碰元件庫。
// 效能守則（為什麼這樣選，見 docs/DESIGN.md）：
//   - 按鈕、輸入框一律 tinted（吃自己的底色，不折射背景）：捲動、打字零成本。
//     清透（clear）玻璃每次重畫都要重新拍背景，一個畫面最多放 2～3 顆主角。
//   - 輸入框絕對不用 clear：每打一個字就重畫一次背景，手機上會明顯延遲。
//   - 不用 GlassBadge（永遠在流動，會讓引擎待機也一直跑）；徽章是純 CSS。
//   - 下拉選單用瀏覽器原生的（手機上就是系統選單，最順、最好按）。
//   - 對話框、抽屜、確認框的「面板」是純 CSS 的霜化玻璃（.pane），不是 WebGL：它是全站最大的一塊，
//     用清透玻璃要拍整頁快照、每個像素讀 32 次背景，面板裡每打一個字還會牽動它重畫。行為仍由元件庫的 headless 層負責。
// =====================================================================

// ---------------------------------------------------------------------
// 按鈕
// ---------------------------------------------------------------------
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost' | 'glass';

const TONE: Record<ButtonVariant, string> = {
  primary: 'bg-(--primary) text-(--primary-ink)',
  secondary: 'bg-(--btn-bg) text-(--ink)',
  ghost: 'bg-(--ghost-bg) text-(--ink-2)',
  danger: 'bg-(--danger) text-(--danger-ink)',
  'danger-ghost': 'bg-(--danger-soft) text-(--danger)',
  glass: 'text-(--ink)',
};

type ButtonProps = {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  /** 只有圖示的方形按鈕（記得加 aria-label） */
  iconOnly?: boolean;
  block?: boolean;
  /**
   * 純 CSS 的扁平按鈕，不是玻璃表面。列表、表格裡「每一列都有」的操作請用這個：
   * 每個玻璃表面都有成本（全站重畫一次 ≈ 可見表面數 × 25 幀），一頁幾十顆會拖慢整個畫面。
   * 外觀與玻璃版相同，行為（Promise 等待、停用、無障礙）也一樣，只少了按下去的液態動畫。
   */
  flat?: boolean;
  /** 給了就會變成連結（用 next/link，保留前端換頁） */
  href?: string;
  className?: string;
  children?: ReactNode;
} & Omit<GlassButtonProps, 'material' | 'size' | 'tint' | 'asChild' | 'className' | 'children'>;

export function Button({ variant = 'secondary', size = 'md', iconOnly = false, block = false, flat = false, href, className = '', children, icon, iconPosition = 'start', ...rest }: ButtonProps) {
  const classes = [
    'ui-btn',
    flat ? 'ui-btn-flat' : '',
    variant === 'secondary' || variant === 'ghost' ? 'ui-btn-line' : '',
    TONE[variant],
    size === 'sm' ? 'ui-btn-sm' : '',
    iconOnly ? 'ui-btn-icon' : '',
    block ? 'ui-btn-block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  if (flat) {
    const { pull: _pull, tempo: _tempo, ...plain } = rest; // 這兩個是玻璃專用的
    const inner = (
      <>
        {icon && iconPosition === 'start' && icon}
        {children}
        {icon && iconPosition === 'end' && icon}
      </>
    );
    if (href) {
      return (
        <Link href={href} className={classes}>
          {inner}
        </Link>
      );
    }
    return (
      <SdkButton type="button" className={classes} {...plain}>
        {inner}
      </SdkButton>
    );
  }
  const common = { material: variant === 'glass' ? ('clear' as const) : ('tinted' as const), size, icon, iconPosition, className: classes };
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
export function Tabs<T extends string>(props: GlassTabsProps<T>) {
  return <GlassTabs highlightClassName="bg-(--lens)" {...props} />;
}

// ---------------------------------------------------------------------
// 文字輸入框（tinted，打字不會觸發任何重畫）
// ---------------------------------------------------------------------
// 輸入框的陰影：元件庫預設的是為「有照片的背景」調的（又大又軟又重）。放在我們淡淡的底色上會變成一片髒灰，
// 所以只把陰影縮小（其餘的光、邊緣、折射全部照原樣）。
const FIELD_OPTICS = { shadow: 0.5, shadowSoftness: 1, shadowOffset: 0.6, shadowFlush: false };

export function TextInput({ className = '', clearable = false, optics, ...rest }: GlassInputProps) {
  return (
    <GlassInput
      material="tinted"
      clearable={clearable}
      optics={{ ...FIELD_OPTICS, ...optics }}
      className={`ui-field w-full bg-(--field-bg) text-(--ink) ${className}`}
      {...rest}
    />
  );
}

/**
 * 純 CSS 的輸入框，不是玻璃表面：一頁有很多格的表格（例如課表的 10 節）用這個。
 * 外觀與 TextInput 相同；API 一樣用 onValueChange(value)。一般表單請用 TextInput。
 */
export function PlainInput({ className = '', onValueChange, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { onValueChange?: (value: string) => void }) {
  return <input className={`ui-field ui-field-flat ${className}`} onChange={(e) => onValueChange?.(e.target.value)} {...rest} />;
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
  /** 會讓人失去東西的操作用紅色 */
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
      <AlertDialog controller={ask.controller}>
        <AlertDialogBackdrop className="pane-dim" data-glass-skip="" />
        <AlertDialogContent className="pane pane-alert" data-glass-skip="">
          <AlertDialogTitle className="pane-title">{opts?.title}</AlertDialogTitle>
          {opts?.description && <AlertDialogDescription className="pane-desc">{opts.description}</AlertDialogDescription>}
          <div className="pane-actions">
            <AlertDialogClose className="pane-btn">{opts?.cancel ?? '取消'}</AlertDialogClose>
            <AlertDialogClose value="confirm" className={`pane-btn ${opts?.destructive ? 'pane-btn-danger' : 'pane-btn-solid'}`}>
              {opts?.confirm}
            </AlertDialogClose>
          </div>
        </AlertDialogContent>
      </AlertDialog>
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
// Dialog / Drawer：霜化面板（焦點管理、Esc 關閉、點外面關閉、頁面鎖定都由元件庫的 headless 層處理）
// ---------------------------------------------------------------------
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
    <SdkDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {/* data-glass-skip：玻璃引擎拍「頁面快照」時略過面板本身 */}
      <DialogBackdrop className="pane-dim" data-glass-skip="" />
      <DialogContent className={`pane pane-${variant}`} data-glass-skip="">
        <div className="dialog-head">
          <DialogTitle className="dialog-title">{title}</DialogTitle>
          <DialogClose aria-label="關閉" className="pane-x">
            <IconX />
          </DialogClose>
        </div>
        <div className="dialog-scroll">{children}</div>
      </DialogContent>
    </SdkDialog>
  );
}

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
