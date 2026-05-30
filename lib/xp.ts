// XP и уровни — игровая мотивация для подростков
// Вдохновлено: Duolingo, Kahoot, Discord

const XP_KEY = 'exam_trainer_xp_v1'

export type Level = {
  name: string
  emoji: string
  minXp: number
  color: string  // Tailwind color class
}

export const LEVELS: Level[] = [
  { name: 'Новичок',   emoji: '🌱', minXp: 0,   color: 'text-gray-400' },
  { name: 'Задачник',  emoji: '⚡', minXp: 100,  color: 'text-blue-400' },
  { name: 'Мастер',   emoji: '🔥', minXp: 300,  color: 'text-orange-400' },
  { name: 'Легенда',  emoji: '💎', minXp: 700,  color: 'text-purple-400' },
]

export function getLevel(xp: number): Level & { next: Level | null; progress: number } {
  let current = LEVELS[0]
  for (const level of LEVELS) {
    if (xp >= level.minXp) current = level
  }
  const idx = LEVELS.indexOf(current)
  const next = LEVELS[idx + 1] ?? null
  const progress = next
    ? (xp - current.minXp) / (next.minXp - current.minXp)
    : 1
  return { ...current, next, progress }
}

export function calcXpGain(isCorrect: boolean, streak: number): number {
  if (!isCorrect) return 0
  let xp = 10
  if (streak >= 3) xp += 5   // серия 3+ → бонус
  if (streak >= 5) xp += 10  // серия 5+ (освоение) → бонус
  return xp
}

export function loadXp(): number {
  if (typeof window === 'undefined') return 0
  try { return parseInt(localStorage.getItem(XP_KEY) ?? '0', 10) || 0 } catch { return 0 }
}

export function saveXp(xp: number): void {
  if (typeof window === 'undefined') return
  try { localStorage.setItem(XP_KEY, String(xp)) } catch { /* ignore */ }
}

// Реакции на правильный ответ — случайная из списка
const CORRECT_REACTIONS = ['Красава! 🎯', 'Огонь! 🔥', 'Точняк! 💥', 'В яблочко! ⚡', 'Чётко! 🎯', 'Красотища! ✨']
const WRONG_REACTIONS   = ['Не то, но близко', 'Почти!', 'Эх, мимо', 'Бывает, разберёмся']
const STREAK_MESSAGES: Record<number, string> = {
  3: '3 подряд — неплохо! 🔥',
  5: '5 подряд — это уже мастерство! 💥',
  7: '7 подряд — ты в потоке 🚀',
  10: '10 подряд — легенда! 💎',
}

export function getReaction(isCorrect: boolean, streak: number): { title: string; sub: string | null } {
  if (isCorrect) {
    const title = CORRECT_REACTIONS[Math.floor(Math.random() * CORRECT_REACTIONS.length)]
    const sub = STREAK_MESSAGES[streak] ?? null
    return { title, sub }
  }
  const title = WRONG_REACTIONS[Math.floor(Math.random() * WRONG_REACTIONS.length)]
  return { title, sub: null }
}

// Эмодзи для каждого типа задания
export const TASK_EMOJI: Record<string, string> = {
  '1':  '🔢',
  '2':  '📊',
  '3':  '⚡',
  '4':  '📐',
  '5':  '💰',
  '6':  '🔷',
  '7':  '🧮',
  '8':  '📈',
  '9':  '🎲',
  '10': '⚗️',
  '11': '📉',
  '12': '🚂',
  '13': '🔥',
  '14': '💎',
}
