import { useState, useEffect, useCallback, useRef } from 'react';
import Calendar from 'react-calendar';
import 'react-calendar/dist/Calendar.css';
import './CalendarScreen.css';
import { auth } from '../../firebase';
import { signOut } from 'firebase/auth';
import { getTransactionsByMonth, getTransactionsByDate } from '../../db';
import { generateFixedExpensesForMonth } from '../../utils/fixedExpenses';
import EntryScreen from '../Entry/EntryScreen';

function toDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatTileAmount(n) {
  if (n >= 10000) return `${(n / 10000).toFixed(n % 10000 === 0 ? 0 : 1)}万`;
  return n.toLocaleString();
}

function formatDayHeader(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const WEEKDAY = ['日', '月', '火', '水', '木', '金', '土'];
  return `${m}月${d}日（${WEEKDAY[date.getDay()]}）`;
}

const TYPE_COLOR = { income: '#00c7b7', expense: '#ff758c', saving: '#7b92ff' };
const TYPE_SIGN  = { income: '', expense: '', saving: '' };

function CalendarScreen({ onOpenReport, onOpenAnnualReport, onOpenImport, onOpenPaymentSettings, onOpenExport, onOpenFixedExpenses }) {
  const [activeDate, setActiveDate] = useState(new Date());
  const [transactions, setTransactions] = useState([]);
  const [selectedDate, setSelectedDate] = useState(null);
  const [dayTransactions, setDayTransactions] = useState([]);
  const [entryDate, setEntryDate] = useState(null);
  const [editTransaction, setEditTransaction] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bgImage] = useState(() => {
    const r = Math.random();
    if (r < 0.25) return '/kakeibo-pwa/images/bg-accent.jpg';
    return '/kakeibo-pwa/images/bg-main.png';
  });
  const touchStartX = useRef(null);
  const calendarWrapRef = useRef(null);

  const year = activeDate.getFullYear();
  const month = activeDate.getMonth() + 1;

  const loadTransactions = useCallback(async () => {
    await generateFixedExpensesForMonth(year, month);
    const data = await getTransactionsByMonth(year, month);
    setTransactions(data);
  }, [year, month]);

  const loadDay = useCallback(async () => {
    if (!selectedDate) { setDayTransactions([]); return; }
    const data = await getTransactionsByDate(selectedDate);
    setDayTransactions(data);
  }, [selectedDate]);

  useEffect(() => { loadTransactions(); }, [loadTransactions]);
  useEffect(() => { loadDay(); }, [loadDay]);

  const summary = transactions.reduce(
    (acc, t) => {
      if (t.type === 'income') acc.income += t.amount;
      else if (t.type === 'expense') {
        acc.expense += t.amount;
        if (t.expense_type === 'variable') acc.variableExpense += t.amount;
      }
      return acc;
    },
    { income: 0, expense: 0, variableExpense: 0 }
  );

  const dailyMap = transactions.reduce((acc, t) => {
    if (!acc[t.date]) acc[t.date] = { expense: 0, income: 0 };
    if (t.type === 'expense') acc[t.date].expense += t.amount;
    else if (t.type === 'income') acc[t.date].income += t.amount;
    return acc;
  }, {});

  const openEntry = (dateStr, transaction = null) => { setEditTransaction(transaction); setEntryDate(dateStr); };
  const closeEntry = () => { setEntryDate(null); setEditTransaction(null); };

  const handlePlusClick = () => openEntry(selectedDate ?? toDateStr(new Date()));

  const handleSaved = () => {
    loadTransactions();
    loadDay();
  };

  const tileContent = ({ date: d, view }) => {
    if (view !== 'month') return null;
    const day = dailyMap[toDateStr(d)];
    if (!day) return null;
    return (
      <div className="tile-amounts">
        {day.income > 0 && <span className="tile-income">+{formatTileAmount(day.income)}</span>}
        {day.expense > 0 && <span className="tile-expense">{formatTileAmount(day.expense)}</span>}
      </div>
    );
  };

  const tileClassName = ({ date: d, view }) => {
    if (view !== 'month') return null;
    const dow = d.getDay();
    if (dow === 0) return 'tile-sunday';
    if (dow === 6) return 'tile-saturday';
    return 'tile-weekday';
  };

  return (
    <>
      <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        {/* Header */}
        <div style={{
          position: 'relative',
          background: 'linear-gradient(to right, #ff7eb3, #ff758c)',
          color: 'white',
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 2px 5px rgba(0,0,0,0.1)',
          flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              onClick={() => setActiveDate(new Date(year, month - 2, 1))}
              style={{ background: 'none', border: 'none', color: 'white', fontSize: '22px', padding: '0 4px' }}
            >‹</button>
            <span style={{ fontSize: '18px', fontWeight: 'bold' }}>{year}年 {month}月</span>
            <button
              onClick={() => setActiveDate(new Date(year, month, 1))}
              style={{ background: 'none', border: 'none', color: 'white', fontSize: '22px', padding: '0 4px' }}
            >›</button>
          </div>
          <div style={{ position: 'absolute', right: '16px' }}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              style={{ background: 'none', border: 'none', color: 'white', fontSize: '22px', padding: '4px 6px', lineHeight: 1 }}
            >☰</button>
            {menuOpen && (
              <>
                <div
                  style={{ position: 'fixed', inset: 0, zIndex: 9 }}
                  onClick={() => setMenuOpen(false)}
                />
                <div style={{
                  position: 'absolute', right: 0, top: 'calc(100% + 6px)',
                  backgroundColor: '#fff', borderRadius: '10px',
                  boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
                  minWidth: '160px', zIndex: 10, overflow: 'hidden',
                }}>
                  {[
                    { label: '📊 月次集計', action: () => { onOpenReport(); setMenuOpen(false); } },
                    { label: '📅 年次集計', action: () => { onOpenAnnualReport(); setMenuOpen(false); } },
                    { label: '🔁 固定費の管理', action: () => { onOpenFixedExpenses(); setMenuOpen(false); } },
                    { label: '💳 支払い方法の設定', action: () => { onOpenPaymentSettings(); setMenuOpen(false); } },
                    { label: '📥 インポート', action: () => { onOpenImport(); setMenuOpen(false); } },
                    { label: '📤 エクスポート', action: () => { onOpenExport(); setMenuOpen(false); } },
                    { label: 'ℹ️ このアプリについて', action: () => { alert(`家計簿アプリ\nビルド日時: ${__BUILD_DATE__}`); setMenuOpen(false); } },
                    { label: '🚪 ログアウト', action: () => { signOut(auth); setMenuOpen(false); } },
                  ].map(({ label, action }) => (
                    <button
                      key={label}
                      onClick={action}
                      style={{
                        display: 'block', width: '100%', padding: '14px 16px',
                        background: 'none', border: 'none', textAlign: 'left',
                        fontSize: '14px', color: '#333', borderBottom: '1px solid #f0f0f0',
                        cursor: 'pointer',
                      }}
                    >{label}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Monthly summary */}
        <div style={{
          display: 'flex', justifyContent: 'space-around',
          padding: '10px 8px', borderBottom: '1px solid #eee',
          backgroundColor: '#fff', flexShrink: 0,
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '11px', color: '#aaa' }}>収入</div>
            <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#00c7b7' }}>¥{summary.income.toLocaleString()}</div>
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '11px', color: '#aaa' }}>支出</div>
            <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#ff758c' }}>¥{summary.expense.toLocaleString()}</div>
            {summary.expense > 0 && (
              <div style={{ fontSize: '10px', color: '#ffaab8', marginTop: '1px' }}>
                変動費 ¥{summary.variableExpense.toLocaleString()}
              </div>
            )}
          </div>
        </div>

        {/* Calendar */}
        <div
          style={{ flexShrink: 0, overflow: 'hidden' }}
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0].clientX;
            if (calendarWrapRef.current) calendarWrapRef.current.style.transition = 'none';
          }}
          onTouchMove={(e) => {
            if (touchStartX.current === null) return;
            const delta = e.touches[0].clientX - touchStartX.current;
            if (calendarWrapRef.current) calendarWrapRef.current.style.transform = `translateX(${delta}px)`;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null) return;
            const delta = e.changedTouches[0].clientX - touchStartX.current;
            touchStartX.current = null;
            const el = calendarWrapRef.current;
            if (!el) return;
            const width = window.innerWidth;
            if (Math.abs(delta) > 50) {
              const exitTo = delta < 0 ? -width : width;
              const enterFrom = delta < 0 ? width : -width;
              el.style.transition = 'transform 0.2s ease';
              el.style.transform = `translateX(${exitTo}px)`;
              setTimeout(() => {
                if (delta < 0) setActiveDate(new Date(year, month, 1));
                else setActiveDate(new Date(year, month - 2, 1));
                el.style.transition = 'none';
                el.style.transform = `translateX(${enterFrom}px)`;
                requestAnimationFrame(() => requestAnimationFrame(() => {
                  el.style.transition = 'transform 0.25s ease';
                  el.style.transform = 'translateX(0)';
                }));
              }, 200);
            } else {
              el.style.transition = 'transform 0.2s ease';
              el.style.transform = 'translateX(0)';
            }
          }}
        >
          <div ref={calendarWrapRef} style={{ padding: '4px 8px' }}>
          <Calendar
            onClickDay={(d) => setSelectedDate(toDateStr(d))}
            activeStartDate={new Date(year, month - 1, 1)}
            onActiveStartDateChange={({ activeStartDate }) => setActiveDate(activeStartDate)}
            locale="ja-JP"
            calendarType="gregory"
prevLabel={null}
            nextLabel={null}
            prev2Label={null}
            next2Label={null}
            tileContent={tileContent}
            tileClassName={tileClassName}
          />
          </div>
        </div>

        {/* Day panel */}
        <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch', backgroundColor: '#fff', borderTop: '1px solid #eee', position: 'relative' }}>
          <div style={{
            position: 'absolute', inset: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            pointerEvents: 'none', zIndex: 0,
          }}>
            <img src={bgImage} alt="" style={{ width: '60%', maxWidth: '180px', opacity: 0.5 }} />
          </div>
          <div style={{ position: 'relative', zIndex: 1, paddingBottom: '100px' }}>
          {!selectedDate ? (
            <div style={{ textAlign: 'center', color: '#ccc', padding: '24px 0', fontSize: '13px' }}>
              日付を選択してください
            </div>
          ) : (
            <>
              <div style={{ padding: '10px 16px', borderBottom: '1px solid #f5f5f5' }}>
                <span style={{ fontWeight: 'bold', fontSize: '14px', color: '#555' }}>
                  {formatDayHeader(selectedDate)}
                </span>
              </div>
              {dayTransactions.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#ccc', padding: '20px 0', fontSize: '13px' }}>
                  この日の記録はありません
                </div>
              ) : (
                dayTransactions.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => openEntry(selectedDate, t)}
                    style={{
                      width: '100%', display: 'flex', alignItems: 'center', gap: '8px',
                      padding: '14px 16px', background: 'rgba(255,255,255,0.92)', border: 'none',
                      borderBottom: '1px solid #f0f0f0', textAlign: 'left', cursor: 'pointer',
                      lineHeight: '1.4',
                    }}
                  >
                    <span style={{ flex: 1, fontSize: '13px', color: '#555' }}>{t.store_name || t.category_label}</span>
                    {t.memo ? <span style={{ fontSize: '12px', color: '#bbb' }}>{t.memo}</span> : null}
                    <span style={{ fontSize: '14px', fontWeight: 'bold', color: TYPE_COLOR[t.type], whiteSpace: 'nowrap' }}>
                      {TYPE_SIGN[t.type]}¥{t.amount.toLocaleString()}
                    </span>
                  </button>
                ))
              )}
            </>
          )}
          </div>
        </div>

        {/* Today button */}
        <button
          onClick={() => {
            const today = new Date();
            setActiveDate(today);
            setSelectedDate(toDateStr(today));
          }}
          style={{
            position: 'fixed', left: '20px', bottom: '30px',
            width: '60px', height: '60px', borderRadius: '30px',
            backgroundColor: '#fff', color: '#ff758c', fontSize: '12px',
            fontWeight: 'bold',
            border: '2px solid #ff758c', boxShadow: '0 4px 12px rgba(255,117,140,0.3)',
            display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10,
            cursor: 'pointer',
          }}
        >今日</button>

        {/* FAB */}
        <button
          onClick={handlePlusClick}
          style={{
            position: 'fixed', right: '20px', bottom: '30px',
            width: '60px', height: '60px', borderRadius: '30px',
            backgroundColor: '#ff758c', color: 'white', fontSize: '28px',
            border: 'none', boxShadow: '0 4px 12px rgba(255,117,140,0.5)',
            display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10,
          }}
        >＋</button>
      </div>

      {entryDate && (
        <EntryScreen date={entryDate} onClose={closeEntry} onSaved={handleSaved} editTransaction={editTransaction} />
      )}
    </>
  );
}

export default CalendarScreen;
