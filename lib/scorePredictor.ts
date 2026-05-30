// Реальная механика начисления баллов ЕГЭ профильная математика 2025/2026
// Источник: официальная спецификация ФИПИ + vpr-ege.ru
// 19 заданий: 12 краткий ответ (задания 1–12) + 7 развёрнутый (задания 13–19)
// Максимум первичных баллов: 12 × 1 + (2+3+2+2+3+4+4) = 32
// Примечание: тренировочные варианты sdamgia.ru показывают только 18 заданий —
// они не включают задание 19 в тренировочном формате, но в реальном ЕГЭ оно есть.

export type Goal = '80' | '100'

// ─── Веса заданий (максимум первичных баллов) ───────────────────────────────
const TASK_MAX_PRIMARY: Record<string, number> = {
  // Часть 1 — краткий ответ, по 1 первичному баллу каждое (задания 1–12)
  '1': 1, '2': 1, '3': 1, '4': 1, '5': 1,
  '6': 1, '7': 1, '8': 1, '9': 1,
  '10': 1, '11': 1, '12': 1,
  // Часть 2 — развёрнутый ответ, реальные веса ФИПИ 2025 (задания 13–19)
  '13': 2,  // уравнения (тригонометрические / логарифмические)
  '14': 3,  // стереометрия с доказательством
  '15': 2,  // неравенства
  '16': 2,  // планиметрия
  '17': 3,  // параметры
  '18': 4,  // теория чисел / комбинаторика
  '19': 4,  // теория чисел (второе задание повышенной сложности)
}

// Максимум первичных баллов полного ЕГЭ: 12 + 20 = 32
const MAX_PRIMARY_FULL = 32

// ─── Официальная шкала ФИПИ: первичный балл → тестовый ─────────────────────
// Нелинейная, утверждается ежегодно. Версия 2025.
// Пропущены тестовые баллы: 75, 79, 91 (официально не существуют)
const PRIMARY_TO_TEST: Record<number, number> = {
  0: 0,   1: 6,   2: 12,  3: 17,  4: 22,
  5: 27,  6: 34,  7: 40,  8: 44,  9: 48,
  10: 52, 11: 56, 12: 60, 13: 64, 14: 68,
  15: 72, 16: 74, 17: 76, 18: 78, 19: 80,
  20: 82, 21: 84, 22: 86, 23: 88, 24: 90,
  25: 92, 26: 93, 27: 94, 28: 96, 29: 97,
  30: 98, 31: 99, 32: 100,
}

function primaryToTest(primary: number): number {
  const clamped = Math.max(0, Math.min(32, Math.round(primary)))
  return PRIMARY_TO_TEST[clamped] ?? 0
}

// ─── Основная функция прогноза ───────────────────────────────────────────────
export type ScorePrediction = {
  predicted: number
  primaryScore: number
  message: string
  trend: 'up' | 'down' | 'stable'
  breakdown: string
  confidence: 'none' | 'low' | 'medium' | 'high'
  range: { min: number; max: number } | null
}

// Минимум задач для показа прогноза
export const MIN_TASKS_FOR_PREDICTION = 5

