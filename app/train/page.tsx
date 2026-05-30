'use client'

import { useState, useEffect, useCallback, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { getTaskTypesForGoal, type TaskType, type Goal } from '@/lib/taskPrompt'
import { predictScore, MIN_TASKS_FOR_PREDICTION } from '@/lib/scorePredictor'
import {
  loadHistory,
  saveEntry,
  getTypeStats,
  pickAdaptiveTaskId,
  isOnboardingDone,
  markOnboardingDone,
  getManualBaseline,
  setManualBaseline,
  type HistoryEntry,
  type TypeStats,
} from '@/lib/history'
import { TASK_EMOJI } from '@/lib/xp'

const MASTERY_THRESHOLD: Record<'base' | 'profile', number> = { base: 5, profile: 3 }

type Phase = 'onboarding' | 'diagnostic' | 'diagnostic-result' | 'select' | 'solving' | 'checking' | 'result' | 'mastered'
type DiagnosticEntry = { taskId: string; taskType: string; isCorrect: boolean }
type SessionEntry    = { taskType: string; taskId: string; isCorrect: boolean }
type TaskData        = { condition: string; answer: string; hint: string }
type CheckResult     = { isCorrect: boolean; explanation: string; mistake: string | null; method?: string }

function TrainContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const goal = (searchParams.get('goal') || '80') as Goal

  // ── Core state ──────────────────────────────────────────────────────────────
  const [phase, setPhase]               = useState<Phase>('select')
  const [selectedType, setSelectedType] = useState<TaskType | null>(null)
  const [taskData, setTaskData]         = useState<TaskData | null>(null)
  const [userAnswer, setUserAnswer]     = useState('')
  const [checkResult, setCheckResult]   = useState<CheckResult | null>(null)
  const [timer, setTimer]               = useState(0)
  const [isTimerRunning, setIsTimerRunning] = useState(false)
  const [session, setSession]           = useState<SessionEntry[]>([])
  const [loading, setLoading]           = useState(false)
  const [showHint, setShowHint]         = useState(false)

  // ── Persistence ─────────────────────────────────────────────────────────────
  const [history, setHistory]         = useState<HistoryEntry[]>([])
  const [typeStats, setTypeStats]     = useState<Record<string, TypeStats>>({})
  const [manualBaseline, setManualBaselineState] = useState<number | null>(null)
  const [manualScoreInput, setManualScoreInput]  = useState('')

  // ── Drill ────────────────────────────────────────────────────────────────────
  const [drillStreak, setDrillStreak] = useState(0)
  const [failStreak, setFailStreak]   = useState(0)

  // ── Квест-нарратив ───────────────────────────────────────────────────────────
  // Прогноз ДО текущего ответа — чтобы показать дельту на экране результата
  const [scorePrevPredicted, setScorePrevPredicted] = useState<number | null>(null)
  const [scoreJustImproved, setScoreJustImproved]   = useState(false)

  // ── Diagnostic ───────────────────────────────────────────────────────────────
  const [diagnosticQueue, setDiagnosticQueue]       = useState<TaskType[]>([])
  const [diagnosticCurrent, setDiagnosticCurrent]   = useState<TaskType | null>(null)
  const [diagnosticTask, setDiagnosticTask]         = useState<TaskData | null>(null)
  const [diagnosticAnswer, setDiagnosticAnswer]     = useState('')
  const [diagnosticResults, setDiagnosticResults]   = useState<DiagnosticEntry[]>([])

  // ── Animation refs ────────────────────────────────────────────────────────────
  const resultCardRef = useRef<HTMLDivElement>(null)

  const availableTypes = getTaskTypesForGoal(goal)

  // ── Init ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const h = loadHistory()
    setHistory(h)
    setTypeStats(getTypeStats(h))
    setManualBaselineState(getManualBaseline())
    if (!isOnboardingDone()) setPhase('onboarding')
  }, [])

  // ── Derived ─────────────────────────────────────────────────────────────────
  const allHistory: HistoryEntry[] = [
    ...history,
    ...session.map(s => ({ taskId: s.taskId, taskType: s.taskType, isCorrect: s.isCorrect, ts: Date.now() })),
  ]
  const allStats = getTypeStats(allHistory)

  const score = predictScore(
    allHistory.filter(h => h.isCorrect).length,
    allHistory.length,
    goal,
    allHistory.map(h => ({ taskId: h.taskId, isCorrect: h.isCorrect })),
    manualBaseline,
  )

  const sessionCorrect = session.filter(s => s.isCorrect).length

  // Количество освоенных типов (для квест-прогресса)
  const masteredCount = availableTypes.filter(t => {
    const st = allStats[t.id]
    return st && st.total > 0 && (st.streak ?? 0) >= MASTERY_THRESHOLD[t.difficulty]
  }).length

  const questProgress = masteredCount / availableTypes.length

  // ── Timer ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isTimerRunning) return
    const id = setInterval(() => setTimer(t => t + 1), 1000)
    return () => clearInterval(id)
  }, [isTimerRunning])

  const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

  // ── Task generation ──────────────────────────────────────────────────────────
  const generateTask = useCallback(async (type: TaskType, initStreak = 0, initFail = 0) => {
    setLoading(true)
    setPhase('solving')
    setSelectedType(type)
    setUserAnswer('')
    setCheckResult(null)
    setShowHint(false)
    setTimer(0)
    setIsTimerRunning(true)
    setDrillStreak(initStreak)
    setFailStreak(initFail)
    setScoreJustImproved(false)
    try {
      const res = await fetch('/api/task', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'generate', topic: type.topic, taskNumber: type.id }) })
      setTaskData(await res.json())
    } catch { alert('Ошибка генерации задачи. Проверь API ключ.') }
    finally  { setLoading(false) }
  }, [])

  // ── Adaptive task ────────────────────────────────────────────────────────────
  const startAdaptiveTask = useCallback((excludeId?: string) => {
    const ids   = availableTypes.map(t => t.id).filter(id => id !== excludeId)
    const stats = getTypeStats([...history, ...session.map(s => ({ ...s, ts: Date.now() }))])
    const nextId = pickAdaptiveTaskId(ids.length ? ids : availableTypes.map(t => t.id), stats)
    const type   = availableTypes.find(t => t.id === nextId) ?? availableTypes[0]
    generateTask(type, stats[type.id]?.streak ?? 0, 0)
  }, [availableTypes, history, session, generateTask])

  // ── Check answer ─────────────────────────────────────────────────────────────
  const checkAnswer = async () => {
    if (!userAnswer.trim() || !taskData || !selectedType) return
    setIsTimerRunning(false)
    setPhase('checking')
    setLoading(true)

    // Сохраняем прогноз ДО ответа для нарратива
    const prevPredicted = score.confidence !== 'none' ? score.predicted : null
    setScorePrevPredicted(prevPredicted)

    try {
      const res = await fetch('/api/task', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'check', topic: selectedType.topic, taskNumber: selectedType.id, taskText: taskData.condition, userAnswer, correctAnswer: taskData.answer, failCount: failStreak }) })
      const data: CheckResult = await res.json()
      setCheckResult(data)

      const newStreak     = data.isCorrect ? drillStreak + 1 : 0
      const newFailStreak = data.isCorrect ? 0 : failStreak + 1
      setDrillStreak(newStreak)
      setFailStreak(newFailStreak)

      // Persist
      setSession(prev => [...prev, { taskType: selectedType.label, taskId: selectedType.id, isCorrect: data.isCorrect }])
      const histEntry: HistoryEntry = { taskId: selectedType.id, taskType: selectedType.label, isCorrect: data.isCorrect, ts: Date.now() }
      saveEntry(histEntry)
      const updated = [...history, histEntry]
      setHistory(updated)
      setTypeStats(getTypeStats(updated))

      // Анимация карточки
      setTimeout(() => {
        if (resultCardRef.current) {
          resultCardRef.current.classList.remove('animate-pop', 'animate-shake')
          void resultCardRef.current.offsetWidth
          resultCardRef.current.classList.add(data.isCorrect ? 'animate-pop' : 'animate-shake')
        }
      }, 50)

      setPhase(newStreak >= MASTERY_THRESHOLD[selectedType.difficulty] ? 'mastered' : 'result')
    } catch {
      alert('Ошибка проверки ответа.')
      setPhase('result')
    } finally { setLoading(false) }
  }

  // ── Diagnostic helpers ───────────────────────────────────────────────────────
  const loadNextDiagnosticTask = (type: TaskType) => {
    setLoading(true)
    fetch('/api/task', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'generate', topic: type.topic, taskNumber: type.id }) })
      .then(r => r.json()).then(d => setDiagnosticTask(d)).finally(() => setLoading(false))
  }

  const advanceDiagnostic = (entry: DiagnosticEntry) => {
    const histEntry: HistoryEntry = { ...entry, ts: Date.now() }
    saveEntry(histEntry)
    const updated = [...history, histEntry]
    setHistory(updated)
    setTypeStats(getTypeStats(updated))
    if (diagnosticQueue.length === 0) { markOnboardingDone(); setPhase('diagnostic-result') }
    else {
      const next = diagnosticQueue[0]
      setDiagnosticCurrent(next)
      setDiagnosticQueue(diagnosticQueue.slice(1))
      setDiagnosticTask(null)
      setDiagnosticAnswer('')
      loadNextDiagnosticTask(next)
    }
  }

  const startDiagnostic = useCallback(() => {
    const queue = [...availableTypes]
    setDiagnosticResults([])
    setDiagnosticQueue(queue.slice(1))
    setDiagnosticCurrent(queue[0])
    setDiagnosticTask(null)
    setDiagnosticAnswer('')
    setPhase('diagnostic')
    loadNextDiagnosticTask(queue[0])
  }, [availableTypes]) // eslint-disable-line react-hooks/exhaustive-deps

  const submitDiagnosticAnswer = useCallback(() => {
    if (!diagnosticCurrent || !diagnosticTask || !diagnosticAnswer.trim()) return
    const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '').replace(',', '.')
    const isCorrect = normalize(diagnosticAnswer) === normalize(diagnosticTask.answer)
    const entry = { taskId: diagnosticCurrent.id, taskType: diagnosticCurrent.label, isCorrect }
    setDiagnosticResults(prev => [...prev, entry])
    advanceDiagnostic(entry)
  }, [diagnosticCurrent, diagnosticTask, diagnosticAnswer, diagnosticQueue, history]) // eslint-disable-line react-hooks/exhaustive-deps

  const skipDiagnosticTask = useCallback(() => {
    if (!diagnosticCurrent) return
    const entry = { taskId: diagnosticCurrent.id, taskType: diagnosticCurrent.label, isCorrect: false }
    setDiagnosticResults(prev => [...prev, entry])
    advanceDiagnostic(entry)
  }, [diagnosticCurrent, diagnosticQueue, history]) // eslint-disable-line react-hooks/exhaustive-deps

  const skipWithScore = useCallback(() => {
    const s = parseInt(manualScoreInput)
    if (isNaN(s) || s < 0 || s > 100) return
    setManualBaseline(s); setManualBaselineState(s); markOnboardingDone(); setPhase('select')
  }, [manualScoreInput])

  // ── UI helpers ───────────────────────────────────────────────────────────────
  const accuracyColor = (acc: number, total: number) =>
    total === 0 ? 'text-gray-600' : acc >= 0.8 ? 'text-green-400' : acc >= 0.5 ? 'text-yellow-400' : 'text-red-400'

  const isMastered = (taskId: string, difficulty: 'base' | 'profile') => {
    const st = allStats[taskId]
    return st && st.total > 0 && (st.streak ?? 0) >= MASTERY_THRESHOLD[difficulty]
  }

  const masteryDots = (taskId: string, difficulty: 'base' | 'profile') => {
    const n      = MASTERY_THRESHOLD[difficulty]
    const streak = allStats[taskId]?.streak ?? 0
    return (
      <div className="flex gap-0.5 mt-1.5">
        {Array.from({ length: n }).map((_, i) => (
          <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i < streak ? 'bg-green-500' : 'bg-gray-700'}`} />
        ))}
      </div>
    )
  }

  // Квест-сообщение для экрана освоения
  const questMasteredNarrative = () => {
    const newMastered = masteredCount
    const total       = availableTypes.length
    const remaining   = total - newMastered
    if (remaining === 0) return `Все ${total} типов закрыты — ты готов к экзамену`
    if (remaining <= 2)  return `Осталось ${remaining} тип${remaining === 1 ? '' : 'а'} — финишная прямая`
    return `Закрыто ${newMastered} из ${total} — осталось ${remaining}`
  }

  // Следующий слабый тип для квест-подсказки
  const nextWeakType = (() => {
    if (!selectedType) return null
    const ids   = availableTypes.map(t => t.id).filter(id => id !== selectedType.id)
    const stats = getTypeStats([...history, ...session.map(s => ({ ...s, ts: Date.now() }))])
    const nextId = pickAdaptiveTaskId(ids, stats)
    return availableTypes.find(t => t.id === nextId) ?? null
  })()

  // ── RENDER ───────────────────────────────────────────────────────────────────
  return (
    <main className="min-h-screen bg-gray-950 text-white">

      {/* ── Хедер ── */}
      <div className="border-b border-gray-800 px-4 py-2.5 max-w-2xl mx-auto">
        <div className="flex items-center justify-between mb-1.5">
          <button onClick={() => router.push('/')} className="text-gray-500 hover:text-white text-sm">← Цель</button>

          <div className="flex items-center gap-3 text-sm">
            <span className="text-gray-500">{sessionCorrect}/{session.length}</span>
            {score.confidence !== 'none' ? (
              <span className={`font-bold ${score.trend === 'up' ? 'text-green-400' : score.trend === 'down' ? 'text-red-400' : 'text-yellow-400'}`}>
                {score.range ? `${score.range.min}–${score.range.max}` : `~${score.predicted}`}
                <span className="text-xs font-normal text-gray-500 ml-0.5">б.</span>
              </span>
            ) : allHistory.length > 0 ? (
              <span className="text-gray-600 text-xs">ещё {MIN_TASKS_FOR_PREDICTION - allHistory.length} задач</span>
            ) : null}
          </div>

          <div className={`text-xs px-2 py-1 rounded-full ${goal === '80' ? 'bg-blue-900 text-blue-300' : 'bg-purple-900 text-purple-300'}`}>
            цель {goal} б.
          </div>
        </div>

        {/* Квест-прогресс: сколько типов закрыто */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 shrink-0">
            {masteredCount > 0
              ? `Закрыто: ${masteredCount}/${availableTypes.length}`
              : `Путь к ${goal} баллам`}
          </span>
          <div className="flex-1 bg-gray-800 rounded-full h-1">
            <div
              className="bg-gradient-to-r from-indigo-500 to-violet-400 h-1 rounded-full transition-all duration-700"
              style={{ width: masteredCount > 0 ? `${Math.round(questProgress * 100)}%` : '2%' }}
            />
          </div>
          <span className="text-xs text-gray-600 shrink-0">
            {masteredCount === availableTypes.length ? '🏁' : `${availableTypes.length - masteredCount} осталось`}
          </span>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-8">

        {/* ── Онбординг ── */}
        {phase === 'onboarding' && (
          <div className="animate-slide-in pt-2">
            <div className="text-4xl mb-4">🗺</div>
            <h2 className="text-2xl font-bold mb-2">Начнём с уровня</h2>
            <p className="text-gray-400 mb-8 text-sm leading-relaxed">
              Пройди диагностику — {availableTypes.length} задач, по одной на каждый тип.
              Тренировка сразу прицелится на слабые места.
            </p>

            <button onClick={startDiagnostic}
              className="w-full py-4 bg-white text-gray-950 font-semibold rounded-2xl hover:bg-gray-100 transition-colors mb-3 text-left px-5">
              <div className="text-base">Пройти диагностику</div>
              <div className="text-xs font-normal text-gray-500 mt-0.5">~5 минут · {availableTypes.length} задач · без таймера</div>
            </button>

            <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 mb-3">
              <div className="text-sm font-medium mb-2.5">Уже есть результат пробника</div>
              <div className="flex gap-2">
                <input type="number" min={0} max={100} value={manualScoreInput}
                  onChange={e => setManualScoreInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && skipWithScore()}
                  placeholder="Балл (0–100)"
                  className="flex-1 bg-gray-800 border border-gray-700 focus:border-white rounded-xl px-4 py-2.5 text-white outline-none" />
                <button onClick={skipWithScore} disabled={!manualScoreInput || isNaN(parseInt(manualScoreInput))}
                  className="px-5 py-2.5 bg-gray-700 hover:bg-gray-600 rounded-xl font-medium disabled:opacity-40 transition-colors">
                  Начать
                </button>
              </div>
              <p className="text-xs text-gray-600 mt-2">Будет стартовой точкой — уточнится по мере тренировки</p>
            </div>

            <button onClick={() => { markOnboardingDone(); setPhase('select') }}
              className="w-full py-3 text-sm text-gray-600 hover:text-gray-400 transition-colors">
              Пропустить →
            </button>
          </div>
        )}

        {/* ── Диагностика: задача ── */}
        {phase === 'diagnostic' && diagnosticCurrent && (
          <div className="animate-slide-in">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-gray-400">Диагностика</span>
              <span className="text-sm text-gray-500">{diagnosticResults.length + 1} / {availableTypes.length}</span>
            </div>
            <div className="w-full bg-gray-800 rounded-full h-1.5 mb-6">
              <div className="bg-indigo-500 h-1.5 rounded-full transition-all duration-500"
                style={{ width: `${(diagnosticResults.length / availableTypes.length) * 100}%` }} />
            </div>

            <div className="flex items-center gap-2 mb-3">
              <span className="text-2xl">{TASK_EMOJI[diagnosticCurrent.id] ?? '📝'}</span>
              <div>
                <div className="font-semibold">{diagnosticCurrent.label}</div>
                <div className="text-xs text-gray-500">{diagnosticCurrent.topic}</div>
              </div>
            </div>

            {loading ? (
              <div className="text-center py-16 text-gray-500">
                <div className="text-3xl mb-3 animate-pulse">⚙️</div>
                <div className="text-sm">Генерирую задачу...</div>
              </div>
            ) : diagnosticTask ? (
              <div>
                <div className="bg-gray-900 rounded-2xl p-5 mb-4 text-base leading-relaxed border border-gray-800 whitespace-pre-wrap break-words">
                  {diagnosticTask.condition}
                </div>
                <div className="flex gap-2 mb-2">
                  <input type="text" value={diagnosticAnswer}
                    onChange={e => setDiagnosticAnswer(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && submitDiagnosticAnswer()}
                    placeholder="Введи ответ..."
                    className="flex-1 bg-gray-900 border border-gray-700 focus:border-white rounded-xl px-4 py-3 text-white outline-none text-lg"
                    autoFocus />
                  <button onClick={submitDiagnosticAnswer} disabled={!diagnosticAnswer.trim()}
                    className="px-6 py-3 bg-white text-gray-950 font-semibold rounded-xl hover:bg-gray-100 disabled:opacity-40 transition-colors">
                    →
                  </button>
                </div>
                <button onClick={skipDiagnosticTask} className="text-xs text-gray-600 hover:text-gray-400 mt-1 block">
                  Не знаю → пропустить
                </button>
              </div>
            ) : null}
          </div>
        )}

        {/* ── Результат диагностики ── */}
        {phase === 'diagnostic-result' && (
          <div className="animate-slide-in">
            <div className="text-4xl mb-3">🗺</div>
            <h2 className="text-2xl font-bold mb-1">Карта слабых мест готова</h2>
            <p className="text-gray-400 text-sm mb-2">
              {diagnosticResults.filter(r => r.isCorrect).length} из {diagnosticResults.length} верно
            </p>
            {score.confidence !== 'none' && (
              <p className="text-sm text-gray-300 mb-6">
                Стартовый прогноз: <span className="font-bold text-white">{score.range ? `${score.range.min}–${score.range.max}` : `~${score.predicted}`} б.</span>
                {' '}→ цель {goal} б.
              </p>
            )}
            <div className="grid gap-1.5 mb-6">
              {diagnosticResults.map(r => (
                <div key={r.taskId} className={`flex items-center gap-3 px-4 py-2.5 rounded-xl border ${
                  r.isCorrect ? 'bg-green-950/60 border-green-900' : 'bg-red-950/40 border-red-900/60'
                }`}>
                  <span className="text-lg">{TASK_EMOJI[r.taskId] ?? '📝'}</span>
                  <span className="text-sm flex-1">{r.taskType}</span>
                  <span className={`text-sm font-medium ${r.isCorrect ? 'text-green-400' : 'text-red-400'}`}>
                    {r.isCorrect ? '✓ знаю' : '✗ слабое'}
                  </span>
                </div>
              ))}
            </div>
            <button onClick={() => setPhase('select')}
              className="w-full py-3.5 bg-white text-gray-950 font-semibold rounded-2xl hover:bg-gray-100 transition-colors">
              Начать тренировку →
            </button>
          </div>
        )}

        {/* ── Выбор типа задачи ── */}
        {phase === 'select' && (
          <div className="animate-slide-in">

            {/* Квест-обзор */}
            {(masteredCount > 0 || score.confidence !== 'none') && (
              <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 mb-5">
                <div className="text-xs text-gray-500 mb-1">Твой путь к {goal} баллам</div>
                <div className="flex items-end justify-between">
                  <div>
                    {score.confidence !== 'none' && (
                      <div className="text-lg font-bold text-white">
                        ~{score.range ? `${score.range.min}–${score.range.max}` : score.predicted} б.
                        <span className="text-xs font-normal text-gray-500 ml-1.5">сейчас</span>
                      </div>
                    )}
                    {masteredCount > 0 && (
                      <div className="text-xs text-gray-400 mt-0.5">
                        Освоено {masteredCount} из {availableTypes.length} типов
                      </div>
                    )}
                  </div>
                  {score.confidence !== 'none' && (
                    <div className="text-right">
                      <div className="text-sm text-gray-500">цель</div>
                      <div className="text-lg font-bold text-indigo-400">{goal} б.</div>
                    </div>
                  )}
                </div>
              </div>
            )}

            <button onClick={() => startAdaptiveTask()}
              className="w-full mb-4 py-3.5 bg-white text-gray-950 font-bold rounded-2xl hover:bg-gray-100 transition-colors text-base">
              ⚡ Авто — прокачать слабое место
            </button>

            <div className="grid gap-2">
              {availableTypes.map(type => {
                const st      = allStats[type.id]
                const mastered = isMastered(type.id, type.difficulty)
                const weak    = st && st.total > 0 && st.accuracy < 0.5

                return (
                  <button key={type.id}
                    onClick={() => generateTask(type, st?.streak ?? 0, 0)}
                    className={`w-full text-left px-4 py-3 bg-gray-900 border rounded-2xl transition-all hover:scale-[1.01] ${
                      mastered ? 'border-green-800/70 hover:border-green-600'
                      : weak   ? 'border-red-900/60 hover:border-red-700'
                               : 'border-gray-800 hover:border-gray-600'
                    }`}>
                    <div className="flex items-center gap-3">
                      <span className="text-xl shrink-0">{TASK_EMOJI[type.id] ?? '📝'}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="text-white text-sm font-medium">{type.label}</span>
                          <div className="shrink-0 ml-2 text-right">
                            {mastered ? (
                              <span className="text-xs text-green-400">✓ закрыто</span>
                            ) : st && st.total > 0 ? (
                              <span className={`text-xs font-mono ${accuracyColor(st.accuracy, st.total)}`}>
                                {Math.round(st.accuracy * 100)}%
                                <span className="text-gray-600 font-normal ml-1">({st.total})</span>
                              </span>
                            ) : (
                              <span className="text-xs text-gray-700">новое</span>
                            )}
                          </div>
                        </div>
                        <div className="text-xs text-gray-500 truncate">{type.topic}</div>
                        {masteryDots(type.id, type.difficulty)}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* ── Решение задачи ── */}
        {(phase === 'solving' || phase === 'checking') && selectedType && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <span className="text-xl">{TASK_EMOJI[selectedType.id] ?? '📝'}</span>
                <div>
                  <div className="text-sm font-medium">{selectedType.label}</div>
                  <div className="text-xs text-gray-500">{selectedType.topic}</div>
                </div>
              </div>
              <div className={`font-mono text-base tabular-nums ${timer > 120 ? 'text-red-400' : 'text-gray-500'}`}>
                {formatTime(timer)}
              </div>
            </div>

            {/* Прогресс мастерства */}
            <div className="flex items-center gap-1.5 mb-4">
              {Array.from({ length: MASTERY_THRESHOLD[selectedType.difficulty] }).map((_, i) => (
                <div key={i} className={`h-2 flex-1 rounded-full transition-all duration-300 ${
                  i < drillStreak ? 'bg-green-500 shadow-[0_0_6px_#22c55e]' : 'bg-gray-800'
                }`} />
              ))}
              <span className="text-xs text-gray-600 ml-1 shrink-0">
                {drillStreak}/{MASTERY_THRESHOLD[selectedType.difficulty]} до закрытия
              </span>
            </div>

            {loading ? (
              <div className="text-center py-16 text-gray-500">
                <div className="text-3xl mb-3 animate-pulse">⚙️</div>
                <div className="text-sm">Генерирую задачу...</div>
              </div>
            ) : taskData ? (
              <div>
                <div className="bg-gray-900 rounded-2xl p-5 mb-4 text-base leading-relaxed border border-gray-800 whitespace-pre-wrap break-words">
                  {taskData.condition}
                </div>

                {showHint && (
                  <div className="bg-amber-950/60 border border-amber-800/60 rounded-xl p-4 mb-4 text-sm text-amber-200 animate-slide-in">
                    💡 {taskData.hint}
                  </div>
                )}

                <div className="flex gap-2 mb-3">
                  <input type="text" value={userAnswer}
                    onChange={e => setUserAnswer(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && checkAnswer()}
                    placeholder="Введи ответ..."
                    className="flex-1 bg-gray-900 border border-gray-700 focus:border-white rounded-xl px-4 py-3 text-white outline-none text-lg transition-colors"
                    autoFocus />
                  <button onClick={checkAnswer} disabled={loading || !userAnswer.trim()}
                    className="px-6 py-3 bg-white text-gray-950 font-semibold rounded-xl hover:bg-gray-100 disabled:opacity-40 transition-colors">
                    {loading ? '...' : 'Проверить'}
                  </button>
                </div>

                <button onClick={() => setShowHint(h => !h)} className="text-xs text-gray-600 hover:text-gray-400 transition-colors">
                  {showHint ? 'Скрыть подсказку' : '💡 Подсказка'}
                </button>
              </div>
            ) : null}
          </div>
        )}

        {/* ── Результат ── */}
        {phase === 'result' && checkResult && taskData && selectedType && (
          <div className="animate-slide-in">
            <div ref={resultCardRef}
              className={`text-center py-6 mb-5 rounded-2xl border ${
                checkResult.isCorrect
                  ? 'bg-green-950/70 border-green-800'
                  : 'bg-red-950/50 border-red-900/70'
              }`}>
              <div className="text-5xl mb-2">{checkResult.isCorrect ? '✓' : '✗'}</div>
              <div className="font-bold text-xl mb-1">{checkResult.isCorrect ? 'Верно!' : 'Не то'}</div>
              <div className="text-sm text-gray-400">
                Правильный ответ: <span className="text-white font-medium">{taskData.answer}</span>
              </div>
              {!checkResult.isCorrect && checkResult.mistake && (
                <div className="text-sm text-red-300 mt-2 px-4">{checkResult.mistake}</div>
              )}

              {/* Нарратив: прогноз изменился? */}
              {checkResult.isCorrect && score.confidence !== 'none' && scorePrevPredicted != null
                && score.predicted > scorePrevPredicted && (
                <div className="mt-3 text-xs text-indigo-300 font-medium">
                  Прогноз вырос: {scorePrevPredicted} → {score.predicted} б.
                </div>
              )}

              <div className="flex justify-center gap-1.5 mt-4">
                {Array.from({ length: MASTERY_THRESHOLD[selectedType.difficulty] }).map((_, i) => (
                  <div key={i} className={`h-2 w-7 rounded-full ${i < drillStreak ? 'bg-green-500' : 'bg-gray-700'}`} />
                ))}
              </div>
            </div>

            <div className="bg-gray-900 rounded-2xl p-5 mb-4 border border-gray-800">
              <div className="flex items-center justify-between mb-3">
                <div className="text-sm text-gray-400 font-medium">Разбор решения</div>
                {failStreak >= 1 && (
                  <span className={`text-xs px-2 py-0.5 rounded-full ${
                    failStreak >= 2 ? 'bg-orange-900/60 text-orange-300' : 'bg-yellow-900/60 text-yellow-300'
                  }`}>
                    {failStreak >= 2 ? '🔥 Подробный разбор' : '📖 Расширенное объяснение'}
                  </span>
                )}
              </div>
              {checkResult.method && (
                <div className="bg-indigo-950/60 border border-indigo-800/60 rounded-xl p-3 mb-3 text-sm text-indigo-200">
                  <span className="font-medium text-indigo-300">Метод: </span>{checkResult.method}
                </div>
              )}
              <div className="text-gray-200 whitespace-pre-wrap break-words leading-relaxed text-sm">
                {checkResult.explanation || 'Разбор не получен — попробуй ещё раз'}
              </div>
            </div>

            {score.confidence !== 'none' && (
              <div className="bg-gray-900 rounded-xl p-4 mb-5 border border-gray-800 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="text-xs text-gray-500">Прогноз ЕГЭ</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded ${
                      score.confidence === 'high' ? 'bg-green-900/60 text-green-400' :
                      score.confidence === 'medium' ? 'bg-yellow-900/60 text-yellow-400' :
                      'bg-gray-800 text-gray-500'
                    }`}>
                      {score.confidence === 'high' ? 'надёжно' : score.confidence === 'medium' ? 'средне' : 'примерно'}
                    </span>
                  </div>
                  <div className="text-sm text-gray-300">{score.message}</div>
                  {score.breakdown && <div className="text-xs text-gray-600 mt-0.5">{score.breakdown}</div>}
                </div>
                <div className={`text-2xl font-bold tabular-nums ${
                  score.trend === 'up' ? 'text-green-400' : score.trend === 'down' ? 'text-red-400' : 'text-yellow-400'
                }`}>
                  {score.range ? `${score.range.min}–${score.range.max}` : `~${score.predicted}`}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 mb-3">
              <button onClick={() => selectedType && generateTask(selectedType, drillStreak, failStreak)}
                className="py-3 bg-gray-900 border border-gray-700 hover:border-gray-500 rounded-xl transition-colors text-sm">
                Ещё такая же
              </button>
              <button onClick={() => startAdaptiveTask()}
                className="py-3 bg-white text-gray-950 font-semibold rounded-xl hover:bg-gray-100 transition-colors text-sm">
                ⚡ Авто →
              </button>
            </div>
            <button onClick={() => setPhase('select')} className="w-full py-2 text-xs text-gray-600 hover:text-gray-400 transition-colors">
              Выбрать тип вручную
            </button>
          </div>
        )}

        {/* ── Тип закрыт — квест-нарратив ── */}
        {phase === 'mastered' && selectedType && (
          <div className="text-center py-10 animate-slide-in">
            <div className="text-6xl mb-4 animate-pop inline-block">✓</div>
            <h2 className="text-2xl font-bold mb-1">{selectedType.label} — закрыто</h2>
            <p className="text-gray-400 mb-1 text-sm">{selectedType.topic}</p>

            {/* Квест-прогресс */}
            <div className="mt-5 mb-5 bg-gray-900 border border-gray-800 rounded-2xl p-4 text-left">
              <div className="text-xs text-gray-500 mb-2">{questMasteredNarrative()}</div>

              {/* Мини-карта типов */}
              <div className="flex flex-wrap gap-1.5 mb-3">
                {availableTypes.map(t => {
                  const mastered = isMastered(t.id, t.difficulty)
                  const isCurrent = t.id === selectedType.id
                  return (
                    <div key={t.id} title={t.label}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm transition-all ${
                        isCurrent  ? 'bg-green-600 scale-110'
                        : mastered ? 'bg-green-900/70 border border-green-800'
                                   : 'bg-gray-800'
                      }`}>
                      {TASK_EMOJI[t.id] ?? '·'}
                    </div>
                  )
                })}
              </div>

              {/* Дельта прогноза */}
              {score.confidence !== 'none' && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-400">Прогноз сейчас</span>
                  <span className="font-bold text-white">
                    {score.range ? `${score.range.min}–${score.range.max}` : `~${score.predicted}`} б.
                    {scorePrevPredicted != null && score.predicted > scorePrevPredicted && (
                      <span className="text-green-400 text-xs ml-1.5">↑ +{score.predicted - scorePrevPredicted}</span>
                    )}
                  </span>
                </div>
              )}
            </div>

            {/* Следующий шаг квеста */}
            {nextWeakType && (
              <div className="bg-gray-900 border border-gray-800 rounded-2xl p-4 mb-6 text-left">
                <div className="text-xs text-gray-500 mb-1.5">Следующий шаг</div>
                <div className="flex items-center gap-2">
                  <span className="text-xl">{TASK_EMOJI[nextWeakType.id] ?? '📝'}</span>
                  <div>
                    <div className="font-medium text-sm">{nextWeakType.label} — {nextWeakType.topic}</div>
                    {allStats[nextWeakType.id]?.total > 0 && (
                      <div className="text-xs text-gray-500 mt-0.5">
                        Точность: {Math.round((allStats[nextWeakType.id]?.accuracy ?? 0) * 100)}%
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => setPhase('select')}
                className="py-3 bg-gray-900 border border-gray-700 hover:border-gray-500 rounded-xl transition-colors text-sm">
                Карта заданий
              </button>
              <button onClick={() => startAdaptiveTask(selectedType.id)}
                className="py-3 bg-white text-gray-950 font-semibold rounded-xl hover:bg-gray-100 transition-colors text-sm">
                Следующий шаг →
              </button>
            </div>
          </div>
        )}

      </div>
    </main>
  )
}

export default function TrainPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-gray-950 text-white flex items-center justify-center text-gray-500">Загрузка...</div>}>
      <TrainContent />
    </Suspense>
  )
}
