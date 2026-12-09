'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@ui-sdk/react/segmented-control';
import { api, errorText } from '@/lib/client/api';
import { sheetWeight, splitIndex } from '@/lib/shared/columns';
import { addDays, daysBetween, deadline, formatLong, formatShort, WEEKDAYS, weekday, type DateStr } from '@/lib/shared/dates';
import { CATEGORIES, CATEGORY_META, type BoardData, type Category, type PublicEntry } from '@/lib/shared/types';
import { IconBook, IconCalendar, IconChevronLeft, IconChevronRight, IconMegaphone } from '../icons';
import { Linkify } from '../Linkify';
import { GlassLens } from '../liquid-glass/glass-lens';
import { Button, Stage, Surface, Tabs, timeAgo, useToast } from '../ui';
import { DayClasses } from './Timetable';

const POLL_MS = 60_000;

export function Board({ initial, signedIn }: { initial: BoardData; signedIn: boolean }) {
  const [board, setBoard] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Category | 'all'>('all');
  const toast = useToast();
  const reqId = useRef(0);

  const load = useCallback(
    async (date: DateStr, opts: { silent?: boolean } = {}) => {
      const id = ++reqId.current;
      if (!opts.silent) setLoading(true);
      try {
        const data = await api<BoardData>(`/api/board?date=${date}`);
        if (id === reqId.current) setBoard(data);
      } catch (e) {
        if (!opts.silent) toast(errorText(e), 'error');
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [toast],
  );

  const goTo = useCallback(
    (date: DateStr) => {
      const url = date === board.today ? '/' : `/?d=${date}`;
      window.history.replaceState(null, '', url);
      setBoard((b) => ({ ...b, date }));
      load(date);
    },
    [board.today, load],
  );

  // 有人更新內容時自動重新整理（每分鐘檢查一次版本號，切回分頁時也檢查）
  const versionRef = useRef(board.version);
  const dateRef = useRef(board.date);
  versionRef.current = board.version;
  dateRef.current = board.date;
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const { version } = await api<{ version: string }>('/api/version');
        if (version !== versionRef.current) load(dateRef.current, { silent: true });
      } catch {
        /* 下次再試 */
      }
    };
    const timer = setInterval(check, POLL_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<Category, number> = { homework: 0, exam: 0, submission: 0, reminder: 0 };
    for (const e of board.entries) c[e.category]++;
    return c;
  }, [board.entries]);

  const shown = filter === 'all' ? board.entries : board.entries.filter((e) => e.category === filter);
  // 每個類別一張面板；寬螢幕分成兩欄。分欄在這裡用資料算好，不交給 CSS columns（原因見 lib/shared/columns.ts）。
  // 窄螢幕時 .sheets-col 是 display: contents，兩欄的面板照原本的順序接成一欄。
  const columns = useMemo(() => {
    const sheets = (filter === 'all' ? CATEGORIES : [filter])
      .map((category) => ({ category, rows: board.entries.filter((e) => e.category === category) }))
      .filter((s) => s.rows.length > 0);
    const cut = splitIndex(sheets.map((s) => sheetWeight(s.rows)));
    return [sheets.slice(0, cut), sheets.slice(cut)].filter((col) => col.length > 0);
  }, [board.entries, filter]);
  const isToday = board.date === board.today;
  const offset = daysBetween(board.today, board.date);
  const [, month, dayOfMonth] = board.date.split('-').map(Number) as [number, number, number];
  const otherYear = board.date.slice(0, 4) !== board.today.slice(0, 4);
  const relative =
    isToday ? null : offset === 1 ? '明天' : offset === -1 ? '昨天' : offset > 0 ? `${offset} 天後` : `${-offset} 天前`;

  return (
    <Stage>
      {/* 頁首：釘在視窗上的細長玻璃。pinned 讓別的玻璃拍照時略過它（細節見 Surface.tsx） */}
      <Surface as="header" kind="bar" pinned className="top">
        <Link href="/" className="brand" onClick={(e) => { e.preventDefault(); goTo(board.today); }}>
          <span className="brand-mark"><IconBook /></span>
          <span className="brand-name">{board.classTitle}</span>
        </Link>
        {signedIn ? (
          <Button href="/manage" variant="primary" size="sm">管理後台</Button>
        ) : (
          <Button href="/login" variant="secondary" size="sm">登入</Button>
        )}
      </Surface>

      <main className="board">
        <div className="board-side">
          <Surface as="section" className="hero" aria-live="polite">
            <h1 className="hero-date">
              <span className="hero-day">{dayOfMonth}</span>
              <span className="hero-meta">
                <span className="hero-month">{otherYear && `${board.date.slice(0, 4)} 年 `}{month} 月</span>
                <span className="hero-wd">週{WEEKDAYS[weekday(board.date)]}</span>
                <span className="chip hero-rel">{isToday ? '今天' : relative}</span>
              </span>
              <span className="spinner-slot">{loading && <span className="spinner" role="status" aria-label="載入中" />}</span>
            </h1>
            <div className="hero-actions">
              {!isToday && <Button size="sm" onClick={() => goTo(board.today)}>回到今天</Button>}
              <DatePickButton value={board.date} onPick={goTo} />
            </div>
          </Surface>

          <WeekStrip board={board} onPick={goTo} />

          {board.announcement && (
            <Surface as="section" className="notice" aria-labelledby="notice-title">
              <span className="notice-icon" aria-hidden><IconMegaphone /></span>
              <div className="notice-body">
                <h2 id="notice-title" className="notice-title">公告</h2>
                <p className="notice-text"><Linkify text={board.announcement} /></p>
                {board.announcementUpdatedAt && <p className="notice-meta">{timeAgo(board.announcementUpdatedAt)}更新</p>}
              </div>
            </Surface>
          )}

          {board.timetable && <DayClasses timetable={board.timetable} wd={weekday(board.date)} />}
        </div>

        <section className="board-main" aria-label="當天事項">
          <div className="filters">
            <Tabs
              aria-label="篩選類別"
              value={filter}
              onValueChange={setFilter}
              options={[
                { value: 'all' as const, label: <>全部<span className="chip-count">{board.entries.length}</span></> },
                ...CATEGORIES.map((c) => ({ value: c, label: <>{CATEGORY_META[c].short}<span className="chip-count">{counts[c]}</span></> })),
              ]}
            />
          </div>

          {shown.length === 0 ? (
            <Surface as="div" kind="tile" className="empty">
              <p className="empty-title">{filter === 'all' ? '這天沒有登記事項' : `這天沒有${CATEGORY_META[filter].short}`}</p>
              <p>用左邊的週曆看看其他天</p>
            </Surface>
          ) : (
            <div className="sheets" data-cols={columns.length}>
              {columns.map((sheets, i) => (
                <div key={i} className="sheets-col">
                  {sheets.map(({ category: c, rows }) => (
                    <Surface key={c} as="section" className="sheet" aria-labelledby={`sheet-${c}`}>
                      <h2 id={`sheet-${c}`} className="sheet-head">
                        {CATEGORY_META[c].label}
                        <span className="sheet-count">{rows.length}</span>
                      </h2>
                      <ul className="rows">
                        {rows.map((e) => <EntryRow key={e.id} entry={e} day={board.date} />)}
                      </ul>
                    </Surface>
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </Stage>
  );
}

/** 週曆：七天一條，選到的那天由一塊玻璃鏡片滑過去（元件庫的 GlassLens，選項是自己排的兩行小格子） */
function WeekStrip({ board, onPick }: { board: BoardData; onPick: (d: DateStr) => void }) {
  const first = board.week[0]?.date ?? board.date;
  return (
    <Surface as="nav" className="week" aria-label="選擇日期">
      <Button variant="ghost" size="sm" iconOnly icon={<IconChevronLeft />} aria-label="上一週" onClick={() => onPick(addDays(first, -7))} />
      <SegmentedControl<string>
        aria-label="這一週的日期"
        value={board.date}
        onValueChange={(next) => next && onPick(next)}
        data-glass-host=""
        className="week-days"
      >
        <GlassLens value={board.date} />
        {board.week.map(({ date, count }) => {
          const wd = weekday(date);
          const selected = date === board.date;
          const cls = ['day', wd === 0 || wd === 6 ? 'is-weekend' : '', date === board.today ? 'is-today' : ''].filter(Boolean).join(' ');
          return (
            <SegmentedControlItem key={date} value={date} className={cls} aria-label={`${formatLong(date)}，${count} 項`}>
              {selected && <span aria-hidden data-glass-highlight="" className="day-hl" />}
              <span className="day-wd">週{WEEKDAYS[wd]}</span>
              <span className="day-num">{Number(date.slice(8))}</span>
              <span className="day-has" aria-hidden="true">{count > 0 ? count : ''}</span>
            </SegmentedControlItem>
          );
        })}
      </SegmentedControl>
      <Button variant="ghost" size="sm" iconOnly icon={<IconChevronRight />} aria-label="下一週" onClick={() => onPick(addDays(first, 7))} />
    </Surface>
  );
}

/** 「選日期」：玻璃按鈕 + 看不見的原生日期欄位。按下去時叫出系統的日期選擇器（手機上就是原生的滾輪） */
function DatePickButton({ value, onPick }: { value: DateStr; onPick: (d: DateStr) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const open = () => {
    const el = input.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  };
  return (
    <span className="date-picker">
      <Button size="sm" icon={<IconCalendar size="sm" />} onClick={open}>選日期</Button>
      <input ref={input} type="date" tabIndex={-1} aria-label="選擇日期" value={value} onChange={(e) => e.target.value && onPick(e.target.value)} />
    </span>
  );
}

function EntryRow({ entry, day }: { entry: PublicEntry; day: DateStr }) {
  const dl = deadline(entry.dueDate, day, entry.category);
  return (
    <li className="row">
      <span className="row-subject">{entry.subject}</span>
      <div className="row-main">
        <p className="row-title">
          {entry.priority === 'high' && <span className="row-flag">重要</span>}
          {entry.title}
        </p>
        {entry.details && <p className="row-details">{entry.details}</p>}
        {entry.entryDate !== day && <p className="row-since">{formatShort(entry.entryDate)} 登記</p>}
      </div>
      {dl && <span className={`row-due due-${dl.tone}`}>{dl.label}</span>}
    </li>
  );
}