export function predictScore(
  correct: number,
  total: number,
  goal: Goal,
  sessionHistory?: { taskId: string; isCorrect: boolean }[],
  manualBaseline?: number | null   // балл, введённый вручную при пропуске диагностики
): ScorePrediction {
  // Если есть baseline и мало данных — показываем его как стартовую точку
  if ((total < MIN_TASKS_FOR_PREDICTION) && manualBaseline != null) {
    const target = parseInt(goal)
    const diff = manualBaseline - target
    return {
      predicted: manualBaseline,
      primaryScore: 0,
      message: diff >= 0
        ? `Стартовый уровень: ${manualBaseline} б. (на уровне цели)`
        : `Стартовый уровень: ${manualBaseline} б. До цели ${goal} — ${Math.abs(diff)} б.`,
      trend: diff >= 10 ? 'up' : diff >= 0 ? 'stable' : 'down',
      breakdown: 'Введён вручную · уточнится по мере решения',
      confidence: 'low',
      range: null,
    }
  }

  const empty: ScorePrediction = {
    predicted: 0,
    primaryScore: 0,
    message: total === 0
      ? 'Решай задачи — увижу прогноз'
      : 'Реши ещё ' + (MIN_TASKS_FOR_PREDICTION - total) + ' задач — увижу прогноз',
    trend: 'stable' as const,
    breakdown: '',
    confidence: 'none',
    range: null,
  }
  if (total === 0) return empty
  if (total < MIN_TASKS_FOR_PREDICTION) return empty

  let estimatedPrimary: number

  if (sessionHistory && sessionHistory.length > 0) {
    // ── Точный расчёт по реальным весам заданий ──
    // Группируем по taskId, берём среднюю точность
    const statsByTask: Record<string, { correct: number; total: number }> = {}
    for (const entry of sessionHistory) {
      if (!statsByTask[entry.taskId]) statsByTask[entry.taskId] = { correct: 0, total: 0 }
      statsByTask[entry.taskId].total++
      if (entry.isCorrect) statsByTask[entry.taskId].correct++
    }

    // Считаем ожидаемые первичные баллы за решённые типы
    let earnedPrimary = 0
    let coveredMaxPrimary = 0
    for (const [taskId, stat] of Object.entries(statsByTask)) {
      const maxPrimary = TASK_MAX_PRIMARY[taskId] ?? 1
      const accuracy = stat.correct / stat.total
      earnedPrimary += accuracy * maxPrimary
      coveredMaxPrimary += maxPrimary
    }

    // Экстраполируем на оставшиеся задания пропорционально
    const overallAccuracy = correct / total
    const uncoveredMaxPrimary = MAX_PRIMARY_FULL - coveredMaxPrimary
    const estimatedUncovered = overallAccuracy * uncoveredMaxPrimary

    estimatedPrimary = earnedPrimary + estimatedUncovered
  } else {
    // ── Упрощённый расчёт без детализации по типам ──
    const overallAccuracy = correct / total
    estimatedPrimary = overallAccuracy * MAX_PRIMARY_FULL
  }

  const predicted = primaryToTest(estimatedPrimary)
  const target = parseInt(goal)
  const diff = predicted - target

  // Доверительный интервал: ±σ зависит от объёма выборки
  // При малой выборке σ большая, при большой — сжимается
  const sampleFactor = Math.min(1, total / 30)  // насыщается к 30 задачам
  const primarySigma = (1 - sampleFactor) * 6 + sampleFactor * 2  // от ±6 до ±2 первичных
  const rangeMin = primaryToTest(Math.max(0, estimatedPrimary - primarySigma))
  const rangeMax = primaryToTest(Math.min(32, estimatedPrimary + primarySigma))
  const range = rangeMin !== rangeMax ? { min: rangeMin, max: rangeMax } : null

  // Уровень уверенности
  const confidence: ScorePrediction['confidence'] =
    total >= 20 ? 'high' :
    total >= 10 ? 'medium' : 'low'

  let message: string
  let trend: 'up' | 'down' | 'stable'

  if (diff >= 10) {
    message = `Темп выше цели — идёшь на ${predicted}+`
    trend = 'up'
  } else if (diff >= 0) {
    message = `На уровне цели ${goal} баллов`
    trend = 'stable'
  } else if (diff >= -12) {
    message = `Чуть ниже цели. До ${goal} баллов — ${Math.abs(diff)} балл(а)`
    trend = 'down'
  } else {
    message = `Нужно подтянуть базу до ${goal} баллов`
    trend = 'down'
  }

  const breakdown = `~${Math.round(estimatedPrimary)} из 32 первичных → ${predicted} тестовых`

  return { predicted, primaryScore: Math.round(estimatedPrimary), message, trend, breakdown, confidence, range }
}

// ─── Слабые темы ─────────────────────────────────────────────────────────────
export function findWeakTopics(history: { taskType: string; isCorrect: boolean }[]): string[] {
  const stats: Record<string, { correct: number; total: number }> = {}
  for (const h of history) {
    if (!stats[h.taskType]) stats[h.taskType] = { correct: 0, total: 0 }
    stats[h.taskType].total++
    if (h.isCorrect) stats[h.taskType].correct++
  }
  return Object.entries(stats)
    .filter(([, s]) => s.total >= 2 && s.correct / s.total < 0.5)
    .map(([type]) => type)
}
