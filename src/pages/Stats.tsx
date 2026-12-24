import { useMemo, useState } from 'react';
import '../styles/extras.css';
import { Link } from '../components/Link';
import { Icon, type IconName } from '../components/Icon';
import { EmptyState } from '../components/Cards';
import { useExtrasT } from '../lib/extras-i18n';
import * as store from '../lib/store';
import * as library from '../lib/library';
import { player } from '../lib/player';
import { tracks as catalogTracks } from '../lib/catalog';
import { fmtDate, fmtDuration, fmtNumber } from '../lib/format';
import type { BadgeId } from '../features/library';
import type { Track as ShellTrack } from '../lib/types';

type Period = 'all' | 'year' | '30d';

const BADGE_ICON: Record<BadgeId, IconName> = {
  'first-play': 'play',
  'ten-plays': 'music',
  'hundred-plays': 'recap',
  'one-hour': 'clock',
  'ten-hours': 'clock',
  'five-artists': 'user',
  'genre-explorer': 'disc',
  librarian: 'library',
  curator: 'edit',
  collector: 'heart',
  'streak-3': 'sparkles',
  'streak-7': 'sparkles',
  'streak-30': 'sparkles',
};

function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function shuffle<T>(list: T[]): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

interface QuizQuestion {
  track: ShellTrack;
  options: string[];
  answer: number;
  playedCount: number;
}

function buildQuestions(events: ReturnType<typeof library.getPlayEvents>, extraTracks: ShellTrack[]): QuizQuestion[] {
  const seenTitles = new Set<string>();
  const pool: ShellTrack[] = [];
  for (const track of [...catalogTracks, ...extraTracks]) {
    if (!track.title || !track.src) continue;
    const key = track.title.trim().toLowerCase();
    if (!key || seenTitles.has(key)) continue;
    seenTitles.add(key);
    pool.push(track);
  }
  if (pool.length < 4) return [];
  const played = new Map<string, number>();
  for (const event of events) played.set(event.trackId, (played.get(event.trackId) ?? 0) + 1);
  /* Prefer tracks the listener has played, so the quiz uses real local history when present. */
  const playedPool = pool.filter((track) => (played.get(track.id) ?? 0) > 0);
  const primary = shuffle(playedPool.length >= 5 ? playedPool : pool).slice(0, 5);
  const questions: QuizQuestion[] = [];
  for (const track of primary) {
    const distractors = shuffle(pool.filter((other) => other.id !== track.id && other.title.trim().toLowerCase() !== track.title.trim().toLowerCase())).slice(0, 3);
    const options = shuffle([track.title, ...distractors.map((other) => other.title)]);
    questions.push({
      track,
      options,
      answer: options.indexOf(track.title),
      playedCount: played.get(track.id) ?? 0,
    });
  }
  return questions;
}

type QuizState =
  | { phase: 'idle' }
  | { phase: 'active'; questions: QuizQuestion[]; index: number; selected: number | null; score: number }
  | { phase: 'done'; questions: QuizQuestion[]; score: number };

