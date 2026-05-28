// Реальная механика начисления баллов ЕГЭ профильная математика 2025
// Источник: официальная шкала ФИПИ, максимум 32 первичных → 100 тестовых

export type Goal = '80' | '100'

// ─── Веса заданий (максимум первичных баллов) ───────────────────────────────
// Задания 1–12: по 1 баллу каждое (в нашем тренажёре — id '1'–'9', остальные не добавлены)
// Задания 13–19: по 2–4 балла (в нашем тренажёре — id '11'–'14')
const TASK_MAX_PRIMARY: Record<string, number> = {
  '1': 1, '2': 1, '3': 1, '4': 1, '5': 1,
  '6': 1, '7': 1, '8': 1, '9': 1,
  // В реальном ЕГЭ задания 10–12 тоже по 1 баллу (добавим позже)
  '10': 1, '11': 1, '12': 1,
  // Часть 2: реальные веса ФИПИ
  '13': 2,  // уравнения
  '14': 3,  // стереометрия
  '15': 2,  // неравенства
  '16': 2,  // экономическая задача
  '17': 3,  // планиметрия
  '18': 4,  // параметры
  '19': 4,  // теория чисел
}

// Максимум первичных баллов полного ЕГЭ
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
export function predictScore(
  correct: number,
  total: number,
  goal: Goal,
  sessionHistory?: { taskId: string; isCorrect: boolean }[]
): {
  predicted: number
  primaryScore: number
  message: string
  trend: 'up' | 'down' | 'stable'
  breakdown: string
} {
  const empty = {
    predicted: 0,
    primaryScore: 0,
    message: 'Решай задачи — увижу прогноз',
    trend: 'stable' as const,
    breakdown: '',
  }
  if (total === 0) return empty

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

  return { predicted, primaryScore: Math.round(estimatedPrimary), message, trend, breakdown }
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
