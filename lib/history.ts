// Персистентная история ответов — localStorage
// Хранит последние MAX_ENTRIES записей, не старше MAX_DAYS дней

const STORAGE_KEY = 'exam_trainer_history_v1'
const ONBOARDING_KEY = 'exam_trainer_onboarding_v1'
const BASELINE_KEY = 'exam_trainer_baseline_v1'
const MAX_ENTRIES = 500
const MAX_DAYS = 30

// ─── Онбординг ───────────────────────────────────────────────────────────────

export function isOnboardingDone(): boolean {
  if (typeof window === 'undefined') return true
  return !!localStorage.getItem(ONBOARDING_KEY)
}

export function markOnboardingDone(): void {
  if (typeof window === 'undefined') return
  try { localStorage.setItem(ONBOARDING_KEY, '1') } catch { /* ignore */ }
}

// Базовый балл, введённый вручную (0–100). null = не задан.
export function getManualBaseline(): number | null {
  if (typeof window === 'undefined') return null
  try {
    const v = localStorage.getItem(BASELINE_KEY)
    return v !== null ? parseInt(v, 10) : null
  } catch { return null }
}

export function setManualBaseline(score: number): void {
  if (typeof window === 'undefined') return
  try { localStorage.setItem(BASELINE_KEY, String(score)) } catch { /* ignore */ }
}

export type HistoryEntry = {
  taskId: string       // '1'–'19'
  taskType: string     // 'Задание 1' и т.д.
  isCorrect: boolean
  ts: number           // timestamp ms
}

export type TypeStats = {
  total: number
  correct: number
  accuracy: number          // 0..1
  streak: number            // текущая серия верных ответов подряд
  lastPracticed: number     // timestamp последней записи
}

// ─── Загрузка / сохранение ───────────────────────────────────────────────────

export function loadHistory(): HistoryEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: HistoryEntry[] = JSON.parse(raw)
    const cutoff = Date.now() - MAX_DAYS * 24 * 60 * 60 * 1000
    return parsed.filter(e => e.ts > cutoff)
  } catch {
    return []
  }
}

export function saveEntry(entry: HistoryEntry): void {
  if (typeof window === 'undefined') return
  try {
    const history = loadHistory()
    history.push(entry)
    // Обрезаем до MAX_ENTRIES — сохраняем самые свежие
    const trimmed = history.slice(-MAX_ENTRIES)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed))
  } catch {
    // localStorage недоступен — пропускаем, приложение продолжает работать
  }
}

// ─── Статистика по типу задания ───────────────────────────────────────────────

export function getTypeStats(history: HistoryEntry[]): Record<string, TypeStats> {
  const stats: Record<string, TypeStats> = {}

  for (const entry of history) {
    if (!stats[entry.taskId]) {
      stats[entry.taskId] = { total: 0, correct: 0, accuracy: 0, streak: 0, lastPracticed: 0 }
    }
    stats[entry.taskId].total++
    if (entry.isCorrect) {
      stats[entry.taskId].correct++
    }
    if (entry.ts > stats[entry.taskId].lastPracticed) {
      stats[entry.taskId].lastPracticed = entry.ts
    }
  }

  // Считаем accuracy и streak (текущая серия верных подряд с конца)
  for (const taskId of Object.keys(stats)) {
    const s = stats[taskId]
    s.accuracy = s.total > 0 ? s.correct / s.total : 0

    // streak — берём записи по этому taskId в хронологическом порядке
    const taskEntries = history
      .filter(e => e.taskId === taskId)
      .sort((a, b) => a.ts - b.ts)
    let streak = 0
    for (let i = taskEntries.length - 1; i >= 0; i--) {
      if (taskEntries[i].isCorrect) streak++
      else break
    }
    s.streak = streak
  }

  return stats
}

// ─── Адаптивный выбор типа задания ───────────────────────────────────────────
// Выбирает следующий taskId взвешенно: слабые типы получают больший вес
// typeIds — список доступных id; stats — текущая статистика

export function pickAdaptiveTaskId(
  typeIds: string[],
  stats: Record<string, TypeStats>
): string {
  if (typeIds.length === 0) return typeIds[0] ?? '1'

  // Вес = (1 - accuracy)^2 + 0.1 (минимальный вес, чтобы сильные типы тоже встречались)
  const weights = typeIds.map(id => {
    const s = stats[id]
    if (!s || s.total === 0) return 1.5   // неизученные типы — высокий приоритет
    const err = 1 - s.accuracy
    return err * err + 0.1
  })

  const total = weights.reduce((a, b) => a + b, 0)
  let r = Math.random() * total
  for (let i = 0; i < typeIds.length; i++) {
    r -= weights[i]
    if (r <= 0) return typeIds[i]
  }
  return typeIds[typeIds.length - 1]
}