function StatsQuiz({ events, cache }: { events: ReturnType<typeof library.getPlayEvents>; cache: Record<string, ShellTrack> }) {
  const { xt, lang } = useExtrasT();
  const [quiz, setQuiz] = useState<QuizState>({ phase: 'idle' });

  const start = () => {
    const questions = buildQuestions(events, Object.values(cache));
    if (!questions.length) return;
    setQuiz({ phase: 'active', questions, index: 0, selected: null, score: 0 });
  };

  const choose = (option: number) => {
    if (quiz.phase !== 'active' || quiz.selected !== null) return;
    const question = quiz.questions[quiz.index]!;
    const score = quiz.score + (option === question.answer ? 1 : 0);
    setQuiz({ ...quiz, selected: option, score });
  };

  const next = () => {
    if (quiz.phase !== 'active') return;
    if (quiz.index + 1 >= quiz.questions.length) {
      setQuiz({ phase: 'done', questions: quiz.questions, score: quiz.score });
    } else {
      setQuiz({ ...quiz, index: quiz.index + 1, selected: null });
    }
  };

  return (
    <section className="section" aria-labelledby="stats-quiz-title">
      <div className="section-head">
        <div>
          <h2 className="section-title" id="stats-quiz-title">{xt('statsQuizTitle')}</h2>
          <p className="section-sub">{xt('statsQuizRule')}</p>
        </div>
      </div>
      <div className="x-card glass glass-2" data-stats-quiz>
        {quiz.phase === 'idle' && (
          <div className="x-list">
            <p>{xt('statsQuizStartBody')}</p>
            <div className="x-btn-row">
              <button type="button" className="btn btn-primary" onClick={start} data-quiz-start>
                <Icon name="play" size={18} />
                <span>{xt('statsQuizStart')}</span>
              </button>
            </div>
          </div>
        )}
        {quiz.phase === 'active' && (() => {
          const question = quiz.questions[quiz.index]!;
          const style = quiz.selected !== null;
          const correct = quiz.selected === question.answer;
          const track = question.track;
          const clueParts = [
            track.album ? xt('statsQuizClueAlbum', { album: track.album }) : '',
            track.genre ? xt('statsQuizClueGenre', { genre: track.genre }) : '',
            track.year ? xt('statsQuizClueYear', { year: track.year }) : '',
            track.duration ? xt('statsQuizClueDuration', { time: fmtDuration(track.duration, lang) }) : '',
          ].filter(Boolean);
          return (
            <div className="quiz-question" data-quiz-round={quiz.index + 1}>
              <div className="x-row">
                <span className="x-rule">{xt('statsQuizRuleShort')}</span>
                <span className="stats-top-val">{xt('statsQuizScore', { score: quiz.score, n: quiz.questions.length })}</span>
              </div>
              <p className="stats-top-val">{xt('statsQuizQuestionCount', { n: quiz.index + 1, total: quiz.questions.length })}</p>
              <div className="quiz-clue">
                <strong>{xt('statsQuizPrompt')}</strong>
                <span>{clueParts.join(' · ')}</span>
                {question.playedCount > 0 && <span>{xt('statsQuizPlayedClue', { n: question.playedCount })}</span>}
              </div>
              <div className="quiz-options" role="group" aria-label={xt('statsQuizPick')}>
                {question.options.map((option, i) => {
                  let cls = 'quiz-option';
                  if (style && i === question.answer) cls += ' is-correct';
                  if (style && i === quiz.selected && i !== question.answer) cls += ' is-wrong';
                  return (
                    <button key={option} type="button" className={cls} disabled={style} onClick={() => choose(i)}>
                      <span>{option}</span>
                      {style && i === question.answer && <Icon name="check" size={16} />}
                    </button>
                  );
                })}
              </div>
              {style && (
                <div className="x-list" role="status">
                  <p>{correct ? xt('statsQuizCorrect') : xt('statsQuizWrong')}</p>
                  <p className="stats-top-val">{xt('statsQuizAnswer', { title: track.title, artist: track.artist })}</p>
                  <div className="x-btn-row">
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => player.playTrack(track)}>
                      <Icon name="play" size={16} />
                      <span>{xt('statsQuizPlay')}</span>
                    </button>
                    <button type="button" className="btn btn-primary btn-sm" onClick={next} data-quiz-next>
                      <span>{quiz.index + 1 >= quiz.questions.length ? xt('statsQuizSeeScore') : xt('statsQuizNext')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
        {quiz.phase === 'done' && (
          <div className="x-list" role="status">
            <h3>{xt('statsQuizDone')}</h3>
            <p>{xt('statsQuizDoneBody', { score: quiz.score, total: quiz.questions.length })}</p>
            <div className="x-btn-row">
              <button type="button" className="btn btn-primary" onClick={start}>
                <Icon name="refresh" size={18} />
                <span>{xt('statsQuizAgain')}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function StatsPage() {
  const { xt, lang } = useExtrasT();
  const version = library.useLibraryVersion();
  const cache = store.useStore((s) => s.trackCache);
  const [period, setPeriod] = useState<Period>('all');
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const events = useMemo(() => library.getPlayEvents(), [version]);
  const streaks = useMemo(() => library.getListeningStreaks(), [version]);
  const badges = useMemo(() => library.getBadges(), [version]);
  const now = useMemo(() => new Date(), []);

  const inPeriod = useMemo(() => {
    const cutoff = period === '30d' ? Date.now() - 30 * 86400000 : 0;
    return events.filter((e) => {
      if (period === 'all') return true;
      if (period === '30d') return e.startedAt >= cutoff;
      return new Date(e.startedAt).getFullYear() === now.getFullYear();
    });
  }, [events, period, now]);

  const aggregates = useMemo(() => {
    let totalMs = 0;
    const byTrack = new Map<string, { ms: number; plays: number }>();
    const byArtist = new Map<string, { ms: number; plays: number }>();
    const byGenre = new Map<string, { ms: number; plays: number }>();
    for (const event of inPeriod) {
      const track = store.resolveTrack(event.trackId) ?? cache[event.trackId];
      const ms = Math.max(0, event.msPlayed);
      totalMs += ms;
      if (!track) continue;
      const tEntry = byTrack.get(track.id) ?? { ms: 0, plays: 0 };
      tEntry.ms += ms;
      tEntry.plays += 1;
      byTrack.set(track.id, tEntry);
      const aKey = track.artist.trim() || xt('trackUnknownArtist');
      const aEntry = byArtist.get(aKey) ?? { ms: 0, plays: 0 };
      aEntry.ms += ms;
      aEntry.plays += 1;
      byArtist.set(aKey, aEntry);
      const gKey = track.genre.trim() || xt('trackUnknownGenre');
      const gEntry = byGenre.get(gKey) ?? { ms: 0, plays: 0 };
      gEntry.ms += ms;
      gEntry.plays += 1;
      byGenre.set(gKey, gEntry);
    }
    const topTracks = [...byTrack.entries()]
      .map(([id, value]) => ({ track: store.resolveTrack(id) ?? cache[id], ...value }))
      .filter((item): item is { track: ShellTrack; ms: number; plays: number } => Boolean(item.track))
      .sort((a, b) => b.ms - a.ms || b.plays - a.plays)
      .slice(0, 10);
    const rank = (map: Map<string, { ms: number; plays: number }>, key: 'name' | 'genre') =>
      [...map.entries()]
        .sort((a, b) => b[1].ms - a[1].ms || b[1].plays - a[1].plays || a[0].localeCompare(b[0]))
        .slice(0, 8)
        .map(([label, value]) => ({ [key]: label, ...value }));
    return {
      totalMs,
      plays: inPeriod.length,
      topTracks,
      topArtists: rank(byArtist, 'name') as Array<{ name: string; ms: number; plays: number }>,
      topGenres: rank(byGenre, 'genre') as Array<{ genre: string; ms: number; plays: number }>,
    };
  }, [inPeriod, cache, xt]);

  const calendar = useMemo(() => {
    const map = new Map<string, { ms: number; plays: number }>();
    for (const event of events) {
      const key = dayKey(event.startedAt);
      const entry = map.get(key) ?? { ms: 0, plays: 0 };
      entry.ms += Math.max(0, event.msPlayed);
      entry.plays += 1;
      map.set(key, entry);
    }
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const first = new Date(year, month, 1);
    const lead = (first.getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ day: number; key: string; ms: number; plays: number; level: number } | null> = [];
    for (let i = 0; i < lead; i += 1) cells.push(null);
    let max = 0;
    const dayEntries: Array<{ day: number; key: string; ms: number; plays: number }> = [];
    for (let day = 1; day <= days; day += 1) {
      const key = `${year}-${pad2(month + 1)}-${pad2(day)}`;
      const entry = map.get(key) ?? { ms: 0, plays: 0 };
      max = Math.max(max, entry.ms);
      dayEntries.push({ day, key, ...entry });
    }
    for (const entry of dayEntries) {
      const ratio = max > 0 ? entry.ms / max : 0;
      const level = entry.ms <= 0 ? 0 : ratio > 0.66 ? 3 : ratio > 0.33 ? 2 : 1;
      cells.push({ ...entry, level });
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return { cells, year, month, max };
  }, [events, monthCursor]);

  const todayKey = dayKey(Date.now());
  const atCurrentMonth = monthCursor.getFullYear() === now.getFullYear() && monthCursor.getMonth() === now.getMonth();
  const earnedCount = badges.filter((badge) => badge.earned).length;
  const maxArtist = aggregates.topArtists[0]?.ms || 1;
  const maxGenre = aggregates.topGenres[0]?.ms || 1;
  const dowLabels = useMemo(() => {
    const base = new Date(2024, 0, 1); // Monday
    return Array.from({ length: 7 }, (_, i) => fmtDate(base.getTime() + i * 86400000, lang, { weekday: 'short' }));
  }, [lang]);

  return (
    <div className="page page-stats">
      <header className="page-head">
        <h1 className="page-title">{xt('statsTitle')}</h1>
        <p className="page-sub">{xt('statsSub')}</p>
        <div className="stats-head-actions">
          <span className="x-rule"><Icon name="info" size={13} />{xt('statsRule')}</span>
          <Link to="/recap" className="btn btn-quiet btn-sm">
            <Icon name="recap" size={16} />
            <span>{xt('statsOpenRecap')}</span>
          </Link>
        </div>
      </header>

      <section className="section">
        <div className="x-tabs" role="group" aria-label={xt('statsPeriodLabel')}>
          {(['all', 'year', '30d'] as Period[]).map((id) => (
            <button
              key={id}
              type="button"
              className={`chip-btn ${period === id ? 'is-on' : ''}`}
              aria-pressed={period === id}
              onClick={() => setPeriod(id)}
            >
              {xt(id === 'all' ? 'statsPeriodAll' : id === 'year' ? 'statsPeriodYear' : 'statsPeriod30')}
            </button>
          ))}
        </div>
        <div className="x-summary" style={{ marginTop: 10 }}>
          <div className="x-stat glass glass-2">
            <strong>{fmtNumber(Math.round(aggregates.totalMs / 60000), lang)}</strong>
            <span>{xt('statsMinutes')}</span>
          </div>
          <div className="x-stat glass glass-2">
            <strong>{fmtNumber(aggregates.plays, lang)}</strong>
            <span>{xt('statsPlays')}</span>
          </div>
          <div className="x-stat glass glass-2">
            <strong>{fmtNumber(streaks.current, lang)}</strong>
            <span>{xt('statsStreakCurrent')}</span>
          </div>
          <div className="x-stat glass glass-2">
            <strong>{`${earnedCount}/${badges.length || 13}`}</strong>
            <span>{xt('statsBadgesEarned')}</span>
          </div>
        </div>
      </section>

      {events.length === 0 && (
        <section className="section">
          <div className="x-card glass glass-2">
            <EmptyState icon="recap" title={xt('statsNoHistory')} body={xt('statsNoHistoryBody')} />
          </div>
        </section>
      )}

      <section className="section" aria-labelledby="stats-top-songs">
        <h2 className="section-title" id="stats-top-songs">{xt('statsTopSongs')}</h2>
        {aggregates.topTracks.length === 0 ? (
          <div className="x-card glass glass-2"><p>{xt('statsTopEmpty')}</p></div>
        ) : (
          <div className="x-card glass glass-2">
            <div className="stats-top-list">
              {aggregates.topTracks.map((item, i) => (
                <button
                  key={item.track.id}
                  type="button"
                  className="stats-top-row"
                  onClick={() => player.playContext(aggregates.topTracks.map((x) => x.track.id), i, 'stats', '')}
                >
                  <span className="stats-rank">{i + 1}</span>
                  <span className="stats-top-text">
                    <strong>{item.track.title}</strong>
                    <span>{item.track.artist} · {xt('statsPlaysCount', { n: item.plays })}</span>
                  </span>
                  <span className="stats-top-val">{fmtDuration(item.ms / 1000, lang)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="stats-top-artists">
        <h2 className="section-title" id="stats-top-artists">{xt('statsTopArtists')}</h2>
        {aggregates.topArtists.length === 0 ? (
          <div className="x-card glass glass-2"><p>{xt('statsTopEmpty')}</p></div>
        ) : (
          <ul className="bars glass glass-2">
            {aggregates.topArtists.map((item) => (
              <li key={item.name} className="bar-row">
                <span className="bar-name">{item.name}</span>
                <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ width: `${Math.max(4, Math.round((item.ms / maxArtist) * 100))}%` }} /></span>
                <span className="bar-val">{fmtDuration(item.ms / 1000, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="stats-top-genres">
        <h2 className="section-title" id="stats-top-genres">{xt('statsTopGenres')}</h2>
        {aggregates.topGenres.length === 0 ? (
          <div className="x-card glass glass-2"><p>{xt('statsTopEmpty')}</p></div>
        ) : (
          <ul className="bars glass glass-2">
            {aggregates.topGenres.map((item) => (
              <li key={item.genre} className="bar-row">
                <span className="bar-name">{item.genre}</span>
                <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ width: `${Math.max(4, Math.round((item.ms / maxGenre) * 100))}%` }} /></span>
                <span className="bar-val">{fmtDuration(item.ms / 1000, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="stats-streaks-title">
        <h2 className="section-title" id="stats-streaks-title">{xt('statsStreaksTitle')}</h2>
        <div className="x-card glass glass-2">
          <div className="stats-streak-grid">
            <div className="stats-streak">
              <strong>{fmtNumber(streaks.current, lang)}</strong>
              <span>{xt('statsStreakCurrent')}</span>
            </div>
            <div className="stats-streak">
              <strong>{fmtNumber(streaks.longest, lang)}</strong>
              <span>{xt('statsStreakLongest')}</span>
            </div>
            <div className="stats-streak">
              <strong>{streaks.playedToday ? xt('statsStreakYes') : xt('statsStreakNo')}</strong>
              <span>{xt('statsStreakToday')}</span>
            </div>
          </div>
          <p>{xt('statsStreakNote')}</p>
        </div>
      </section>

      <section className="section" aria-labelledby="stats-calendar-title">
        <div className="section-head">
          <h2 className="section-title" id="stats-calendar-title">{xt('statsCalendarTitle')}</h2>
        </div>
        <div className="x-card glass glass-2" data-stats-calendar>
          <div className="cal-head">
            <button
              type="button"
              className="icon-btn"
              aria-label={xt('statsCalendarPrev')}
              onClick={() => setMonthCursor(new Date(calendar.year, calendar.month - 1, 1))}
            >
              <Icon name="chevronRight" size={18} className="flip-x" />
            </button>
            <strong className="cal-title">{fmtDate(monthCursor.getTime(), lang, { month: 'long', year: 'numeric' })}</strong>
            <button
              type="button"
              className="icon-btn"
              aria-label={xt('statsCalendarNext')}
              disabled={atCurrentMonth}
              onClick={() => setMonthCursor(new Date(calendar.year, calendar.month + 1, 1))}
            >
              <Icon name="chevronRight" size={18} />
            </button>
          </div>
          <div className="cal-grid" role="grid" aria-label={xt('statsCalendarTitle')}>
            {dowLabels.map((label, i) => (
              <span key={`${label}-${i}`} className="cal-dow" aria-hidden="true">{label}</span>
            ))}
            {calendar.cells.map((cell, i) => {
              if (!cell) return <span key={`empty-${i}`} className="cal-day is-empty" aria-hidden="true" />;
              const isToday = cell.key === todayKey;
              return (
                <span
                  key={cell.key}
                  className={`cal-day level-${cell.level} ${isToday ? 'is-today' : ''}`}
                  role="gridcell"
                  title={cell.plays > 0 ? xt('statsCalendarDay', { minutes: Math.round(cell.ms / 60000), plays: cell.plays }) : fmtDate(new Date(calendar.year, calendar.month, cell.day).getTime(), lang, { day: 'numeric', month: 'long' })}
                  aria-label={`${fmtDate(new Date(calendar.year, calendar.month, cell.day).getTime(), lang, { day: 'numeric', month: 'long' })}: ${cell.plays > 0 ? xt('statsCalendarDay', { minutes: Math.round(cell.ms / 60000), plays: cell.plays }) : xt('statsCalendarNone')}`}
                  data-cal-key={cell.key}
                >
                  {cell.day}
                </span>
              );
            })}
          </div>
          <div className="cal-legend">
            <span>{xt('statsCalendarLess')}</span>
            <span className="cal-legend-dots" aria-hidden="true">
              {[0, 1, 2, 3].map((level) => <span key={level} className={`cal-dot level-${level}`} />)}
            </span>
            <span>{xt('statsCalendarMore')}</span>
          </div>
          <p>{xt('statsCalendarNote')}</p>
        </div>
      </section>

      <section className="section" aria-labelledby="stats-badges-title">
        <div className="section-head">
          <div>
            <h2 className="section-title" id="stats-badges-title">{xt('statsBadgesTitle')}</h2>
            <p className="section-sub">{xt('statsBadgesSub', { earned: earnedCount, total: badges.length })}</p>
          </div>
        </div>
        <div className="badge-grid">
          {badges.map((badge) => (
            <article key={badge.id} className={`badge-card glass glass-1 ${badge.earned ? 'is-earned' : ''}`} data-badge={badge.id} data-earned={badge.earned ? 'true' : 'false'}>
              <div className="badge-head">
                <span className="badge-glyph"><Icon name={BADGE_ICON[badge.id]} size={16} /></span>
                <strong>{library.lt(badge.labelKey)}</strong>
              </div>
              <p>{library.lt(badge.descriptionKey)}</p>
              <div className="badge-progress" aria-hidden="true">
                <span style={{ width: `${Math.round((Math.min(badge.progress, badge.target) / badge.target) * 100)}%` }} />
              </div>
              <span className="badge-meta">
                {badge.earned && badge.earnedAt
                  ? xt('statsBadgeEarnedOn', { date: fmtDate(badge.earnedAt, lang, { day: 'numeric', month: 'short', year: 'numeric' }) })
                  : xt('statsBadgeProgress', { n: badge.progress, total: badge.target })}
              </span>
            </article>
          ))}
        </div>
      </section>

      <StatsQuiz events={events} cache={cache} />
    </div>
  );
}
